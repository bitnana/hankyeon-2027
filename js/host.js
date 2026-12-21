// 한켠 토크 · TV(호스트) 화면
// 이 화면이 방(4자리 코드)을 열고, 휴대폰이 PeerJS(안 되면 예비 통로 relay.js)로 붙는다. 진행 상태는 모두 여기(G)에 있다.
// G는 바뀔 때마다 이 브라우저에 저장된다: TV를 새로고침해도 방·참가자·답이 그대로이고 휴대폰은 저절로 다시 붙는다.
import {
  CONFIG, $, $$, esc, cleanText, sizeClass, shuffle, peerId, newPeer, keepAwake,
  STAGES, WEATHER, weatherOf, NEXT_INFO, NAME_MAX, LINE_MAX, SONG_MAX, ANSWER_MAX, SAY_MAX, Q_MAX, OPT_MAX, LIST_MAX, checkQuestion, checkDebate,
} from './common.js';
import { relayListen, relayOk } from './relay.js';

const DEF = window.TALK_CONTENT || { questions: [], debates: [] };
const SAVE_KEY = 'talk-host-v1';
const CONTENT_KEY = 'talk-content-v1'; // 관리자가 고친 질문·논쟁 목록(리셋·새 방에도 남는다)
const SAVE_MAX_AGE = 8 * 60 * 60 * 1000;
const COLORS = 8;

let G = null;
const conns = new Map(); // 참가자 id → 연결
const pending = new Set(); // 아직 닉네임을 적는 중인 연결
let peer = null;
let netOk = false;

const makeCode = () => String(1000 + Math.floor(Math.random() * 9000));
/** 리셋 회차 표시. 방을 새로 만들거나 '전체 리셋'을 할 때마다 새 값이 된다. */
const newEpoch = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

function freshState(code) {
  return {
    v: 1, code, nextId: 1,
    epoch: newEpoch(), // 휴대폰에 저장된 값과 다르면 그 휴대폰은 옛 기록을 지우고 처음부터 입장한다
    stage: 'lobby', // lobby | now | today | q
    players: [], // { id, key, name, connected, lastSeen }
    // ①·②는 낸 답을 TV에 바로 보여 주지 않는다. spot = 지금 공개 중인 사람, said = 이미 공개한 사람(답 없이 차례가 지나간 사람 포함),
    // all = '전체 보기'(공개를 마친 답을 모아 보는 중)
    now: { cards: {}, spot: 0, said: [], all: false }, // cards: { 참가자 id: { text } }
    today: { cards: {}, spot: 0, said: [], all: false }, // cards: { 참가자 id: { kind: 'weather'|'song', v, why } }
    q: { seq: 1, cur: null, done: [] }, // cur: { id, qid, text, answers: { id: 답 }, order: [id…], open, shown: [id…] }
    debateSeq: 1,
    debate: null, // { id, type: 'vote'|'text', text, opts, votes: { id: 0|1 }, answers: { id: 의견 }, order: [id…], revealed }
    next: { open: false, votes: {} }, // 2차 참여 투표: open = 휴대폰에 투표 화면을 띄우는 중, votes = { 참가자 id: 'yes'|'no' }
  };
}

function loadSaved() {
  try {
    const s = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null');
    if (!s || s.v !== 1 || Date.now() - s.savedAt > SAVE_MAX_AGE) return null;
    return s;
  } catch {
    return null;
  }
}
function save() {
  try {
    G.savedAt = Date.now();
    localStorage.setItem(SAVE_KEY, JSON.stringify(G));
  } catch { /* 저장 공간이 없으면 넘어간다 */ }
}

const P = (id) => G.players.find((p) => p.id === id);
const online = () => G.players.filter((p) => p.connected);

// ───────────────────────── 질문·논쟁 목록(관리자가 고칠 수 있다) ─────────────────────────
const defQs = () => (DEF.questions || []).map((text, i) => ({ id: 'q' + i, text }));
const defDebates = () => (DEF.debates || []).map((d, i) => ({ id: 'd' + i, type: d.type === 'text' ? 'text' : 'vote', text: d.text, opts: d.type === 'text' ? [] : [...d.opts] }));

function loadCustom() {
  try {
    const c = JSON.parse(localStorage.getItem(CONTENT_KEY) || 'null');
    return c && typeof c === 'object' ? c : {};
  } catch {
    return {};
  }
}
let custom = loadCustom();
let savedT = null;
function saveCustom() {
  try { localStorage.setItem(CONTENT_KEY, JSON.stringify(custom)); } catch { /* 무시 */ }
  const el = $('#edSaved');
  if (!el) return;
  el.textContent = '✓ 저장됐어요';
  el.classList.add('on');
  clearTimeout(savedT);
  savedT = setTimeout(() => { el.textContent = '이 브라우저에 자동 저장돼요'; el.classList.remove('on'); }, 1800);
}
const validQs = (a) => Array.isArray(a) && a.every((q) => q && typeof q.id === 'string' && !checkQuestion(q.text).err);
const validDebates = (a) => Array.isArray(a) && a.every((d) => d && typeof d.id === 'string' && !checkDebate(d).err);
const qs = () => (validQs(custom.qs) ? custom.qs : defQs());
const debates = () => (validDebates(custom.debates) ? custom.debates : defDebates());
const ownQs = () => { if (!validQs(custom.qs)) custom.qs = defQs(); return custom.qs; };
const ownDebates = () => { if (!validDebates(custom.debates)) custom.debates = defDebates(); return custom.debates; };
const newId = (pre) => pre + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

// ───────────────────────── 진행 ─────────────────────────
function setStage(st) {
  if (!STAGES[st] || G.debate) return;
  G.stage = st;
  sync();
}

// ── ① 요즘의 나 · ② 오늘의 나: 낸 답은 숨겨 두고 한 사람씩 공개한다 ──
/** 그 사람 답을 공개한다(TV에 크게). 같은 사람을 다시 누르면 닫는다. 지나간 사람은 '공개됨'으로 남아 다시 누르면 또 볼 수 있다. */
function setSpot(id) {
  const d = G[G.stage];
  if (!d || !('spot' in d)) return;
  const prev = d.spot;
  if (prev && P(prev) && !d.said.includes(prev)) d.said.push(prev);
  d.spot = prev === id ? 0 : id;
  if (d.spot) {
    d.said = d.said.filter((x) => x !== d.spot);
    d.all = false;
  }
  sync();
}
/** 아직 공개하지 않은 사람(입장 순서, 지금 공개 중인 사람 다음부터). 답을 낸 사람이 먼저이고, 다 공개했으면 답 없이 차례도 안 온 사람. */
function restOf(d) {
  const list = G.players;
  const at = list.findIndex((p) => p.id === d.spot);
  const turn = [...list.slice(at + 1), ...list.slice(0, Math.max(at, 0))].filter((p) => !d.said.includes(p.id) && p.id !== d.spot);
  const ready = turn.filter((p) => p.id in d.cards);
  return ready.length ? ready : turn;
}
/** 들어온 답을 모두 공개했는가(그때만 '전체 보기'를 쓸 수 있다). */
function canAll(d) {
  const ids = Object.keys(d.cards).map(Number);
  return ids.length > 0 && ids.every((id) => d.said.includes(id) || id === d.spot);
}
/** 전체 보기: 공개를 마친 답을 한 화면에 모아 본다. */
function setAll(on) {
  const d = G[G.stage];
  if (!d || !('spot' in d) || (on && !canAll(d))) return;
  if (on && d.spot) {
    if (P(d.spot) && !d.said.includes(d.spot)) d.said.push(d.spot);
    d.spot = 0;
  }
  d.all = !!on;
  sync();
}
/** 다음 사람 공개. 더 공개할 사람이 없으면 전체 보기로(답이 하나도 없으면 공개 화면만 닫는다). */
function nextSpot() {
  const d = G[G.stage];
  if (!d || !('spot' in d)) return;
  const rest = restOf(d);
  if (rest.length) return setSpot(rest[0].id);
  if (canAll(d)) return setAll(true);
  if (d.spot) setSpot(d.spot);
}
/** 차례가 이미 지나간 사람이 뒤늦게 처음 답을 내면 '공개 전'으로 되돌린다(전체 보기에 미리 보이지 않게). 고친 답은 공개 상태 그대로. */
function hideIfNew(d, p) {
  if (!(p.id in d.cards) && d.spot !== p.id) d.said = d.said.filter((x) => x !== p.id);
}

function askQ(qid) {
  const q = qs().find((x) => x.id === qid);
  if (!q || G.stage !== 'q') return;
  G.q.cur = { id: G.q.seq++, qid, text: q.text, answers: {}, order: [], open: false, shown: [] };
  sync();
}
function openQ() {
  const c = G.q.cur;
  if (!c || c.open || !Object.keys(c.answers).length) return;
  c.open = true;
  c.order = shuffle(Object.keys(c.answers).map(Number));
  c.shown = [];
  sync();
}
function showOwner(id) {
  const c = G.q.cur;
  if (!c || !c.open || !c.order.includes(id)) return;
  c.shown = c.shown.includes(id) ? c.shown.filter((x) => x !== id) : [...c.shown, id];
  sync();
}
function showAllOwners() {
  const c = G.q.cur;
  if (!c || !c.open) return;
  c.shown = [...c.order];
  sync();
}
function leaveQ(done) {
  const c = G.q.cur;
  if (!c) return;
  if (done && !G.q.done.includes(c.qid)) G.q.done.push(c.qid);
  G.q.cur = null;
  sync();
}

function startDebate(d) {
  const r = checkDebate(d);
  if (r.err || G.debate) return r.err || '이미 진행 중인 논쟁이 있어요';
  if (G.next.open) return '2차 참여 투표가 열려 있어요. 먼저 투표를 마감해 주세요.'; // 휴대폰에 두 화면이 겹쳐 뜨지 않게
  G.debate = { id: G.debateSeq++, type: r.d.type, text: r.d.text, opts: r.d.opts, votes: {}, answers: {}, order: [], revealed: false };
  sync();
  return '';
}
function revealDebate() {
  const d = G.debate;
  if (!d || d.revealed) return;
  d.revealed = true;
  if (d.type === 'text') d.order = shuffle(Object.keys(d.answers).map(Number));
  sync();
}
function closeDebate() {
  if (!G.debate) return;
  G.debate = null;
  sync();
}
const voteCounts = (d) => [0, 1].map((i) => Object.values(d.votes).filter((v) => v === i).length);

// ── 2차 안내·참여 투표("next?" 버튼) ──
// 창은 TV 화면만 덮는다(진행 단계는 그대로). 투표를 시작하면 참가자 휴대폰에 2차 참여 화면이 뜨고, 마감하면 하던 화면으로 돌아간다.
// 즉석 논쟁과는 동시에 열지 않는다: 둘 다 휴대폰 화면 위로 뜨는 것이라 한 번에 하나만.
let nextView = 'info'; // 창에 보이는 것: 'info' 안내 글 | 'result' 투표 결과
/** 지금 방에 있는 참가자를 참여 · 불참 · 아직 안 고름으로 나눈다. */
function nextTally() {
  const v = G.next.votes;
  return {
    yes: G.players.filter((p) => v[p.id] === 'yes'),
    no: G.players.filter((p) => v[p.id] === 'no'),
    wait: G.players.filter((p) => v[p.id] !== 'yes' && v[p.id] !== 'no'),
  };
}
function openNext() {
  nextView = 'info';
  $('#next2').hidden = false;
  renderNext();
  $('#nxClose').focus(); // 스페이스바·엔터를 눌러도 닫히기만 하게
}
const closeNext = () => { $('#next2').hidden = true; };
function toggleNextVote() {
  if (!G.next.open && G.debate) return; // 즉석 논쟁이 떠 있는 동안에는 시작하지 않는다
  G.next.open = !G.next.open;
  sync();
}
function onNextVote(p, m) {
  const n = G.next;
  if (!n.open || (m.v !== 'yes' && m.v !== 'no') || n.votes[p.id] === m.v) return;
  n.votes[p.id] = m.v;
  sync();
}
function renderNext() {
  const n = G.next;
  const t = nextTally();
  const total = G.players.length;
  const done = t.yes.length + t.no.length;
  const btn = $('#nextBtn');
  btn.classList.toggle('live', n.open);
  btn.innerHTML = n.open ? `next? <small>투표 중 ${done}/${total}</small>` : 'next?';
  if ($('#next2').hidden) return;
  const names = (list) => list.map((p) => `<span class="chip ${p.connected ? '' : 'off'}">${face(p)}${esc(p.name)}</span>`).join('') || '<span class="nx-none">아직 없어요</span>';
  const col = (k, label, list) => `<div class="nx-col ${k}"><div class="nx-label">${label}</div><div class="nx-n"><b>${list.length}</b>명</div><div class="chips">${names(list)}</div></div>`;
  const body = nextView === 'result'
    ? `<h2 id="nxTitle">🍻 2차 참여 투표 결과</h2>
      <div class="nx-result">${col('yes', '참여 🙋', t.yes)}${col('no', '불참 👋', t.no)}${col('wait', '아직 안 고름', t.wait)}</div>`
    : `<h2 id="nxTitle">${esc(NEXT_INFO.title)}</h2>
      <p class="nx-sub">${esc(NEXT_INFO.sub)}</p>
      <p class="nx-note">${esc(NEXT_INFO.note)}</p>
      <ul class="nx-list">${NEXT_INFO.items.map(([k, v]) => `<li><b>${esc(k)}</b><span>${esc(v)}</span></li>`).join('')}</ul>`;
  const blocked = !n.open && !!G.debate;
  const status = blocked ? '⚡ 즉석 논쟁이 열려 있어요. <b>논쟁을 닫은 뒤</b> 투표를 시작할 수 있어요'
    : n.open ? (total ? `📱 휴대폰에서 투표 중 · <b>${done}/${total}명</b>이 골랐어요` : '📱 투표 중 · 아직 입장한 참가자가 없어요')
      : done ? `투표 마감 · 참여 <b>${t.yes.length}명</b> · 불참 <b>${t.no.length}명</b>`
        : '<b>투표 시작</b>을 누르면 참가자 휴대폰에 2차 참여 화면이 떠요';
  const html = `${body}
    <p class="nx-status ${n.open ? 'live' : ''}">${status}</p>
    <div class="nx-actions">
      <button class="btn ${n.open ? 'nx-stop' : 'btn-primary'}" data-act="next-vote" ${blocked ? 'disabled' : ''}>${n.open ? '투표 마감 ⏹' : done ? '📱 투표 다시 열기' : '📱 투표 시작'}</button>
      <button class="btn nx-view" data-act="next-view">${nextView === 'result' ? '← 안내 보기' : '📊 결과 보기'}</button>
    </div>`;
  paint($('#nxBody'), html);
}

// ───────────────────────── 통신 ─────────────────────────
function send(p, msg) {
  const c = conns.get(p.id);
  if (c && c.open) {
    try { c.send(msg); } catch { /* 끊긴 연결은 heartbeat가 정리한다 */ }
  }
}

// 예비 통로(js/relay.js): 직접 연결이 안 되는 휴대폰이 공개 중계 서버를 거쳐 들어온다. 방 코드가 바뀌면 다시 연다.
let relayHost = null;
let relayCode = '';
function openRelay() {
  if (relayCode === G.code && relayHost) return;
  try {
    if (relayHost) relayHost.close();
    relayHost = null;
    relayCode = G.code;
    if (relayOk()) relayHost = relayListen(G.code, onConnection);
  } catch (e) {
    console.warn('[relay]', e);
  }
}

function openPeer(attempt = 0) {
  openRelay();
  peer = newPeer(peerId(G.code));
  const mine = peer;
  peer.on('open', () => { netOk = true; renderNet(); });
  peer.on('connection', onConnection);
  peer.on('disconnected', () => {
    if (mine !== peer) return;
    netOk = false;
    renderNet();
  });
  peer.on('error', (err) => {
    if (mine !== peer) return;
    if (err.type === 'unavailable-id') {
      peer.destroy();
      const untouched = G.stage === 'lobby' && !G.players.length;
      if (untouched && attempt >= 1) {
        G.code = makeCode(); // 다른 사람이 쓰는 번호면 새 번호로
        renderLobbyStatic();
        save();
        openPeer(0);
      } else if (attempt < 6) {
        setTimeout(() => openPeer(attempt + 1), 1500); // 새로고침 직후엔 예전 연결이 정리될 때까지 잠깐 걸린다
      } else {
        showBlocker('이 방이 다른 탭이나 창에서 이미 열려 있어요.', '그 창을 닫고 새로고침하거나, 새 방을 만들어 주세요.');
      }
    } else {
      console.warn('[peer]', err.type, err.message);
    }
  });
}

setInterval(() => {
  // 시그널링 서버와 끊기면 다시 붙는다(이미 연결된 참가자는 영향 없음).
  if (peer && peer.disconnected && !peer.destroyed) {
    try { peer.reconnect(); } catch { /* 다음 주기에 다시 */ }
  }
  const now = Date.now();
  for (const p of G.players) {
    if (!p.connected) continue;
    if (now - (p.lastSeen || 0) > 12000) dropConn(conns.get(p.id));
    else send(p, { t: 'ping' });
  }
  for (const c of pending) { try { if (c.open) c.send({ t: 'ping' }); } catch { /* 무시 */ } }
}, 3000);

function onConnection(conn) {
  conn.on('data', (m) => {
    if (!m || typeof m !== 'object') return;
    if (m.t === 'hello') return onHello(conn, m);
    if (m.t === 'join') return onJoin(conn, m);
    const p = P(conn._pid);
    if (!p || conns.get(p.id) !== conn) return;
    p.lastSeen = Date.now();
    switch (m.t) {
      case 'now': onNow(p, m); break;
      case 'today': onToday(p, m); break;
      case 'ans': onAns(p, m); break;
      case 'vote': onVote(p, m); break;
      case 'say': onSay(p, m); break;
      case 'next': onNextVote(p, m); break;
      default: break; // pong 등
    }
  });
  conn.on('close', () => dropConn(conn));
  conn.on('error', () => dropConn(conn));
}

function dropConn(conn) {
  if (!conn || conn._dead) return;
  conn._dead = true;
  pending.delete(conn);
  try { conn.close(); } catch { /* 이미 닫힘 */ }
  const p = P(conn._pid);
  if (!p || conns.get(p.id) !== conn) return;
  conns.delete(p.id);
  p.connected = false; // 자리는 그대로 둔다: 같은 휴대폰이 다시 붙으면 닉네임·카드·답이 이어진다
  sync();
}

function removePlayer(p) {
  const c = conns.get(p.id);
  conns.delete(p.id);
  if (c) { c._dead = true; try { c.close(); } catch { /* 무시 */ } }
  G.players = G.players.filter((x) => x !== p);
  for (const d of [G.now, G.today]) {
    delete d.cards[p.id];
    d.said = d.said.filter((x) => x !== p.id);
    if (d.spot === p.id) d.spot = 0;
  }
  const c2 = G.q.cur;
  if (c2) {
    delete c2.answers[p.id];
    c2.order = c2.order.filter((x) => x !== p.id);
    c2.shown = c2.shown.filter((x) => x !== p.id);
  }
  const d = G.debate;
  if (d) {
    delete d.votes[p.id];
    delete d.answers[p.id];
    d.order = d.order.filter((x) => x !== p.id);
  }
  delete G.next.votes[p.id];
}

/** 입장을 받지 못한다고 알린다. 연결은 그대로 둔다(닉네임을 바꿔 다시 시도할 수 있게). */
function refuse(conn, reason) {
  try { conn.send({ t: 'reject', reason }); } catch { /* 무시 */ }
}

/** 휴대폰에게 "저장된 기록을 지우고 첫 화면으로" 를 알리고 연결을 닫는다. */
function sendReset(conn) {
  try { conn.send({ t: 'reset' }); } catch { /* 무시 */ }
  conn._dead = true;
  pending.delete(conn);
  setTimeout(() => { try { conn.close(); } catch { /* 무시 */ } }, 1000);
}

/**
 * 전체 리셋: 참가자·카드·답·투표를 모두 비우고 입장 화면으로 돌아간다.
 * 방 코드(QR)와 관리자가 고친 질문·논쟁 목록은 그대로 둔다.
 * 연결된 휴대폰은 바로 첫 화면으로 돌아가고, 꺼져 있던 휴대폰은 다시 붙을 때 회차(epoch)가 달라서 처음부터 입장한다.
 */
function resetAll() {
  for (const c of [...conns.values(), ...pending]) sendReset(c);
  conns.clear();
  pending.clear();
  G = Object.assign(freshState(G.code), { nextId: G.nextId });
  $('#editor').hidden = true;
  $('#composer').hidden = true;
  $('#next2').hidden = true;
  sync();
}

function onHello(conn, m) {
  const key = String(m.key || '').slice(0, 64);
  if (key.length < 8) return refuse(conn, 'bad');
  // 리셋 전(또는 예전 방)의 기록으로 다시 붙으려는 휴대폰은 받지 않는다. 저장값을 지우고 처음부터 들어오게 한다.
  if (m.epoch && m.epoch !== G.epoch) return sendReset(conn);
  conn._key = key;
  const p = G.players.find((x) => x.key === key);
  if (p) return attach(conn, p); // 새로고침·재접속: 닉네임과 올린 내용이 그대로 이어진다
  pending.add(conn);
  try { conn.send({ t: 'welcome', epoch: G.epoch }); } catch { /* 무시 */ }
}

function onJoin(conn, m) {
  if (!pending.has(conn) || !conn._key) return;
  const name = cleanText(m.name, NAME_MAX);
  if (!name) return refuse(conn, 'name');
  // 같은 닉네임의 자리가 끊겨 있으면 그 사람이 다른 브라우저로 다시 들어온 것으로 본다(QR 앱 → Safari 등).
  const mine = G.players.find((x) => !x.connected && x.name === name);
  if (mine) {
    mine.key = conn._key;
    return attach(conn, mine);
  }
  if (G.players.length >= CONFIG.maxPlayers) {
    // 자리가 찼어도 끊긴 지 가장 오래된 자리는 내준다
    const gone = G.players.filter((x) => !x.connected).sort((a, b) => (a.lastSeen || 0) - (b.lastSeen || 0))[0];
    if (!gone) return refuse(conn, 'full');
    removePlayer(gone);
  }
  let shown = name;
  for (let n = 2; G.players.some((x) => x.name === shown); n++) shown = `${[...name].slice(0, NAME_MAX - 1).join('')}${n}`;
  const p = { id: G.nextId++, key: conn._key, name: shown, connected: false, lastSeen: 0 };
  G.players.push(p);
  attach(conn, p);
}

function attach(conn, p) {
  pending.delete(conn);
  const old = conns.get(p.id);
  if (old && old !== conn) {
    try { old.send({ t: 'replaced' }); } catch { /* 무시 */ }
    old._dead = true;
    setTimeout(() => { try { old.close(); } catch { /* 무시 */ } }, 300);
  }
  conns.set(p.id, conn);
  conn._pid = p.id;
  p.connected = true;
  p.lastSeen = Date.now();
  send(p, { t: 'joined', id: p.id, name: p.name, epoch: G.epoch });
  sync();
}

// ── 휴대폰이 올린 내용 ──
function onNow(p, m) {
  if (G.stage !== 'now') return;
  hideIfNew(G.now, p);
  G.now.cards[p.id] = { text: cleanText(m.text, LINE_MAX) }; // 설명은 선택: 비어 있으면 '직접 보여 줄게요' 카드가 된다
  sync();
}
function onToday(p, m) {
  if (G.stage !== 'today') return;
  const kind = m.kind === 'song' ? 'song' : 'weather';
  const v = kind === 'weather' ? (weatherOf(m.v) ? m.v : '') : cleanText(m.v, SONG_MAX);
  if (!v) return;
  hideIfNew(G.today, p);
  G.today.cards[p.id] = { kind, v, why: cleanText(m.why, LINE_MAX) };
  sync();
}
function onAns(p, m) {
  const c = G.q.cur;
  if (G.stage !== 'q' || !c || c.id !== m.id || c.open) return;
  const text = cleanText(m.text, ANSWER_MAX);
  if (!text) return;
  c.answers[p.id] = text;
  sync();
}
function onVote(p, m) {
  const d = G.debate;
  if (!d || d.type !== 'vote' || d.id !== m.id || d.revealed) return;
  if (m.i !== 0 && m.i !== 1) return;
  d.votes[p.id] = m.i;
  sync();
}
function onSay(p, m) {
  const d = G.debate;
  if (!d || d.type !== 'text' || d.id !== m.id) return;
  const text = cleanText(m.text, SAY_MAX);
  if (!text) return;
  if (d.revealed && p.id in d.answers) return; // 공개된 뒤에는 고치지 못한다(늦게 낸 첫 의견은 받는다)
  d.answers[p.id] = text;
  if (d.revealed) d.order.splice(Math.floor(Math.random() * (d.order.length + 1)), 0, p.id);
  sync();
}

// ───────────────────────── 휴대폰에 보내는 상태 ─────────────────────────
function stateFor(p) {
  const s = { t: 'state', stage: G.stage, you: { id: p.id, name: p.name, c: (p.id - 1) % COLORS }, n: online().length, spot: '', spotMe: false, mine: null, q: null, debate: null };
  if (G.stage === 'now' || G.stage === 'today') {
    const d = G[G.stage];
    const sp = P(d.spot);
    // 다른 사람 답은 보내지 않는다. 지금 TV에 공개 중인 사람의 답만 같이 보낸다.
    if (sp) { s.spot = sp.name; s.spotMe = sp.id === p.id; s.spotCard = d.cards[sp.id] || null; }
    s.mine = d.cards[p.id] || null;
  } else if (G.stage === 'q' && G.q.cur) {
    const c = G.q.cur;
    s.q = { id: c.id, text: c.text, mine: c.answers[p.id] ?? null, open: c.open };
  }
  const d = G.debate;
  if (d) {
    s.debate = { id: d.id, type: d.type, text: d.text, opts: d.opts, revealed: d.revealed, mine: (d.type === 'vote' ? d.votes[p.id] : d.answers[p.id]) ?? null };
    if (d.revealed && d.type === 'vote') s.debate.counts = voteCounts(d);
  }
  // 2차 참여 투표가 열려 있는 동안에만 보낸다(휴대폰은 이 값이 있으면 2차 참여 화면을 띄운다).
  if (G.next.open) s.next = { my: G.next.votes[p.id] || null };
  return s;
}

function sync() {
  save();
  render();
  for (const p of G.players) if (p.connected) send(p, stateFor(p));
}

// ───────────────────────── TV 그리기 ─────────────────────────
function qrSvg(text) {
  const qr = window.qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  const n = qr.getModuleCount();
  let d = '';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) d += `M${c + 2},${r + 2}h1v1h-1z`;
  return `<svg viewBox="0 0 ${n + 4} ${n + 4}" xmlns="http://www.w3.org/2000/svg" shape-rendering="crispEdges" role="img" aria-label="참가 QR"><rect width="100%" height="100%" fill="#fff"/><path d="${d}" fill="#3a2a20"/></svg>`;
}

function joinUrl() {
  const u = new URL('play.html', location.href);
  u.search = '?room=' + G.code;
  u.hash = '';
  return u.href;
}

function renderLobbyStatic() {
  const url = joinUrl();
  $('#qr').innerHTML = qrSvg(url);
  $('#code').textContent = G.code;
  $('#chipCode').textContent = G.code;
  $('#joinUrl').textContent = url.replace(/^https?:\/\//, '');
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
  $('#localWarn').hidden = !local;
  if (local) $('#localWarn').textContent = '⚠️ 지금 주소(localhost)는 이 컴퓨터에서만 열려요. 휴대폰으로 들어오려면 GitHub Pages 주소로 이 페이지를 여세요.';
}

/** 닉네임 첫 글자를 넣은 동그라미(사람마다 색이 다르다) */
const face = (p) => `<i class="face c${(p.id - 1) % COLORS}">${esc([...p.name][0] || '?')}</i>`;
const cardSize = (t) => sizeClass(t, [[12, 'lg'], [24, 'md'], [40, 'sm'], [999, 'xs']]);
const titleSize = (t) => sizeClass(t, [[14, 'xl'], [24, 'lg'], [36, 'md'], [999, 'sm']]);
/** 카드 칸 수: 사람이 적으면 카드를 크게 */
const cols = (n) => (n <= 3 ? Math.max(n, 1) : n <= 4 ? 2 : n <= 6 ? 3 : 4);

function head(label, title, sub = '', cls = '') {
  return `<div class="q-head ${cls}">
    <span class="q-label">${label}</span>
    <h1 class="q-title ${titleSize(title.replace(/<[^>]+>/g, ''))}">${title}</h1>
    ${sub ? `<p class="q-sub">${sub}</p>` : ''}
  </div>`;
}

function dots(done, total, word, extra = '') {
  let d = '';
  for (let i = 0; i < Math.max(total, done); i++) d += `<i class="${i < done ? 'on' : ''}"></i>`;
  return `<div class="count-row"><div class="dots">${d}</div><b class="count-n">${word} ${done} / ${total}명</b>${extra}</div>`;
}

function renderLobby() {
  const cells = G.players.map((p) => `<li class="person ${p.connected ? '' : 'off'}" data-k="p${p.id}">${face(p)}<b>${esc(p.name)}</b>${p.connected ? '' : '<small>연결 끊김</small>'}<button class="kick" data-act="kick" data-id="${p.id}" title="내보내기" aria-label="${esc(p.name)} 내보내기">✕</button></li>`);
  for (let i = G.players.length; i < CONFIG.maxPlayers; i++) cells.push('<li class="person empty"><i class="seat"></i><b>빈 자리</b></li>');
  paint($('#lobbyPeople'), cells.join(''));
}

// ── ① 요즘의 나 · ② 오늘의 나: 닉네임 카드는 뒤집힌 채로 두고, 누른 사람의 답만 크게 공개한다 ──
function todayPick(c, big = false) {
  const w = c.kind === 'weather' ? weatherOf(c.v) : null;
  if (w) return `<div class="pick ${big ? 'big' : ''}"><span class="pick-e">${w.e}</span><b>${w.l}</b></div>`;
  return `<div class="pick song ${big ? 'big' : ''}"><span class="pick-e">🎵</span><b class="${sizeClass(c.v, [[10, 'lg'], [18, 'md'], [99, 'sm']])}">${esc(c.v)}</b></div>`;
}

/** 닉네임 카드에 적는 상태(답 내용은 여기 넣지 않는다) */
const CARD_STATE = {
  on: ['🎤', '지금 공개 중'],
  back: ['?', '제출 완료'],
  opened: ['✓', '공개됨'],
  talked: ['✓', '차례 끝'],
  wait: ['…', '작성 중'],
};

function viewPeople(stage) {
  const d = G[stage];
  const isNow = stage === 'now';
  const sp = P(d.spot);
  const all = d.all && !sp;
  const n = G.players.length;
  const sent = G.players.filter((p) => p.id in d.cards).length;
  const opened = G.players.filter((p) => p.id in d.cards && (d.said.includes(p.id) || p.id === d.spot)).length;
  const stateOf = (p) => (sp && sp.id === p.id ? 'on' : p.id in d.cards ? (d.said.includes(p.id) ? 'opened' : 'back') : d.said.includes(p.id) ? 'talked' : 'wait');
  const cards = G.players.map((p) => {
    const st = stateOf(p);
    const c = d.cards[p.id];
    const [mark, label] = CARD_STATE[st];
    // 답 내용은 '전체 보기'에서 이미 공개한 사람 것만 카드에 적는다
    const body = all && st === 'opened'
      ? (isNow ? (c.text ? `<p class="card-text ${cardSize(c.text)}">${esc(c.text)}</p>` : '<p class="card-ready">📱 직접 보여 드릴게요</p>') : todayPick(c) + (c.why ? `<p class="card-why ${cardSize(c.why)}">${esc(c.why)}</p>` : ''))
      : `<div class="card-state"><b>${mark}</b><span>${st === 'wait' && !p.connected ? '연결 끊김' : label}</span></div>`;
    return `<li class="card ${st} ${p.connected ? '' : 'off'}" data-act="spot" data-id="${p.id}" data-st="${st}" data-k="${stage}${p.id}${st}${all ? 'A' : ''}" role="button" tabindex="0" aria-label="${esc(p.name)} · ${label}">
      <div class="card-who">${face(p)}<b>${esc(p.name)}</b></div>
      <div class="card-body">${body}</div>
    </li>`;
  }).join('');
  const count = `제출 ${sent} / ${n}명${opened ? ` · 공개 ${opened}명` : ''}`;
  let top;
  let list;
  if (sp) {
    // 한 사람 공개: 그 사람 답만 크게, 나머지 사람은 아래 한 줄 닉네임 카드로
    const c = d.cards[sp.id];
    let main;
    if (!c) main = `<p class="reveal-say md none">아직 제출 전이에요</p><p class="reveal-note">휴대폰에서 제출하면 바로 여기에 보여요</p>`;
    else if (isNow) main = c.text ? `<p class="reveal-say ${cardSize(c.text)}">“${esc(c.text)}”</p><p class="reveal-note">사진이나 물건을 보여 주며 이야기해 주세요</p>` : '<p class="reveal-say md">📱 직접 보여 드릴게요</p><p class="reveal-note">사진이나 물건을 보여 주며 이야기해 주세요</p>';
    else main = `${todayPick(c, true)}${c.why ? `<p class="reveal-say why ${cardSize(c.why)}">“${esc(c.why)}”</p>` : ''}`;
    top = `<div class="reveal" data-k="reveal-${stage}-${sp.id}${c ? 'c' : ''}">
      <div class="reveal-top">
        <div class="reveal-who">${face(sp)}<div><span class="spot-tag">🎤 지금 공개</span><h1>${esc(sp.name)} <small>님의 ${isNow ? '요즘' : '오늘'}</small></h1></div></div>
        <span class="reveal-count">${count}</span>
      </div>
      <div class="reveal-main">${main}</div>
    </div>`;
    list = `<ul class="cards strip" style="--n:${Math.max(n, 1)}">${cards}</ul>`;
  } else {
    if (all) top = head(`${STAGES[stage].no} ${STAGES[stage].name}`, isNow ? '모두의 <em>요즘</em>' : '모두의 <em>오늘</em>', '', 'small');
    else if (isNow) top = head(`${STAGES.now.no} ${STAGES.now.name}`, '사진첩 최근 사진 한 장 <em>또는</em> 가방 속 물건 하나', '“이게 요즘의 나예요” 하고 보여 주세요 · 한 줄 설명은 휴대폰에 적어도 좋아요(선택)');
    else top = head(`${STAGES.today.no} ${STAGES.today.name}`, '오늘의 나는 어떤 <em>날씨</em>, 어떤 <em>노래</em>인가요?', '휴대폰에서 날씨 아이콘이나 노래 제목 하나를 고르고, 이유를 한 줄 적어 주세요');
    list = n
      ? `<ul class="cards" data-cols="${cols(n)}" data-rows="${Math.ceil(n / cols(n))}">${cards}</ul>${dots(sent, n, '제출', opened ? `<span class="count-sub">공개 ${opened}명</span>` : '')}`
      : '<div class="empty-box"><span>📱</span><b>아직 들어온 사람이 없어요</b><small>‘입장’ 단계의 QR로 들어와 주세요</small></div>';
  }
  return `<div class="view v-people ${sp ? 'spotting' : all ? 'all' : 'hidden'}">${top}${list}</div>`;
}

// ── ③ 상황 질문 ──
function viewQ() {
  const c = G.q.cur;
  if (!c) {
    const list = qs();
    const rows = list.map((q, i) => `<li><button class="q-row ${G.q.done.includes(q.id) ? 'done' : ''}" data-act="q-ask" data-id="${esc(q.id)}"><i>${G.q.done.includes(q.id) ? '✓' : i + 1}</i><span>${esc(q.text)}</span></button></li>`).join('');
    return `<div class="view v-qpick">${head(`${STAGES.q.no} ${STAGES.q.name}`, '어떤 상황을 꺼내 볼까요?', '질문을 누르면 TV와 휴대폰에 떠요 · 답은 닉네임 없이 모아서 보여 줘요', 'small')}
      ${list.length ? `<ul class="q-list ${list.length > 7 ? 'many' : ''}">${rows}</ul>` : '<div class="empty-box"><span>🫥</span><b>질문이 없어요</b><small>아래 ‘질문·논쟁 편집’에서 추가해 주세요</small></div>'}
    </div>`;
  }
  if (!c.open) {
    const n = Object.keys(c.answers).length;
    const chips = G.players.map((p) => `<span class="chip ${p.id in c.answers ? 'on' : ''} ${p.connected ? '' : 'off'}">${face(p)}${esc(p.name)}${p.id in c.answers ? ' ✓' : ''}</span>`).join('');
    return `<div class="view v-qcollect">${head(`${STAGES.q.no} ${STAGES.q.name}`, esc(c.text), '휴대폰에 내 답을 적어 주세요 · 누구 답인지는 숨기고 보여 줘요', 'big')}
      <div class="wait-box"><div class="chips">${chips}</div>${dots(n, G.players.length, '답변')}</div>
    </div>`;
  }
  const cards = c.order.map((id, i) => {
    const p = P(id);
    const shown = c.shown.includes(id);
    return `<li class="card ans ${shown ? 'shown' : ''}" data-act="q-owner" data-id="${id}" data-k="a${c.id}-${id}${shown ? 's' : ''}" role="button" tabindex="0">
      <div class="card-body"><p class="card-text ${cardSize(c.answers[id])}">${esc(c.answers[id])}</p></div>
      <div class="card-owner">${shown && p ? `${face(p)}<b>${esc(p.name)}</b>` : `<span class="guess">${i + 1}번 · 누구 답일까요?</span>`}</div>
    </li>`;
  }).join('');
  const n = c.order.length;
  return `<div class="view v-qopen">${head(`${STAGES.q.no} ${STAGES.q.name}`, esc(c.text), '누구 답일지 맞혀 보고, 카드를 눌러 주인을 공개해요', 'small')}
    <ul class="cards" data-cols="${cols(n)}" data-rows="${Math.ceil(n / cols(n))}">${cards}</ul>
  </div>`;
}

// ── ⚡ 즉석 논쟁(어느 단계에서든 그 위에 뜬다) ──
function viewDebate() {
  const d = G.debate;
  const total = G.players.length;
  if (d.type === 'vote') {
    const counts = voteCounts(d);
    const sum = counts[0] + counts[1];
    const top = Math.max(...counts);
    const side = (i) => {
      const pct = sum ? Math.round((counts[i] / sum) * 100) : 0;
      return `<div class="vs-side s${i} ${d.revealed && counts[i] === top && sum ? 'win' : ''}">
        <span class="vs-tag">${'AB'[i]}</span>
        <b class="vs-opt ${sizeClass(d.opts[i], [[6, 'lg'], [10, 'md'], [99, 'sm']])}">${esc(d.opts[i])}</b>
        ${d.revealed ? `<div class="bar"><i style="width:${pct}%"></i></div><p class="vs-n"><b>${counts[i]}</b>표 <small>${pct}%</small></p>` : '<p class="vs-n hide">?</p>'}
      </div>`;
    };
    return `<div class="view v-debate ${d.revealed ? 'revealed' : ''}">${head('⚡ 즉석 논쟁 · 투표', esc(d.text), d.revealed ? '결과가 나왔어요. 왜 그렇게 골랐는지 이야기해 봐요' : '휴대폰에서 하나를 골라 주세요 · 누가 골랐는지는 안 보여요', 'debate')}
      <div class="vs" data-k="vs${d.id}${d.revealed ? 'r' : ''}">${side(0)}<span class="vs-mid">vs</span>${side(1)}</div>
      ${dots(sum, total, '투표')}
    </div>`;
  }
  const n = Object.keys(d.answers).length;
  if (!d.revealed) {
    return `<div class="view v-debate">${head('⚡ 즉석 논쟁 · 한 줄 의견', esc(d.text), '휴대폰에 한 줄로 적어 주세요 · 닉네임 없이 모아서 보여 줘요', 'debate big')}
      <div class="wait-box">${dots(n, total, '의견')}</div>
    </div>`;
  }
  const cards = d.order.map((id) => `<li class="card say" data-k="s${d.id}-${id}"><div class="card-body"><p class="card-text ${cardSize(d.answers[id])}">${esc(d.answers[id])}</p></div></li>`).join('');
  const m = d.order.length;
  return `<div class="view v-debate revealed">${head('⚡ 즉석 논쟁 · 한 줄 의견', esc(d.text), '', 'debate small')}
    ${m ? `<ul class="cards" data-cols="${cols(m)}" data-rows="${Math.ceil(m / cols(m))}">${cards}</ul>` : '<div class="empty-box"><span>🤐</span><b>아직 의견이 없어요</b></div>'}
  </div>`;
}

/** 내용이 바뀐 때만 다시 그리고, 처음 나타난 조각(data-k)에만 등장 효과를 준다. */
const lastHtml = new WeakMap();
const seenKeys = new Set();
function paint(el, html) {
  if (lastHtml.get(el) === html) return false;
  lastHtml.set(el, html);
  el.innerHTML = html;
  for (const x of $$('[data-k]', el)) {
    if (seenKeys.has(x.dataset.k)) continue;
    seenKeys.add(x.dataset.k);
    x.classList.add('fresh');
  }
  return true;
}

let viewKey = '';
function renderDyn() {
  const key = G.debate ? `debate${G.debate.id}` : G.stage + (G.stage === 'q' ? (G.q.cur ? `${G.q.cur.id}${G.q.cur.open}` : 'pick') : '');
  const html = G.debate ? viewDebate() : G.stage === 'q' ? viewQ() : viewPeople(G.stage);
  const el = $('#dynView');
  el.classList.toggle('still', key === viewKey); // 같은 화면 안에서 바뀔 때는 화면 전체 등장 효과를 다시 주지 않는다
  viewKey = key;
  paint(el, html);
}

function renderSteps() {
  paint($('#steps'), Object.keys(STAGES).map((k) => {
    const s = STAGES[k];
    return `<button class="${G.stage === k ? 'on' : ''}" data-act="stage" data-v="${k}" ${G.debate ? 'disabled' : ''}>${s.no ? `${s.no} ` : ''}${s.name}</button>`;
  }).join(''));
}

/** 아래 띠 오른쪽: 지금 화면에서 누를 수 있는 진행 단추 */
function ctxButtons() {
  const d = G.debate;
  if (d) {
    const has = d.type === 'vote' ? Object.keys(d.votes).length : Object.keys(d.answers).length;
    return `<button class="btn ${d.revealed ? 'btn-primary' : 'btn-ghost'} btn-big" data-act="db-close">✕ 논쟁 닫기</button>`
      + (d.revealed ? '' : `<button class="btn btn-primary btn-big" data-act="db-reveal" ${has ? '' : 'disabled'}>${d.type === 'vote' ? '결과 공개' : '의견 공개'} ▶</button>`);
  }
  if (G.stage === 'lobby') return '<button class="btn btn-primary btn-big" data-act="stage" data-v="now">① 요즘의 나 시작 ▶</button>';
  if (G.stage === 'now' || G.stage === 'today') {
    const g = G[G.stage];
    const left = restOf(g).length;
    const all = canAll(g); // 들어온 답을 모두 공개한 뒤에만 '전체 보기'를 낸다
    const showing = g.all && !g.spot;
    return (g.spot ? '<button class="btn btn-ghost btn-big" data-act="spot-off">공개 닫기</button>' : '')
      + (showing ? '<button class="btn btn-ghost btn-big" data-act="all-off">닉네임 카드로</button>' : all ? `<button class="btn ${left ? 'btn-ghost' : 'btn-primary'} btn-big" data-act="all-on">전체 보기 ▦</button>` : '')
      + (left || !all ? `<button class="btn btn-primary btn-big" data-act="spot-next" ${left ? '' : 'disabled'}>${g.spot || g.said.length ? '다음 사람 ▶' : '첫 사람 공개 ▶'}</button>` : '');
  }
  const c = G.q.cur;
  if (!c) return '';
  if (!c.open) return `<button class="btn btn-ghost btn-big" data-act="q-back">↩ 질문 목록</button><button class="btn btn-primary btn-big" data-act="q-open" ${Object.keys(c.answers).length ? '' : 'disabled'}>답 공개 ▶</button>`;
  return `<button class="btn btn-ghost btn-big" data-act="q-all" ${c.shown.length >= c.order.length ? 'disabled' : ''}>주인 모두 공개</button><button class="btn btn-primary btn-big" data-act="q-done">다른 질문 ▶</button>`;
}

function hint() {
  if (G.debate) return '';
  if (G.stage === 'lobby') return '모두 들어오면 시작해요 · 단계는 위쪽 단추로 아무 때나 오갈 수 있어요';
  if (G.stage === 'now' || G.stage === 'today') {
    const g = G[G.stage];
    if (g.spot) return '닉네임 카드 = 그 사람 답 공개 · → 키 = 다음 사람';
    return g.all ? '카드를 누르면 그 사람 답만 다시 크게 보여요' : '제출해도 TV에는 안 보여요 · 닉네임 카드를 누르면 그 사람 답만 공개돼요';
  }
  if (!G.q.cur) return '질문을 눌러 띄워 주세요';
  return G.q.cur.open ? '카드를 누르면 주인이 보여요(다시 누르면 숨김)' : '';
}

function renderNet() {
  const el = $('#netBadge');
  el.hidden = netOk;
  el.textContent = '📡 연결 서버에 다시 접속하는 중… (이미 들어온 사람은 계속 할 수 있어요)';
}

function showBlocker(title, body) {
  const el = $('#blocker');
  el.hidden = false;
  el.innerHTML = `<div class="blocker-box"><h2>${esc(title)}</h2><p>${esc(body)}</p><button class="btn btn-primary" data-act="newroom-now">새 방 만들기</button></div>`;
}

function tvToast(text) {
  const el = $('#tvToast');
  el.textContent = text;
  el.hidden = false;
  clearTimeout(tvToast.t);
  tvToast.t = setTimeout(() => { el.hidden = true; }, 3600);
}

function render() {
  const lobby = G.stage === 'lobby' && !G.debate;
  document.body.dataset.stage = G.stage;
  document.body.classList.toggle('debating', !!G.debate);
  $('#lobbyView').hidden = !lobby;
  $('#dynView').hidden = lobby;
  if (lobby) { renderLobby(); viewKey = ''; } else renderDyn();
  renderSteps();
  $('#chipCount').textContent = `${online().length}/${CONFIG.maxPlayers}명`;
  const db = $('#debateBtn');
  db.disabled = !!G.debate || G.next.open;
  db.textContent = G.debate ? '⚡ 논쟁 진행 중' : '⚡ 즉석 논쟁';
  db.title = G.next.open ? '2차 참여 투표를 마감한 뒤에 열 수 있어요' : '';
  renderNext();
  $('#newRoomBtn').hidden = G.stage !== 'lobby';
  $('#ctrlHint').textContent = hint();
  paint($('#ctx'), ctxButtons());
}

// ───────────────────────── 즉석 논쟁 만들기 창 ─────────────────────────
const cp = { type: 'vote', text: '', a: '', b: '', keep: false, err: '' };

function readCp() {
  const f = $('#cpForm');
  if (!f) return;
  cp.text = f.elements.text.value;
  if (f.elements.a) { cp.a = f.elements.a.value; cp.b = f.elements.b.value; }
  cp.keep = f.elements.keep.checked;
}

function renderComposer() {
  const list = debates();
  const rows = list.map((d) => `<li class="cp-row">
      <span class="tb t-${d.type}">${d.type === 'vote' ? '투표형' : '답변형'}</span>
      <button class="cp-pick" data-act="cp-load" data-id="${esc(d.id)}" title="위 칸으로 불러와서 고치기"><b>${esc(d.text)}</b>${d.type === 'vote' ? `<small>${esc(d.opts[0])} <i>vs</i> ${esc(d.opts[1])}</small>` : ''}</button>
      <button class="btn btn-primary btn-sm" data-act="cp-go" data-id="${esc(d.id)}">▶ 바로 시작</button>
    </li>`).join('');
  $('#cpBody').innerHTML = `
    <form id="cpForm" class="cp-form" autocomplete="off">
      <div class="cp-line">
        <input name="text" maxlength="${Q_MAX}" placeholder="지금 나온 이야기를 질문으로 적어 주세요" value="${esc(cp.text)}" aria-label="논쟁 질문">
        <span class="seg" id="cpType">
          <button type="button" class="${cp.type === 'vote' ? 'on' : ''}" data-act="cp-type" data-v="vote">🗳 투표형</button>
          <button type="button" class="${cp.type === 'text' ? 'on' : ''}" data-act="cp-type" data-v="text">💬 답변형</button>
        </span>
      </div>
      ${cp.type === 'vote'
    ? `<div class="cp-line cp-opts"><input name="a" maxlength="${OPT_MAX}" placeholder="선택지 A" value="${esc(cp.a)}" aria-label="선택지 A"><i>vs</i><input name="b" maxlength="${OPT_MAX}" placeholder="선택지 B" value="${esc(cp.b)}" aria-label="선택지 B"></div>`
    : '<p class="cp-note">휴대폰에 한 줄 의견 입력 칸이 뜨고, TV에는 닉네임 없이 모아서 보여 줘요.</p>'}
      <div class="cp-line cp-end">
        <label class="cp-keep"><input type="checkbox" name="keep" ${cp.keep ? 'checked' : ''}> 아래 목록에도 저장</label>
        <span class="cp-err">${esc(cp.err)}</span>
        <button class="btn btn-primary">휴대폰에 띄우기 ▶</button>
      </div>
    </form>
    <h3 class="cp-h">저장해 둔 논쟁 <small>${list.length}개 · 누르면 위 칸으로 불러와요</small></h3>
    ${list.length ? `<ul class="cp-list">${rows}</ul>` : '<p class="cp-note">저장해 둔 논쟁이 없어요. ‘질문·논쟁 편집’에서 추가할 수 있어요.</p>'}`;
}

function openComposer() {
  if (G.debate || G.next.open) return;
  cp.err = '';
  renderComposer();
  $('#composer').hidden = false;
  $('#cpForm').elements.text.focus();
}
const closeComposer = () => { $('#composer').hidden = true; };

function submitComposer() {
  readCp();
  const d = { type: cp.type, text: cp.text, opts: [cp.a, cp.b] };
  const r = checkDebate(d);
  if (r.err) { cp.err = r.err; return renderComposer(); }
  if (cp.keep) {
    const list = ownDebates();
    if (!list.some((x) => x.type === r.d.type && x.text === r.d.text && x.opts.join('|') === r.d.opts.join('|')) && list.length < LIST_MAX) {
      list.push({ id: newId('d'), ...r.d });
      saveCustom();
    }
  }
  Object.assign(cp, { text: '', a: '', b: '', keep: false, err: '' });
  closeComposer();
  startDebate(r.d);
}

// ───────────────────────── 질문·논쟁 목록 편집 ─────────────────────────
const ed = { tab: 'q', form: null }; // form: { id, text, type, a, b, err }
const blankForm = () => ({ id: '', text: '', type: 'vote', a: '', b: '', err: '' });

function openEditor() {
  ed.form = blankForm();
  renderEditor();
  $('#editor').hidden = false;
}
function closeEditor() {
  $('#editor').hidden = true;
  render(); // 질문 목록 화면이 떠 있었다면 고친 내용이 바로 보이게
}

function readEd() {
  const f = $('#edForm');
  if (!f || !ed.form) return;
  ed.form.text = f.elements.text.value;
  if (f.elements.a) { ed.form.a = f.elements.a.value; ed.form.b = f.elements.b.value; }
}

function renderEditor() {
  for (const b of $$('#edTabs button')) b.classList.toggle('on', b.dataset.v === ed.tab);
  const f = ed.form || blankForm();
  const isQ = ed.tab === 'q';
  const list = isQ ? qs() : debates();
  const rows = list.map((x, i) => `<li class="ed-row ${f.id === x.id ? 'editing' : ''}">
      <span class="ed-no">${i + 1}</span>
      ${isQ ? '' : `<span class="tb t-${x.type}">${x.type === 'vote' ? '투표형' : '답변형'}</span>`}
      <span class="ed-text"><b>${esc(x.text)}</b>${!isQ && x.type === 'vote' ? `<small>${esc(x.opts[0])} <i>vs</i> ${esc(x.opts[1])}</small>` : ''}</span>
      <button class="btn btn-line btn-xs" data-act="ed-move" data-id="${esc(x.id)}" data-d="-1" ${i ? '' : 'disabled'} aria-label="위로">▲</button>
      <button class="btn btn-line btn-xs" data-act="ed-move" data-id="${esc(x.id)}" data-d="1" ${i < list.length - 1 ? '' : 'disabled'} aria-label="아래로">▼</button>
      <button class="btn btn-line btn-xs" data-act="ed-edit" data-id="${esc(x.id)}">수정</button>
      <button class="btn btn-line btn-xs danger" data-act="ed-del" data-id="${esc(x.id)}">삭제</button>
    </li>`).join('');
  $('#edBody').innerHTML = `
    <form id="edForm" class="ed-form" autocomplete="off">
      <div class="cp-line">
        <input name="text" maxlength="${Q_MAX}" placeholder="${isQ ? '새 상황 질문 (예: 갑자기 100만 원이 생겼다. 제일 먼저 하는 건?)' : '새 논쟁 질문'}" value="${esc(f.text)}" aria-label="질문">
        ${isQ ? '' : `<span class="seg">
          <button type="button" class="${f.type === 'vote' ? 'on' : ''}" data-act="ed-type" data-v="vote">🗳 투표형</button>
          <button type="button" class="${f.type === 'text' ? 'on' : ''}" data-act="ed-type" data-v="text">💬 답변형</button>
        </span>`}
      </div>
      ${!isQ && f.type === 'vote' ? `<div class="cp-line cp-opts"><input name="a" maxlength="${OPT_MAX}" placeholder="선택지 A" value="${esc(f.a)}" aria-label="선택지 A"><i>vs</i><input name="b" maxlength="${OPT_MAX}" placeholder="선택지 B" value="${esc(f.b)}" aria-label="선택지 B"></div>` : ''}
      <div class="cp-line cp-end">
        <span class="cp-err">${esc(f.err)}</span>
        ${f.id ? '<button type="button" class="btn btn-ghost" data-act="ed-cancel">취소</button>' : ''}
        <button class="btn btn-primary">${f.id ? '고친 내용 저장' : '＋ 추가'}</button>
      </div>
    </form>
    <div class="ed-listhead"><h3>${isQ ? '상황 질문' : '즉석 논쟁'} <small>${list.length}개</small></h3><button class="btn btn-line btn-xs" data-act="ed-default">처음 목록으로</button></div>
    ${list.length ? `<ul class="ed-list">${rows}</ul>` : '<p class="cp-note">비어 있어요. 위에서 추가해 주세요.</p>'}`;
}

function saveEd() {
  readEd();
  const f = ed.form;
  const isQ = ed.tab === 'q';
  let item;
  if (isQ) {
    const r = checkQuestion(f.text);
    if (r.err) { f.err = r.err; return renderEditor(); }
    item = { text: r.text };
  } else {
    const r = checkDebate({ type: f.type, text: f.text, opts: [f.a, f.b] });
    if (r.err) { f.err = r.err; return renderEditor(); }
    item = r.d;
  }
  const list = isQ ? ownQs() : ownDebates();
  if (f.id) {
    const x = list.find((y) => y.id === f.id);
    if (x) Object.assign(x, item);
  } else {
    if (list.length >= LIST_MAX) { f.err = `목록은 ${LIST_MAX}개까지예요`; return renderEditor(); }
    list.push({ id: newId(isQ ? 'q' : 'd'), ...item });
  }
  saveCustom();
  ed.form = blankForm();
  ed.form.type = isQ ? 'vote' : f.type;
  renderEditor();
  $('#edForm').elements.text.focus();
}

// ───────────────────────── 창: 리셋 확인 · 설문 QR ─────────────────────────
function openConfirm() {
  const n = G.players.length;
  $('#cfSub').innerHTML = `${n ? `지금 참가자 <b>${n}명</b>의 닉네임과 올린 내용이 사라져요. ` : ''}방 코드 <b>${esc(G.code)}</b>와 QR, 고쳐 둔 질문·논쟁 목록은 그대로예요.`;
  $('#confirm').hidden = false;
  $('#cfNo').focus(); // 엔터·스페이스바를 잘못 눌러도 취소가 되게
}
const closeConfirm = () => { $('#confirm').hidden = true; };

// 참가자 설문 QR 창: 보여 주기만 한다. 진행 단계·답·연결은 건드리지 않는다.
// 닫기 단추에 초점을 두지 않는다: 참가자가 QR을 찍는 동안 스페이스바·리모컨을 잘못 눌러도 창이 닫히지 않게(닫기는 X·바깥·Esc).
const openSurveyQr = () => { $('#surveyQr').hidden = false; };
const closeSurveyQr = () => { $('#surveyQr').hidden = true; };

// ───────────────────────── 버튼·키보드 ─────────────────────────
function newRoom() {
  try { localStorage.removeItem(SAVE_KEY); } catch { /* 무시 */ }
  location.href = location.pathname + '?new=1';
}

function act(b) {
  const a = b.dataset.act;
  const id = Number(b.dataset.id);
  const sid = b.dataset.id;
  switch (a) {
    case 'stage': setStage(b.dataset.v); break;
    case 'spot': if (P(id)) setSpot(id); break;
    case 'spot-next': nextSpot(); break;
    case 'spot-off': { const d = G[G.stage]; if (d && d.spot) setSpot(d.spot); break; }
    case 'all-on': setAll(true); break;
    case 'all-off': setAll(false); break;
    case 'q-ask': askQ(sid); break;
    case 'q-back': {
      const n = G.q.cur ? Object.keys(G.q.cur.answers).length : 0;
      if (!n || confirm(`질문 목록으로 돌아갈까요? 지금까지 들어온 답 ${n}개는 지워져요.`)) leaveQ(false);
      break;
    }
    case 'q-open': openQ(); break;
    case 'q-owner': showOwner(id); break;
    case 'q-all': showAllOwners(); break;
    case 'q-done': leaveQ(true); break;
    case 'db-reveal': revealDebate(); break;
    case 'db-close': closeDebate(); break;
    // ── 즉석 논쟁 만들기 창 ──
    case 'cp-open': openComposer(); break;
    case 'cp-close': closeComposer(); break;
    case 'cp-type': readCp(); cp.type = b.dataset.v; cp.err = ''; renderComposer(); break;
    case 'cp-load': {
      const d = debates().find((x) => x.id === sid);
      if (d) { Object.assign(cp, { type: d.type, text: d.text, a: d.opts[0] || '', b: d.opts[1] || '', keep: false, err: '' }); renderComposer(); $('#cpForm').elements.text.focus(); }
      break;
    }
    case 'cp-go': {
      const d = debates().find((x) => x.id === sid);
      if (d) { closeComposer(); const err = startDebate(d); if (err) tvToast(err); }
      break;
    }
    // ── 편집 창 ──
    case 'ed-open': openEditor(); break;
    case 'ed-close': closeEditor(); break;
    case 'ed-tab': ed.tab = b.dataset.v; ed.form = blankForm(); renderEditor(); break;
    case 'ed-type': readEd(); ed.form.type = b.dataset.v; ed.form.err = ''; renderEditor(); break;
    case 'ed-cancel': ed.form = blankForm(); renderEditor(); break;
    case 'ed-edit': {
      const x = (ed.tab === 'q' ? qs() : debates()).find((y) => y.id === sid);
      if (x) { ed.form = { id: x.id, text: x.text, type: x.type || 'vote', a: (x.opts && x.opts[0]) || '', b: (x.opts && x.opts[1]) || '', err: '' }; renderEditor(); $('#edForm').elements.text.focus(); }
      break;
    }
    case 'ed-del': {
      const isQ = ed.tab === 'q';
      const x = (isQ ? qs() : debates()).find((y) => y.id === sid);
      if (x && confirm(`지울까요?\n\n${x.text}`)) {
        if (isQ) custom.qs = ownQs().filter((y) => y.id !== sid); else custom.debates = ownDebates().filter((y) => y.id !== sid);
        if (ed.form && ed.form.id === sid) ed.form = blankForm();
        saveCustom();
        renderEditor();
      }
      break;
    }
    case 'ed-move': {
      const list = ed.tab === 'q' ? ownQs() : ownDebates();
      const i = list.findIndex((y) => y.id === sid);
      const j = i + Number(b.dataset.d);
      if (i >= 0 && j >= 0 && j < list.length) { [list[i], list[j]] = [list[j], list[i]]; saveCustom(); renderEditor(); }
      break;
    }
    case 'ed-default':
      if (confirm(`${ed.tab === 'q' ? '상황 질문' : '즉석 논쟁'} 목록을 처음 상태로 되돌릴까요? 고친 내용은 사라져요.`)) {
        if (ed.tab === 'q') delete custom.qs; else delete custom.debates;
        ed.form = blankForm();
        saveCustom();
        renderEditor();
      }
      break;
    // ── 그 밖 ──
    case 'reset': openConfirm(); break;
    case 'cf-no': closeConfirm(); break;
    case 'cf-yes': closeConfirm(); resetAll(); break;
    case 'sq-open': openSurveyQr(); break;
    case 'sq-close': closeSurveyQr(); break;
    case 'next-open': openNext(); break;
    case 'next-close': closeNext(); break;
    case 'next-vote': toggleNextVote(); break;
    case 'next-view': nextView = nextView === 'result' ? 'info' : 'result'; renderNext(); break;
    case 'kick': {
      const p = P(id);
      if (p && confirm(`${p.name} 님을 내보낼까요? 올린 내용도 같이 지워져요.`)) {
        send(p, { t: 'kicked' });
        setTimeout(() => { removePlayer(p); sync(); }, 150);
      }
      break;
    }
    case 'fullscreen':
      if (document.fullscreenElement) document.exitFullscreen();
      else document.documentElement.requestFullscreen().catch(() => {});
      break;
    case 'newroom':
      if (confirm('새 방을 만들까요? 지금 방의 참가자와 올린 내용이 모두 지워져요.')) newRoom();
      break;
    case 'newroom-now': newRoom(); break;
    default: break;
  }
}

document.addEventListener('click', (e) => {
  if (e.target.id === 'surveyQr') return closeSurveyQr(); // 창 바깥(어두운 곳)을 누르면 닫는다
  if (e.target.id === 'composer') return closeComposer();
  if (e.target.id === 'next2') return closeNext(); // 2차 안내 창도 같은 방식으로 닫는다
  const b = e.target.closest('[data-act]');
  if (!b || b.disabled) return;
  if (!b.closest('#editor, #composer')) b.blur(); // 버튼에 초점이 남아 스페이스바가 엉뚱한 버튼을 누르지 않게
  if (b.dataset.act === 'kick') e.stopPropagation();
  act(b);
});

document.addEventListener('submit', (e) => {
  if (e.target.id === 'cpForm') { e.preventDefault(); submitComposer(); }
  if (e.target.id === 'edForm') { e.preventDefault(); saveEd(); }
});

document.addEventListener('keydown', (e) => {
  if (document.body.classList.contains('locked')) return;
  if (!$('#surveyQr').hidden) {
    // 열려 있는 동안 스페이스바·화살표로 진행이 넘어가지 않게
    if (e.key === 'Escape') closeSurveyQr();
    else if (e.key === ' ' && !e.target.closest('button')) e.preventDefault();
    return;
  }
  if (!$('#next2').hidden) {
    // 2차 안내 창이 떠 있는 동안: Esc = 닫기. 다른 키로 진행이 넘어가지 않게 한다.
    if (e.key === 'Escape') closeNext();
    return;
  }
  if (!$('#confirm').hidden) { if (e.key === 'Escape') closeConfirm(); return; }
  if (!$('#composer').hidden) { if (e.key === 'Escape') closeComposer(); return; }
  if (!$('#editor').hidden) { if (e.key === 'Escape' && !e.target.closest('input, textarea, select')) closeEditor(); return; }
  if (e.target.closest('input, textarea, select')) return;
  // 카드(사람·답)는 키보드로도 누를 수 있다
  const card = e.target.closest('.card[data-act]');
  if (card && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); return act(card); }
  if (G.debate) return;
  if ((G.stage === 'now' || G.stage === 'today') && (e.key === 'ArrowRight' || e.key === 'PageDown')) {
    e.preventDefault();
    nextSpot();
  }
});

// ───────────────────────── 시작 ─────────────────────────
function init() {
  const params = new URLSearchParams(location.search);
  const saved = params.has('new') ? null : loadSaved();
  if (params.has('new')) history.replaceState(null, '', location.pathname);
  if (saved) {
    // 예전 버전이 저장한 기록에 없는 값(예: now.all)은 처음 값으로 채운다
    const f = freshState(saved.code);
    G = Object.assign({}, f, saved);
    for (const k of ['now', 'today', 'q', 'next']) G[k] = Object.assign(f[k], saved[k] || {});
    if (!STAGES[G.stage]) G.stage = 'lobby';
    G.players.forEach((p) => { p.connected = false; }); // 휴대폰이 다시 붙으면 켜진다
  } else {
    G = freshState(makeCode());
  }
  renderLobbyStatic();
  save();
  render();
  openPeer();
  keepAwake();
  // 자동 테스트·점검용
  window.__talk = {
    get G() { return G; }, get custom() { return custom; }, get netOk() { return netOk; },
    qs, debates, sync, resetAll, setStage, startDebate, closeDebate, nextTally, WEATHER,
  };
}

init();

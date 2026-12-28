// 한켠 2027 나 설계 · TV(호스트) 화면
// 이 화면이 방(4자리 코드)을 열고, 휴대폰이 PeerJS(안 되면 예비 통로 relay.js)로 붙는다. 진행 상태는 모두 여기(G)에 있다.
// G는 바뀔 때마다 이 브라우저에 저장된다: TV를 새로고침해도 방·참가자·답이 그대로이고 휴대폰은 저절로 다시 붙는다.
// 휴대폰에서 받는 것은 닉네임, 문항의 답, 사주 결과 카드(일주 번호·계절)뿐이다. 생년월일·태어난 시간은 오지 않는다.
import {
  CONFIG, $, $$, esc, cleanText, sizeClass, shuffle, peerId, newPeer, keepAwake,
  STAGES, PARTS, DEFAULT_ORDER, STEP_NO, validOrder, NEXT_INFO, NAME_MAX, ANSWER_MAX, Q_MAX, LIST_MAX, checkQuestion,
} from './common.js';
import { relayListen, relayOk } from './relay.js';
import { animalSvg, flowerSvg, seasonSvg, mascotSvg } from './art.js';
import { animalName, DAY_TEXT, FLOWER_NAMES, SEASON_NAMES } from './saju-text.js';

const DEF = window.PLAN_CONTENT || {};
const SAVE_KEY = 'plan27-host-v1';
const CONTENT_KEY = 'plan27-content-v1'; // 관리자가 고친 문항·공개 대상·단계 순서(리셋·새 방에도 남는다)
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
const freshPart = () => ({ answers: {}, done: [], cur: null, open: {} });

function freshState(code) {
  return {
    v: 1, code, nextId: 1,
    epoch: newEpoch(), // 휴대폰에 저장된 값과 다르면 그 휴대폰은 옛 기록을 지우고 처음부터 입장한다
    stage: 'lobby', // lobby | saju | y26 | y27
    players: [], // { id, key, name, connected, lastSeen }
    // 사주 카드: cards = { 참가자 id: { p: 일주 번호(0~59), s: 계절(0~3) } }. open = 도감을 펼친 상태, order = 섞은 순서, shown = 주인을 공개한 카드
    saju: { cards: {}, open: false, order: [], shown: [], seen: false },
    // 문항 단계: answers = { 문항 id: { 참가자 id: 답 } }, done = '다 적었어요'를 누른 사람,
    // open = { 문항 id: { order: 섞은 순서, shown: 주인을 공개한 답 } } (한 번 TV에 띄운 문항은 답을 고칠 수 없다), cur = 지금 TV에 띄운 문항 id
    y26: freshPart(),
    y27: freshPart(),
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

// ───────────────────────── 문항·공개 대상·단계 순서(관리자가 고칠 수 있다) ─────────────────────────
const SHOW_FIRST = Number.isInteger(DEF.showFirst) ? DEF.showFirst : 5;
const defQs = (part) => (DEF[part] || []).map((text, i) => ({ id: `${part}-${i}`, text, show: i < SHOW_FIRST }));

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
/** 그 단계의 문항 목록: { id, text, show(TV 공개 대상) } */
const qsOf = (part) => (validQs(custom[part]) ? custom[part] : defQs(part));
const ownQs = (part) => { if (!validQs(custom[part])) custom[part] = defQs(part); return custom[part]; };
/** 처음(기본) 순서 */
const defOrder = () => (validOrder(DEF.order) ? DEF.order : DEFAULT_ORDER);
/** 입장 다음에 진행할 순서. 관리자가 바꿔 저장한 순서는 그때의 기본 순서(orderFrom)가 지금과 같을 때만 쓴다:
 *  기본 순서가 바뀐 뒤에는 예전에 저장된 순서를 버리고 새 기본값으로 돌아간다. */
const order = () => (validOrder(custom.order) && custom.orderFrom === defOrder().join(',') ? custom.order : defOrder());
const newId = (pre) => pre + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
/** 단계 이름 앞에 붙는 번호(지금 순서 기준) */
const stepNo = (k) => STEP_NO[order().indexOf(k)] || '';
const stageLabel = (k) => (k === 'lobby' ? STAGES.lobby.name : `${stepNo(k)} ${STAGES[k].name}`);
const nextStage = () => order()[order().indexOf(G.stage) + 1] || '';

// ───────────────────────── 진행 ─────────────────────────
function setStage(st) {
  if (!STAGES[st]) return;
  G.stage = st;
  if (st === 'saju') G.saju.seen = true; // 사주 단계를 한 번이라도 열었는지(그 뒤로는 휴대폰에서 언제든 카드를 만들 수 있다)
  sync();
}

// ── 문항 단계(2026 돌아보기 · 2027 계획): 문항을 하나씩 골라 모두의 답을 닉네임 없이 보여 주고, 답을 눌러 주인을 공개한다 ──
const answersOf = (part, qid) => G[part].answers[qid] || {};
function openQ(part, qid) {
  const d = G[part];
  if (!d || !qsOf(part).some((q) => q.id === qid)) return;
  if (!d.open[qid]) d.open[qid] = { order: shuffle(Object.keys(answersOf(part, qid)).map(Number)), shown: [] };
  d.cur = qid;
  sync();
}
function closeQ(part) {
  if (!G[part] || !G[part].cur) return;
  G[part].cur = null;
  sync();
}
function showOwner(part, id) {
  const d = G[part];
  const o = d && d.open[d.cur];
  if (!o || !o.order.includes(id)) return;
  o.shown = o.shown.includes(id) ? o.shown.filter((x) => x !== id) : [...o.shown, id];
  sync();
}
function showAllOwners(part) {
  const d = G[part];
  const o = d && d.open[d.cur];
  if (!o) return;
  o.shown = [...o.order];
  sync();
}
/** 다음에 TV에 띄울 문항: 공개 대상(체크한 문항) 가운데, 지금 문항 다음 것. 목록 화면에서는 아직 안 띄운 첫 문항. */
function nextTarget(part) {
  const d = G[part];
  const list = qsOf(part);
  if (d.cur) {
    const at = list.findIndex((q) => q.id === d.cur);
    return list.slice(at + 1).find((q) => q.show) || null;
  }
  return list.find((q) => q.show && !d.open[q.id]) || null;
}
function toggleShow(part, qid) {
  const q = ownQs(part).find((x) => x.id === qid);
  if (!q) return;
  q.show = !q.show;
  saveCustom();
  render();
}

// ── 사주 단계: 휴대폰이 보낸 동물 카드를 닉네임 없이 도감처럼 펼치고, 카드를 눌러 주인을 공개한다 ──
function openDex() {
  const d = G.saju;
  const ids = Object.keys(d.cards).map(Number);
  if (!ids.length) return;
  d.order = [...d.order.filter((id) => ids.includes(id)), ...shuffle(ids.filter((id) => !d.order.includes(id)))];
  d.open = true;
  sync();
}
function closeDex() {
  G.saju.open = false;
  sync();
}
function dexOwner(id) {
  const d = G.saju;
  if (!d.open || !d.order.includes(id)) return;
  d.shown = d.shown.includes(id) ? d.shown.filter((x) => x !== id) : [...d.shown, id];
  sync();
}
function dexAll() {
  const d = G.saju;
  if (!d.open) return;
  d.shown = [...d.order];
  sync();
}

// ── 2차 안내·참여 투표("next?" 버튼) ──
// 창은 TV 화면만 덮는다(진행 단계는 그대로). 투표를 시작하면 참가자 휴대폰에 2차 참여 화면이 뜨고, 마감하면 하던 화면으로 돌아간다.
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
  const status = n.open ? (total ? `📱 휴대폰에서 투표 중 · <b>${done}/${total}명</b>이 골랐어요` : '📱 투표 중 · 아직 입장한 참가자가 없어요')
    : done ? `투표 마감 · 참여 <b>${t.yes.length}명</b> · 불참 <b>${t.no.length}명</b>`
      : '<b>투표 시작</b>을 누르면 참가자 휴대폰에 2차 참여 화면이 떠요';
  const html = `${body}
    <p class="nx-status ${n.open ? 'live' : ''}">${status}</p>
    <div class="nx-actions">
      <button class="btn ${n.open ? 'nx-stop' : 'btn-primary'}" data-act="next-vote">${n.open ? '투표 마감 ⏹' : done ? '📱 투표 다시 열기' : '📱 투표 시작'}</button>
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

// 상태 번호: 휴대폰에 보내는 상태가 바뀔 때마다 올린다. 예비 통로(공개 중계)는 메시지가 드물게 빠질 수 있어,
// ping에 이 번호를 실어 보내고 휴대폰이 자기가 받은 번호와 다르면 상태를 다시 달라고 한다.
let stateNo = 0;
const sentState = new Map(); // 참가자 id → { body: 마지막으로 보낸 상태, sv: 그 번호 }

setInterval(() => {
  // 시그널링 서버와 끊기면 다시 붙는다(이미 연결된 참가자는 영향 없음).
  if (peer && peer.disconnected && !peer.destroyed) {
    try { peer.reconnect(); } catch { /* 다음 주기에 다시 */ }
  }
  const now = Date.now();
  for (const p of G.players) {
    if (!p.connected) continue;
    if (now - (p.lastSeen || 0) > 12000) dropConn(conns.get(p.id));
    else send(p, { t: 'ping', sv: (sentState.get(p.id) || {}).sv || 0 });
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
      case 'ans': onAns(p, m); break;
      case 'card': onCard(p, m); break;
      case 'next': onNextVote(p, m); break;
      case 'state?': sendState(p); break;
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
  p.connected = false; // 자리는 그대로 둔다: 같은 휴대폰이 다시 붙으면 닉네임·답·카드가 이어진다
  sync();
}

function removePlayer(p) {
  const c = conns.get(p.id);
  conns.delete(p.id);
  if (c) { c._dead = true; try { c.close(); } catch { /* 무시 */ } }
  G.players = G.players.filter((x) => x !== p);
  sentState.delete(p.id);
  const s = G.saju;
  delete s.cards[p.id];
  s.order = s.order.filter((x) => x !== p.id);
  s.shown = s.shown.filter((x) => x !== p.id);
  for (const part of PARTS) {
    const d = G[part];
    for (const a of Object.values(d.answers)) delete a[p.id];
    d.done = d.done.filter((x) => x !== p.id);
    for (const o of Object.values(d.open)) {
      o.order = o.order.filter((x) => x !== p.id);
      o.shown = o.shown.filter((x) => x !== p.id);
    }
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
 * 전체 리셋: 참가자·답·카드·투표를 모두 비우고 입장 화면으로 돌아간다.
 * 방 코드(QR)와 관리자가 고친 문항·공개 대상·단계 순서는 그대로 둔다.
 * 연결된 휴대폰은 바로 첫 화면으로 돌아가고, 꺼져 있던 휴대폰은 다시 붙을 때 회차(epoch)가 달라서 처음부터 입장한다.
 */
function resetAll() {
  for (const c of [...conns.values(), ...pending]) sendReset(c);
  conns.clear();
  pending.clear();
  sentState.clear();
  G = Object.assign(freshState(G.code), { nextId: G.nextId });
  $('#editor').hidden = true;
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
/** 문항의 답: 휴대폰이 그 단계의 답 전체를 보낸다(m.a = { 문항 id: 답 }, 빈칸은 ''). 이미 TV에 띄운 문항은 고치지 못하고, 늦게 낸 첫 답만 받는다. */
function onAns(p, m) {
  const part = PARTS.includes(m.part) ? m.part : '';
  const d = G[part];
  if (!d || !m.a || typeof m.a !== 'object') return;
  let changed = false;
  for (const q of qsOf(part)) {
    if (!(q.id in m.a)) continue;
    const text = cleanText(m.a[q.id], ANSWER_MAX);
    const map = d.answers[q.id] || (d.answers[q.id] = {});
    const had = map[p.id];
    const o = d.open[q.id];
    if (o) {
      if (had != null || !text) continue;
      map[p.id] = text;
      o.order.splice(Math.floor(Math.random() * (o.order.length + 1)), 0, p.id);
      changed = true;
    } else if (text !== (had ?? '')) {
      if (text) map[p.id] = text; else delete map[p.id];
      changed = true;
    }
  }
  const done = !!m.done;
  if (done !== d.done.includes(p.id)) {
    d.done = done ? [...d.done, p.id] : d.done.filter((x) => x !== p.id);
    changed = true;
  }
  if (changed) { save(); render(); }
  sendState(p); // 다른 사람 화면은 바뀌지 않는다
}
/** 사주 결과 카드: 일주 번호(동물·꽃이 정해진다)와 계절만 온다. */
function onCard(p, m) {
  const pi = Number(m.p);
  const s = Number(m.s);
  if (!Number.isInteger(pi) || pi < 0 || pi > 59 || !Number.isInteger(s) || s < 0 || s > 3) return;
  const d = G.saju;
  const had = d.cards[p.id];
  if (!had || had.p !== pi || had.s !== s) {
    d.cards[p.id] = { p: pi, s };
    if (d.open && !d.order.includes(p.id)) d.order.splice(Math.floor(Math.random() * (d.order.length + 1)), 0, p.id);
    save();
    render();
  }
  sendState(p);
}

// ───────────────────────── 휴대폰에 보내는 상태 ─────────────────────────
function stateFor(p) {
  const sj = G.saju;
  const s = {
    t: 'state', stage: G.stage, label: stageLabel(G.stage), you: { id: p.id, name: p.name, c: (p.id - 1) % COLORS }, n: online().length,
    saju: { mine: sj.cards[p.id] || null, open: sj.open, shown: sj.open && sj.shown.includes(p.id) },
    qa: null,
  };
  if (PARTS.includes(G.stage)) {
    const d = G[G.stage];
    const list = qsOf(G.stage);
    const mine = {};
    for (const q of list) {
      const a = d.answers[q.id];
      if (a && a[p.id] != null) mine[q.id] = a[p.id];
    }
    s.qa = {
      part: G.stage,
      qs: list.map((q) => ({ id: q.id, text: q.text })),
      mine,
      done: d.done.includes(p.id),
      locked: list.filter((q) => d.open[q.id]).map((q) => q.id), // 이미 TV에 띄운 문항(답을 고칠 수 없다)
      tv: list.some((q) => q.id === d.cur) ? d.cur : null, // 지금 TV에 띄운 문항
      sj: !!sj.seen, // 사주 단계를 이미 지났는지(휴대폰에 '내 사주 카드' 단추를 보여 줄지)
    };
  }
  // 2차 참여 투표가 열려 있는 동안에만 보낸다(휴대폰은 이 값이 있으면 2차 참여 화면을 띄운다).
  if (G.next.open) s.next = { my: G.next.votes[p.id] || null };
  return s;
}
function sendState(p) {
  if (!p.connected) return;
  const s = stateFor(p);
  const body = JSON.stringify(s);
  let last = sentState.get(p.id);
  if (!last || last.body !== body) { last = { body, sv: ++stateNo }; sentState.set(p.id, last); }
  s.sv = last.sv;
  send(p, s);
}

function sync() {
  save();
  render();
  for (const p of G.players) sendState(p);
}

// ───────────────────────── TV 그리기 ─────────────────────────
function qrSvg(text) {
  const qr = window.qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  const n = qr.getModuleCount();
  let d = '';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) d += `M${c + 2},${r + 2}h1v1h-1z`;
  return `<svg viewBox="0 0 ${n + 4} ${n + 4}" xmlns="http://www.w3.org/2000/svg" shape-rendering="crispEdges" role="img" aria-label="참가 QR"><rect width="100%" height="100%" fill="#fff"/><path d="${d}" fill="#1c2540"/></svg>`;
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
  $('#mascot').innerHTML = mascotSvg();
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

// ── 사주 · 나라는 사람은? ──
function viewSaju() {
  const d = G.saju;
  const n = G.players.length;
  const sent = G.players.filter((p) => p.id in d.cards).length;
  const label = stageLabel('saju');
  if (!d.open) {
    const chips = G.players.map((p) => `<span class="chip ${p.id in d.cards ? 'on' : ''} ${p.connected ? '' : 'off'}">${face(p)}${esc(p.name)}${p.id in d.cards ? ' ✓' : ''}</span>`).join('');
    const backs = G.players.map((p) => `<i class="dex-back ${p.id in d.cards ? 'on' : ''}" data-k="back${p.id}${p.id in d.cards ? 'c' : ''}">${p.id in d.cards ? '?' : ''}</i>`).join('');
    return `<div class="view v-sajuwait">${head(label, '나라는 사람이 <em>동물</em>이라면?', '휴대폰에 생년월일을 넣으면 사주팔자와 내 동물·꽃·계절 카드가 나와요', 'big')}
      <div class="wait-box">
        ${n ? `<div class="dex-backs">${backs}</div><div class="chips">${chips}</div>${dots(sent, n, '카드')}` : '<div class="empty-box"><span>📱</span><b>아직 들어온 사람이 없어요</b><small>‘입장’ 단계의 QR로 들어와 주세요</small></div>'}
        <p class="privacy-note">🔒 생년월일과 태어난 시간은 휴대폰 안에서만 계산해요. TV에는 닉네임과 카드만 와요.</p>
      </div>
    </div>`;
  }
  const ids = d.order.filter((id) => d.cards[id]);
  const cards = ids.map((id, i) => {
    const c = d.cards[id];
    const p = P(id);
    const shown = d.shown.includes(id);
    const name = animalName(c.p);
    return `<li class="card dex ${shown ? 'shown' : ''}" data-act="dex-owner" data-id="${id}" data-k="dex${id}-${c.p}${shown ? 's' : ''}" role="button" tabindex="0" aria-label="${esc(name)}">
      <div class="dex-art">${animalSvg(c.p, name)}</div>
      <b class="dex-name">${esc(name)}</b>
      <p class="dex-tag">${esc(DAY_TEXT[c.p][0])}</p>
      <div class="dex-chips"><span>${flowerSvg(c.p % 10)}${esc(FLOWER_NAMES[c.p % 10])}</span><span>${seasonSvg(c.s)}${esc(SEASON_NAMES[c.s])}</span></div>
      <div class="card-owner">${shown && p ? `${face(p)}<b>${esc(p.name)}</b>` : `<span class="guess">${i + 1}번 · 누구일까요?</span>`}</div>
    </li>`;
  }).join('');
  const m = ids.length;
  return `<div class="view v-dex">${head(`${label} · 한켠 동물 도감`, '이 동물은 <em>누구</em>일까요?', '누구일지 맞혀 보고, 카드를 눌러 주인을 공개해요', 'small')}
    <ul class="cards dex-grid" data-cols="${cols(m)}" data-rows="${Math.ceil(m / cols(m))}">${cards}</ul>
  </div>`;
}

// ── 2026 돌아보기 · 2027 계획 ──
const PART_TEXT = {
  y26: { title: '지난 한 해를 <em>가볍게</em> 돌아봐요', sub: '휴대폰에 떠오르는 것부터 편하게 적어 주세요 · 빈칸이어도 괜찮아요' },
  y27: { title: '거창한 계획 말고, <em>작은 것</em> 하나씩', sub: '휴대폰에 떠오르는 것부터 편하게 적어 주세요 · 빈칸이어도 괜찮아요' },
};

function viewQA(part) {
  const d = G[part];
  const list = qsOf(part);
  const label = stageLabel(part);
  const cur = list.find((q) => q.id === d.cur);
  if (!cur) {
    const rows = list.map((q, i) => {
      const n = Object.keys(answersOf(part, q.id)).filter((id) => P(Number(id))).length;
      const opened = !!d.open[q.id];
      return `<li class="qa-row ${q.show ? '' : 'skip'} ${opened ? 'done' : ''}">
        <button class="qa-check ${q.show ? 'on' : ''}" data-act="qa-show" data-id="${esc(q.id)}" aria-pressed="${!!q.show}" title="${q.show ? 'TV 공개 대상이에요(누르면 건너뛰기)' : '건너뛰는 문항이에요(누르면 공개 대상)'}" aria-label="${i + 1}번 TV 공개 대상">${q.show ? '✓' : ''}</button>
        <button class="q-row ${q.text.length > 34 ? 'long' : ''}" data-act="qa-open" data-id="${esc(q.id)}" title="${esc(q.text)}"><i>${opened ? '✓' : i + 1}</i><span>${esc(q.text)}</span><em>${opened ? '봤어요 · ' : ''}답 ${n}</em></button>
      </li>`;
    }).join('');
    const total = list.length;
    const people = G.players.map((p) => {
      const cnt = list.filter((q) => answersOf(part, q.id)[p.id] != null).length;
      const done = d.done.includes(p.id);
      return `<li class="prog ${done ? 'done' : ''} ${p.connected ? '' : 'off'}">${face(p)}<b>${esc(p.name)}</b><span class="prog-bar"><i style="width:${total ? Math.round((cnt / total) * 100) : 0}%"></i></span><em>${done ? '✓ 다 적음' : `${cnt}/${total}`}</em></li>`;
    }).join('');
    const shows = list.filter((q) => q.show).length;
    return `<div class="view v-qalist">${head(label, PART_TEXT[part].title, PART_TEXT[part].sub, 'small')}
      <div class="qa-wrap">
        <div class="qa-main">
          <p class="qa-note"><b>✓ 체크한 ${shows}문항</b>을 TV에서 함께 봐요 · 체크를 눌러 고르고, 문항을 누르면 모두의 답이 닉네임 없이 떠요</p>
          ${total ? `<ul class="qa-list ${total > 10 ? 'many' : ''}">${rows}</ul>` : '<div class="empty-box"><span>🫥</span><b>문항이 없어요</b><small>아래 ‘문항·순서 편집’에서 추가해 주세요</small></div>'}
        </div>
        <aside class="qa-side"><h3>적는 중 <small>${d.done.filter((id) => P(id)).length} / ${G.players.length}명 다 적음</small></h3>
          ${G.players.length ? `<ul class="prog-list">${people}</ul>` : '<p class="qa-none">아직 들어온 사람이 없어요</p>'}
        </aside>
      </div>
    </div>`;
  }
  const o = d.open[cur.id] || { order: [], shown: [] };
  const ans = answersOf(part, cur.id);
  const ids = o.order.filter((id) => ans[id] != null && P(id));
  const cards = ids.map((id, i) => {
    const p = P(id);
    const shown = o.shown.includes(id);
    return `<li class="card ans ${shown ? 'shown' : ''}" data-act="qa-owner" data-id="${id}" data-k="a${part}${cur.id}-${id}${shown ? 's' : ''}" role="button" tabindex="0">
      <div class="card-body"><p class="card-text ${cardSize(ans[id])}">${esc(ans[id])}</p></div>
      <div class="card-owner">${shown ? `${face(p)}<b>${esc(p.name)}</b>` : `<span class="guess">${i + 1}번 · 누구 답일까요?</span>`}</div>
    </li>`;
  }).join('');
  const n = ids.length;
  const blank = G.players.length - n;
  const no = list.indexOf(cur) + 1;
  return `<div class="view v-qaopen">${head(`${label} · ${no}번`, esc(cur.text), n ? `답 ${n}개${blank > 0 ? ` · 빈칸 ${blank}명` : ''} · 누구 답일지 맞혀 보고, 카드를 눌러 주인을 공개해요` : '', 'small')}
    ${n ? `<ul class="cards" data-cols="${cols(n)}" data-rows="${Math.ceil(n / cols(n))}">${cards}</ul>` : '<div class="empty-box"><span>🫧</span><b>아직 이 문항에 적힌 답이 없어요</b><small>빈칸이어도 괜찮아요 · 지금 적으면 바로 여기에 떠요</small></div>'}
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
  const st = G.stage;
  const key = st === 'saju' ? `saju${G.saju.open}` : `${st}${G[st].cur || 'list'}`;
  const html = st === 'saju' ? viewSaju() : viewQA(st);
  const el = $('#dynView');
  el.classList.toggle('still', key === viewKey); // 같은 화면 안에서 바뀔 때는 화면 전체 등장 효과를 다시 주지 않는다
  viewKey = key;
  paint(el, html);
}

function renderSteps() {
  paint($('#steps'), ['lobby', ...order()].map((k) => `<button class="${G.stage === k ? 'on' : ''}" data-act="stage" data-v="${k}">${esc(k === 'lobby' ? STAGES.lobby.name : `${stepNo(k)} ${STAGES[k].short}`)}</button>`).join(''));
}

/** 아래 띠 오른쪽: 지금 화면에서 누를 수 있는 진행 단추 */
function ctxButtons() {
  const st = G.stage;
  const first = order()[0];
  if (st === 'lobby') return `<button class="btn btn-primary btn-big" data-act="stage" data-v="${first}">${stepNo(first)} ${esc(STAGES[first].short)} 시작 ▶</button>`;
  const ns = nextStage();
  const nextBtn = (main) => (ns ? `<button class="btn ${main ? 'btn-primary' : 'btn-ghost'} btn-big" data-act="stage" data-v="${ns}">다음 단계 · ${stepNo(ns)} ${esc(STAGES[ns].short)} ▶</button>` : '');
  if (st === 'saju') {
    const d = G.saju;
    const has = Object.keys(d.cards).length;
    if (!d.open) return `${nextBtn(false)}<button class="btn btn-primary btn-big" data-act="dex-open" ${has ? '' : 'disabled'}>도감 펼치기 ▶</button>`;
    const all = d.order.every((id) => d.shown.includes(id));
    return `<button class="btn btn-ghost btn-big" data-act="dex-close">↩ 카드 모으기</button><button class="btn ${all ? 'btn-ghost' : 'btn-primary'} btn-big" data-act="dex-all" ${all ? 'disabled' : ''}>주인 모두 공개</button>${nextBtn(all)}`;
  }
  const d = G[st];
  const target = nextTarget(st);
  if (!qsOf(st).some((q) => q.id === d.cur)) {
    const any = Object.keys(d.open).length > 0;
    return `${nextBtn(!target)}${target ? `<button class="btn btn-primary btn-big" data-act="qa-open" data-id="${esc(target.id)}">${any ? '다음 문항 공개' : '첫 문항 공개'} ▶</button>` : ''}`;
  }
  const o = d.open[d.cur];
  const all = !o || o.order.every((id) => o.shown.includes(id));
  return `<button class="btn btn-ghost btn-big" data-act="qa-back">↩ 문항 목록</button><button class="btn btn-ghost btn-big" data-act="qa-all" ${all ? 'disabled' : ''}>주인 모두 공개</button>`
    + (target ? `<button class="btn btn-primary btn-big" data-act="qa-open" data-id="${esc(target.id)}">다음 문항 ▶</button>` : '<button class="btn btn-primary btn-big" data-act="qa-back">문항 목록으로 ▶</button>');
}

function hint() {
  const st = G.stage;
  if (st === 'lobby') return '모두 들어오면 시작해요 · 단계는 위쪽 단추로 아무 때나 오갈 수 있어요';
  if (st === 'saju') return G.saju.open ? '카드를 누르면 주인 공개' : '카드가 모이면 도감을 펼쳐요';
  return qsOf(st).some((q) => q.id === G[st].cur) ? '카드를 누르면 주인 공개 · → 키 = 다음 문항' : '';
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

function render() {
  const lobby = G.stage === 'lobby';
  document.body.dataset.stage = G.stage;
  $('#lobbyView').hidden = !lobby;
  $('#dynView').hidden = lobby;
  if (lobby) { renderLobby(); viewKey = ''; } else renderDyn();
  renderSteps();
  $('#chipCount').textContent = `${online().length}/${CONFIG.maxPlayers}명`;
  renderNext();
  $('#newRoomBtn').hidden = !lobby;
  $('#ctrlHint').textContent = hint();
  paint($('#ctx'), ctxButtons());
}

// ───────────────────────── 문항·순서 편집 ─────────────────────────
const ed = { tab: 'y26', form: null }; // form: { id, text, err }
const blankForm = () => ({ id: '', text: '', err: '' });
const TAB_NAME = { y26: STAGES.y26.name, y27: STAGES.y27.name, order: '단계 순서' };

function openEditor() {
  ed.form = blankForm();
  renderEditor();
  $('#editor').hidden = false;
}
function closeEditor() {
  $('#editor').hidden = true;
  // 지운 문항을 TV에 띄워 둔 채였다면 목록으로 돌아간다
  for (const part of PARTS) if (G[part].cur && !qsOf(part).some((q) => q.id === G[part].cur)) G[part].cur = null;
  if (!STAGES[G.stage]) G.stage = 'lobby';
  sync(); // 고친 문항·순서가 TV와 휴대폰에 바로 보이게
}

function readEd() {
  const f = $('#edForm');
  if (!f || !ed.form) return;
  ed.form.text = f.elements.text.value;
}

function renderEditor() {
  for (const b of $$('#edTabs button')) b.classList.toggle('on', b.dataset.v === ed.tab);
  if (ed.tab === 'order') {
    const list = order();
    const rows = list.map((k, i) => `<li class="ed-row">
        <span class="ed-no">${STEP_NO[i]}</span>
        <span class="ed-text"><b>${esc(STAGES[k].name)}</b></span>
        <button class="btn btn-line btn-xs" data-act="ed-omove" data-id="${k}" data-d="-1" ${i ? '' : 'disabled'} aria-label="위로">▲</button>
        <button class="btn btn-line btn-xs" data-act="ed-omove" data-id="${k}" data-d="1" ${i < list.length - 1 ? '' : 'disabled'} aria-label="아래로">▼</button>
      </li>`).join('');
    $('#edBody').innerHTML = `
      <p class="cp-note">입장 다음에 진행할 순서예요. ▲▼로 바꾸면 TV 위쪽 단추와 ‘다음 단계’ 단추가 이 순서를 따라요.</p>
      <div class="ed-listhead"><h3>단계 순서 <small>입장 → ${list.map((k) => esc(STAGES[k].short)).join(' → ')}</small></h3><button class="btn btn-line btn-xs" data-act="ed-default">처음 순서로</button></div>
      <ul class="ed-list"><li class="ed-row fixed"><span class="ed-no">·</span><span class="ed-text"><b>입장</b><small>항상 맨 처음이에요</small></span></li>${rows}</ul>`;
    return;
  }
  const f = ed.form || blankForm();
  const list = qsOf(ed.tab);
  const rows = list.map((x, i) => `<li class="ed-row ${f.id === x.id ? 'editing' : ''} ${x.show ? '' : 'skip'}">
      <span class="ed-no">${i + 1}</span>
      <button class="qa-check sm ${x.show ? 'on' : ''}" data-act="ed-show" data-id="${esc(x.id)}" aria-pressed="${!!x.show}" title="TV 공개 대상">${x.show ? '✓' : ''}</button>
      <span class="ed-text"><b>${esc(x.text)}</b></span>
      <button class="btn btn-line btn-xs" data-act="ed-move" data-id="${esc(x.id)}" data-d="-1" ${i ? '' : 'disabled'} aria-label="위로">▲</button>
      <button class="btn btn-line btn-xs" data-act="ed-move" data-id="${esc(x.id)}" data-d="1" ${i < list.length - 1 ? '' : 'disabled'} aria-label="아래로">▼</button>
      <button class="btn btn-line btn-xs" data-act="ed-edit" data-id="${esc(x.id)}">수정</button>
      <button class="btn btn-line btn-xs danger" data-act="ed-del" data-id="${esc(x.id)}">삭제</button>
    </li>`).join('');
  $('#edBody').innerHTML = `
    <form id="edForm" class="ed-form" autocomplete="off">
      <div class="cp-line">
        <input name="text" maxlength="${Q_MAX}" placeholder="새 문항 (예: ${ed.tab === 'y26' ? '작년에 가장 고마웠던 사람' : '올해 꼭 만나고 싶은 사람'})" value="${esc(f.text)}" aria-label="문항">
      </div>
      <div class="cp-line cp-end">
        <span class="cp-err">${esc(f.err)}</span>
        ${f.id ? '<button type="button" class="btn btn-ghost" data-act="ed-cancel">취소</button>' : ''}
        <button class="btn btn-primary">${f.id ? '고친 내용 저장' : '＋ 추가'}</button>
      </div>
    </form>
    <div class="ed-listhead"><h3>${esc(TAB_NAME[ed.tab])} <small>${list.length}개 · ✓ = TV 공개 대상 ${list.filter((q) => q.show).length}개 (휴대폰에는 모든 문항이 보여요)</small></h3><button class="btn btn-line btn-xs" data-act="ed-default">처음 목록으로</button></div>
    ${list.length ? `<ul class="ed-list">${rows}</ul>` : '<p class="cp-note">비어 있어요. 위에서 추가해 주세요.</p>'}`;
}

function saveEd() {
  readEd();
  const f = ed.form;
  const r = checkQuestion(f.text);
  if (r.err) { f.err = r.err; return renderEditor(); }
  const list = ownQs(ed.tab);
  if (f.id) {
    const x = list.find((y) => y.id === f.id);
    if (x) x.text = r.text;
  } else {
    if (list.length >= LIST_MAX) { f.err = `문항은 ${LIST_MAX}개까지예요`; return renderEditor(); }
    list.push({ id: newId(ed.tab + '-'), text: r.text, show: true });
  }
  saveCustom();
  ed.form = blankForm();
  renderEditor();
  $('#edForm').elements.text.focus();
}

// ───────────────────────── 창: 리셋 확인 · 설문 QR ─────────────────────────
function openConfirm() {
  const n = G.players.length;
  $('#cfSub').innerHTML = `${n ? `지금 참가자 <b>${n}명</b>의 닉네임과 올린 내용이 사라져요. ` : ''}방 코드 <b>${esc(G.code)}</b>와 QR, 고쳐 둔 문항·순서는 그대로예요.`;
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
  const part = PARTS.includes(G.stage) ? G.stage : '';
  switch (a) {
    case 'stage': setStage(b.dataset.v); break;
    // ── 문항 단계 ──
    case 'qa-show': if (part) toggleShow(part, sid); break;
    case 'qa-open': if (part) openQ(part, sid); break;
    case 'qa-back': if (part) closeQ(part); break;
    case 'qa-owner': if (part) showOwner(part, id); break;
    case 'qa-all': if (part) showAllOwners(part); break;
    // ── 사주 도감 ──
    case 'dex-open': openDex(); break;
    case 'dex-close': closeDex(); break;
    case 'dex-owner': dexOwner(id); break;
    case 'dex-all': dexAll(); break;
    // ── 편집 창 ──
    case 'ed-open': openEditor(); break;
    case 'ed-close': closeEditor(); break;
    case 'ed-tab': ed.tab = b.dataset.v; ed.form = blankForm(); renderEditor(); break;
    case 'ed-cancel': ed.form = blankForm(); renderEditor(); break;
    case 'ed-show': {
      const x = ownQs(ed.tab).find((y) => y.id === sid);
      if (x) { readEd(); x.show = !x.show; saveCustom(); renderEditor(); }
      break;
    }
    case 'ed-edit': {
      const x = qsOf(ed.tab).find((y) => y.id === sid);
      if (x) { ed.form = { id: x.id, text: x.text, err: '' }; renderEditor(); $('#edForm').elements.text.focus(); }
      break;
    }
    case 'ed-del': {
      const x = qsOf(ed.tab).find((y) => y.id === sid);
      if (x && confirm(`지울까요?\n\n${x.text}`)) {
        custom[ed.tab] = ownQs(ed.tab).filter((y) => y.id !== sid);
        if (ed.form && ed.form.id === sid) ed.form = blankForm();
        saveCustom();
        renderEditor();
      }
      break;
    }
    case 'ed-move': {
      const list = ownQs(ed.tab);
      const i = list.findIndex((y) => y.id === sid);
      const j = i + Number(b.dataset.d);
      if (i >= 0 && j >= 0 && j < list.length) { readEd(); [list[i], list[j]] = [list[j], list[i]]; saveCustom(); renderEditor(); }
      break;
    }
    case 'ed-omove': {
      const list = [...order()];
      const i = list.indexOf(sid);
      const j = i + Number(b.dataset.d);
      if (i >= 0 && j >= 0 && j < list.length) { [list[i], list[j]] = [list[j], list[i]]; custom.order = list; custom.orderFrom = defOrder().join(','); saveCustom(); renderEditor(); render(); }
      break;
    }
    case 'ed-default':
      if (confirm(ed.tab === 'order' ? '단계 순서를 처음 상태로 되돌릴까요?' : `${TAB_NAME[ed.tab]} 문항을 처음 상태로 되돌릴까요? 고친 내용은 사라져요.`)) {
        delete custom[ed.tab];
        if (ed.tab === 'order') delete custom.orderFrom;
        ed.form = blankForm();
        saveCustom();
        renderEditor();
        render();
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
  if (e.target.id === 'next2') return closeNext(); // 2차 안내 창도 같은 방식으로 닫는다
  const b = e.target.closest('[data-act]');
  if (!b || b.disabled) return;
  if (!b.closest('#editor')) b.blur(); // 버튼에 초점이 남아 스페이스바가 엉뚱한 버튼을 누르지 않게
  if (b.dataset.act === 'kick') e.stopPropagation();
  act(b);
});

document.addEventListener('submit', (e) => {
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
  if (!$('#editor').hidden) { if (e.key === 'Escape' && !e.target.closest('input, textarea, select')) closeEditor(); return; }
  if (e.target.closest('input, textarea, select')) return;
  // 카드(답·동물)는 키보드로도 누를 수 있다
  const card = e.target.closest('.card[data-act]');
  if (card && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); return act(card); }
  // 문항을 띄운 화면에서 → = 다음 공개 대상 문항
  if (PARTS.includes(G.stage) && G[G.stage].cur && (e.key === 'ArrowRight' || e.key === 'PageDown')) {
    e.preventDefault();
    const t = nextTarget(G.stage);
    if (t) openQ(G.stage, t.id);
  }
});

// ───────────────────────── 시작 ─────────────────────────
function init() {
  const params = new URLSearchParams(location.search);
  const saved = params.has('new') ? null : loadSaved();
  if (params.has('new')) history.replaceState(null, '', location.pathname);
  if (saved) {
    // 저장된 기록에 없는 값은 처음 값으로 채운다
    const f = freshState(saved.code);
    G = Object.assign({}, f, saved);
    for (const k of ['saju', 'y26', 'y27', 'next']) G[k] = Object.assign(f[k], saved[k] || {});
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
  window.__plan = {
    get G() { return G; }, get custom() { return custom; }, get netOk() { return netOk; },
    qsOf, order, sync, resetAll, setStage, nextTally,
  };
}

init();

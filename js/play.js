// 한켠 토크 · 참가자(휴대폰) 화면
// QR로 들어와 닉네임만 적는다(이름·나이·사는 곳·직업은 묻지 않는다). 저장·전송 필드명은 예전 그대로 name 이다. TV(호스트)가 보내 주는 상태(state)에 맞춰 화면을 그린다.
// 즉석 논쟁·2차 참여 투표는 하던 화면 "위로" 뜬다: 아래 화면은 건드리지 않아서, 닫히면 적던 내용 그대로 돌아온다.
import { $, $$, esc, cleanText, peerId, newPeer, keepAwake, STAGES, WEATHER, weatherOf, NEXT_INFO, NAME_MAX, LINE_MAX, SONG_MAX, ANSWER_MAX, SAY_MAX } from './common.js';
import { relayDial, relayOk } from './relay.js';

const ME_KEY = 'talk-me-v1';
const NAME_KEY = 'talk-name-v1'; // 지난번에 쓴 닉네임(다시 들어올 때 미리 채워 준다)
const DRAFT_KEY = 'talk-draft-v1'; // 적다 만 내용(새로고침해도 남게)
const NOTE_KEY = 'talk-note-v1'; // 관리자가 리셋해서 첫 화면으로 돌아왔다는 안내(한 번만 보여 준다)
const params = new URLSearchParams(location.search);
// 방 코드: QR로 들어오면 주소에 들어 있고, 주소로 직접 들어오면 첫 화면에서 입력한다.
const room = (params.get('room') || '').replace(/\D/g, '').slice(0, 4);
const app = $('#app');

// ───────────────────────── 내 정보 ─────────────────────────
function readJson(store, key) {
  try { return JSON.parse(store.getItem(key) || 'null'); } catch { return null; }
}
function writeJson(store, key, v) {
  try { store.setItem(key, JSON.stringify(v)); } catch { /* 저장이 막힌 브라우저면 넘어간다 */ }
}
function randomKey() {
  const a = new Uint8Array(12);
  crypto.getRandomValues(a);
  return [...a].map((b) => b.toString(16).padStart(2, '0')).join('');
}
function wipeSaved() {
  try { localStorage.removeItem(ME_KEY); sessionStorage.removeItem(DRAFT_KEY); } catch { /* 무시 */ }
}
// 저장된 기록은 "같은 방에 다시 들어올 때"(새로고침·재접속)만 쓴다.
const savedMe = readJson(localStorage, ME_KEY) || {};
const resuming = !!(room && room.length === 4 && savedMe.room === room && savedMe.key);
if (!resuming) wipeSaved();
// key: 이 휴대폰을 알아보는 임의 값(닉네임 아님). epoch: TV가 알려 준 리셋 회차.
const me = Object.assign({ room: '', key: '', epoch: '' }, resuming ? savedMe : {});
if (!me.key) me.key = randomKey();
const saveMe = () => writeJson(localStorage, ME_KEY, me);
let lastName = '';
try { lastName = cleanText(localStorage.getItem(NAME_KEY) || '', NAME_MAX); } catch { /* 무시 */ }
let resetNote = false;
try {
  resetNote = sessionStorage.getItem(NOTE_KEY) === '1';
  sessionStorage.removeItem(NOTE_KEY);
} catch { /* 무시 */ }

// 적다 만 내용. 화면을 다시 그려도, 다른 화면이 위로 떴다 닫혀도 여기 값으로 되살린다.
const savedDraft = resuming ? readJson(sessionStorage, DRAFT_KEY) : null;
const drafts = Object.assign({ kind: 'weather', w: '' }, savedDraft && savedDraft.room === room ? savedDraft.d : {});
const saveDrafts = () => writeJson(sessionStorage, DRAFT_KEY, { room, d: drafts });

// ───────────────────────── 상태 ─────────────────────────
let mode = room.length === 4 ? 'live' : 'form'; // 'form' 방 코드 입력 | 'live' 방에 연결(시도) 중
let welcomed = false; // TV가 "처음 보는 휴대폰"이라고 답했다(닉네임을 적으면 들어갈 수 있다)
let wantName = ''; // 닉네임을 적고 '들어가기'를 눌렀다(연결되는 대로 보낸다)
let S = null; // TV가 보낸 최신 상태
let joinErr = '';
let stopped = '';
let hostMissing = false;
let peer = null;
let conn = null;
let gen = 0;
let retryT = null;
let openT = null;
// 예비 통로(js/relay.js): 직접 연결이 RELAY_AFTER 안에 안 열리면 공개 중계 서버를 거쳐 붙는다.
const RELAY_AFTER = 3000;
let relay = null; // 예비 통로로 붙는 중이거나 붙어 있는 연결
let relayT = null;
let relayTries = 0;
let offSince = 0; // 연결을 시도하기 시작한 때(붙으면 0)
let online = false;
let lastPing = 0;
const edit = {}; // 이미 올린 것을 고치는 중: { now, today, q, say }

// ───────────────────────── 통신 ─────────────────────────
function send(msg) {
  if (conn && conn.open) {
    try { conn.send(msg); return true; } catch { /* 아래에서 false */ }
  }
  return false;
}
function sendOrWarn(msg) {
  const ok = online && send(msg);
  if (!ok) toast('연결 중이에요. 잠시 뒤에 다시 눌러 주세요.');
  return ok;
}

function teardown() {
  const c = conn;
  const p = peer;
  conn = null;
  peer = null;
  if (c && c === relay) relay = null;
  try { if (c) c.close(); } catch { /* 무시 */ }
  try { if (p) p.destroy(); } catch { /* 무시 */ }
}

/** 예비 통로 시도까지 모두 그만둔다(첫 화면으로 돌아가거나 멈출 때, 직접 연결로 붙었을 때). */
function dropRelay() {
  clearTimeout(relayT);
  relayT = null;
  const r = relay;
  relay = null;
  if (r && r !== conn) { try { r.close(); } catch { /* 무시 */ } }
}

const hello = () => ({ t: 'hello', key: me.key, epoch: me.epoch || '' });

/** 직접 연결이 안 열리면 예비 통로로 붙는다. 열쇠 교환이 끝나면 직접 연결 시도를 접고 이 통로로 들어간다. */
function tryRelay() {
  relayT = null;
  if (relay || online || stopped || mode !== 'live' || !relayOk()) return;
  let r;
  try { r = relayDial(room, relayTries++); } catch { return; }
  relay = r;
  r.on('open', () => {
    if (relay !== r) { try { r.close(); } catch { /* 무시 */ } return; }
    // 그 사이 직접 연결이 열렸으면(hello를 이미 보냈으면) 예비 통로는 닫는다.
    if (online || stopped || mode !== 'live' || (conn && conn.open)) return dropRelay();
    const my = ++gen;
    clearTimeout(retryT);
    retryT = null;
    clearTimeout(openT);
    teardown();
    conn = r;
    try { r.send(hello()); } catch { /* 닫혔으면 아래 close에서 다시 붙는다 */ }
    openT = setTimeout(() => { if (my === gen && !online) lost(my); }, 12000);
  });
  r.on('data', (m) => { if (conn === r) onData(m); });
  r.on('close', () => {
    if (relay === r) relay = null;
    if (conn === r) { conn = null; lost(gen); } else if (mode === 'live' && !online && !stopped && !relayT) relayT = setTimeout(tryRelay, 1500);
  });
}

function connect() {
  const my = ++gen;
  clearTimeout(retryT);
  retryT = null;
  clearTimeout(openT);
  teardown();
  online = false;
  renderNet();
  if (!offSince) offSince = Date.now();
  if (!relay && !relayT) relayT = setTimeout(tryRelay, Math.max(0, RELAY_AFTER - (Date.now() - offSince)));
  let p;
  try { p = newPeer(); } catch { return lost(my); }
  peer = p;
  openT = setTimeout(() => { if (my === gen && !online) lost(my); }, 12000);
  p.on('open', () => {
    if (my !== gen) return;
    const c = p.connect(peerId(room), { reliable: true, serialization: 'json' });
    conn = c;
    c.on('open', () => { if (my === gen && conn === c) c.send(hello()); });
    c.on('data', (m) => { if (my === gen && conn === c) onData(m); });
    c.on('close', () => lost(my));
    c.on('error', () => lost(my));
  });
  p.on('error', (err) => {
    if (my !== gen) return;
    if (err.type === 'peer-unavailable') { hostMissing = true; render(); }
    lost(my);
  });
  p.on('disconnected', () => { if (my === gen && !online) lost(my); });
}

function lost(my) {
  if (my !== gen || stopped || mode !== 'live') return;
  online = false;
  renderNet();
  render();
  if (!retryT) retryT = setTimeout(() => { retryT = null; if (mode === 'live' && !stopped) connect(); }, 2000);
}

function stop(text) {
  stopped = text;
  gen++;
  clearTimeout(retryT);
  dropRelay();
  teardown();
  render();
}

/** TV와 말이 통했다(직접이든 예비 통로든). */
function linked() {
  online = true;
  offSince = 0;
  dropRelay(); // 직접 연결로 붙었으면 예비 통로 시도를 접는다(예비 통로로 붙었으면 그대로 둔다)
  hostMissing = false;
  lastPing = Date.now();
  clearTimeout(openT);
}

function onData(m) {
  if (!m || typeof m !== 'object') return;
  switch (m.t) {
    case 'welcome':
      // 아직 입장 전: 닉네임을 적으면 들어갈 수 있다. 이미 '들어가기'를 눌러 뒀으면 바로 보낸다.
      linked();
      welcomed = true;
      S = null;
      if (wantName) send({ t: 'join', name: wantName });
      render();
      renderNet();
      break;
    case 'joined':
      linked();
      me.room = room;
      me.epoch = m.epoch || '';
      me.name = m.name;
      saveMe();
      try { localStorage.setItem(NAME_KEY, m.name); } catch { /* 무시 */ }
      wantName = '';
      joinErr = '';
      resetNote = false;
      renderNet();
      break;
    case 'reject':
      joinErr = {
        full: '방이 꽉 찼어요 (최대 8명).',
        name: '닉네임을 적어 주세요.',
      }[m.reason] || '들어갈 수 없어요. 다시 시도해 주세요.';
      wantName = '';
      render();
      break;
    case 'state': {
      // 단계나 질문이 바뀌면 '고치는 중' 표시는 푼다
      const qid = (x) => (x && x.q ? x.q.id : 0);
      const did = (x) => (x && x.debate ? x.debate.id : 0);
      if (!S || S.stage !== m.stage) { edit.now = false; edit.today = false; }
      if (!S || qid(S) !== qid(m)) edit.q = false;
      if (!S || did(S) !== did(m)) edit.say = false;
      S = m;
      render();
      break;
    }
    case 'ping':
      lastPing = Date.now();
      send({ t: 'pong' });
      break;
    case 'reset':
      // 관리자가 '전체 리셋'을 눌렀다(또는 리셋 전 기록으로 다시 붙으려 했다).
      // 저장된 기록을 지우고 처음(닉네임 적기)부터 다시 들어간다. 방 코드는 주소에 남아 있다.
      wipeSaved();
      try { sessionStorage.setItem(NOTE_KEY, '1'); } catch { /* 무시 */ }
      gen++;
      clearTimeout(retryT);
      dropRelay();
      teardown();
      location.reload();
      break;
    case 'replaced':
      stop('다른 화면에서 같은 자리로 접속했어요. 이 화면은 닫아도 돼요.');
      break;
    case 'kicked':
      wipeSaved();
      stop('진행자가 내보냈어요. 다시 들어오려면 QR을 다시 찍어 주세요.');
      break;
    default:
      break;
  }
}

setInterval(() => {
  if (mode === 'live' && online && Date.now() - lastPing > 10000) lost(gen);
}, 2000);

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  keepAwake();
  // 화면을 껐다 켜면 연결이 죽어 있을 수 있다. 바로 다시 붙는다.
  if (mode === 'live' && !stopped && (!online || Date.now() - lastPing > 6000)) connect();
});

// ───────────────────────── 입장 전 화면 ─────────────────────────
function toast(text) {
  const el = $('#toast');
  el.textContent = text;
  el.hidden = false;
  clearTimeout(toast.t);
  toast.t = setTimeout(() => { el.hidden = true; }, 2600);
}

function renderNet() {
  const el = $('#net');
  el.hidden = mode !== 'live' || online || !!stopped || !S;
  el.textContent = '📡 다시 연결하는 중…';
}

const ADMIN_LINK = '<a class="admin-link" href="host.html">🔒 관리자 모드</a>';
const hero = (body, admin = true) => `<div class="hero">
    <p class="hero-brand"><b>한켠</b> 토크</p>
    <h1 class="hero-title">오늘은 <em>생각</em>으로<br>인사해요</h1>
    ${body}
  </div>${admin ? ADMIN_LINK : ''}`;
const RESET_NOTE = '<p class="reset-note">🔄 <b>새로 시작했어요.</b> 다시 입장해 주세요.</p>';

function viewForm() {
  return hero(`
    <form id="roomForm" class="stack">
      <label for="roomInput">방 코드 <small>(TV에 보이는 숫자 4자리)</small></label>
      <input id="roomInput" class="code-input" inputmode="numeric" pattern="[0-9]*" maxlength="4" placeholder="0000" autocomplete="off" enterkeyhint="go">
      ${joinErr ? `<p class="err">${esc(joinErr)}</p>` : ''}
      <button class="btn btn-primary btn-block">다음</button>
    </form>
    <p class="fine">TV의 QR을 찍으면 방 코드 없이 바로 들어와요.</p>`);
}

/** 닉네임 적기: 연결을 기다리지 않고 바로 보여 준다(연결은 뒤에서 붙는다). */
function viewName() {
  return hero(`
    ${resetNote ? RESET_NOTE : ''}
    <form id="nameForm" class="stack">
      <label for="nameInput">불리고 싶은 닉네임 <small>(${NAME_MAX}자까지)</small></label>
      <input id="nameInput" data-draft="name" maxlength="${NAME_MAX}" placeholder="닉네임" autocomplete="off" autocapitalize="off" enterkeyhint="go">
      <p class="field-help">오늘 불릴 닉네임을 적어 주세요 (실명 아니어도 돼요)</p>
      ${joinErr ? `<p class="err">${esc(joinErr)}</p>` : ''}
      <button class="btn btn-primary btn-block">들어가기</button>
    </form>
    <p class="fine">이름·나이·사는 곳·직업은 묻지 않아요. 닉네임만 적으면 돼요.</p>`);
}

function viewConnecting() {
  return hero(`
    <div class="spinner"></div>
    <p class="sub">${hostMissing ? `방 <b>${esc(room)}</b>을 찾는 중이에요…<br>TV에 보이는 방 코드가 맞는지 확인해 주세요.` : wantName ? `<b>${esc(wantName)}</b> 님, 방에 들어가는 중…` : '방에 다시 들어가는 중…'}</p>
    ${hostMissing ? '<a class="btn btn-ghost btn-block" href="play.html">방 코드 다시 입력</a>' : ''}`);
}

function viewStopped() {
  return hero(`<p class="sub">${esc(stopped)}</p><button class="btn btn-primary btn-block" data-act="reload">다시 들어가기</button>`, false);
}

// ───────────────────────── 입장 후: 지금 단계 화면 ─────────────────────────
const tag = (st) => `<span class="tag">${STAGES[st].no} ${STAGES[st].name}</span>`;
const doneBox = (title, body, act) => `<div class="done-box">
    <div class="done-check">✓</div>
    <h2>${title}</h2>
    ${body}
    ${act ? `<button class="btn btn-ghost btn-block" data-act="${act}">고치기</button>` : ''}
  </div>`;

function panelLobby() {
  return `<div class="stage center">
    <div class="big-emoji">👋</div>
    <h1>${esc(S.you.name)} 님, 어서 와요</h1>
    <p class="sub">TV 화면을 봐 주세요. 곧 시작해요.</p>
    <p class="fine">지금 ${S.n}명이 들어와 있어요</p>
  </div>`;
}

function panelNow() {
  if (S.mine && !edit.now) {
    return `<div class="stage">${tag('now')}${doneBox('준비 완료!', S.mine.text ? `<p class="mine">“${esc(S.mine.text)}”</p>` : '<p class="mine none">설명 없이 직접 보여 줄게요</p>', 'now-edit')}
      <p class="fine">🙈 아직 TV에는 안 보여요. 내 차례에 진행자가 공개하면, 사진이나 물건을 보여 주며 이야기해요.</p></div>`;
  }
  return `<div class="stage">${tag('now')}
    <h1>“이게 요즘의 나예요”</h1>
    <p class="sub"><b>사진첩 최근 사진 한 장</b> 또는 <b>가방 속 물건 하나</b>를 골라 두세요. 내 차례에 보여 주며 이야기해요.</p>
    <form id="nowForm" class="stack">
      <label for="nowInput">한 줄 설명 <small>(선택 · 내 차례가 되면 TV에 공개돼요)</small></label>
      <input id="nowInput" data-draft="now" maxlength="${LINE_MAX}" placeholder="예) 주말마다 가는 동네 카페" autocomplete="off" enterkeyhint="send">
      <button class="btn btn-primary btn-block">제출하기</button>
      <button type="button" class="btn btn-ghost btn-block" data-act="now-skip">설명 없이 준비 완료</button>
      <p class="fine">제출해도 TV에는 바로 안 보여요. 한 사람씩 공개해요.</p>
    </form>
  </div>`;
}

function mineToday(c) {
  const w = c.kind === 'weather' ? weatherOf(c.v) : null;
  return `<p class="mine pick">${w ? `<span>${w.e}</span> ${w.l}` : `<span>🎵</span> ${esc(c.v)}`}</p>${c.why ? `<p class="mine">“${esc(c.why)}”</p>` : ''}`;
}

function panelToday() {
  if (S.mine && !edit.today) {
    return `<div class="stage">${tag('today')}${doneBox('제출했어요', mineToday(S.mine), 'today-edit')}
      <p class="fine">🙈 아직 TV에는 안 보여요. 내 차례에 진행자가 공개하면, 왜 그렇게 골랐는지 들려주세요.</p></div>`;
  }
  const song = drafts.kind === 'song';
  return `<div class="stage">${tag('today')}
    <h1>오늘의 나는?</h1>
    <p class="sub">날씨 <b>또는</b> 노래 제목 하나로 오늘의 나를 표현해 주세요.</p>
    <div class="seg kind">
      <button type="button" class="${song ? '' : 'on'}" data-act="kind" data-v="weather">🌤 날씨로</button>
      <button type="button" class="${song ? 'on' : ''}" data-act="kind" data-v="song">🎵 노래로</button>
    </div>
    <form id="todayForm" class="stack">
      ${song
    ? `<label for="songInput">노래 제목</label>
      <input id="songInput" data-draft="song" maxlength="${SONG_MAX}" placeholder="예) 밤편지" autocomplete="off" enterkeyhint="next">`
    : `<div class="weather" role="radiogroup" aria-label="오늘의 날씨">${WEATHER.map((w) => `<button type="button" class="w ${drafts.w === w.id ? 'on' : ''}" data-act="w" data-v="${w.id}" role="radio" aria-checked="${drafts.w === w.id}"><span>${w.e}</span><small>${w.l}</small></button>`).join('')}</div>`}
      <label for="whyInput">이유 한 줄</label>
      <input id="whyInput" data-draft="why" maxlength="${LINE_MAX}" placeholder="${song ? '예) 요즘 자꾸 생각나는 사람이 있어서' : '예) 일은 많은데 기분은 괜찮아서'}" autocomplete="off" enterkeyhint="send">
      <button class="btn btn-primary btn-block">제출하기</button>
      <p class="fine">제출해도 TV에는 바로 안 보여요. 한 사람씩 공개해요.</p>
    </form>
  </div>`;
}

function panelQ() {
  const q = S.q;
  if (!q) {
    return `<div class="stage center">${tag('q')}
      <div class="big-emoji">🤔</div>
      <h1>곧 질문이 나와요</h1>
      <p class="sub">진행자가 TV에서 상황 질문을 고르고 있어요.</p>
    </div>`;
  }
  const head = `${tag('q')}<h1 class="q-text">${esc(q.text)}</h1>`;
  if (q.open) {
    return `<div class="stage">${head}
      <div class="done-box"><div class="done-check eye">👀</div><h2>TV에 답이 공개됐어요</h2>
      <p class="sub">닉네임 없이 섞여 있어요. 누구 답인지 맞혀 보세요!</p>
      ${q.mine ? `<p class="mine">내 답 · “${esc(q.mine)}”</p>` : '<p class="mine none">이번 질문은 답을 내지 않았어요</p>'}</div>
    </div>`;
  }
  if (q.mine && !edit.q) {
    return `<div class="stage">${head}${doneBox('답을 보냈어요', `<p class="mine">“${esc(q.mine)}”</p>`, 'q-edit')}
      <p class="fine">TV에는 닉네임 없이 보여요. 공개 전까지 고칠 수 있어요.</p></div>`;
  }
  return `<div class="stage">${head}
    <form id="qForm" class="stack">
      <label for="qInput">내 답 <small>(닉네임 없이 TV에 보여요)</small></label>
      <textarea id="qInput" data-draft="q${q.id}" maxlength="${ANSWER_MAX}" rows="3" placeholder="솔직하게 한두 줄" enterkeyhint="send"></textarea>
      <button class="btn btn-primary btn-block">보내기</button>
    </form>
  </div>`;
}

// ───────────────────────── 위로 뜨는 화면: 즉석 논쟁 · 2차 참여 투표 ─────────────────────────
function overDebate() {
  const d = S.debate;
  const head = `<span class="ov-tag">⚡ 즉석 논쟁</span><h1 class="ov-q">${esc(d.text)}</h1>`;
  if (d.type === 'vote') {
    if (d.revealed) {
      const c = d.counts || [0, 0];
      const sum = c[0] + c[1];
      const bar = (i) => {
        const pct = sum ? Math.round((c[i] / sum) * 100) : 0;
        return `<div class="res s${i} ${d.mine === i ? 'mine' : ''}"><div class="res-top"><b>${esc(d.opts[i])}</b><span>${c[i]}표 · ${pct}%</span></div><div class="bar"><i style="width:${pct}%"></i></div>${d.mine === i ? '<em>내가 고른 쪽</em>' : ''}</div>`;
      };
      return `<div class="ov debate">${head}<p class="ov-sub">결과가 나왔어요. TV를 보며 이야기해요.</p>${bar(0)}${bar(1)}</div>`;
    }
    const b = (i) => `<button class="vote-opt s${i} ${d.mine === i ? 'picked' : d.mine != null ? 'dim' : ''}" data-act="vote" data-i="${i}"><small>${'AB'[i]}</small>${esc(d.opts[i])}${d.mine === i ? '<em>내가 고른 쪽</em>' : ''}</button>`;
    return `<div class="ov debate">${head}
      ${b(0)}<span class="ov-vs">vs</span>${b(1)}
      <p class="ov-sub">${d.mine != null ? '골랐어요! 결과 공개 전까지 바꿀 수 있어요.' : '하나를 눌러 주세요. 누가 골랐는지는 안 보여요.'}</p>
    </div>`;
  }
  if (d.mine && !edit.say) {
    return `<div class="ov debate">${head}
      <div class="done-box dark"><div class="done-check">✓</div><h2>${d.revealed ? 'TV에 의견이 공개됐어요' : '의견을 보냈어요'}</h2><p class="mine">“${esc(d.mine)}”</p>
      ${d.revealed ? '' : '<button class="btn btn-ghost btn-block" data-act="say-edit">고치기</button>'}</div>
      <p class="ov-sub">TV에는 닉네임 없이 모아서 보여요.</p>
    </div>`;
  }
  return `<div class="ov debate">${head}
    <form id="sayForm" class="stack">
      <label for="sayInput">한 줄 의견 <small>(닉네임 없이 TV에 보여요)</small></label>
      <textarea id="sayInput" data-draft="say${d.id}" maxlength="${SAY_MAX}" rows="2" placeholder="내 생각은…" enterkeyhint="send"></textarea>
      <button class="btn btn-primary btn-block">보내기</button>
    </form>
  </div>`;
}

/** 2차 참여 투표: 진행자가 TV에서 투표를 열어 둔 동안 뜬다. 고른 뒤에도 다시 고를 수 있다. */
function overNext() {
  const my = S.next.my;
  const b = (k) => `<button class="next-choice ${k} ${my === k ? 'picked' : my ? 'dim' : ''}" data-act="next-vote" data-v="${k}">${esc(NEXT_INFO[k])}${my === k ? '<em>내가 고른 답</em>' : ''}</button>`;
  return `<div class="ov next2">
    <div class="big-emoji">🍻</div>
    <h1 class="ov-q">${esc(NEXT_INFO.ask)}</h1>
    <p class="ov-sub">${esc(NEXT_INFO.sub)}<br><b class="next-short">💬 ${esc(NEXT_INFO.short)}</b></p>
    <ul class="next-info">${NEXT_INFO.items.map(([k, v]) => `<li><b>${esc(k)}</b>${esc(v)}</li>`).join('')}</ul>
    ${b('yes')}${b('no')}
    <p class="ov-sub guide">${my ? `<b>“${esc(NEXT_INFO[my])}”</b>로 골랐어요. 마음이 바뀌면 다른 쪽을 눌러 주세요.` : '둘 중 하나를 눌러 주세요. 고른 뒤에도 바꿀 수 있어요.'}</p>
  </div>`;
}

// ───────────────────────── 그리기 ─────────────────────────
/** 내용이 바뀐 때만 다시 그리고, 적다 만 내용을 입력 칸에 되살린다. */
function paint(el, html) {
  if (el._html === html) return false;
  // 지금 글자를 넣고 있는 칸이 다시 그려져도 이어서 칠 수 있게 한다
  const a = document.activeElement;
  const focusKey = a && el.contains(a) && a.dataset ? a.dataset.draft : '';
  el._html = html;
  el.innerHTML = html;
  for (const x of $$('[data-draft]', el)) {
    const v = drafts[x.dataset.draft];
    if (v != null) x.value = v;
    else if (x.dataset.draft === 'name' && lastName) { x.value = lastName; drafts.name = lastName; }
  }
  if (focusKey) {
    const x = $(`[data-draft="${focusKey}"]`, el);
    if (x) { try { x.focus(); x.setSelectionRange(x.value.length, x.value.length); } catch { /* 무시 */ } }
  }
  return true;
}

/** 지금 TV에 공개된 사람의 답(휴대폰 위쪽 안내 띠에 함께 보여 준다) */
function spotCard() {
  const c = S.spotCard;
  if (!c) return '';
  if (S.stage === 'now') return c.text ? `<span class="spot-card">“${esc(c.text)}”</span>` : '';
  const w = c.kind === 'weather' ? weatherOf(c.v) : null;
  return `<span class="spot-card">${w ? `${w.e} ${w.l}` : `🎵 ${esc(c.v)}`}${c.why ? ` · “${esc(c.why)}”` : ''}</span>`;
}

function renderRoom() {
  const st = STAGES[S.stage] || STAGES.lobby;
  $('#topStage').textContent = st.no ? `${st.no} ${st.name}` : '';
  $('#topMe').innerHTML = `<i class="face c${S.you.c}">${esc([...S.you.name][0] || '?')}</i>${esc(S.you.name)}`;
  // 지금 공개 중인 사람 안내(요즘의 나 · 오늘의 나). 다른 사람 답은 TV에 공개된 그 사람 것만 보인다.
  const spot = $('#spot');
  spot.hidden = !S.spot;
  spot.className = S.spotMe ? 'me' : '';
  spot.innerHTML = S.spotMe
    ? `🎤 <b>지금 내 차례예요!</b> ${S.stage === 'today' ? '왜 그렇게 골랐는지 들려주세요' : '보여 주며 이야기해 주세요'}`
    : `🎤 지금은 <b>${esc(S.spot)}</b> 님 이야기를 듣는 중${spotCard()}`;
  const html = S.stage === 'now' ? panelNow() : S.stage === 'today' ? panelToday() : S.stage === 'q' ? panelQ() : panelLobby();
  const panel = $('#panel');
  panel.dataset.view = S.stage + (S.stage === 'q' && S.q ? (S.q.open ? '-open' : S.q.mine && !edit.q ? '-sent' : '-form') : (S.stage === 'now' || S.stage === 'today') ? (S.mine && !edit[S.stage] ? '-sent' : '-form') : '');
  paint(panel, html);
  // 위로 뜨는 화면. 즉석 논쟁과 2차 투표는 TV에서 동시에 열리지 않는다(혹시 겹치면 논쟁이 먼저).
  const over = $('#over');
  const kind = S.debate ? 'debate' : S.next ? 'next' : '';
  if (kind && over.hidden) { const a = document.activeElement; if (a && panel.contains(a)) a.blur(); } // 아래 화면의 키보드를 내린다(적던 내용은 그대로)
  over.hidden = !kind;
  over.dataset.view = kind + (S.debate ? `-${S.debate.type}${S.debate.revealed ? '-revealed' : ''}` : '');
  document.body.classList.toggle('has-over', !!kind);
  if (kind) paint(over, kind === 'debate' ? overDebate() : overNext());
  else { over._html = ''; over.innerHTML = ''; }
}

let viewKey = '';
function render() {
  const inRoom = mode === 'live' && !!S && !stopped;
  $('#room').hidden = !inRoom;
  app.hidden = inRoom;
  document.body.dataset.view = inRoom ? 'room' : 'join';
  if (inRoom) { viewKey = 'room'; app._html = ''; return renderRoom(); }
  $('#over').hidden = true;
  document.body.classList.remove('has-over');
  let key;
  let html;
  if (stopped) [key, html] = ['stopped', viewStopped()];
  else if (mode === 'form') [key, html] = ['form', viewForm()];
  else if (wantName || (resuming && !welcomed)) [key, html] = ['connecting', viewConnecting()];
  else [key, html] = ['name', viewName()];
  const fresh = key !== viewKey;
  viewKey = key;
  if (paint(app, html)) {
    app.classList.toggle('fresh', fresh);
    if (fresh && key === 'form') $('#roomInput').focus();
  }
}

// ───────────────────────── 누르기·입력 ─────────────────────────
document.addEventListener('input', (e) => {
  const k = e.target.dataset && e.target.dataset.draft;
  if (!k) return;
  drafts[k] = e.target.value;
  saveDrafts();
});

document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-act]');
  if (!b || b.disabled) return;
  keepAwake();
  const act = b.dataset.act;
  switch (act) {
    case 'reload': location.reload(); break;
    case 'now-skip': if (sendOrWarn({ t: 'now', text: '' })) { drafts.now = ''; saveDrafts(); edit.now = false; } break;
    case 'now-edit': edit.now = true; drafts.now = S.mine ? S.mine.text : ''; render(); $('#nowInput').focus(); break;
    case 'today-edit':
      edit.today = true;
      if (S.mine) Object.assign(drafts, { kind: S.mine.kind, why: S.mine.why }, S.mine.kind === 'song' ? { song: S.mine.v } : { w: S.mine.v });
      render();
      break;
    case 'kind': drafts.kind = b.dataset.v === 'song' ? 'song' : 'weather'; saveDrafts(); render(); break;
    case 'w': drafts.w = b.dataset.v; saveDrafts(); render(); break;
    case 'q-edit': edit.q = true; if (S.q) drafts['q' + S.q.id] = S.q.mine || ''; render(); $('#qInput').focus(); break;
    case 'say-edit': edit.say = true; if (S.debate) drafts['say' + S.debate.id] = S.debate.mine || ''; render(); $('#sayInput').focus(); break;
    case 'vote': if (S.debate) sendOrWarn({ t: 'vote', id: S.debate.id, i: Number(b.dataset.i) }); break;
    case 'next-vote': sendOrWarn({ t: 'next', v: b.dataset.v }); break;
    default: break;
  }
});

document.addEventListener('submit', (e) => {
  e.preventDefault();
  keepAwake();
  const id = e.target.id;
  if (id === 'roomForm') {
    const code = $('#roomInput').value.replace(/\D/g, '');
    if (code.length !== 4) { joinErr = '방 코드는 숫자 4자리예요.'; return render(); }
    // 주소에 방 코드를 넣어 다시 연다(새로고침해도 같은 방으로 들어오게)
    location.href = 'play.html?room=' + code;
    return;
  }
  if (id === 'nameForm') {
    const name = cleanText($('#nameInput').value, NAME_MAX);
    if (!name) { joinErr = '닉네임을 적어 주세요.'; return render(); }
    joinErr = '';
    wantName = name;
    drafts.name = name;
    if (online && welcomed) send({ t: 'join', name }); // 아직 연결 전이면 연결되는 대로(welcome) 보낸다
    return render();
  }
  if (!S) return;
  if (id === 'nowForm') {
    if (sendOrWarn({ t: 'now', text: cleanText($('#nowInput').value, LINE_MAX) })) edit.now = false;
  } else if (id === 'todayForm') {
    const song = drafts.kind === 'song';
    const v = song ? cleanText($('#songInput').value, SONG_MAX) : drafts.w;
    if (!v) return toast(song ? '노래 제목을 적어 주세요.' : '날씨를 하나 골라 주세요.');
    if (sendOrWarn({ t: 'today', kind: song ? 'song' : 'weather', v, why: cleanText($('#whyInput').value, LINE_MAX) })) edit.today = false;
  } else if (id === 'qForm' && S.q) {
    const text = cleanText($('#qInput').value, ANSWER_MAX);
    if (!text) return toast('답을 적어 주세요.');
    if (sendOrWarn({ t: 'ans', id: S.q.id, text })) edit.q = false;
  } else if (id === 'sayForm' && S.debate) {
    const text = cleanText($('#sayInput').value, SAY_MAX);
    if (!text) return toast('의견을 적어 주세요.');
    if (sendOrWarn({ t: 'say', id: S.debate.id, text })) edit.say = false;
  }
});

// 여러 줄 입력 칸에서 Enter = 보내기(줄바꿈은 쓰지 않는다)
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' || e.isComposing || e.target.tagName !== 'TEXTAREA') return;
  e.preventDefault();
  if (e.target.form) e.target.form.requestSubmit();
});

// ───────────────────────── 시작 ─────────────────────────
render();
if (mode === 'live') connect();
keepAwake();
// 자동 테스트·점검용
window.__play = { get S() { return S; }, get online() { return online; }, get via() { return !online ? 'offline' : conn && conn.relay ? 'relay' : 'direct'; }, get drafts() { return drafts; } };

// 한켠 2027 나 설계 · 참가자(휴대폰) 화면
// QR로 들어와 닉네임만 적는다(이름·나이·사는 곳은 묻지 않는다). TV(호스트)가 보내 주는 상태(state)에 맞춰 화면을 그린다.
// 사주는 이 휴대폰 안에서만 계산한다(js/saju.js). TV로 보내는 것은 닉네임, 문항의 답, 결과 카드(일주 번호·계절)뿐이고
// 생년월일·태어난 시간은 어디로도 보내지 않는다.
import { $, $$, esc, cleanText, peerId, newPeer, keepAwake, PARTS, NEXT_INFO, NAME_MAX, ANSWER_MAX } from './common.js';
import { relayDial, relayOk } from './relay.js';
import { browserSaju, pillarName, pillarIndex, STEMS, BRANCHES, ELEMENTS, STEM_ELEMENT, BRANCH_ELEMENT, YEAR_MIN, YEAR_MAX } from './saju.js';
import { animalSvg, flowerSvg, seasonSvg, mascotSvg } from './art.js';
import { animalName, COLOR_NAMES, ANIMAL_NAMES, DAY_TEXT, FLOWER_NAMES, FLOWER_TEXT, SEASON_NAMES, SEASON_TEXT, WISH_2027 } from './saju-text.js';

const ME_KEY = 'plan27-me-v1';
const NAME_KEY = 'plan27-name-v1'; // 지난번에 쓴 닉네임(다시 들어올 때 미리 채워 준다)
const DRAFT_KEY = 'plan27-draft-v1'; // 적다 만 내용(새로고침해도 남게). 이 탭 안에만 있고 탭을 닫으면 사라진다
const NOTE_KEY = 'plan27-note-v1'; // 관리자가 리셋해서 첫 화면으로 돌아왔다는 안내(한 번만 보여 준다)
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
// 열쇠: name · '<단계>:<문항 id>' · 'done:<단계>' · 'sj.*'(사주 입력: 이 휴대폰 밖으로 나가지 않는다)
const savedDraft = resuming ? readJson(sessionStorage, DRAFT_KEY) : null;
const drafts = Object.assign({}, savedDraft && savedDraft.room === room ? savedDraft.d : {});
const saveDrafts = () => writeJson(sessionStorage, DRAFT_KEY, { room, d: drafts });

// ───────────────────────── 상태 ─────────────────────────
let mode = room.length === 4 ? 'live' : 'form'; // 'form' 방 코드 입력 | 'live' 방에 연결(시도) 중
let welcomed = false; // TV가 "처음 보는 휴대폰"이라고 답했다(닉네임을 적으면 들어갈 수 있다)
let wantName = ''; // 닉네임을 적고 '들어가기'를 눌렀다(연결되는 대로 보낸다)
let S = null; // TV가 보낸 최신 상태
let stateV = -1; // 마지막으로 받은 상태 번호(TV의 ping에 실린 번호와 다르면 다시 받아 온다)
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
let showSaju = false; // 문항 단계에서 '내 사주 카드'를 열어 보는 중
let sjErr = '';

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
    case 'state':
      if (!S || S.stage !== m.stage) { showSaju = false; sjErr = ''; if (S) window.scrollTo(0, 0); }
      S = m;
      stateV = m.sv ?? -1;
      render();
      reconcile();
      break;
    case 'ping':
      lastPing = Date.now();
      send({ t: 'pong' });
      // 예비 통로에서는 상태 메시지가 드물게 빠질 수 있다. TV가 마지막으로 보낸 번호와 다르면 다시 받아 온다.
      if (S && m.sv != null && m.sv !== stateV) send({ t: 'state?' });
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

// ───────────────────────── 문항의 답 보내기 ─────────────────────────
// 적는 대로 저절로 보낸다(잠깐 멈추면 그 단계의 답 전체를 한 번에). TV에는 관리자가 그 문항을 띄울 때에만 보인다.
let ansT = null;
let ansTries = 0;
let ansLast = '';
const draftKey = (part, qid) => `${part}:${qid}`;
const qaInput = (i) => $(`#qa-${i}`);

/** 지금 이 휴대폰에 적혀 있는 답. 이미 TV에 띄워 잠긴 답은 뺀다. forSend: 뒤늦게 적는 중인 칸은 칸을 떠날 때까지 보내지 않는다 */
function localAnswers(forSend) {
  const qa = S.qa;
  const a = {};
  qa.qs.forEach((q, i) => {
    const locked = qa.locked.includes(q.id);
    if (locked && qa.mine[q.id] != null) return;
    if (forSend && locked && document.activeElement === qaInput(i)) return;
    a[q.id] = cleanText(drafts[draftKey(qa.part, q.id)] ?? '', ANSWER_MAX);
  });
  return a;
}
function sendAnswers() {
  clearTimeout(ansT);
  ansT = null;
  if (!S || !S.qa || !online) return;
  const msg = { t: 'ans', part: S.qa.part, a: localAnswers(true), done: !!drafts[`done:${S.qa.part}`] };
  const body = JSON.stringify(msg);
  ansTries = body === ansLast ? ansTries + 1 : 0;
  ansLast = body;
  send(msg);
}
function scheduleAnswers(ms) {
  clearTimeout(ansT);
  ansT = setTimeout(sendAnswers, ms);
}

/** TV가 알고 있는 내 답·카드가 이 휴대폰과 다르면 다시 보낸다(연결이 끊겼다 붙었을 때, 메시지가 빠졌을 때). */
function reconcile() {
  if (!S || !online) return;
  if (S.qa && !ansT) {
    const a = localAnswers(true);
    const differs = Object.keys(a).some((id) => a[id] !== (S.qa.mine[id] ?? '')) || !!drafts[`done:${S.qa.part}`] !== !!S.qa.done;
    if (differs && ansTries < 3) scheduleAnswers(500);
    else if (!differs) ansTries = 0;
  }
  const r = myResult();
  if (r && r.ok && S.saju) {
    const pi = pillarIndex(r.day);
    const mine = S.saju.mine;
    if (!mine || mine.p !== pi || mine.s !== r.season) sendCard(r);
  }
}

// ───────────────────────── 사주(이 휴대폰 안에서만 계산) ─────────────────────────
let sajuLib = null;
const lib = () => (sajuLib = sajuLib || browserSaju());
let resKey = '';
let resVal = null;
let cardTries = 0;

/** 입력 칸의 값을 계산에 넘길 모양으로 */
function sajuInput() {
  const know = drafts['sj.know'];
  return {
    cal: drafts['sj.cal'] === 'lunar' ? 'lunar' : 'solar',
    y: Number(drafts['sj.y']), m: Number(drafts['sj.m']), d: Number(drafts['sj.d']),
    leap: drafts['sj.cal'] === 'lunar' && !!drafts['sj.leap'],
    time: know === 'yes' && drafts['sj.h'] !== '' && drafts['sj.h'] != null ? { h: Number(drafts['sj.h']), mi: Number(drafts['sj.mi'] || 0) } : null,
  };
}
/** 결과 보기를 누른 뒤의 내 사주(아직이면 null) */
function myResult() {
  if (!drafts['sj.done'] || !lib()) return null;
  const input = sajuInput();
  const key = JSON.stringify(input);
  if (key !== resKey) {
    resKey = key;
    try { resVal = lib().calc(input); } catch { resVal = { ok: false, err: 'calc' }; }
  }
  return resVal;
}
function sendCard(r) {
  if (cardTries > 5) return;
  cardTries++;
  if (online) send({ t: 'card', p: pillarIndex(r.day), s: r.season });
}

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
    <div class="hero-art">${mascotSvg()}</div>
    <p class="hero-brand"><b>한켠</b> 신년 소셜링</p>
    <h1 class="hero-title"><em>2027</em> 나 설계</h1>
    <p class="hero-sub">거창한 계획 말고, 작은 것 하나씩</p>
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
    <p class="fine">이름·나이·사는 곳은 묻지 않아요. 닉네임만 적으면 돼요.</p>`);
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
const tag = () => `<span class="tag">${esc(S.label)}</span>`;

function panelLobby() {
  return `<div class="stage center">
    <div class="lobby-art">${mascotSvg()}</div>
    <h1>${esc(S.you.name)} 님, 어서 와요</h1>
    <p class="sub">TV 화면을 봐 주세요. 곧 시작해요.</p>
    <p class="fine">지금 ${S.n}명이 들어와 있어요</p>
  </div>`;
}

// ── 문항 적기(2026 돌아보기 · 2027 계획) ──
const QA_TEXT = {
  y26: ['2026 돌아보기', '지난 한 해를 가볍게 돌아봐요.'],
  y27: ['2027 계획', '거창한 계획 말고, 작은 것 하나씩.'],
};
/** 문항 화면. 글자를 넣는 도중에 화면이 통째로 다시 그려지지 않게, 여기서는 문항 목록에만 달린 뼈대를 만들고 나머지(잠금·진행 표시)는 applyQA가 맞춘다 */
function panelQA() {
  const qa = S.qa;
  const [title, lead] = QA_TEXT[qa.part];
  const items = qa.qs.map((q, i) => `<li class="qa-item">
      <label for="qa-${i}"><i>${i + 1}</i><span>${esc(q.text)}</span></label>
      <textarea id="qa-${i}" data-draft="${esc(draftKey(qa.part, q.id))}" data-qa="1" maxlength="${ANSWER_MAX}" rows="2" placeholder="빈칸이어도 괜찮아요" enterkeyhint="done"></textarea>
      <p class="qa-lock" hidden>📺 TV에서 함께 봤어요 · 이 답은 이제 고칠 수 없어요</p>
      <p class="qa-late" hidden>📺 TV에서 이미 함께 본 문항이에요. 지금 적어도 돼요 · 다 적고 키보드의 ‘완료’를 누르면 TV에 올라가고, 그 뒤에는 고칠 수 없어요</p>
    </li>`).join('');
  return `<div class="stage qa">${tag()}
    <h1>${title}</h1>
    <p class="sub">${lead} 떠오르는 것부터 편하게 적어 주세요. <b>빈칸이어도 괜찮아요.</b></p>
    <div id="qaTv" class="qa-tv" hidden></div>
    <div id="qaDone" class="done-box" hidden><div class="done-check">✓</div><h2>다 적었어요!</h2><p class="sub">TV를 봐 주세요. 아래에서 더 고쳐도 돼요.</p></div>
    <p id="qaProg" class="qa-prog"></p>
    <ol class="qa-list">${items}</ol>
    <button id="qaDoneBtn" class="btn btn-primary btn-block" data-act="qa-done">다 적었어요 ✓</button>
    <p class="fine">적는 대로 저절로 저장돼요. TV에는 몇 문항만 골라 <b>닉네임 없이</b> 함께 봐요.</p>
    ${drafts['sj.done'] || qa.sj ? `<button class="btn btn-ghost btn-block" data-act="sj-show">🔮 내 사주 · 동물 카드 ${drafts['sj.done'] ? '다시 보기' : '만들기'}</button>` : ''}
  </div>`;
}
/** 문항 화면에서 TV 상태에 따라 바뀌는 것들을 맞춘다(입력 칸은 건드리지 않는다). */
function applyQA() {
  const qa = S && S.qa;
  if (!qa || !$('.stage.qa')) return;
  let filled = 0;
  let touched = false;
  qa.qs.forEach((q, i) => {
    const ta = qaInput(i);
    if (!ta) return;
    const key = draftKey(qa.part, q.id);
    const mine = qa.mine[q.id];
    const locked = qa.locked.includes(q.id) && mine != null; // TV에 띄운 문항에 내 답이 올라가 있다
    // 잠긴 답은 TV에 보인 그대로, 다른 브라우저로 다시 들어온 경우에는 TV가 기억하는 답으로 채운다
    if (locked ? cleanText(drafts[key] ?? '', ANSWER_MAX) !== mine : drafts[key] == null && mine != null) {
      drafts[key] = mine;
      ta.value = mine;
      touched = true;
    }
    ta.readOnly = locked;
    const li = ta.closest('.qa-item');
    li.classList.toggle('locked', locked);
    li.classList.toggle('on-tv', qa.tv === q.id);
    $('.qa-lock', li).hidden = !locked;
    $('.qa-late', li).hidden = !(qa.locked.includes(q.id) && mine == null);
    if (cleanText(ta.value, ANSWER_MAX)) filled++;
  });
  const doneKey = `done:${qa.part}`;
  if (drafts[doneKey] == null && qa.done) { drafts[doneKey] = true; touched = true; }
  if (touched) saveDrafts();
  $('#qaProg').textContent = `${qa.qs.length}문항 중 ${filled}개 적었어요 · 저절로 저장돼요`;
  const tv = $('#qaTv');
  const at = qa.qs.findIndex((q) => q.id === qa.tv);
  tv.hidden = at < 0;
  if (at >= 0) tv.innerHTML = `📺 지금 TV에서 함께 보는 문항<b>${at + 1}. ${esc(qa.qs[at].text)}</b><small>누구 답일지 맞혀 보세요</small>`;
  const done = !!drafts[doneKey];
  $('#qaDone').hidden = !done;
  const btn = $('#qaDoneBtn');
  btn.textContent = done ? '아직 더 쓸래요' : '다 적었어요 ✓';
  btn.classList.toggle('btn-primary', !done);
  btn.classList.toggle('btn-ghost', done);
}

// ── 사주 · 나라는 사람은? ──
const opts = (list, placeholder) => `<option value="">${placeholder}</option>${list.map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}`;
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
const hourLabel = (h) => `${h < 12 ? '오전' : '오후'} ${h % 12 === 0 ? 12 : h % 12}시`;
const SJ_ERR = {
  need: '태어난 해·달·날을 모두 골라 주세요.',
  time: '태어난 시간을 고르거나 ‘모름’을 눌러 주세요.',
  date: '없는 날짜예요. 날짜를 다시 확인해 주세요.',
  lunar: '그 음력 날짜는 없어요. 날짜를 다시 확인해 주세요.',
  leap: '그 달에는 윤달이 없어요. 윤달 표시를 꺼 주세요.',
  calc: '계산하지 못했어요. 날짜를 다시 확인해 주세요.',
};

function sajuForm() {
  const L = lib();
  const lunar = drafts['sj.cal'] === 'lunar';
  const y = Number(drafts['sj.y']) || 0;
  const m = Number(drafts['sj.m']) || 0;
  const canLeap = lunar && y && m && L.hasLeapMonth(y, m);
  if (!canLeap) drafts['sj.leap'] = false;
  const leap = !!drafts['sj.leap'];
  let maxDay = lunar ? 30 : 31;
  if (y && m) maxDay = lunar ? (L.lunarMonthDays(y, m, leap) || 30) : new Date(Date.UTC(y, m, 0)).getUTCDate();
  if (Number(drafts['sj.d']) > maxDay) drafts['sj.d'] = '';
  const know = drafts['sj.know'] || '';
  const thisYear = Math.min(YEAR_MAX, Math.max(YEAR_MIN, new Date().getFullYear()));
  return `<div class="stage saju">${tag()}
    <h1>나라는 사람이 <em>동물</em>이라면?</h1>
    <p class="sub">생년월일을 넣으면 사주팔자와 내 <b>동물·꽃·계절 카드</b>가 나와요.</p>
    <form id="sajuForm" class="stack" autocomplete="off">
      <label>생년월일</label>
      <div class="seg cal"><button type="button" class="${lunar ? '' : 'on'}" data-act="sj-cal" data-v="solar">양력</button><button type="button" class="${lunar ? 'on' : ''}" data-act="sj-cal" data-v="lunar">음력</button></div>
      <div class="sel-row">
        <select data-draft="sj.y" aria-label="태어난 해">${opts(range(YEAR_MIN, thisYear).reverse().map((v) => [v, `${v}년`]), '년')}</select>
        <select data-draft="sj.m" aria-label="태어난 달">${opts(range(1, 12).map((v) => [v, `${v}월`]), '월')}</select>
        <select data-draft="sj.d" aria-label="태어난 날">${opts(range(1, maxDay).map((v) => [v, `${v}일`]), '일')}</select>
      </div>
      ${canLeap ? `<button type="button" class="leap ${leap ? 'on' : ''}" data-act="sj-leap" aria-pressed="${leap}"><i>${leap ? '✓' : ''}</i>윤달이에요 <small>(${y}년에는 윤${m}월이 있어요)</small></button>` : ''}
      <label>태어난 시간</label>
      <div class="seg know"><button type="button" class="${know === 'yes' ? 'on' : ''}" data-act="sj-know" data-v="yes">시간을 알아요</button><button type="button" class="${know === 'no' ? 'on' : ''}" data-act="sj-know" data-v="no">모름</button></div>
      ${know === 'yes' ? `<div class="sel-row two">
        <select data-draft="sj.h" aria-label="태어난 시">${opts(range(0, 23).map((v) => [v, hourLabel(v)]), '시')}</select>
        <select data-draft="sj.mi" aria-label="태어난 분">${opts(range(0, 59).map((v) => [v, `${v}분`]), '분')}</select>
      </div><p class="field-help">대략만 알아도 괜찮아요. 분을 모르면 비워 두세요.</p>` : know === 'no' ? '<p class="field-help">괜찮아요. 시주만 ‘모름’으로 나오고 나머지는 그대로 볼 수 있어요.</p>' : ''}
      ${sjErr ? `<p class="err">${esc(SJ_ERR[sjErr] || SJ_ERR.calc)}</p>` : ''}
      <button class="btn btn-primary btn-block">내 사주 · 카드 보기</button>
    </form>
    <p class="privacy">🔒 생년월일과 태어난 시간은 <b>이 휴대폰 안에서만</b> 계산하고 어디에도 보내지 않아요. TV에는 닉네임과 동물·꽃·계절 카드만 올라가요.</p>
    ${S.stage !== 'saju' ? '<button class="btn btn-ghost btn-block" data-act="sj-back">← 돌아가기</button>' : ''}
    <p class="fun-note">재미로 보는 사주예요</p>
  </div>`;
}

const elChip = (e) => `<em class="el e${e}">${ELEMENTS[e]}</em>`;
function pillarBox(label, suffix, p) {
  if (!p) return `<div class="pillar unknown"><small>${label}</small><b>모름</b><span class="els">시간을 몰라도 괜찮아요</span></div>`;
  return `<div class="pillar"><small>${label}</small><b>${pillarName(p)}<i>${suffix}</i></b><span class="els">${elChip(STEM_ELEMENT[p.stem])}${elChip(BRANCH_ELEMENT[p.branch])}</span></div>`;
}

function sajuResult(r) {
  const input = sajuInput();
  const di = pillarIndex(r.day);
  const stem = r.day.stem;
  const total = r.elements.reduce((a, b) => a + b, 0);
  const max = Math.max(...r.elements, 1);
  const birth = `양력 ${r.solar.y}년 ${r.solar.m}월 ${r.solar.d}일${r.lunar ? ` · 음력 ${r.lunar.leap ? '윤' : ''}${r.lunar.m}월 ${r.lunar.d}일` : ''} · ${input.time ? `${hourLabel(input.time.h)} ${input.time.mi}분` : '시간 모름'}`;
  const text = `${pillarName(r.year)}년 · ${pillarName(r.month)}월 · ${pillarName(r.day)}일 · ${r.hour ? `${pillarName(r.hour)}시` : '시 모름'}`;
  const notes = [
    r.hour ? `태어난 시간은 ${BRANCHES[r.hour.branch]}시(${r.hourText})로 봤어요.` : '',
    r.dst ? '서머타임을 쓰던 때라 한 시간을 빼고 계산했어요.' : '',
    r.edge ? '절기가 바뀌는 날에 태어나서, 태어난 시간에 따라 월주(또는 년주)가 달라질 수 있어요.' : '',
  ].filter(Boolean);
  const sent = S.saju && S.saju.mine && S.saju.mine.p === di && S.saju.mine.s === r.season;
  const bars = r.elements.map((n, e) => `<div class="five-row e${e}"><b>${ELEMENTS[e]}</b><span class="five-bar"><i style="width:${Math.round((n / max) * 100)}%"></i></span><em>${n}</em></div>`).join('');
  const who = (cls, art, kind, name, sub, body, why) => `<article class="who-card ${cls}">
      <div class="who-art">${art}</div>
      <div class="who-text"><small>${kind}</small><h3>${esc(name)}</h3>${sub ? `<p class="who-tag">${esc(sub)}</p>` : ''}<p>${esc(body)}</p><p class="who-why">${esc(why)}</p></div>
    </article>`;
  return `<div class="stage saju-res">${tag()}
    <h1>${esc(S.you.name)} 님의 사주팔자</h1>
    <p class="sj-birth">${esc(birth)}</p>
    ${S.saju && S.saju.shown ? '<p class="shown-note">🎉 TV 도감에서 내 카드의 주인이 공개됐어요!</p>' : ''}
    <div class="pillars" aria-label="${esc(text)}">${pillarBox('년주', '년', r.year)}${pillarBox('월주', '월', r.month)}${pillarBox('일주', '일', r.day)}${pillarBox('시주', '시', r.hour)}</div>
    <p class="pillar-line">${esc(text)}</p>
    ${notes.length ? `<ul class="sj-notes">${notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>` : ''}
    <section class="five"><h2>오행 분포 <small>${total}글자에 든 기운</small></h2>${bars}</section>
    <h2 class="sec">나라는 사람이 ○○라면?</h2>
    ${who('animal', animalSvg(di, animalName(di)), '동물이라면', animalName(di), DAY_TEXT[di][0], DAY_TEXT[di][1], `일주 ‘${pillarName(r.day)}’ = ${COLOR_NAMES[STEM_ELEMENT[stem]]}(${ELEMENTS[STEM_ELEMENT[stem]]}) ${ANIMAL_NAMES[r.day.branch]}`)}
    ${who('flower', flowerSvg(stem, FLOWER_NAMES[stem]), '꽃이라면', FLOWER_NAMES[stem], '', FLOWER_TEXT[stem], `일간 ‘${STEMS[stem]}’의 꽃`)}
    ${who('season', seasonSvg(r.season, SEASON_NAMES[r.season]), '계절이라면', SEASON_NAMES[r.season], '', SEASON_TEXT[r.season], `태어난 달(월지 ‘${BRANCHES[r.month.branch]}’) 기준`)}
    <section class="wish"><div class="wish-art">${mascotSvg()}</div><div><small>2027 정미년 · 붉은 양의 해</small><p>${esc(WISH_2027[stem])}</p></div></section>
    <p class="sent-note ${sent ? 'on' : ''}">${sent ? '📺 TV 도감에 내 동물·꽃·계절 카드를 올렸어요 (닉네임은 진행자가 공개할 때까지 숨겨져요)' : '📺 TV 도감에 카드를 올리는 중…'}</p>
    <button class="btn btn-ghost btn-block" data-act="sj-redo">생년월일 다시 넣기</button>
    ${S.stage !== 'saju' ? '<button class="btn btn-ghost btn-block" data-act="sj-back">← 돌아가기</button>' : ''}
    <p class="fun-note">재미로 보는 사주예요</p>
  </div>`;
}

function panelSaju() {
  if (!lib()) {
    return `<div class="stage center">${tag()}<div class="big-emoji">🧭</div><h1>계산 도구를 불러오지 못했어요</h1><p class="sub">화면을 새로고침해 주세요.</p><button class="btn btn-primary btn-block" data-act="reload">새로고침</button></div>`;
  }
  const r = myResult();
  return r && r.ok ? sajuResult(r) : sajuForm();
}

// ───────────────────────── 위로 뜨는 화면: 2차 참여 투표 ─────────────────────────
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
    const x = $$('[data-draft]', el).find((y) => y.dataset.draft === focusKey);
    if (x) { try { x.focus(); if (x.setSelectionRange) x.setSelectionRange(x.value.length, x.value.length); } catch { /* 무시 */ } }
  }
  return true;
}

function renderRoom() {
  $('#topStage').textContent = S.stage === 'lobby' ? '' : S.label;
  $('#topMe').innerHTML = `<i class="face c${S.you.c}">${esc([...S.you.name][0] || '?')}</i>${esc(S.you.name)}`;
  const view = showSaju || S.stage === 'saju' ? 'saju' : PARTS.includes(S.stage) && S.qa ? 'qa' : 'lobby';
  const html = view === 'saju' ? panelSaju() : view === 'qa' ? panelQA() : panelLobby();
  const panel = $('#panel');
  const r = view === 'saju' ? myResult() : null;
  panel.dataset.view = view === 'saju' ? (r && r.ok ? 'saju-result' : 'saju-form') : view === 'qa' ? S.qa.part : 'lobby';
  paint(panel, html);
  if (view === 'qa') applyQA();
  // 위로 뜨는 화면(2차 참여 투표)
  const over = $('#over');
  const kind = S.next ? 'next' : '';
  if (kind && over.hidden) { const a = document.activeElement; if (a && panel.contains(a)) a.blur(); } // 아래 화면의 키보드를 내린다(적던 내용은 그대로)
  over.hidden = !kind;
  over.dataset.view = kind;
  document.body.classList.toggle('has-over', !!kind);
  if (kind) paint(over, overNext());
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
  if (e.target.dataset.qa) {
    // 글자를 넣는 동안에는 화면을 다시 그리지 않는다(한글 조합이 끊기지 않게). 진행 숫자만 고친다.
    const n = $$('textarea[data-qa]').filter((x) => cleanText(x.value, ANSWER_MAX)).length;
    const prog = $('#qaProg');
    if (prog && S && S.qa) prog.textContent = `${S.qa.qs.length}문항 중 ${n}개 적었어요 · 저절로 저장돼요`;
    scheduleAnswers(900);
  }
});

document.addEventListener('change', (e) => {
  const k = e.target.dataset && e.target.dataset.draft;
  if (!k) return;
  if (e.target.dataset.qa) return scheduleAnswers(150); // 칸을 떠나면 바로 보낸다
  if (k.startsWith('sj.')) { drafts[k] = e.target.value; saveDrafts(); sjErr = ''; render(); } // 달이 바뀌면 날 수·윤달 칸이 달라진다
});

function submitSaju() {
  const L = lib();
  if (!L) return;
  if (!drafts['sj.y'] || !drafts['sj.m'] || !drafts['sj.d']) { sjErr = 'need'; return render(); }
  const know = drafts['sj.know'];
  if (know !== 'no' && !(know === 'yes' && drafts['sj.h'] !== '' && drafts['sj.h'] != null)) { sjErr = 'time'; return render(); }
  let r;
  try { r = L.calc(sajuInput()); } catch { r = { ok: false, err: 'calc' }; }
  if (!r.ok) { sjErr = r.err; return render(); }
  sjErr = '';
  drafts['sj.done'] = true;
  saveDrafts();
  cardTries = 0;
  render();
  window.scrollTo(0, 0);
  $('#panel').scrollTop = 0;
  sendCard(r);
}

document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-act]');
  if (!b || b.disabled) return;
  keepAwake();
  const act = b.dataset.act;
  switch (act) {
    case 'reload': location.reload(); break;
    case 'qa-done': {
      if (!S || !S.qa) break;
      const key = `done:${S.qa.part}`;
      drafts[key] = !drafts[key];
      saveDrafts();
      applyQA();
      if (drafts[key]) { $('#panel').scrollTop = 0; window.scrollTo(0, 0); }
      ansTries = 0;
      sendAnswers();
      if (!online) toast('연결되는 대로 보낼게요.');
      break;
    }
    case 'sj-cal': drafts['sj.cal'] = b.dataset.v === 'lunar' ? 'lunar' : 'solar'; sjErr = ''; saveDrafts(); render(); break;
    case 'sj-leap': drafts['sj.leap'] = !drafts['sj.leap']; sjErr = ''; saveDrafts(); render(); break;
    case 'sj-know': drafts['sj.know'] = b.dataset.v === 'yes' ? 'yes' : 'no'; sjErr = ''; saveDrafts(); render(); break;
    case 'sj-redo': drafts['sj.done'] = false; sjErr = ''; saveDrafts(); render(); $('#panel').scrollTop = 0; break;
    case 'sj-show': showSaju = true; sjErr = ''; render(); $('#panel').scrollTop = 0; break;
    case 'sj-back': showSaju = false; render(); $('#panel').scrollTop = 0; break;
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
  if (id === 'sajuForm' && S) submitSaju();
});

// 답 칸에서 Enter = 줄바꿈 대신 키보드 내리기(답은 저절로 저장된다)
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' || e.isComposing || e.target.tagName !== 'TEXTAREA') return;
  e.preventDefault();
  e.target.blur();
});

// ───────────────────────── 시작 ─────────────────────────
render();
if (mode === 'live') connect();
keepAwake();
// 자동 테스트·점검용
window.__play = {
  get S() { return S; }, get online() { return online; }, get via() { return !online ? 'offline' : conn && conn.relay ? 'relay' : 'direct'; }, get drafts() { return drafts; },
  get result() { return myResult(); },
};

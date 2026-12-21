// TV(호스트)와 휴대폰(참가자)이 함께 쓰는 도구 모음

export const CONFIG = Object.assign(
  { prefix: 'hankyeon-talk-', maxPlayers: 8, peer: null, adminPassword: '' },
  window.TALK_CONFIG || {},
);

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
/** 사용자가 입력한 글자를 화면에 넣기 전에 반드시 거친다. */
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c]);

export function cleanText(s, max) {
  return [...String(s ?? '').replace(/\s+/g, ' ').trim()].slice(0, max).join('');
}

/** 글자 길이에 따라 크기 단계를 고른다. steps: [[최대 글자 수, 클래스], …] */
export function sizeClass(text, steps) {
  const n = [...String(text)].length;
  for (const [max, cls] of steps) if (n <= max) return cls;
  return steps[steps.length - 1][1];
}

export function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// ───────────────────────── 모임 내용 ─────────────────────────
/** 진행 단계. 순서는 정해져 있지 않다: 진행자가 TV 위쪽 단추로 아무 때나 오간다. */
export const STAGES = {
  lobby: { name: '입장' },
  now: { no: '①', name: '요즘의 나' },
  today: { no: '②', name: '오늘의 나' },
  q: { no: '③', name: '상황 질문' },
};

/** '오늘의 나'를 날씨로 고를 때의 보기 */
export const WEATHER = [
  { id: 'sunny', e: '☀️', l: '맑음' },
  { id: 'partly', e: '⛅', l: '구름 조금' },
  { id: 'cloudy', e: '☁️', l: '흐림' },
  { id: 'clearing', e: '🌤️', l: '흐림 뒤 맑음' },
  { id: 'rain', e: '🌧️', l: '비' },
  { id: 'snow', e: '❄️', l: '눈' },
  { id: 'thunder', e: '⛈️', l: '천둥' },
  { id: 'fog', e: '🌫️', l: '안개' },
  { id: 'wind', e: '🌬️', l: '바람' },
  { id: 'rainbow', e: '🌈', l: '무지개' },
];
export const weatherOf = (id) => WEATHER.find((w) => w.id === id);

// 2차 안내: TV의 "next?" 창과 참가자 휴대폰의 2차 참여 화면이 같이 쓴다
export const NEXT_INFO = {
  title: '🍻 2차 안내',
  sub: '원하는 분만 참여해요!',
  note: '2차는 게임 없이, 도란도란 이야기 나누는 시간이에요.',
  short: '게임 없이 도란도란 이야기', // 휴대폰 화면의 한 줄 요약
  items: [['장소', '지금 이 공간, 한켠에서 그대로'], ['시간', '2시간'], ['공간 이용료', '1인 5,000원'], ['배달 음식', '먹고 싶은 걸 시켜서 n분의 1'], ['음료·술', '각자 준비']],
  ask: '2차 참여하시겠어요?',
  yes: '참여할게요 🙋',
  no: '오늘은 여기까지 👋',
};

export const NAME_MAX = 8; // 닉네임(저장 필드명은 name)
export const LINE_MAX = 40; // '요즘의 나' 한 줄 설명, '오늘의 나' 이유
export const SONG_MAX = 30; // 노래 제목
export const ANSWER_MAX = 60; // 상황 질문 답
export const SAY_MAX = 50; // 즉석 논쟁 한 줄 의견
export const Q_MAX = 60; // 질문·논쟁 문장
export const OPT_MAX = 16; // 투표 선택지 하나
export const LIST_MAX = 60; // 질문·논쟁 목록 최대 개수

/** 상황 질문 하나를 검사한다. 문제가 있으면 { err } */
export function checkQuestion(text) {
  const t = cleanText(text, 200);
  if (!t) return { err: '질문이 비어 있어요' };
  if ([...t].length > Q_MAX) return { err: `질문은 ${Q_MAX}자까지예요` };
  return { text: t };
}

/** 즉석 논쟁 하나를 검사해서 쓸 수 있는 모양으로 돌려준다. 문제가 있으면 { err } */
export function checkDebate(d) {
  const type = d && d.type === 'text' ? 'text' : 'vote';
  const text = cleanText(d && d.text, 200);
  if (!text) return { err: '질문이 비어 있어요' };
  if ([...text].length > Q_MAX) return { err: `질문은 ${Q_MAX}자까지예요` };
  if (type === 'text') return { d: { type, text, opts: [] } };
  const opts = (Array.isArray(d.opts) ? d.opts : []).slice(0, 2).map((o) => cleanText(o, 200));
  if (opts.length !== 2 || !opts[0] || !opts[1]) return { err: '투표형은 선택지 2개를 모두 적어 주세요' };
  if (opts.some((o) => [...o].length > OPT_MAX)) return { err: `선택지는 하나에 ${OPT_MAX}자까지예요` };
  if (opts[0] === opts[1]) return { err: '두 선택지가 같아요' };
  return { d: { type, text, opts } };
}

// ───────────────────────── 연결 ─────────────────────────
export const peerId = (code) => CONFIG.prefix + code;

/** PeerJS 연결 객체를 만든다. id를 주면 그 이름으로(호스트), 안 주면 임의 이름으로(참가자). */
export function newPeer(id) {
  const opts = Object.assign({ debug: 1 }, CONFIG.peer || {});
  return id ? new window.Peer(id, opts) : new window.Peer(opts);
}

let wakeLock = null;
/** 화면이 꺼지지 않게 한다(지원하는 브라우저에서만). */
export async function keepAwake() {
  try {
    if (!('wakeLock' in navigator) || document.visibilityState !== 'visible') return;
    if (wakeLock && !wakeLock.released) return;
    wakeLock = await navigator.wakeLock.request('screen');
  } catch {
    /* 지원하지 않거나 거절된 경우 그냥 넘어간다 */
  }
}

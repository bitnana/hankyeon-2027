// TV(호스트)와 휴대폰(참가자)이 함께 쓰는 도구 모음

export const CONFIG = Object.assign(
  { prefix: 'hankyeon-2027-', maxPlayers: 8, peer: null, adminPassword: '' },
  window.PLAN_CONFIG || {},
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
/** 진행 단계. 입장 다음의 순서는 관리자가 바꿀 수 있다(처음 순서는 content.js 의 order). */
export const STAGES = {
  lobby: { name: '입장' },
  saju: { name: '사주 · 나라는 사람은?', short: '사주' },
  y26: { name: '2026 돌아보기', short: '돌아보기' },
  y27: { name: '2027 계획', short: '계획' },
};
/** 문항을 적는 단계 */
export const PARTS = ['y26', 'y27'];
export const DEFAULT_ORDER = ['saju', 'y26', 'y27'];
export const STEP_NO = ['①', '②', '③'];
/** 저장된 순서가 세 단계를 한 번씩 담고 있는지 */
export const validOrder = (a) => Array.isArray(a) && a.length === DEFAULT_ORDER.length && DEFAULT_ORDER.every((k) => a.includes(k));

// 2차 안내: TV의 "next?" 창과 참가자 휴대폰의 2차 참여 화면이 같이 쓴다
export const NEXT_INFO = {
  title: '🍻 2차 안내',
  sub: '원하는 분만 참여해요!',
  note: '2차는 순서 없이, 도란도란 이야기 나누는 시간이에요.',
  short: '순서 없이 도란도란 이야기', // 휴대폰 화면의 한 줄 요약
  items: [['장소', '지금 이 공간, 한켠에서 그대로'], ['시간', '2시간'], ['공간 이용료', '1인 5,000원'], ['배달 음식', '먹고 싶은 걸 시켜서 n분의 1'], ['음료·술', '각자 준비']],
  ask: '2차 참여하시겠어요?',
  yes: '참여할게요 🙋',
  no: '오늘은 여기까지 👋',
};

export const NAME_MAX = 8; // 닉네임(저장 필드명은 name)
export const ANSWER_MAX = 60; // 문항 하나의 답
export const Q_MAX = 60; // 문항 문장
export const LIST_MAX = 15; // 한 단계의 문항 최대 개수

/** 문항 하나를 검사한다. 문제가 있으면 { err } */
export function checkQuestion(text) {
  const t = cleanText(text, 200);
  if (!t) return { err: '문항이 비어 있어요' };
  if ([...t].length > Q_MAX) return { err: `문항은 ${Q_MAX}자까지예요` };
  return { text: t };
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

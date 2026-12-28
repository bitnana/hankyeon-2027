// 사주 계산 교차 검증: node saju.test.mjs
// 페이지가 쓰는 계산(js/saju.js = lunar-javascript + korean-lunar-calendar)을 서로 다른 출처 네 가지와 맞춰 본다.
//   ① 직접 짠 셈(천문 계산 astronomy-engine 의 태양 황경 + 율리우스일 일진 + 시두법) — 라이브러리와 코드가 전혀 겹치지 않는다
//   ② manseryeok 2.0.0 (한국천문연구원 절입 시각 표 · 음양력)
//   ③ @fullstackfamily/manseryeok 1.3.0 (한국천문연구원 음양력 자료)
//   ④ 널리 알려진 값(한국천문연구원이 발표한 입춘 시각, 2000-01-01 무오일, 2024-01-01 갑자일 …)
import { createRequire } from 'node:module';
import * as Astro from 'astronomy-engine';
import { makeSaju, pillarName, pillarIndex, STEMS, BRANCHES } from '../js/saju.js';

const require = createRequire(import.meta.url);
const { Solar } = require('../js/vendor/lunar.js');
const KoreanLunarCalendar = require('../js/vendor/korean-lunar-calendar.min.js');
const MS = require('manseryeok');
const FSF = require('@fullstackfamily/manseryeok');

const saju = makeSaju({ Solar, KoreanLunarCalendar });
const MIN = 60000;
let failed = 0;
const lines = [];
function check(name, ok, detail = '') {
  if (!ok) failed++;
  const line = `${ok ? '  ✓' : '  ✗'} ${name}${detail ? ` — ${detail}` : ''}`;
  lines.push(line);
  console.log(line);
}
const step = (t) => console.log(`\n■ ${t}`);
const four = (r) => `${pillarName(r.year)}년 ${pillarName(r.month)}월 ${pillarName(r.day)}일 ${r.hour ? pillarName(r.hour) + '시' : '시 모름'}`;
const pad = (n) => String(n).padStart(2, '0');
const stamp = (y, m, d, h, mi) => `${y}-${pad(m)}-${pad(d)} ${pad(h)}:${pad(mi)}`;

// 고정된 난수(다시 돌려도 같은 표본)
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const daysIn = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();

// ───────────────────────── ① 직접 짠 셈 ─────────────────────────
const fmt = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Seoul', hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' });
function offsetAt(utc) {
  const p = {};
  for (const x of fmt.formatToParts(new Date(utc))) p[x.type] = Number(x.value);
  return Math.round((Date.UTC(p.year, p.month - 1, p.day, p.hour % 24, p.minute, p.second) - utc) / MIN);
}
function toUtc(y, m, d, h, mi) {
  const wall = Date.UTC(y, m - 1, d, h, mi);
  let off = offsetAt(wall - 540 * MIN);
  off = offsetAt(wall - off * MIN);
  return { utc: wall - off * MIN, off };
}
/** 율리우스일(정오 기준 정수) */
function jdn(y, m, d) {
  const a = Math.floor((14 - m) / 12);
  const yy = y + 4800 - a;
  const mm = m + 12 * a - 3;
  return d + Math.floor((153 * mm + 2) / 5) + 365 * yy + Math.floor(yy / 4) - Math.floor(yy / 100) + Math.floor(yy / 400) - 32045;
}
/** 라이브러리를 쓰지 않고 사주를 센다. shift: 시주를 볼 때 당기는 분(30 또는 0) */
function indep(y, m, d, h, mi, wantShift = true) {
  const { utc, off } = toUtc(y, m, d, h, mi);
  const std = off >= 600 ? 540 : off === 570 ? 510 : off;
  const shift = wantShift ? Math.max(0, Math.min(30, std - 510)) : 0;
  const lon = Astro.SunPosition(new Date(utc)).elon; // 그 순간 태양의 겉보기 황경
  const k = Math.floor((((lon - 315) % 360) + 360) % 360 / 30); // 0 = 입춘~경칩 전(인월)
  const s = new Date(utc + std * MIN);
  const sy = s.getUTCFullYear();
  const sm = s.getUTCMonth() + 1;
  const sajuYear = sm <= 2 && lon >= 270 && lon < 315 ? sy - 1 : sy; // 입춘 전이면 전해
  const yi = (((sajuYear - 4) % 60) + 60) % 60;
  const year = { stem: yi % 10, branch: yi % 12 };
  const month = { stem: ((year.stem % 5) * 2 + 2 + k) % 10, branch: (k + 2) % 12 };
  const di = (jdn(sy, sm, s.getUTCDate()) + 49) % 60;
  const day = { stem: di % 10, branch: di % 12 };
  const mins = s.getUTCHours() * 60 + s.getUTCMinutes();
  const branch = Math.floor((((mins - shift + 1440) % 1440) + 60) / 120) % 12;
  const late = mins >= 1380 + shift; // 야자시: 시주의 천간은 다음 날 일간으로
  const hour = { stem: ((((day.stem + (late ? 1 : 0)) % 10) % 5) * 2 + branch) % 10, branch };
  // 절입 시각에서 얼마나 떨어져 있나(도 → 분). 태양은 하루에 1도쯤 움직인다
  const frac = (((lon - 315) % 30) + 30) % 30;
  const nearMin = Math.min(frac, 30 - frac) * 1440 / 0.9856;
  return { year, month, day, hour, std, off, mins, shift, nearMin };
}
const same = (a, b) => a.stem === b.stem && a.branch === b.branch;

step('① 직접 짠 셈(astronomy-engine 태양 황경 + 율리우스일 + 시두법)과 맞춰 보기');
{
  const rand = rng(20270101);
  let n = 0;
  let bad = 0;
  let near = 0;
  const examples = [];
  const N = 200000;
  for (let i = 0; i < N; i++) {
    const y = 1920 + Math.floor(rand() * 107);
    const m = 1 + Math.floor(rand() * 12);
    const d = 1 + Math.floor(rand() * daysIn(y, m));
    const h = Math.floor(rand() * 24);
    const mi = Math.floor(rand() * 60);
    const a = saju.calc({ cal: 'solar', y, m, d, time: { h, mi } });
    const b = indep(y, m, d, h, mi);
    n++;
    const ok = a.ok && same(a.year, b.year) && same(a.month, b.month) && same(a.day, b.day) && same(a.hour, b.hour);
    if (!ok) {
      if (b.nearMin < 2 && same(a.day, b.day) && same(a.hour, b.hour)) { near++; continue; } // 절입 시각 2분 안: 두 계산의 초 단위 차이
      bad++;
      if (examples.length < 5) examples.push(`${stamp(y, m, d, h, mi)} 페이지 ${a.ok ? four(a) : a.err} / 직접 ${four(b)}`);
    }
  }
  check(`1920~2026년 무작위 생일·시각 ${n.toLocaleString()}개: 년주·월주·일주·시주가 모두 같음`, bad === 0, bad ? examples.join(' | ') : `다른 것 0개${near ? ` (절입 시각 2분 안이라 견주지 않은 것 ${near}개)` : ''}`);

  // 서머타임·동경 127.5도 표준시 기간만 따로
  let n2 = 0;
  let bad2 = 0;
  const ex2 = [];
  for (const [y0, y1] of [[1948, 1951], [1954, 1961], [1987, 1988]]) {
    for (let i = 0; i < 20000; i++) {
      const y = y0 + Math.floor(rand() * (y1 - y0 + 1));
      const m = 1 + Math.floor(rand() * 12);
      const d = 1 + Math.floor(rand() * daysIn(y, m));
      const h = Math.floor(rand() * 24);
      const mi = Math.floor(rand() * 60);
      const a = saju.calc({ cal: 'solar', y, m, d, time: { h, mi } });
      const b = indep(y, m, d, h, mi);
      n2++;
      if (!(a.ok && same(a.year, b.year) && same(a.month, b.month) && same(a.day, b.day) && same(a.hour, b.hour)) && !(b.nearMin < 2)) {
        bad2++;
        if (ex2.length < 5) ex2.push(`${stamp(y, m, d, h, mi)} 페이지 ${four(a)} / 직접 ${four(b)}`);
      }
    }
  }
  check(`서머타임(1948~51·1955~60·1987~88)·동경 127.5도 표준시(1954~61) 기간 ${n2.toLocaleString()}개도 같음`, bad2 === 0, ex2.join(' | '));
}

// ───────────────────────── 절입 시각 ─────────────────────────
step('절입 시각(년주·월주가 바뀌는 순간): lunar-javascript ↔ astronomy-engine ↔ manseryeok(한국천문연구원 표)');
const JEOL = [[315, '입춘', 2], [345, '경칩', 4], [15, '청명', 6], [45, '입하', 8], [75, '망종', 10], [105, '소서', 12], [135, '입추', 14], [165, '백로', 16], [195, '한로', 18], [225, '입동', 20], [255, '대설', 22], [285, '소한', 0]];
const libTerms = [];
{
  const seen = new Set();
  for (let y = 1919; y <= 2028; y++) {
    const table = Solar.fromYmd(y, 6, 15).getLunar().getJieQiTable();
    for (const k of Object.keys(table)) {
      const s = table[k];
      const ms = Date.UTC(s.getYear(), s.getMonth() - 1, s.getDay(), s.getHour(), s.getMinute(), s.getSecond()) - 480 * MIN;
      if (!seen.has(ms)) { seen.add(ms); libTerms.push(ms); }
    }
  }
  libTerms.sort((a, b) => a - b);
}
const nearestLib = (ms) => libTerms.reduce((best, x) => (Math.abs(x - ms) < Math.abs(best - ms) ? x : best), libTerms[0]);
const termRows = []; // { y, name, astro, lib, kasi }
{
  let maxA = 0;
  let maxK = 0;
  let count = 0;
  let worst = '';
  for (let y = 1920; y <= 2027; y++) {
    for (const [lon, name, idx] of JEOL) {
      const month = Math.floor(idx / 2) + 1; // 소한 1월, 입춘 2월 …
      const astro = Astro.SearchSunLongitude(lon, new Date(Date.UTC(y, month - 1, 1)), 20).date.getTime();
      const lib = nearestLib(astro);
      const kasi = MS.getSolarTerm(y, idx).date.getTime();
      const dA = Math.abs(lib - astro) / 1000;
      const dK = Math.abs(lib - kasi) / 1000;
      if (dA > maxA) { maxA = dA; worst = `${y} ${name}`; }
      maxK = Math.max(maxK, dK);
      count++;
      termRows.push({ y, name, astro, lib, kasi });
    }
  }
  check(`1920~2027년 12절 ${count}개: lunar-javascript 와 천문 계산(astronomy-engine)의 차이가 1분 안`, maxA < 60, `가장 큰 차이 ${maxA.toFixed(1)}초 (${worst})`);
  check('같은 절입 시각이 manseryeok 의 한국천문연구원 표(분 단위)와 1분 안', maxK <= 60, `가장 큰 차이 ${maxK.toFixed(0)}초`);
}
{
  // 한국천문연구원이 발표한 입춘 시각(한국 시각)
  const known = [[2024, '2024-02-04 17:27'], [2025, '2025-02-03 23:10'], [2026, '2026-02-04 05:02']];
  for (const [y, want] of known) {
    const row = termRows.find((r) => r.y === y && r.name === '입춘');
    const t = new Date(Math.round(row.lib / MIN) * MIN + 540 * MIN);
    const got = `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())} ${pad(t.getUTCHours())}:${pad(t.getUTCMinutes())}`;
    check(`${y}년 입춘 시각 = ${want} (한국천문연구원 발표)`, got === want, got);
  }
}

step('절입 시각 앞뒤 3분: 그 순간을 기준으로 년주·월주가 바뀌는지');
{
  let n = 0;
  let bad = 0;
  const ex = [];
  for (const row of termRows) {
    for (const delta of [-3, 3]) {
      const t = new Date(row.lib + delta * MIN);
      // 그 순간의 서울 벽시계
      const off = offsetAt(t.getTime());
      const w = new Date(t.getTime() + off * MIN);
      const [y, m, d, h, mi] = [w.getUTCFullYear(), w.getUTCMonth() + 1, w.getUTCDate(), w.getUTCHours(), w.getUTCMinutes()];
      const a = saju.calc({ cal: 'solar', y, m, d, time: { h, mi } });
      const b = indep(y, m, d, h, mi);
      n++;
      if (!(same(a.year, b.year) && same(a.month, b.month))) { bad++; if (ex.length < 5) ex.push(`${stamp(y, m, d, h, mi)} 페이지 ${four(a)} / 직접 ${four(b)}`); }
    }
  }
  check(`절입 3분 전·3분 뒤 ${n}개 시각: 페이지 계산과 직접 짠 셈의 년주·월주가 같음`, bad === 0, ex.join(' | '));
  const before = saju.calc({ cal: 'solar', y: 2024, m: 2, d: 4, time: { h: 17, mi: 20 } });
  const after = saju.calc({ cal: 'solar', y: 2024, m: 2, d: 4, time: { h: 17, mi: 35 } });
  check('2024-02-04 17:20(입춘 7분 전) = 계묘년 을축월 무술일', four(before).startsWith('계묘년 을축월 무술일'), four(before));
  check('2024-02-04 17:35(입춘 8분 뒤) = 갑진년 병인월 무술일', four(after).startsWith('갑진년 병인월 무술일'), four(after));
}

// ───────────────────────── ② manseryeok ─────────────────────────
step('② manseryeok 2.0.0 과 맞춰 보기');
{
  const rand = rng(777);
  let n = 0;
  let bad = 0;
  let skip = 0;
  const ex = [];
  for (let i = 0; i < 60000; i++) {
    const y = 1920 + Math.floor(rand() * 107);
    const m = 1 + Math.floor(rand() * 12);
    const d = 1 + Math.floor(rand() * daysIn(y, m));
    const h = Math.floor(rand() * 24);
    const mi = Math.floor(rand() * 60);
    const b = indep(y, m, d, h, mi);
    if (b.nearMin < 2) { skip++; continue; }
    // 그쪽 '진태양시' 옵션(경도 127.5도, 균시차 끔, 과거 표준시·서머타임 켬) + 야자시(일주는 그날, 시주 천간은 다음 날)
    const r = MS.calculateFourPillars({ year: y, month: m, day: d, hour: h, minute: mi, trueSolarTime: { longitude: 127.5, applyEquationOfTime: false, applyHistoricalDst: true }, dayBoundary: 'splitJasi' }).toObject();
    const a = saju.calc({ cal: 'solar', y, m, d, time: { h, mi } });
    n++;
    // 그쪽은 날짜까지 30분 당긴 시각으로 본다. 표준시 00:00~00:29 에 태어난 사람은 그쪽 일주가 하루 앞이다(관법 차이, 시주는 같다)
    const early = b.shift === 30 && b.mins < 30;
    const dayWant = early ? STEMS[(a.day.stem + 9) % 10] + BRANCHES[(a.day.branch + 11) % 12] : pillarName(a.day);
    const ok = r.year === pillarName(a.year) && r.month === pillarName(a.month) && r.day === dayWant && r.hour === pillarName(a.hour);
    if (!ok) { bad++; if (ex.length < 5) ex.push(`${stamp(y, m, d, h, mi)} 페이지 ${four(a)} / manseryeok ${r.year}년 ${r.month}월 ${r.day}일 ${r.hour}시`); }
  }
  check(`무작위 ${n.toLocaleString()}개: 네 기둥이 같음(시주는 30분 당겨 보는 기준 · 야자시)`, bad === 0, bad ? `${bad}개 다름: ${ex.join(' | ')}` : `다른 것 0개 (절입 2분 안 ${skip}개는 견주지 않음)`);

  // 30분 보정 없이(벽시계 그대로) 보는 기준으로도 한 번 더: 지금의 한국 표준시 기간만
  let n2 = 0;
  let bad2 = 0;
  const ex2 = [];
  for (let i = 0; i < 40000; i++) {
    const y = 1962 + Math.floor(rand() * 65);
    if (y === 1987 || y === 1988) continue;
    const m = 1 + Math.floor(rand() * 12);
    const d = 1 + Math.floor(rand() * daysIn(y, m));
    const h = Math.floor(rand() * 24);
    const mi = Math.floor(rand() * 60);
    if (indep(y, m, d, h, mi).nearMin < 2) continue;
    const r = MS.calculateFourPillars({ year: y, month: m, day: d, hour: h, minute: mi, dayBoundary: 'splitJasi' }).toObject();
    const a = saju.calc({ cal: 'solar', y, m, d, time: { h, mi } }, { shift: false });
    n2++;
    if (!(r.year === pillarName(a.year) && r.month === pillarName(a.month) && r.day === pillarName(a.day) && r.hour === pillarName(a.hour))) { bad2++; if (ex2.length < 5) ex2.push(`${stamp(y, m, d, h, mi)} 페이지 ${four(a)} / manseryeok ${r.year} ${r.month} ${r.day} ${r.hour}`); }
  }
  check(`30분 보정 없이 보는 기준으로도 ${n2.toLocaleString()}개가 같음`, bad2 === 0, ex2.join(' | '));
  const doc = saju.calc({ cal: 'solar', y: 1992, m: 10, d: 24, time: { h: 5, mi: 30 } });
  check('manseryeok 설명서의 예: 1992-10-24 05:30 = 임신년 경술월 계유일 을묘시', four(doc) === '임신년 경술월 계유일 을묘시', four(doc));
}

// ───────────────────────── ③ @fullstackfamily/manseryeok ─────────────────────────
step('③ @fullstackfamily/manseryeok 1.3.0 과 맞춰 보기(년주·월주·일주)');
{
  const rand = rng(4242);
  let n = 0;
  let bad = 0;
  const ex = [];
  for (let i = 0; i < 40000; i++) {
    const y = 1962 + Math.floor(rand() * 65);
    if (y === 1987 || y === 1988) continue;
    const m = 1 + Math.floor(rand() * 12);
    const d = 1 + Math.floor(rand() * daysIn(y, m));
    const h = Math.floor(rand() * 24);
    const mi = Math.floor(rand() * 60);
    if (indep(y, m, d, h, mi).nearMin < 2) continue;
    const r = FSF.calculateSaju(y, m, d, h, mi, { applyTimeCorrection: false });
    const a = saju.calc({ cal: 'solar', y, m, d, time: { h, mi } });
    n++;
    if (!(r.yearPillar === pillarName(a.year) && r.monthPillar === pillarName(a.month) && r.dayPillar === pillarName(a.day))) { bad++; if (ex.length < 5) ex.push(`${stamp(y, m, d, h, mi)} 페이지 ${four(a)} / ${r.yearPillar} ${r.monthPillar} ${r.dayPillar}`); }
  }
  check(`무작위 ${n.toLocaleString()}개: 년주·월주·일주가 같음`, bad === 0, bad ? `${bad}개 다름: ${ex.join(' | ')}` : '다른 것 0개');
}

// ───────────────────────── 음력 ─────────────────────────
step('음력 → 양력: korean-lunar-calendar ↔ manseryeok ↔ @fullstackfamily (모두 한국천문연구원 자료 기준)');
{
  let n = 0;
  let badM = 0;
  let badF = 0;
  let cn = 0;
  const ex = [];
  const cnEx = [];
  const { Lunar } = require('../js/vendor/lunar.js');
  for (let y = 1920; y <= 2026; y++) {
    for (let m = 1; m <= 12; m++) {
      for (const leap of [false, true]) {
        const len = saju.lunarMonthDays(y, m, leap);
        if (!len) continue;
        for (let d = 1; d <= len; d++) {
          const a = saju.lunarToSolar(y, m, d, leap);
          n++;
          let b = null;
          try { b = MS.lunarToSolar(y, m, d, leap); } catch { b = null; }
          if (!b || b.year !== a.y || b.month !== a.m || b.day !== a.d) { badM++; if (ex.length < 5) ex.push(`음력 ${y}-${m}-${d}${leap ? '(윤)' : ''} → ${a.y}-${a.m}-${a.d} / manseryeok ${b ? `${b.year}-${b.month}-${b.day}` : '없음'}`); }
          let c = null;
          try { c = FSF.lunarToSolar(y, m, d, leap); } catch { c = null; }
          const cs = c && (c.solar || c);
          if (!cs || cs.year !== a.y || cs.month !== a.m || cs.day !== a.d) { badF++; if (ex.length < 8) ex.push(`음력 ${y}-${m}-${d}${leap ? '(윤)' : ''} → ${a.y}-${a.m}-${a.d} / fullstackfamily ${JSON.stringify(cs)}`); }
          // 참고: 중국 음력(lunar-javascript)으로 바꾸면 날짜가 달라지는 날
          try {
            const s = Lunar.fromYmd(y, leap ? -m : m, d).getSolar();
            if (s.getYear() !== a.y || s.getMonth() !== a.m || s.getDay() !== a.d) { cn++; if (cnEx.length < 3) cnEx.push(`음력 ${y}-${m}-${d}${leap ? '(윤)' : ''}: 한국 ${a.y}-${a.m}-${a.d} / 중국 ${s.getYear()}-${s.getMonth()}-${s.getDay()}`); }
          } catch { cn++; }
        }
      }
    }
  }
  check(`음력 1920~2026년의 모든 날 ${n.toLocaleString()}개: manseryeok 의 변환과 같음`, badM === 0, badM ? `${badM}개 다름: ${ex.join(' | ')}` : '다른 것 0개');
  check('같은 날들이 @fullstackfamily/manseryeok 의 변환과도 같음', badF === 0, badF ? `${badF}개 다름: ${ex.join(' | ')}` : '다른 것 0개');
  console.log(`    (참고) 중국 음력으로 바꾸면 날짜가 달라지는 날이 ${cn.toLocaleString()}개 있다 → 음력 변환에는 한국 음력 라이브러리를 쓴다. 예: ${cnEx.join(' | ')}`);
  const fix = [
    [[2024, 1, 1, false], '2024-2-10', '2024년 설날'],
    [[2025, 8, 15, false], '2025-10-6', '2025년 추석'],
    [[2026, 1, 1, false], '2026-2-17', '2026년 설날'],
    [[2023, 2, 1, true], '2023-3-22', '2023년 윤2월 1일'],
    [[2020, 4, 1, true], '2020-5-23', '2020년 윤4월 1일'],
    [[1988, 8, 15, false], '1988-9-25', '1988년 추석'],
  ];
  for (const [arg, want, label] of fix) {
    const s = saju.lunarToSolar(...arg);
    check(`${label} = 양력 ${want}`, !!s && `${s.y}-${s.m}-${s.d}` === want, s ? `${s.y}-${s.m}-${s.d}` : '없음');
  }
  check('윤달이 없는 달에 윤달을 고르면 받지 않음(2024년 윤1월)', saju.calc({ cal: 'lunar', y: 2024, m: 1, d: 1, leap: true, time: null }).err === 'leap');
  check('없는 날짜는 받지 않음(양력 2월 30일 · 음력 30일이 없는 달)', saju.calc({ cal: 'solar', y: 1995, m: 2, d: 30, time: null }).err === 'date' && [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].some((m) => saju.lunarMonthDays(1995, m, false) === 29 && saju.calc({ cal: 'lunar', y: 1995, m, d: 30, time: null }).err === 'lunar'));
  const lu = saju.calc({ cal: 'lunar', y: 1992, m: 9, d: 29, time: { h: 5, mi: 30 } });
  check('음력 1992-09-29 05:30 = 양력 1992-10-24 와 같은 사주', four(lu) === '임신년 경술월 계유일 을묘시' && lu.solar.m === 10 && lu.solar.d === 24, four(lu));
}

// ───────────────────────── ④ 알려진 값 · 시주 경계 ─────────────────────────
step('④ 알려진 값 · 시주 경계 · 시간 모름');
{
  const t = (y, m, d, h, mi) => four(saju.calc({ cal: 'solar', y, m, d, time: h == null ? null : { h, mi } }));
  check('2000-01-01 12:00 = 기묘년 병자월 무오일 무오시', t(2000, 1, 1, 12, 0) === '기묘년 병자월 무오일 무오시', t(2000, 1, 1, 12, 0));
  check('2024-01-01 = 갑자일 (계묘년 갑자월)', t(2024, 1, 1, null) === '계묘년 갑자월 갑자일 시 모름', t(2024, 1, 1, null));
  check('2024-02-10(설날) 낮 12시 = 갑진년 병인월 갑진일 경오시', t(2024, 2, 10, 12, 0) === '갑진년 병인월 갑진일 경오시', t(2024, 2, 10, 12, 0));
  check('2027-02-04 12:00(입춘 뒤) = 정미년', t(2027, 2, 4, 12, 0).startsWith('정미년 임인월'), t(2027, 2, 4, 12, 0));
  check('2027-02-04 09:00(입춘 전) = 병오년', t(2027, 2, 4, 9, 0).startsWith('병오년 신축월'), t(2027, 2, 4, 9, 0));
  // 시주 경계(지금의 한국 표준시): 자시 23:30~01:29, 축시 01:30~03:29 …
  const hourOf = (h, mi) => { const r = saju.calc({ cal: 'solar', y: 1995, m: 6, d: 15, time: { h, mi } }); return BRANCHES[r.hour.branch]; };
  const table = [[23, 29, '해'], [23, 30, '자'], [0, 0, '자'], [1, 29, '자'], [1, 30, '축'], [3, 30, '인'], [5, 30, '묘'], [7, 30, '진'], [9, 30, '사'], [11, 29, '사'], [11, 30, '오'], [13, 30, '미'], [15, 30, '신'], [17, 30, '유'], [19, 30, '술'], [21, 30, '해']];
  check('시주 경계: 자시 23:30~01:29 · 축시 01:30~ … 해시 21:30~23:29', table.every(([h, mi, b]) => hourOf(h, mi) === b), table.map(([h, mi, b]) => `${pad(h)}:${pad(mi)} ${hourOf(h, mi)}${hourOf(h, mi) === b ? '' : `(기대 ${b})`}`).join(' '));
  // 야자시: 1995-06-15(을해년 임오월 …) 23:40 → 일주는 15일 그대로, 시주 천간은 16일 기준
  const d15 = saju.calc({ cal: 'solar', y: 1995, m: 6, d: 15, time: { h: 12, mi: 0 } });
  const late = saju.calc({ cal: 'solar', y: 1995, m: 6, d: 15, time: { h: 23, mi: 40 } });
  const d16 = saju.calc({ cal: 'solar', y: 1995, m: 6, d: 16, time: { h: 0, mi: 10 } });
  check('밤 11시 40분(야자시): 일주는 그날, 시주는 다음 날 자시와 같음', pillarIndex(late.day) === pillarIndex(d15.day) && pillarIndex(late.hour) === pillarIndex(d16.hour) && pillarIndex(d16.day) === (pillarIndex(d15.day) + 1) % 60, `15일 낮 ${four(d15)} / 15일 23:40 ${four(late)} / 16일 00:10 ${four(d16)}`);
  // 서머타임: 1988-07-01 10:20(벽시계) = 표준시 09:20 → 30분 당겨 08:50 = 진시
  const dst = saju.calc({ cal: 'solar', y: 1988, m: 7, d: 1, time: { h: 10, mi: 20 } });
  const noDst = saju.calc({ cal: 'solar', y: 1989, m: 7, d: 1, time: { h: 10, mi: 20 } });
  check('서머타임 중(1988-07-01 10:20)은 한 시간을 빼고 본다: 진시 / 1989년 같은 시각은 사시', BRANCHES[dst.hour.branch] === '진' && dst.dst === true && BRANCHES[noDst.hour.branch] === '사' && noDst.dst === false, `${four(dst)} / ${four(noDst)}`);
  const unk = saju.calc({ cal: 'solar', y: 1995, m: 6, d: 15, time: null });
  check('시간 모름: 시주 없이 세 기둥만, 오행은 여섯 글자', unk.ok && unk.hour === null && unk.elements.reduce((a, b) => a + b, 0) === 6 && d15.elements.reduce((a, b) => a + b, 0) === 8, `${four(unk)} · 오행 ${unk.elements.join('/')}`);
  const edge = saju.calc({ cal: 'solar', y: 2024, m: 2, d: 4, time: null });
  check('시간 모름 + 절기가 바뀌는 날(2024-02-04)은 따로 알려 줌', edge.edge === true && unk.edge === false, four(edge));
  // 일주: 1920~2026년 모든 날을 율리우스일 셈과 견준다
  let n = 0;
  let bad = 0;
  for (let ms = Date.UTC(1920, 0, 1); ms <= Date.UTC(2026, 11, 31); ms += 86400000) {
    const x = new Date(ms);
    const [y, m, d] = [x.getUTCFullYear(), x.getUTCMonth() + 1, x.getUTCDate()];
    const a = saju.calc({ cal: 'solar', y, m, d, time: null });
    n++;
    if (pillarIndex(a.day) !== (jdn(y, m, d) + 49) % 60) bad++;
  }
  check(`일주: 1920-01-01 ~ 2026-12-31 모든 날 ${n.toLocaleString()}개가 율리우스일 셈과 같음`, bad === 0, `다른 날 ${bad}개`);
}

console.log('\n──────── 결과 ────────');
console.log(`통과 ${lines.length - failed} / 실패 ${failed}`);
process.exit(failed ? 1 : 0);

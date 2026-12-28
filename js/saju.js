// 사주팔자 계산. 휴대폰 안에서만 돌고, 여기서 다루는 생년월일·시간은 어디로도 보내지 않는다.
//
// 계산은 함께 넣은 만세력 라이브러리가 한다(js/vendor):
//   - lunar-javascript(Solar/Lunar): 년주(입춘 시각 기준) · 월주(절기 시각 기준) · 일주 · 시주
//   - korean-lunar-calendar(한국천문연구원 음양력): 음력 생일 → 양력
// 여기서는 한국 시각을 라이브러리가 쓰는 기준으로 옮겨 주고, 나온 한자를 한글로 바꾼다.
//
// 기준(README '사주 계산 기준'에도 적어 둠)
//   1) 년주·월주: 태어난 순간을 절대 시각(UTC)으로 바꿔 입춘·절기 시각과 견준다. 라이브러리의 절기 시각은 동경 120도(UTC+8) 기준이라 그 시각으로 옮겨 넣는다.
//   2) 일주: 태어난 날(서머타임을 뺀 표준시 날짜). 밤 12시에 날이 바뀐다.
//   3) 시주: 우리나라 표준시(동경 135도)는 실제 해 시각보다 30분쯤 빠르다. 그래서 자시는 23:30~01:29, 축시는 01:30~03:29 … 로 본다.
//      23:30~23:59(야자시)는 일주는 그날 그대로, 시주의 천간은 다음 날 기준이다.
//   4) 서머타임(1948~51, 1955~60, 1987~88)과 동경 127.5도 표준시(1954~61)는 브라우저의 Asia/Seoul 시간대 정보로 바로잡는다.

const GAN_HANJA = '甲乙丙丁戊己庚辛壬癸';
const ZHI_HANJA = '子丑寅卯辰巳午未申酉戌亥';
export const STEMS = ['갑', '을', '병', '정', '무', '기', '경', '신', '임', '계'];
export const BRANCHES = ['자', '축', '인', '묘', '진', '사', '오', '미', '신', '유', '술', '해'];
/** 오행: 0 나무 · 1 불 · 2 흙 · 3 쇠 · 4 물 */
export const ELEMENTS = ['나무', '불', '흙', '쇠', '물'];
export const STEM_ELEMENT = [0, 0, 1, 1, 2, 2, 3, 3, 4, 4];
export const BRANCH_ELEMENT = [4, 2, 0, 0, 2, 1, 1, 2, 3, 3, 2, 4];
/** 계절: 0 봄 · 1 여름 · 2 가을 · 3 겨울 (월지 기준: 인묘진 · 사오미 · 신유술 · 해자축) */
export const SEASONS = ['봄', '여름', '가을', '겨울'];
export const BRANCH_SEASON = [3, 3, 0, 0, 0, 1, 1, 1, 2, 2, 2, 3];

export const YEAR_MIN = 1920;
export const YEAR_MAX = 2027;

const MIN = 60000;
const pad = (n) => String(n).padStart(2, '0');

/** 한자 간지(두 글자) → { stem, branch } */
function parseGanZhi(gz) {
  const stem = GAN_HANJA.indexOf(gz[0]);
  const branch = ZHI_HANJA.indexOf(gz[1]);
  if (stem < 0 || branch < 0) throw new Error('간지를 읽지 못했어요');
  return { stem, branch };
}
/** { stem, branch } → '갑자' */
export const pillarName = (p) => STEMS[p.stem] + BRANCHES[p.branch];
/** { stem, branch } → 0~59 (갑자 = 0) */
export const pillarIndex = (p) => {
  for (let i = p.stem; i < 60; i += 10) if (i % 12 === p.branch) return i;
  return -1;
};

let seoulFmt = null;
/** 그 순간(UTC ms) 서울의 벽시계가 UTC보다 몇 분 앞서는지. 시간대 정보를 못 쓰는 브라우저면 540(지금의 한국 표준시). */
function seoulOffset(utcMs) {
  try {
    seoulFmt = seoulFmt || new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Seoul', hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' });
    const p = {};
    for (const x of seoulFmt.formatToParts(new Date(utcMs))) p[x.type] = Number(x.value);
    const wall = Date.UTC(p.year, p.month - 1, p.day, p.hour % 24, p.minute, p.second);
    return Math.round((wall - Math.floor(utcMs / 1000) * 1000) / MIN);
  } catch {
    return 540;
  }
}

/** 서울 벽시계(y-m-d h:mi) → { utc: 절대 시각(ms), offset: 그때 벽시계가 UTC보다 앞선 분 } */
function seoulToUtc(y, m, d, h, mi) {
  const wall = Date.UTC(y, m - 1, d, h, mi);
  let offset = seoulOffset(wall - 540 * MIN);
  offset = seoulOffset(wall - offset * MIN); // 시간대가 바뀌는 경계 근처를 한 번 더 맞춘다
  return { utc: wall - offset * MIN, offset };
}

/** 서머타임을 뺀 표준시가 UTC보다 앞선 분: 지금의 한국 표준시 540, 동경 127.5도 표준시(1908~11, 1954~61) 510 */
const standardOffset = (offset) => (offset >= 600 ? 540 : offset === 570 ? 510 : offset);

function validSolar(y, m, d) {
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}

/** UTC ms를 '그 숫자 그대로의 달력'으로 읽는다(시간대 계산을 직접 하려고 UTC 접근자만 쓴다). */
function parts(ms) {
  const t = new Date(ms);
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate(), h: t.getUTCHours(), mi: t.getUTCMinutes(), s: t.getUTCSeconds() };
}

/** 시지(0 자 ~ 11 해)가 가리키는 시간대 글자. shift: 30(지금의 한국 표준시) 또는 0 */
export function hourRange(branch, shift = 30) {
  const from = ((branch * 120 - 60 + shift) + 1440) % 1440;
  const to = (from + 119) % 1440;
  const f = (x) => `${pad(Math.floor(x / 60))}:${pad(x % 60)}`;
  return `${f(from)}~${f(to)}`;
}

/**
 * 계산기를 만든다. libs: { Solar, KoreanLunarCalendar } (브라우저에서는 window에서, 확인 스크립트에서는 require로 넣는다)
 */
export function makeSaju(libs) {
  const { Solar, KoreanLunarCalendar } = libs;

  /** 음력 → 양력(한국 음력 기준). 없는 날짜면 null */
  function lunarToSolar(y, m, d, leap) {
    const c = new KoreanLunarCalendar();
    if (!c.setLunarDate(y, m, d, !!leap)) return null;
    const s = c.getSolarCalendar();
    // 윤달이 아닌 달에 '윤달'을 고르면 라이브러리가 평달로 돌려주는 경우가 있어, 되돌려 확인한다
    const back = new KoreanLunarCalendar();
    back.setSolarDate(s.year, s.month, s.day);
    const l = back.getLunarCalendar();
    if (l.year !== y || l.month !== m || l.day !== d || !!l.intercalation !== !!leap) return null;
    return { y: s.year, m: s.month, d: s.day };
  }

  /** 양력 → 음력(결과 화면에 같이 보여 주는 용도) */
  function solarToLunar(y, m, d) {
    const c = new KoreanLunarCalendar();
    if (!c.setSolarDate(y, m, d)) return null;
    const l = c.getLunarCalendar();
    return { y: l.year, m: l.month, d: l.day, leap: !!l.intercalation };
  }

  /** 절대 시각(UTC ms)의 년주·월주. 라이브러리의 절기 시각이 UTC+8 기준이라 그 시각으로 옮겨서 묻는다. */
  function yearMonthAt(utc) {
    const b = parts(utc + 480 * MIN);
    const lunar = Solar.fromYmdHms(b.y, b.m, b.d, b.h, b.mi, b.s).getLunar();
    return { year: parseGanZhi(lunar.getYearInGanZhiExact()), month: parseGanZhi(lunar.getMonthInGanZhiExact()) };
  }

  /**
   * 사주를 계산한다.
   * input: { cal: 'solar' | 'lunar', y, m, d, leap?: boolean, time: null | { h, mi } }
   * opts.shift: false 면 30분 보정 없이 벽시계 시각 그대로 시주를 본다(교차 검증용)
   * 돌려주는 값: { ok: true, solar, lunar, year, month, day, hour|null, elements[5], season, edge, hourText } 또는 { ok: false, err }
   */
  function calc(input, opts = {}) {
    const y = Number(input.y);
    const m = Number(input.m);
    const d = Number(input.d);
    if (![y, m, d].every(Number.isInteger) || y < YEAR_MIN || y > YEAR_MAX || m < 1 || m > 12 || d < 1 || d > 31) return { ok: false, err: 'date' };
    let solar;
    if (input.cal === 'lunar') {
      solar = lunarToSolar(y, m, d, !!input.leap);
      if (!solar) return { ok: false, err: input.leap ? 'leap' : 'lunar' };
    } else {
      if (!validSolar(y, m, d)) return { ok: false, err: 'date' };
      solar = { y, m, d };
    }
    const known = !!input.time && Number.isInteger(input.time.h) && Number.isInteger(input.time.mi) && input.time.h >= 0 && input.time.h < 24 && input.time.mi >= 0 && input.time.mi < 60;
    // 시간을 모르면 낮 12시로 년주·월주를 본다(절기가 바뀌는 날이면 edge로 알려 준다)
    const h = known ? input.time.h : 12;
    const mi = known ? input.time.mi : 0;
    const { utc, offset } = seoulToUtc(solar.y, solar.m, solar.d, h, mi);
    const std = standardOffset(offset);
    const shift = opts.shift === false ? 0 : Math.max(0, Math.min(30, std - 510)); // 표준시가 실제 해 시각보다 앞선 분
    const ym = yearMonthAt(utc);
    // 일주: 표준시 날짜(서머타임 중 밤 12시~1시에 태어났으면 전날)
    const sd = parts(utc + std * MIN);
    const day = parseGanZhi(Solar.fromYmdHms(sd.y, sd.m, sd.d, 12, 0, 0).getLunar().getDayInGanZhi());
    let hour = null;
    let hourText = '';
    if (known) {
      // 시주: 30분 당긴 시각으로 라이브러리에 묻는다. 23시 이후(야자시)는 라이브러리가 다음 날 일간으로 천간을 정한다.
      const lt = parts(utc + (std - shift) * MIN);
      hour = parseGanZhi(Solar.fromYmdHms(lt.y, lt.m, lt.d, lt.h, lt.mi, 0).getLunar().getTimeInGanZhi());
      hourText = hourRange(hour.branch, shift);
    }
    let edge = false;
    if (!known) {
      // 그날 0시와 24시의 년주·월주가 다르면 절기가 바뀌는 날이다
      const a = yearMonthAt(seoulToUtc(solar.y, solar.m, solar.d, 0, 0).utc);
      const b = yearMonthAt(seoulToUtc(solar.y, solar.m, solar.d, 23, 59).utc);
      edge = pillarIndex(a.year) !== pillarIndex(b.year) || pillarIndex(a.month) !== pillarIndex(b.month);
    }
    const elements = [0, 0, 0, 0, 0];
    for (const p of [ym.year, ym.month, day, hour]) {
      if (!p) continue;
      elements[STEM_ELEMENT[p.stem]]++;
      elements[BRANCH_ELEMENT[p.branch]]++;
    }
    return {
      ok: true,
      solar,
      lunar: solarToLunar(solar.y, solar.m, solar.d),
      year: ym.year,
      month: ym.month,
      day,
      hour,
      hourText,
      elements,
      season: BRANCH_SEASON[ym.month.branch],
      edge,
      dst: offset !== std,
    };
  }

  /** 그 음력 달에 윤달이 있는지(입력 화면에서 '윤달' 칸을 보여 줄지 정한다) */
  const hasLeapMonth = (y, m) => !!lunarToSolar(y, m, 1, true);
  /** 그 음력 달의 날 수(29 또는 30). 없는 달이면 0 */
  function lunarMonthDays(y, m, leap) {
    if (!lunarToSolar(y, m, 1, leap)) return 0;
    return lunarToSolar(y, m, 30, leap) ? 30 : 29;
  }

  return { calc, lunarToSolar, solarToLunar, hasLeapMonth, lunarMonthDays };
}

/** 브라우저용: play.html 이 js/vendor 의 두 파일을 먼저 불러 둔다. */
export function browserSaju() {
  if (!window.Solar || !window.KoreanLunarCalendar) return null;
  return makeSaju({ Solar: window.Solar, KoreanLunarCalendar: window.KoreanLunarCalendar });
}

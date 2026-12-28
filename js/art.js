// 카드에 넣는 그림(인라인 SVG). 동물 12종 × 색 5가지, 꽃 10종, 계절 4종.
// 모두 같은 굵기의 남색 테두리 + 납작한 색으로 그려 한 벌처럼 보이게 한다. 바깥 파일이나 글꼴은 쓰지 않는다.

const LINE = '#27304d';
const S = `stroke="${LINE}" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"`;
const S2 = `stroke="${LINE}" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"`;
const NO = `fill="none" ${S}`;
const PINK = '#ff9aaa';
const GREEN = '#5bb784';
const GREEN_D = '#3f9a6b';

/** 동물 색 5가지: 푸른 · 붉은 · 노란 · 하얀 · 검은 (일간의 오행 순서) */
export const PALETTES = [
  { body: '#62aae8', shade: '#3f86c9', light: '#e1effc', eye: LINE, mark: '#2f6fb0', bg: '#e3f0fb' },
  { body: '#ec6a55', shade: '#c9442f', light: '#fde3db', eye: LINE, mark: '#a93320', bg: '#fde6df' },
  { body: '#f6c853', shade: '#dea422', light: '#fdf3cf', eye: LINE, mark: '#b98312', bg: '#fdf3d3' },
  { body: '#ffffff', shade: '#d9d2c3', light: '#f3eadb', eye: LINE, mark: '#8f96aa', bg: '#dfeceb' },
  { body: '#474e66', shade: '#2e3448', light: '#b9c0d4', eye: '#ffffff', mark: '#9aa2ba', bg: '#e3e6f0' },
];

const eye = (x, y, c, r = 3.6) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${c}"/>${c === LINE ? `<circle cx="${x + 1.2}" cy="${y - 1.3}" r="1.1" fill="#fff"/>` : ''}`;
const eyes = (x1, x2, y, c, r) => eye(x1, y, c, r) + eye(x2, y, c, r);
const cheeks = (x1, x2, y, r = 5) => `<ellipse cx="${x1}" cy="${y}" rx="${r}" ry="${r * 0.7}" fill="${PINK}" opacity="0.55"/><ellipse cx="${x2}" cy="${y}" rx="${r}" ry="${r * 0.7}" fill="${PINK}" opacity="0.55"/>`;
/** 왼쪽에 그린 조각을 오른쪽에도 뒤집어 그린다 */
const both = (svg) => `${svg}<g transform="translate(120 0) scale(-1 1)">${svg}</g>`;

const ANIMALS = [
  // 쥐
  (p) => `${both(`<circle cx="30" cy="36" r="17" fill="${p.body}" ${S}/><circle cx="30" cy="36" r="9.5" fill="${PINK}" opacity="0.75"/>`)}
    <ellipse cx="60" cy="70" rx="36" ry="31" fill="${p.body}" ${S}/>
    ${both(`<path d="M38 77 L21 73 M38 82 L21 86" ${NO} stroke-width="2.2"/>`)}
    ${eyes(46, 74, 65, p.eye)}${cheeks(37, 83, 74, 4.5)}
    <rect x="55.5" y="83" width="9" height="8" rx="2" fill="#fff" ${S2}/>
    <path d="M52 82 Q60 88 68 82" ${NO}/>
    <ellipse cx="60" cy="76" rx="4.8" ry="3.8" fill="${PINK}" ${S2}/>`,
  // 소
  (p) => `${both(`<path d="M37 42 Q20 38 22 16 Q30 30 46 32 Z" fill="#f7e9c6" ${S}/><ellipse cx="22" cy="60" rx="12" ry="7.5" transform="rotate(-18 22 60)" fill="${p.shade}" ${S}/>`)}
    <ellipse cx="60" cy="66" rx="34" ry="32" fill="${p.body}" ${S}/>
    <path d="M49 39 Q60 27 71 39 Q60 46 49 39 Z" fill="${p.shade}" ${S2}/>
    <ellipse cx="60" cy="84" rx="25" ry="15.5" fill="${p.light}" ${S}/>
    <ellipse cx="51" cy="83" rx="3" ry="4.2" fill="${LINE}"/><ellipse cx="69" cy="83" rx="3" ry="4.2" fill="${LINE}"/>
    <path d="M53 91 Q60 95 67 91" ${NO} stroke-width="2.4"/>
    ${eyes(45, 75, 60, p.eye)}`,
  // 호랑이
  (p) => `${both(`<circle cx="31" cy="36" r="13.5" fill="${p.body}" ${S}/><circle cx="31" cy="36" r="6.5" fill="${p.light}"/>`)}
    <ellipse cx="60" cy="68" rx="37" ry="33" fill="${p.body}" ${S}/>
    <path d="M60 36 L55.5 48 L60 52 L64.5 48 Z" fill="${p.mark}"/>
    ${both(`<path d="M46 38 L47 49 L52.5 46.5 Z M24.5 62 L37 65.5 L24.5 70 Z M27 77 L38 77.5 L30 85 Z" fill="${p.mark}"/>`)}
    <ellipse cx="60" cy="82" rx="17" ry="12.5" fill="${p.light}"/>
    <path d="M54.5 75.5 H65.5 L60 82 Z" fill="${PINK}" ${S2}/>
    <path d="M60 82 V86 M60 86 Q55 91 50.5 87 M60 86 Q65 91 69.5 87" ${NO} stroke-width="2.4"/>
    ${eyes(45, 75, 63, p.eye)}${cheeks(34, 86, 74, 4.5)}`,
  // 토끼
  (p) => `${both(`<ellipse cx="44" cy="31" rx="10.5" ry="26" transform="rotate(-9 44 31)" fill="${p.body}" ${S}/><ellipse cx="44" cy="33" rx="4.8" ry="17" transform="rotate(-9 44 33)" fill="${PINK}" opacity="0.75"/>`)}
    <ellipse cx="60" cy="77" rx="34" ry="29" fill="${p.body}" ${S}/>
    ${eyes(46, 74, 72, p.eye)}${cheeks(36, 84, 82)}
    <path d="M56.5 78 H63.5 L60 82.5 Z" fill="${PINK}" ${S2}/>
    <path d="M60 82.5 V85 M60 85 Q56 90 52 86.5 M60 85 Q64 90 68 86.5" ${NO} stroke-width="2.4"/>`,
  // 용
  (p) => `${both(`<path d="M42 42 Q31 28 33 12 Q38 19 42 23 Q41 14 45 9 Q52 24 50 42 Z" fill="#f6c853" ${S}/><path d="M27 58 L12 50 L17 62 L8 67 L18 71 L13 80 L28 74 Z" fill="${p.shade}" ${S}/>`)}
    <ellipse cx="60" cy="62" rx="33" ry="29" fill="${p.body}" ${S}/>
    <ellipse cx="60" cy="83" rx="25" ry="15.5" fill="${p.light}" ${S}/>
    ${both(`<path d="M37 85 Q21 87 15 74" ${NO} stroke-width="2.6"/><path d="M39 50 Q45 45 52 49" ${NO} stroke-width="2.6"/>`)}
    <circle cx="52" cy="79" r="2.6" fill="${LINE}"/><circle cx="68" cy="79" r="2.6" fill="${LINE}"/>
    <path d="M49 88 Q60 96 71 88" ${NO} stroke-width="2.6"/>
    ${eyes(46, 74, 59, p.eye)}`,
  // 뱀
  (p) => `<ellipse cx="60" cy="100" rx="43" ry="13" fill="${p.body}" ${S}/>
    <ellipse cx="60" cy="88" rx="33" ry="12" fill="${p.body}" ${S}/>
    <ellipse cx="60" cy="77" rx="23" ry="10.5" fill="${p.body}" ${S}/>
    <circle cx="34" cy="100" r="3" fill="${p.light}"/><circle cx="60" cy="103" r="3" fill="${p.light}"/><circle cx="86" cy="100" r="3" fill="${p.light}"/><circle cx="46" cy="89" r="2.6" fill="${p.light}"/><circle cx="74" cy="89" r="2.6" fill="${p.light}"/>
    <path d="M47 50 Q42 66 49 78 H71 Q78 66 73 50 Z" fill="${p.body}" ${S}/>
    <ellipse cx="60" cy="44" rx="25" ry="21" fill="${p.body}" ${S}/>
    ${eyes(50, 70, 41, p.eye)}${cheeks(41, 79, 50, 4.5)}
    <path d="M60 55 V66 M60 66 L55.5 72 M60 66 L64.5 72" fill="none" stroke="#e5483a" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M52 52 Q60 58 68 52" ${NO} stroke-width="2.6"/>`,
  // 말
  (p) => `<path d="M82 30 Q102 42 98 78 Q88 72 82 58 Z" fill="${p.shade}" ${S}/>
    ${both(`<path d="M42 30 L37 9 L53 22 Z" fill="${p.body}" ${S}/>`)}
    <path d="M60 20 C38 20 30 38 32 60 C33 72 36 82 40 90 C44 99 52 104 60 104 C68 104 76 99 80 90 C84 82 87 72 88 60 C90 38 82 20 60 20 Z" fill="${p.body}" ${S}/>
    <path d="M48 22 Q60 12 74 23 Q72 38 62 45 Q50 38 48 22 Z" fill="${p.shade}" ${S}/>
    <ellipse cx="60" cy="89" rx="21" ry="15" fill="${p.light}" ${S}/>
    <ellipse cx="52" cy="87" rx="2.6" ry="3.8" fill="${LINE}"/><ellipse cx="68" cy="87" rx="2.6" ry="3.8" fill="${LINE}"/>
    <path d="M53 96 Q60 100 67 96" ${NO} stroke-width="2.4"/>
    ${eyes(44, 76, 60, p.eye)}${cheeks(40, 80, 70, 4.5)}`,
  // 양
  (p) => `<g fill="${p.body}" ${S}><circle cx="60" cy="28" r="16"/><circle cx="38" cy="35" r="15"/><circle cx="82" cy="35" r="15"/><circle cx="24" cy="54" r="14"/><circle cx="96" cy="54" r="14"/><circle cx="27" cy="76" r="14"/><circle cx="93" cy="76" r="14"/><circle cx="42" cy="93" r="14"/><circle cx="78" cy="93" r="14"/><circle cx="60" cy="98" r="13"/></g>
    <circle cx="60" cy="62" r="36" fill="${p.body}"/>
    ${both(`<ellipse cx="27" cy="66" rx="11" ry="6.5" transform="rotate(-24 27 66)" fill="${p.light}" ${S}/>`)}
    <ellipse cx="60" cy="71" rx="24" ry="26" fill="${p.light}" ${S}/>
    <g fill="${p.body}" ${S}><circle cx="47" cy="47" r="9.5"/><circle cx="73" cy="47" r="9.5"/><circle cx="60" cy="43" r="11"/></g>
    <circle cx="60" cy="48" r="9" fill="${p.body}"/><circle cx="50" cy="50" r="6" fill="${p.body}"/><circle cx="70" cy="50" r="6" fill="${p.body}"/>
    ${eyes(50, 70, 69, LINE)}${cheeks(44, 76, 78, 4.5)}
    <path d="M56.5 77 H63.5 L60 81.5 Z" fill="${PINK}" ${S2}/>
    <path d="M60 81.5 V84 M60 84 Q56 88 53 85 M60 84 Q64 88 67 85" ${NO} stroke-width="2.4"/>`,
  // 원숭이
  (p) => `${both(`<circle cx="21" cy="64" r="12.5" fill="${p.body}" ${S}/><circle cx="21" cy="64" r="6" fill="${p.light}"/>`)}
    <circle cx="60" cy="62" r="36" fill="${p.body}" ${S}/>
    <path d="M53 28 Q60 16 67 28 Q60 33 53 28 Z" fill="${p.shade}" ${S2}/>
    <g fill="${p.light}"><circle cx="47" cy="58" r="14.5"/><circle cx="73" cy="58" r="14.5"/><ellipse cx="60" cy="76" rx="23" ry="17"/></g>
    ${eyes(48, 72, 58, LINE)}${cheeks(41, 79, 73, 4.5)}
    <circle cx="57" cy="69" r="1.5" fill="${LINE}"/><circle cx="63" cy="69" r="1.5" fill="${LINE}"/>
    <path d="M50 78 Q60 87 70 78" ${NO} stroke-width="2.6"/>`,
  // 닭
  (p) => {
    const comb = p.body === '#ec6a55' ? '#b8321f' : '#e5483a';
    return `<g fill="${comb}" ${S}><circle cx="47" cy="27" r="8.5"/><circle cx="73" cy="27" r="8.5"/><circle cx="60" cy="20" r="10"/></g>
    <circle cx="60" cy="27" r="8" fill="${comb}"/>
    <circle cx="60" cy="63" r="35" fill="${p.body}" ${S}/>
    <path d="M54 80 Q50 95 60 95 Q70 95 66 80 Z" fill="${comb}" ${S}/>
    <path d="M49 67 H71 L60 81 Z" fill="#f59e2a" ${S}/>
    <path d="M51.5 70.5 H68.5" ${NO} stroke-width="2"/>
    ${eyes(45, 75, 58, p.eye)}${cheeks(35, 85, 69)}`;
  },
  // 개
  (p) => `${both(`<path d="M32 38 Q13 42 15 74 Q17 85 26 82 Q35 78 37 54 Z" fill="${p.shade}" ${S}/>`)}
    <ellipse cx="60" cy="64" rx="34" ry="32" fill="${p.body}" ${S}/>
    <ellipse cx="46" cy="49" rx="4.2" ry="2.6" fill="${p.light}"/><ellipse cx="74" cy="49" rx="4.2" ry="2.6" fill="${p.light}"/>
    <ellipse cx="60" cy="80" rx="19" ry="14" fill="${p.light}"/>
    <path d="M55 86 Q60 97 65 86 Z" fill="${PINK}" ${S2}/>
    <path d="M60 77 V83 M60 83 Q54 89 49 84.5 M60 83 Q66 89 71 84.5" ${NO} stroke-width="2.4"/>
    <ellipse cx="60" cy="73.5" rx="6.2" ry="4.6" fill="${LINE}"/>
    ${eyes(46, 74, 60, p.eye)}${cheeks(35, 85, 72, 4.5)}`,
  // 돼지
  (p) => `${both(`<path d="M31 45 L24 21 L50 32 Z" fill="${p.body}" ${S}/><path d="M32 39 L29 28 L41 33 Z" fill="${PINK}" opacity="0.7"/>`)}
    <ellipse cx="60" cy="66" rx="37" ry="33" fill="${p.body}" ${S}/>
    <ellipse cx="60" cy="75" rx="17" ry="12.5" fill="${p.light}" ${S}/>
    <ellipse cx="54" cy="75" rx="2.7" ry="4.2" fill="${LINE}"/><ellipse cx="66" cy="75" rx="2.7" ry="4.2" fill="${LINE}"/>
    <path d="M53 91 Q60 95 67 91" ${NO} stroke-width="2.4"/>
    ${eyes(43, 77, 59, p.eye)}${cheeks(33, 87, 74)}`,
];

const wrap = (cls, bg, inner, label) => `<svg class="art ${cls}" viewBox="0 0 120 120" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${label}"><circle cx="60" cy="60" r="58" fill="${bg}"/>${inner}</svg>`;

/** 동물 그림. i = 60갑자 번호(일주): 색은 일간의 오행, 동물은 일지 */
export function animalSvg(i, label = '') {
  const p = PALETTES[Math.floor((i % 10) / 2)];
  return wrap('art-animal', p.bg, ANIMALS[i % 12](p), label);
}

// ───────────────────────── 꽃 ─────────────────────────
/** 가운데(cx, cy)를 둘러 꽃잎 n장을 돌려 그린다. d = 가운데에서 꽃잎 중심까지 */
const ring = (n, cx, cy, d, rx, ry, fill, rot = 0, st = S2) => Array.from({ length: n }, (_, k) => `<ellipse cx="${cx}" cy="${cy - d}" rx="${rx}" ry="${ry}" fill="${fill}" ${st} transform="rotate(${(rot + (k * 360) / n).toFixed(1)} ${cx} ${cy})"/>`).join('');
const stem = (x = 60, y1 = 62, y2 = 114) => `<path d="M${x} ${y1} Q${x - 4} ${(y1 + y2) / 2} ${x} ${y2}" fill="none" stroke="${GREEN_D}" stroke-width="5" stroke-linecap="round"/>`;
const leaves = (y = 100) => `<path d="M60 ${y} Q40 ${y - 2} 34 ${y - 18} Q54 ${y - 18} 60 ${y} Z" fill="${GREEN}" ${S2}/><path d="M60 ${y - 6} Q80 ${y - 8} 86 ${y - 24} Q66 ${y - 24} 60 ${y - 6} Z" fill="${GREEN}" ${S2}/>`;

const FLOWERS = [
  // 목련
  () => `<path d="M28 114 Q44 84 60 66" fill="none" stroke="#8a5a44" stroke-width="6" stroke-linecap="round"/>
    <path d="M40 96 Q30 90 30 80" fill="none" stroke="#8a5a44" stroke-width="4" stroke-linecap="round"/><ellipse cx="29" cy="74" rx="5" ry="8" fill="#ffd9e2" ${S2}/>
    <g transform="translate(4 0)"><ellipse cx="60" cy="42" rx="10" ry="23" fill="#ffc4d3" ${S2} transform="rotate(-52 60 66)"/><ellipse cx="60" cy="42" rx="10" ry="23" fill="#ffc4d3" ${S2} transform="rotate(52 60 66)"/>
    <ellipse cx="60" cy="40" rx="11" ry="25" fill="#ffe3ea" ${S2} transform="rotate(-26 60 66)"/><ellipse cx="60" cy="40" rx="11" ry="25" fill="#ffe3ea" ${S2} transform="rotate(26 60 66)"/>
    <ellipse cx="60" cy="40" rx="11.5" ry="26" fill="#fff7f9" ${S2}/></g>`,
  // 민들레
  () => `${stem(60, 56)}<path d="M60 112 L44 108 L48 101 L36 98 L41 91 L28 86 Q44 80 60 104 Z" fill="${GREEN}" ${S2}/><path d="M60 112 L76 108 L72 101 L84 98 L79 91 L92 86 Q76 80 60 104 Z" fill="${GREEN}" ${S2}/>
    ${ring(16, 60, 44, 15, 4, 12, '#ffd23f')}${ring(11, 60, 44, 8, 3.6, 9, '#ffbf1f', 16)}<circle cx="60" cy="44" r="6" fill="#f5a623" ${S2}/>
    <g fill="#fff" stroke="${LINE}" stroke-width="1.6" stroke-linecap="round"><path d="M96 26 l0 9"/><circle cx="96" cy="23" r="4"/><path d="M104 44 l-3 8"/><circle cx="105" cy="41" r="3.2"/></g>`,
  // 해바라기
  () => `${stem(60, 66)}${leaves(104)}${ring(14, 60, 46, 23, 7, 12, '#ffb81c', 12.8)}${ring(14, 60, 46, 22, 7, 12, '#ffd23f')}
    <circle cx="60" cy="46" r="16" fill="#8a5630" ${S}/><g fill="#5f3a1e"><circle cx="54" cy="42" r="1.8"/><circle cx="62" cy="40" r="1.8"/><circle cx="67" cy="47" r="1.8"/><circle cx="58" cy="50" r="1.8"/><circle cx="52" cy="50" r="1.8"/><circle cx="64" cy="54" r="1.8"/></g>`,
  // 튤립
  () => `${stem(60, 64)}<path d="M60 112 Q32 100 34 60 Q54 76 60 112 Z" fill="${GREEN}" ${S2}/><path d="M60 112 Q88 100 86 64 Q66 78 60 112 Z" fill="${GREEN}" ${S2}/>
    <path d="M40 30 Q45 40 50 34 Q54 22 60 17 Q66 22 70 34 Q75 40 80 30 Q86 62 60 68 Q34 62 40 30 Z" fill="#f2677f" ${S}/>
    <path d="M50 34 Q46 54 60 68 Q74 54 70 34" fill="#f88aa0" ${S2}/>`,
  // 수국
  () => {
    const pts = [[60, 30], [44, 36], [76, 36], [36, 50], [52, 46], [68, 46], [84, 50], [44, 62], [60, 60], [76, 62], [52, 74], [68, 74]];
    const cols = ['#8fb4f0', '#a99bf0', '#bfd0fb'];
    const floret = ([x, y], k) => `<g fill="${cols[k % 3]}" stroke="${LINE}" stroke-width="1.6"><circle cx="${x - 4.2}" cy="${y}" r="4.6"/><circle cx="${x + 4.2}" cy="${y}" r="4.6"/><circle cx="${x}" cy="${y - 4.2}" r="4.6"/><circle cx="${x}" cy="${y + 4.2}" r="4.6"/></g><circle cx="${x}" cy="${y}" r="2" fill="#fff6c9"/>`;
    return `${stem(60, 78, 114)}<path d="M60 104 Q34 106 24 88 Q46 80 60 104 Z" fill="${GREEN}" ${S2}/><path d="M60 104 Q86 106 96 88 Q74 80 60 104 Z" fill="${GREEN}" ${S2}/>
    <circle cx="60" cy="52" r="31" fill="#9db8f2" ${S}/>${pts.map(floret).join('')}`;
  },
  // 데이지
  () => `${stem(60, 64)}${leaves(104)}${ring(12, 60, 46, 20, 6.5, 13, '#ffffff')}<circle cx="60" cy="46" r="11.5" fill="#ffcb2e" ${S}/><circle cx="56" cy="43" r="1.6" fill="#e8a40c"/><circle cx="63" cy="48" r="1.6" fill="#e8a40c"/><circle cx="62" cy="41" r="1.6" fill="#e8a40c"/>`,
  // 국화
  () => `${stem(60, 66)}${leaves(104)}${ring(18, 60, 46, 22, 4.6, 12, '#f7a531')}${ring(14, 60, 46, 14, 4.6, 10, '#fbbd4a', 12)}${ring(10, 60, 46, 7, 4, 8, '#fdd36a', 5)}<circle cx="60" cy="46" r="5" fill="#e58b1a" ${S2}/>`,
  // 장미
  () => `${stem(60, 66)}<path d="M60 96 Q42 96 36 80 Q54 78 60 96 Z" fill="${GREEN}" ${S2}/><path d="M60 88 Q78 88 84 72 Q66 70 60 88 Z" fill="${GREEN}" ${S2}/>
    <path d="M40 60 Q60 78 80 60 Q72 76 60 76 Q48 76 40 60 Z" fill="${GREEN}" ${S2}/>
    <circle cx="60" cy="44" r="27" fill="#e9546d" ${S}/>
    <path d="M36 40 Q48 60 68 62 M84 40 Q76 58 58 64" ${NO} stroke-width="2.4"/>
    <circle cx="60" cy="42" r="16" fill="#f27a8f" ${S2}/>
    <path d="M48 40 Q58 28 70 36 Q72 48 60 50 Q52 48 56 40 Q62 36 64 42" ${NO} stroke-width="2.4"/>`,
  // 연꽃
  () => `<ellipse cx="60" cy="98" rx="46" ry="11" fill="${GREEN}" ${S}/><path d="M60 98 L84 90" ${NO} stroke-width="2.4"/>
    <g fill="#ff9dbb" ${S2}><path d="M60 26 Q76 56 60 90 Q44 56 60 26 Z" transform="rotate(-58 60 90)"/><path d="M60 26 Q76 56 60 90 Q44 56 60 26 Z" transform="rotate(58 60 90)"/></g>
    <g fill="#ffb9cf" ${S2}><path d="M60 22 Q78 54 60 90 Q42 54 60 22 Z" transform="rotate(-29 60 90)"/><path d="M60 22 Q78 54 60 90 Q42 54 60 22 Z" transform="rotate(29 60 90)"/></g>
    <path d="M60 18 Q80 52 60 90 Q40 52 60 18 Z" fill="#ffd6e2" ${S2}/>
    <ellipse cx="60" cy="84" rx="9" ry="5" fill="#ffd23f" ${S2}/>`,
  // 물망초
  () => {
    const f = (x, y, r = 1) => `${ring(5, x, y, 9 * r, 7 * r, 8 * r, '#7db7f5')}<circle cx="${x}" cy="${y}" r="${5 * r}" fill="#fff"/><circle cx="${x}" cy="${y}" r="${3.2 * r}" fill="#ffd23f" ${S2}/>`;
    return `<path d="M42 50 Q46 86 58 114 M76 40 Q72 80 60 114 M66 76 Q64 96 59 114" fill="none" stroke="${GREEN_D}" stroke-width="4" stroke-linecap="round"/>
    <path d="M58 104 Q38 104 30 88 Q50 84 58 104 Z" fill="${GREEN}" ${S2}/><path d="M62 100 Q84 102 92 86 Q72 82 62 100 Z" fill="${GREEN}" ${S2}/>
    ${f(42, 46)}${f(78, 36)}${f(68, 72, 0.9)}`;
  },
];
const FLOWER_BG = ['#fdeef2', '#fdf6d8', '#fdf1cc', '#fde7ec', '#e7ecfb', '#e6f3ec', '#fdeed6', '#fde5e9', '#e2f2ef', '#e3effb'];

/** 꽃 그림. i = 일간(0 갑 ~ 9 계) */
export const flowerSvg = (i, label = '') => wrap('art-flower', FLOWER_BG[i % 10], FLOWERS[i % 10](), label);

// ───────────────────────── 계절 ─────────────────────────
const blossom = (x, y, r = 1) => `${ring(5, x, y, 6.5 * r, 5 * r, 6.5 * r, '#ffc1d3', 0, `stroke="${LINE}" stroke-width="1.8"`)}<circle cx="${x}" cy="${y}" r="${3 * r}" fill="#ffe27a"/>`;
const flake = (x, y, r) => `<g stroke="#fff" stroke-width="2.6" stroke-linecap="round"><path d="M${x - r} ${y} H${x + r} M${x - r / 2} ${y - r * 0.87} L${x + r / 2} ${y + r * 0.87} M${x + r / 2} ${y - r * 0.87} L${x - r / 2} ${y + r * 0.87}"/></g>`;
const SEASONS = [
  // 봄: 새싹과 벚꽃
  () => `<ellipse cx="60" cy="102" rx="38" ry="11" fill="#c9a26b" ${S}/>
    <path d="M60 100 Q58 80 60 62" fill="none" stroke="${GREEN_D}" stroke-width="5.5" stroke-linecap="round"/>
    <path d="M60 68 Q36 68 30 44 Q56 42 60 68 Z" fill="${GREEN}" ${S}/><path d="M60 62 Q84 60 90 36 Q64 36 60 62 Z" fill="#7fcf9f" ${S}/>
    ${blossom(28, 26)}${blossom(96, 70, 0.85)}${blossom(64, 20, 0.7)}`,
  // 여름: 해와 파도
  () => `<g stroke="#f5a623" stroke-width="4" stroke-linecap="round"><path d="M60 14 V24 M60 68 V78 M28 46 H38 M82 46 H92 M37.5 23.5 L44.5 30.5 M75.5 61.5 L82.5 68.5 M37.5 68.5 L44.5 61.5 M75.5 30.5 L82.5 23.5"/></g>
    <circle cx="60" cy="46" r="18" fill="#ffd23f" ${S}/>
    <path d="M10.4 90 Q22 78 35 90 Q47.5 102 60 90 Q72.5 78 85 90 Q97 102 109.6 90 A58 58 0 0 1 10.4 90 Z" fill="#62c3d6" ${S}/>
    <path d="M26 103 Q34 97 43 103 Q51.5 109 60 103 Q68.5 97 77 103 Q85.5 109 94 103" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round"/>`,
  // 가을: 단풍잎과 은행잎
  () => `<path d="M58 20 L66 38 L81 31 L78 49 L98 53 L83 66 L91 83 L71 79 L60 94 L49 79 L29 83 L37 66 L22 53 L42 49 L39 31 L54 38 Z" fill="#ee7b3a" ${S} transform="rotate(-8 60 60)"/>
    <path d="M58 30 L60 94 M40 52 L60 70 M80 52 L60 70" ${NO} stroke-width="2.2" transform="rotate(-8 60 60)"/>
    <path d="M62 92 Q64 102 60 110" fill="none" stroke="#8a5a44" stroke-width="4.5" stroke-linecap="round"/>
    <path d="M94 88 Q84 84 80 94 Q90 104 100 98 Q102 92 94 88 Z" fill="#f6c853" ${S2}/><path d="M90 96 L96 108" ${NO} stroke-width="2.2"/>
    <path d="M22 22 Q16 30 22 36 Q30 32 28 24 Z" fill="#f6c853" ${S2}/>`,
  // 겨울: 눈사람
  () => `${flake(24, 30, 6)}${flake(96, 24, 5)}${flake(100, 62, 4)}${flake(18, 70, 4)}
    <ellipse cx="60" cy="106" rx="42" ry="8" fill="#fff"/>
    <circle cx="60" cy="82" r="24" fill="#fff" ${S}/><circle cx="60" cy="48" r="17" fill="#fff" ${S}/>
    <path d="M43 60 Q60 70 77 60 L78 67 Q60 77 42 67 Z" fill="#e5483a" ${S2}/><path d="M70 66 L76 84 L67 82 Z" fill="#e5483a" ${S2}/>
    <path d="M45 34 H75 L72 20 H48 Z" fill="${LINE}" ${S2}/><path d="M40 34 H80" ${NO} stroke-width="4"/>
    ${eyes(54, 66, 46, LINE, 2.6)}<path d="M60 50 L71 53 L60 55 Z" fill="#f59e2a" ${S2}/>
    <circle cx="60" cy="80" r="2.2" fill="${LINE}"/><circle cx="60" cy="90" r="2.2" fill="${LINE}"/>`,
];
const SEASON_BG = ['#e8f5ea', '#e1f4f6', '#fdeedd', '#cfe0f2'];

/** 계절 그림. i = 0 봄 · 1 여름 · 2 가을 · 3 겨울 */
export const seasonSvg = (i, label = '') => wrap('art-season', SEASON_BG[i % 4], SEASONS[i % 4](), label);

/** 2027 정미년의 마스코트: 붉은 양(정미 = 60갑자 43번) */
export const mascotSvg = (label = '붉은 양') => animalSvg(43, label);

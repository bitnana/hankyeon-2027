// 전체 흐름 확인: TV 1대 + 직접 연결 휴대폰 1대(크롬) + 직접 연결이 막힌 휴대폰 1대(WebKit, iPhone → 예비 통로)
//   로컬: node flow.mjs / 배포 주소: BASE_URL=https://bitnana.github.io/hankyeon-2027 node flow.mjs
//   WebKit 설치: npx playwright-core install webkit
// 관리자 비밀번호 → 닉네임 입장 → ① 2026 돌아보기(10문항 적기 → 공개 대상 체크/건너뛰기 → 닉네임 없이 공개 → 카드를 눌러 주인 공개 → 늦게 적은 답) → TV 새로고침
// → ② 2027 계획 → ③ 사주(양력·음력·윤달·시간 모름 → 한글 사주·오행·동물/꽃/계절 카드 → TV 도감 익명 공개 → 주인 공개)
// → 단계 순서 바꾸기(예전에 저장된 순서는 새 기본값으로) → 문항 추가·수정·삭제 → next? 2차 투표 → 설문 QR(해독) → 전체 리셋
// 화면마다 한자가 없는지, 생년월일이 휴대폰 밖으로 나가지 않는지도 본다.
// 캡처는 tests/out/local/ 또는 tests/out/live/ 에 남는다(SHOTS=0 이면 찍지 않음).
import { webkit, devices } from 'playwright-core';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { setup, sleep, openHost, join, until, G, NO_P2P, hanja, fillSaju } from './lib.mjs';

const live = !!process.env.BASE_URL;
const T = await setup({ port: 8821, shots: `tests/out/${live ? 'live' : 'local'}`, base: process.env.BASE_URL });
const { check, step, shot, BASE, OUT } = T;
const SURVEY_URL = 'https://naver.me/5ho2oHcm';
const A = '고래';
const B = '달빛';

const via = (page) => page.evaluate(() => window.__play.via);
const panel = (page, view) => page.waitForSelector(`#panel[data-view="${view}"]`, { timeout: 20000 }).then(() => true, () => false);
const over = (page, view) => page.waitForSelector(`#over[data-view="${view}"]:not([hidden])`, { timeout: 20000 }).then(() => true, () => false);
const noOver = (page) => until(() => page.evaluate(() => document.querySelector('#over').hidden));
const tvText = (tv, sel = '#dynView') => tv.evaluate((s) => document.querySelector(s).innerText, sel);
const tvHas = (tv, ...words) => until(async () => { const t = await tvText(tv); return words.every((w) => t.includes(w)); });
const text = (page, sel = '#panel') => page.evaluate((s) => document.querySelector(s).innerText, sel);
const has = (page, ...words) => until(async () => { const t = await text(page); return words.every((w) => t.includes(w)); });
const ctx = (tv, act) => tv.click(`#ctx [data-act="${act}"]`);
const dom = (page) => page.evaluate(() => document.documentElement.outerHTML);
const steps = (tv) => tv.evaluate(() => [...document.querySelectorAll('#steps button')].map((b) => b.textContent.trim()).join(' | '));
const snap = (tv) => G(tv, () => {
  const g = window.__plan.G;
  return JSON.stringify({ code: g.code, stage: g.stage, players: g.players.map((p) => [p.id, p.key, p.name]), saju: g.saju, y26: g.y26, y27: g.y27, next: g.next });
});
const noHanja = async (name, ...pages) => {
  const found = (await Promise.all(pages.map(hanja))).join('');
  check(`한자 없음 · ${name}`, found === '', found);
};
// 휴대폰이 TV로 보내는 것을 모두 적어 둔다(직접 연결은 JSON 글자 그대로 나간다)
const RECORD = () => {
  window.__sent = [];
  const send = RTCDataChannel.prototype.send;
  RTCDataChannel.prototype.send = function (d) {
    try { window.__sent.push(typeof d === 'string' ? d : new TextDecoder().decode(d instanceof ArrayBuffer ? d : d.buffer || new ArrayBuffer(0))); } catch { /* 무시 */ }
    return send.apply(this, arguments);
  };
};

const wk = await webkit.launch({ headless: !process.env.HEADED });
try {
  step(`${BASE} · TV 1 + 크롬폰(${A}) + 사과폰(${B}, WebKit iPhone · 직접 연결 막힘)`);
  const { page: tv } = await T.newHost({ locked: true });
  await tv.goto(`${BASE}/host.html?new=1`);
  await tv.waitForSelector('#gate:not([hidden])');
  check('TV: 관리자 비밀번호를 물음', await tv.isVisible('#gateInput'));
  await shot(tv, '00-tv-gate');
  await tv.fill('#gateInput', '0000');
  await tv.click('#gateForm button');
  check('틀린 비밀번호는 안 열림', await tv.isVisible('#gateErr'));
  await tv.fill('#gateInput', '1234');
  await tv.click('#gateForm button');
  await tv.waitForFunction(() => window.__plan && window.__plan.netOk && /^\d{4}$/.test(document.querySelector('#code').textContent), null, { timeout: 40000 });
  const code = await G(tv, () => window.__plan.G.code);
  check('비밀번호 1234로 TV 화면이 열리고 방 코드·QR이 보임', /^\d{4}$/.test(code) && await tv.isVisible('#qr svg'), code);
  check('TV 위쪽에 next? · 📝 설문 단추, 설문이 맨 오른쪽 위', (await tv.textContent('#nextBtn')).trim() === 'next?' && (await tv.textContent('#surveyBtn')).trim() === '📝 설문'
    && await tv.evaluate(() => { const r = document.querySelector('#surveyBtn').getBoundingClientRect(); return r.right > innerWidth * 0.95 && r.top < innerHeight * 0.1; }));
  check('기본 단계 순서: 입장 → ① 돌아보기 → ② 계획 → ③ 사주', (await steps(tv)) === '입장 | ① 돌아보기 | ② 계획 | ③ 사주', await steps(tv));
  await shot(tv, '00-tv-top-tabs', { clip: { x: 0, y: 0, width: 1920, height: 96 } });
  check('TV 입장 화면 문구(편안한 말투 · 닉네임만)', await tv.evaluate(() => { const t = document.querySelector('.lobby-right').innerText; return t.includes('거창한 계획 말고, 작은 것 하나씩') && t.includes('닉네임만 적고 들어오면 돼요') && t.includes('붉은 양의 해'); }));
  await sleep(1500);

  const { ctx: actx, page: a } = await T.newPhone('크롬폰');
  await actx.addInitScript(RECORD);
  const bctx = await wk.newContext({ ...devices['iPhone 14'], locale: 'ko-KR' });
  await bctx.addInitScript(NO_P2P);
  const b = await bctx.newPage();
  const errors = [];
  b.on('pageerror', (e) => errors.push(e.message));
  b.on('dialog', (d) => d.accept());

  await a.goto(`${BASE}/play.html?room=${code}`);
  await a.waitForSelector('#nameInput');
  check('휴대폰 첫 화면: 입력 칸은 닉네임 하나뿐(이름·나이·사는 곳 없음)', await a.evaluate(() => document.querySelectorAll('#app input, #app select, #app textarea').length === 1)
    && (await a.getAttribute('#nameInput', 'placeholder')) === '닉네임' && (await text(a, '#app')).includes('이름·나이·사는 곳은 묻지 않아요'));
  await shot(a, '01-phone-name');
  await a.fill('#nameInput', A);
  await a.click('#nameForm button');
  await a.waitForSelector('#room:not([hidden])', { timeout: 60000 });
  const t0 = Date.now();
  await join(b, BASE, code, B);
  check('사과폰: 무한 로딩 없이 입장', true, `${((Date.now() - t0) / 1000).toFixed(1)}초`);
  check('크롬폰은 직접 연결', (await via(a)) === 'direct', await via(a));
  check('사과폰은 예비 통로', (await via(b)) === 'relay', await via(b));
  check('TV 입장 화면에 두 닉네임', await until(async () => { const t = await tvText(tv, '#lobbyPeople'); return t.includes(A) && t.includes(B); }));
  await shot(tv, '02-tv-lobby');
  await shot(b, '02-iphone-lobby');
  await noHanja('입장 화면(TV·휴대폰)', tv, a, b);
  const idA = await G(tv, (n) => window.__plan.G.players.find((p) => p.name === n).id, A);
  const idB = await G(tv, (n) => window.__plan.G.players.find((p) => p.name === n).id, B);

  step('① 2026 돌아보기 · 10문항 적기 → 골라서 익명 공개');
  check('입장 화면의 시작 단추: "① 돌아보기 시작"', (await tv.textContent('#ctx [data-act="stage"]')).includes('① 돌아보기 시작'), await tv.textContent('#ctx'));
  await ctx(tv, 'stage');
  check('시작하면 ① 2026 돌아보기부터(TV 이름표·휴대폰 위쪽 표시)', await tvHas(tv, '① 2026 돌아보기') && await until(async () => (await a.textContent('#topStage')) === '① 2026 돌아보기'), await a.textContent('#topStage'));
  check('휴대폰에 10문항 입력 화면', await panel(a, 'y26') && await panel(b, 'y26') && await a.evaluate(() => document.querySelectorAll('.qa-item textarea').length === 10));
  check('휴대폰 문구: 빈칸이어도 괜찮아요', await has(a, '2026 돌아보기', '빈칸이어도 괜찮아요', '작년에 제일 잘한 소비', '2026년을 한 단어로 하면?'));
  check('TV 문항 목록: 10문항 중 1~5번만 공개 대상으로 체크', await tv.evaluate(() => [...document.querySelectorAll('.qa-row .qa-check')].map((c) => (c.classList.contains('on') ? 1 : 0)).join('') === '1111100') === false
    && await tv.evaluate(() => [...document.querySelectorAll('.qa-row .qa-check')].map((c) => (c.classList.contains('on') ? 1 : 0)).join('') === '1111100000'));
  check('사주 단계 전에는 휴대폰에 사주 카드 단추가 없음', !(await a.$('[data-act="sj-show"]')) && !(await text(a)).includes('사주'));
  await shot(a, '09-phone-qa-empty');
  const A1 = '건조기';
  const A2 = '혼자 온천 여행';
  const A7 = '김치찌개';
  const B1 = '러닝화';
  const B3 = '일단 해 보자';
  await a.fill('#qa-0', A1);
  await a.fill('#qa-1', A2);
  await a.fill('#qa-6', A7);
  await b.fill('#qa-0', B1);
  await b.fill('#qa-2', B3);
  check('적는 대로 저절로 TV에 모임(누르는 단추 없이)', await until(() => G(tv, ([i, j]) => { const d = window.__plan.G.y26.answers; const q = window.__plan.qsOf('y26'); return d[q[0].id] && d[q[0].id][i] === '건조기' && d[q[0].id][j] === '러닝화' && d[q[6].id] && d[q[6].id][i] === '김치찌개' && d[q[2].id][j] === '일단 해 보자'; }, [idA, idB]), 20000));
  check('TV 목록에는 답 개수만 보이고 답 내용은 없음', await tvHas(tv, '답 2', '답 1') && !(await dom(tv)).includes(A1) && !(await dom(tv)).includes(B1));
  check('다른 사람 휴대폰에도 답이 안 감', !(await dom(b)).includes(A1) && !(await b.evaluate(() => JSON.stringify(window.__play.S))).includes(A1));
  await a.click('#qaDoneBtn');
  check('"다 적었어요" → TV에 1 / 2명 다 적음', await tvHas(tv, '1 / 2명 다 적음', '✓ 다 적음') && await has(a, '다 적었어요!'));
  await shot(a, '10-phone-qa-filled');
  await shot(tv, '11-tv-qa-list');
  // 공개 대상 고르기: 2번은 건너뛰고 7번을 넣는다
  await tv.click('.qa-row >> nth=1 >> .qa-check');
  await tv.click('.qa-row >> nth=6 >> .qa-check');
  check('체크를 눌러 공개 대상을 바꿈(2번 건너뛰기 · 7번 넣기)', await until(() => tv.evaluate(() => [...document.querySelectorAll('.qa-row .qa-check')].map((c) => (c.classList.contains('on') ? 1 : 0)).join('') === '1011101000')) && await tvHas(tv, '체크한 5문항'));
  await ctx(tv, 'qa-open');
  check('"첫 문항 공개" → 1번 문항과 모두의 답이 닉네임 없이 뜸', await tvHas(tv, '작년에 제일 잘한 소비', A1, B1, '누구 답일까요?') && await tv.evaluate(([x, y]) => { const t = document.querySelector('#dynView').innerText; return !t.includes(x) && !t.includes(y) && document.querySelectorAll('.card.ans').length === 2 && !document.querySelector('.card.ans .face'); }, [A, B]));
  await shot(tv, '12-tv-qa-anonymous');
  check('휴대폰: 지금 TV에서 보는 문항 안내 + 그 답은 잠김', await has(a, '지금 TV에서 함께 보는 문항', '이 답은 이제 고칠 수 없어요') && await a.evaluate(() => document.querySelector('#qa-0').readOnly && !document.querySelector('#qa-1').readOnly));
  await shot(a, '12-phone-qa-on-tv');
  await tv.click(`.card.ans[data-id="${idB}"]`);
  check('답 카드를 누르면 그 답의 주인만 공개', await until(() => tv.evaluate(([i, j, y]) => { const c = document.querySelector(`.card.ans[data-id="${j}"]`); const o = document.querySelector(`.card.ans[data-id="${i}"]`); return c.classList.contains('shown') && c.innerText.includes(y) && !o.classList.contains('shown'); }, [idA, idB, B])));
  await shot(tv, '13-tv-qa-owner');
  await tv.click(`.card.ans[data-id="${idB}"]`);
  check('다시 누르면 주인을 다시 숨김', await until(() => tv.evaluate((j) => !document.querySelector(`.card.ans[data-id="${j}"]`).classList.contains('shown'), idB)));
  await ctx(tv, 'qa-all');
  check('"주인 모두 공개"', await until(() => tv.evaluate(() => document.querySelectorAll('.card.ans.shown').length === 2)) && await tvHas(tv, A, B));
  await tv.keyboard.press('ArrowRight');
  check('→ 키 = 다음 공개 대상(건너뛴 2번은 지나가고 3번)', await tvHas(tv, '작년에 가장 많이 한 말', B3, '답 1개', '빈칸 1명') && !(await tvText(tv)).includes(A2));
  check('이미 TV에 뜬 문항인데 아직 안 적은 사람에게는 "지금 적어도 돼요" 안내', await a.evaluate(() => !document.querySelector('#qa-2').closest('.qa-item').querySelector('.qa-late').hidden && document.querySelector('#qa-0').closest('.qa-item').querySelector('.qa-late').hidden));
  await a.fill('#qa-2', '오히려 좋');
  await sleep(2000);
  check('TV에 뜬 문항은 적는 도중에는 올라가지 않음(반쯤 적은 답이 굳지 않게)', !(await tvText(tv)).includes('오히려 좋'));
  await a.fill('#qa-2', '오히려 좋아');
  await a.press('#qa-2', 'Enter'); // 키보드의 ‘완료’
  check('다 적고 칸을 떠나면 늦게 적은 답도 카드로 올라옴', await tvHas(tv, '오히려 좋아', '답 2개'));
  check('올라간 뒤에는 휴대폰에서 고칠 수 없음', await until(() => a.evaluate(() => document.querySelector('#qa-2').readOnly && document.querySelector('#qa-2').value === '오히려 좋아')));
  await ctx(tv, 'qa-open');
  check('"다음 문항" → 4번(답이 없으면 빈 안내)', await tvHas(tv, '작년의 나를 표현할 수 있는 노래', '아직 이 문항에 적힌 답이 없어요'));
  await noHanja('돌아보기(TV·휴대폰)', tv, a, b);

  step('TV 화면 새로고침');
  const before = await snap(tv);
  await tv.reload();
  await tv.waitForFunction(() => window.__plan && window.__plan.G.players.length === 2 && window.__plan.G.players.every((p) => p.connected), null, { timeout: 60000 });
  const after = await snap(tv);
  check('방 코드·단계·참가자·카드·답·공개한 주인이 그대로', after === before, `방 ${JSON.parse(after).code} · 단계 ${JSON.parse(after).stage}`);
  check('공개 대상 체크도 그대로(2번 건너뛰기 · 7번 넣기)', await G(tv, () => window.__plan.qsOf('y26').map((q) => (q.show ? 1 : 0)).join('') === '1011101000'));
  await sleep(1500);
  check('크롬폰 저절로 다시 붙음(직접 연결)', (await via(a)) === 'direct', await via(a));
  check('사과폰 저절로 다시 붙음(예비 통로)', (await via(b)) === 'relay', await via(b));
  check('두 휴대폰 모두 끊김 안내 없이 같은 화면', await a.evaluate(() => document.querySelector('#net').hidden) && await b.evaluate(() => document.querySelector('#net').hidden) && await a.isVisible('#panel[data-view="y26"]') && await b.isVisible('#panel[data-view="y26"]'));
  await ctx(tv, 'qa-back');
  check('문항 목록: 본 문항 3개에 ✓', await until(async () => (await tv.$$('.qa-row.done')).length === 3));
  await ctx(tv, 'qa-open');
  check('"다음 문항 공개" → 아직 안 본 공개 대상(5번)', await tvHas(tv, '작년에 가장 크게 웃었던 순간'));
  await ctx(tv, 'qa-open');
  check('그다음은 새로 체크한 7번', await tvHas(tv, '작년에 제일 자주 먹은 음식', A7));
  check('공개 대상을 다 보면 "문항 목록으로"만 남음', (await tv.$$('#ctx [data-act="qa-open"]')).length === 0);
  step('② 2027 계획');
  await ctx(tv, 'qa-back');
  await ctx(tv, 'stage');
  check('"다음 단계" → ② 2027 계획, 휴대폰에 계획 10문항', await panel(a, 'y27') && await panel(b, 'y27') && await tvHas(tv, '② 2027 계획') && await has(a, '② 2027 계획', '2027 계획', '거창한 계획 말고, 작은 것 하나씩', '올해 꼭 해 보고 싶은 작은 일 하나', '2027년을 한 단어로 정한다면?'));
  check('TV 문구: 거창한 계획 말고, 작은 것 하나씩 · 빈칸이어도 괜찮아요', await tvHas(tv, '거창한 계획 말고, 작은 것 하나씩', '빈칸이어도 괜찮아요', '체크한 5문항'));
  await a.fill('#qa-0', '동네 한 바퀴 달리기');
  await b.fill('#qa-0', '화분 하나 키우기');
  await shot(a, '14-phone-y27');
  check('계획 답도 TV에 모임', await tvHas(tv, '답 2'));
  await ctx(tv, 'qa-open');
  check('계획 1번 익명 공개', await tvHas(tv, '올해 꼭 해 보고 싶은 작은 일 하나', '동네 한 바퀴 달리기', '화분 하나 키우기') && !(await tvText(tv)).includes(A));
  await shot(tv, '15-tv-y27-anonymous');
  check('돌아보기 답은 그대로 남아 있음', await G(tv, () => Object.keys(window.__plan.G.y26.answers).length >= 3));

  step('③ 사주 · 나라는 사람은? (마지막 단계)');
  await ctx(tv, 'qa-back');
  check('계획 다음 단계 단추: "다음 단계 · ③ 사주"', (await tv.textContent('#ctx [data-act="stage"]')).includes('③ 사주'), await tv.textContent('#ctx'));
  await ctx(tv, 'stage');
  check('TV: 사주 단계 안내 + 생년월일은 휴대폰 안에서만 계산한다는 안내', await tvHas(tv, '③ 사주 · 나라는 사람은?', '나라는 사람이 동물이라면?', '카드 0 / 2명', '휴대폰 안에서만 계산해요'));
  check('휴대폰에 사주 입력 화면(③ 사주 · 나라는 사람은?)', await panel(a, 'saju-form') && await panel(b, 'saju-form') && await has(a, '③ 사주 · 나라는 사람은?'));
  check('입력 칸: 양력/음력 · 생년월일 · 태어난 시간(모름 선택 가능)', await a.evaluate(() => { const t = document.querySelector('#sajuForm').innerText; return t.includes('양력') && t.includes('음력') && t.includes('시간을 알아요') && t.includes('모름') && document.querySelectorAll('#sajuForm select').length === 3; }));
  check('휴대폰 안내: 이 휴대폰 안에서만 계산 · 재미로 보는 사주', await has(a, '이 휴대폰 안에서만', '재미로 보는 사주예요'));
  await shot(a, '03-phone-saju-form');
  await a.click('#sajuForm button.btn-primary');
  check('빈칸으로 누르면 안내만 뜸', await has(a, '태어난 해·달·날을 모두 골라 주세요'));
  // 크롬폰: 양력 1992-10-24 오전 5:30 → 임신년 경술월 계유일 을묘시(만세력 라이브러리 설명서의 예시와 같은 값)
  await fillSaju(a, { cal: 'solar', y: 1992, m: 10, d: 24, h: 5, mi: 30 });
  const ra = await text(a);
  check('양력 1992-10-24 05:30 → 임신년 · 경술월 · 계유일 · 을묘시', ra.includes('임신년 · 경술월 · 계유일 · 을묘시'), (ra.match(/.*년 · .*월 · .*일 · .*/) || [''])[0]);
  check('네 기둥이 한글로: 년주·월주·일주·시주', await a.evaluate(() => [...document.querySelectorAll('.pillar')].map((p) => p.querySelector('small').textContent + '=' + p.querySelector('b').textContent).join(' ') === '년주=임신년 월주=경술월 일주=계유일 시주=을묘시'));
  check('오행 분포 막대: 나무 2 · 불 0 · 흙 1 · 쇠 3 · 물 2', await a.evaluate(() => [...document.querySelectorAll('.five-row')].map((r) => r.querySelector('b').textContent + r.querySelector('em').textContent).join(' ') === '나무2 불0 흙1 쇠3 물2'));
  check('카드 3장: 동물 검은 닭 · 꽃 물망초 · 계절 가을(그림 포함)', await a.evaluate(() => { const c = [...document.querySelectorAll('.who-card')]; return c.length === 3 && c.every((x) => x.querySelector('svg')) && c.map((x) => x.querySelector('h3').textContent).join('|') === '검은 닭|물망초|가을'; }));
  check('성격 한 줄 · 2027 덕담 · "재미로 보는 사주예요"', await a.evaluate(() => document.querySelector('.who-card.animal .who-text p:not(.who-tag):not(.who-why)').textContent.length > 8 && document.querySelector('.wish p').textContent.length > 8 && document.querySelector('.wish').innerText.includes('붉은 양의 해') && document.querySelector('.fun-note').textContent === '재미로 보는 사주예요'));
  await shot(a, '04-phone-saju-result', { fullPage: true });
  await shot(a, '04-phone-saju-result-top');
  // 사과폰: 음력 + 윤달(2020년 윤4월 1일 = 양력 2020-05-23) → 다시 넣기 → 음력 1999-11-25(= 양력 2000-01-01), 시간 모름
  await b.click('[data-act="sj-cal"][data-v="lunar"]');
  await b.selectOption('select[data-draft="sj.y"]', '2020');
  await b.selectOption('select[data-draft="sj.m"]', '3');
  check('윤달이 없는 달에는 윤달 칸이 안 보임', !(await b.$('[data-act="sj-leap"]')));
  await b.selectOption('select[data-draft="sj.m"]', '4');
  check('윤달이 있는 달(2020년 4월)에만 윤달 칸이 보임', await b.isVisible('[data-act="sj-leap"]'));
  await shot(b, '05-iphone-saju-lunar-leap');
  await fillSaju(b, { cal: 'lunar', y: 2020, m: 4, leap: true, d: 1 });
  check('음력 2020년 윤4월 1일 → 양력 2020년 5월 23일로 바꿔 계산', await has(b, '양력 2020년 5월 23일', '음력 윤4월 1일'));
  await b.click('[data-act="sj-redo"]');
  await fillSaju(b, { cal: 'lunar', y: 1999, m: 11, d: 25 });
  const rb = await text(b);
  check('음력 1999-11-25(양력 2000-01-01) · 시간 모름 → 기묘년 · 병자월 · 무오일 · 시 모름', rb.includes('양력 2000년 1월 1일') && rb.includes('기묘년 · 병자월 · 무오일 · 시 모름'), (rb.match(/.*년 · .*월 · .*일 · .*/) || [''])[0]);
  check('시간을 모르면 시주 칸은 "모름", 오행은 여섯 글자로', await b.evaluate(() => document.querySelector('.pillar.unknown b').textContent === '모름' && document.querySelector('.five h2').textContent.includes('6글자')));
  check('사과폰 카드: 노란 말 · 수국 · 겨울', await b.evaluate(() => [...document.querySelectorAll('.who-card h3')].map((x) => x.textContent).join('|') === '노란 말|수국|겨울'));
  await shot(b, '05-iphone-saju-result-unknown-time', { fullPage: true });
  await noHanja('사주 결과(휴대폰 두 대)', a, b);

  check('TV: 카드 2 / 2명(아직 뒤집힌 카드)', await tvHas(tv, '카드 2 / 2명') && await tv.evaluate(() => document.querySelectorAll('.dex-back.on').length === 2));
  const cards = await G(tv, () => JSON.stringify(window.__plan.G.saju.cards));
  check('TV가 받은 것은 카드 번호뿐: 일주 번호(p)와 계절(s)', cards === JSON.stringify({ [idA]: { p: 9, s: 2 }, [idB]: { p: 54, s: 3 } }), cards);
  const tvAll = await tv.evaluate(() => JSON.stringify(window.__plan.G) + JSON.stringify(localStorage) + document.documentElement.outerHTML);
  check('TV(상태·저장소·화면)에 생년월일·시간이 없음', !/1992|1999년|2000년|임신|경술|기묘|병자|을묘|오전 5시/.test(tvAll));
  const sent = await a.evaluate(() => window.__sent.join('\n'));
  check('휴대폰이 보낸 것 전체에 생년월일·시간·사주 기둥이 없음(카드만 보냄)', sent.includes('"t":"card"') && sent.includes('"p":9') && !/1992|"y"|"m":10|"d":24|"h":5|임신|경술|을묘|sj\./.test(sent), `${sent.length}자`);
  check('휴대폰: TV에 카드를 올렸다는 안내', await has(a, 'TV 도감에 내 동물·꽃·계절 카드를 올렸어요') && await has(b, 'TV 도감에 내 동물·꽃·계절 카드를 올렸어요'));
  await shot(tv, '06-tv-saju-wait');
  await ctx(tv, 'dex-open');
  check('도감: 동물 이름 + 그림 카드 2장, 닉네임은 안 보임', await tvHas(tv, '검은 닭', '노란 말', '누구일까요?') && await tv.evaluate(() => document.querySelectorAll('.card.dex .dex-art svg').length === 2)
    && await tv.evaluate(([x, y]) => { const t = document.querySelector('#dynView').innerText; return !t.includes(x) && !t.includes(y); }, [A, B]));
  check('도감 카드에 꽃·계절도 함께', await tvHas(tv, '물망초', '가을', '수국', '겨울'));
  await shot(tv, '07-tv-dex-anonymous');
  await tv.click(`.card.dex[data-id="${idA}"]`);
  check('카드를 누르면 그 카드의 주인만 공개', await until(() => tv.evaluate(([i, j, x, y]) => { const c = document.querySelector(`.card.dex[data-id="${i}"]`); const o = document.querySelector(`.card.dex[data-id="${j}"]`); return c.classList.contains('shown') && c.innerText.includes(x) && !o.classList.contains('shown') && !o.innerText.includes(y); }, [idA, idB, A, B])));
  check('공개된 사람 휴대폰에 안내', await has(a, '내 카드의 주인이 공개됐어요'));
  await shot(tv, '08-tv-dex-owner');
  await ctx(tv, 'dex-all');
  check('"주인 모두 공개" → 둘 다 공개', await until(() => tv.evaluate(() => document.querySelectorAll('.card.dex.shown').length === 2)) && await tvHas(tv, A, B));
  await noHanja('도감(TV)', tv);
  check('마지막 단계라 "다음 단계" 단추는 없음', (await tv.$$('#ctx [data-act="stage"]')).length === 0);
  // 문항 단계로 돌아가면 휴대폰에서 내 사주 카드를 다시 볼 수 있다
  await tv.click('#steps [data-v="y26"]');
  await panel(a, 'y26');
  await a.click('[data-act="sj-show"]');
  check('문항 단계에서도 휴대폰에서 내 사주 카드를 다시 볼 수 있음', await panel(a, 'saju-result') && await has(a, '임신년 · 경술월 · 계유일 · 을묘시', '검은 닭'));
  await a.click('[data-act="sj-back"]');
  check('돌아가면 적던 답이 그대로', await panel(a, 'y26') && (await a.inputValue('#qa-0')) === A1 && (await a.inputValue('#qa-6')) === A7);


  step('🛠 단계 순서 · 문항 편집');
  await tv.click('#steps [data-v="y27"]');
  await panel(a, 'y27');
  await tv.click('[data-act="ed-open"]');
  await tv.click('#edTabs [data-v="order"]');
  await tv.click('.ed-row:not(.fixed) >> nth=0 >> [data-act="ed-omove"][data-d="1"]');
  check('단계 순서를 바꾸면 TV 위쪽 단추가 따라 바뀜(입장 → 계획 → 돌아보기 → 사주)', await until(async () => (await steps(tv)) === '입장 | ① 계획 | ② 돌아보기 | ③ 사주'), await steps(tv));
  await shot(tv, '16-tv-editor-order');
  await tv.click('[data-act="ed-close"]');
  check('휴대폰 위쪽 단계 표시도 편집 창을 닫으면 새 번호로(① 2027 계획)', await until(async () => (await a.textContent('#topStage')) === '① 2027 계획'), await a.textContent('#topStage'));
  await tv.reload();
  await tv.waitForFunction(() => window.__plan && window.__plan.G.players.length === 2 && window.__plan.G.players.every((p) => p.connected), null, { timeout: 60000 });
  check('관리자가 바꾼 순서는 TV를 새로고침해도 그대로', (await steps(tv)) === '입장 | ① 계획 | ② 돌아보기 | ③ 사주', await steps(tv));
  // 예전 기본 순서(사주가 맨 앞)일 때 TV 브라우저에 저장된 순서: 새 기본 순서로 돌아와야 한다
  await tv.evaluate(() => { const c = JSON.parse(localStorage.getItem('plan27-content-v1') || '{}'); c.order = ['saju', 'y26', 'y27']; delete c.orderFrom; localStorage.setItem('plan27-content-v1', JSON.stringify(c)); });
  await tv.reload();
  await tv.waitForFunction(() => window.__plan && window.__plan.G.players.length === 2 && window.__plan.G.players.every((p) => p.connected), null, { timeout: 60000 });
  check('예전 기본 순서 때 저장된 순서(사주 → 돌아보기 → 계획)가 남아 있어도 새 기본 순서로 열림', (await steps(tv)) === '입장 | ① 돌아보기 | ② 계획 | ③ 사주', await steps(tv));
  check('고쳐 둔 공개 대상 체크는 그대로 남음', await G(tv, () => window.__plan.qsOf('y26').map((q) => (q.show ? 1 : 0)).join('') === '1011101000'));
  await sleep(1500);
  await tv.click('[data-act="ed-open"]');
  await tv.click('#edTabs [data-v="order"]');
  await tv.click('.ed-row:not(.fixed) >> nth=1 >> [data-act="ed-omove"][data-d="1"]');
  check('다시 순서를 바꿀 수 있음(입장 → 돌아보기 → 사주 → 계획)', await until(async () => (await steps(tv)) === '입장 | ① 돌아보기 | ② 사주 | ③ 계획'), await steps(tv));
  await tv.click('[data-act="ed-default"]');
  check('"처음 순서로" → 입장 → 돌아보기 → 계획 → 사주', await until(async () => (await steps(tv)) === '입장 | ① 돌아보기 | ② 계획 | ③ 사주'), await steps(tv));
  await tv.click('#edTabs [data-v="y27"]');
  await tv.fill('#edForm input[name="text"]', '올해 꼭 만나고 싶은 사람');
  await tv.click('#edForm button.btn-primary');
  check('문항 추가(11개)', await until(async () => (await tvText(tv, '#edBody')).includes('올해 꼭 만나고 싶은 사람')) && (await tv.$$('.ed-row')).length === 11);
  await tv.click('.ed-row >> nth=10 >> [data-act="ed-edit"]');
  await tv.fill('#edForm input[name="text"]', '올해 꼭 다시 만나고 싶은 사람');
  await tv.click('#edForm button.btn-primary');
  check('문항 수정', await until(async () => (await tvText(tv, '#edBody')).includes('올해 꼭 다시 만나고 싶은 사람')));
  await tv.click('.ed-row >> nth=9 >> [data-act="ed-show"]');
  check('편집 창에서도 공개 대상 체크를 바꿀 수 있음', await until(() => G(tv, () => window.__plan.qsOf('y27')[9].show === true)));
  await shot(tv, '17-tv-editor-questions');
  await tv.click('.ed-row >> nth=8 >> [data-act="ed-del"]');
  check('문항 삭제(10개)', await until(async () => (await tv.$$('.ed-row')).length === 10) && !(await tvText(tv, '#edBody')).includes('올해 연말에 듣고 싶은 말'));
  await tv.click('[data-act="ed-close"]');
  check('고친 문항이 휴대폰에 바로 보이고, 적던 답은 그대로', await has(a, '올해 꼭 다시 만나고 싶은 사람') && !(await text(a)).includes('올해 연말에 듣고 싶은 말') && (await a.inputValue('#qa-0')) === '동네 한 바퀴 달리기');

  step('next? 2차 참여 투표');
  await tv.click('#nextBtn');
  check('2차 안내 창이 열림', await tv.isVisible('#next2') && (await tvText(tv, '#nxBody')).includes('투표 시작'));
  await tv.click('[data-act="next-vote"]');
  check('투표를 열면 두 휴대폰에 참여 화면', await over(a, 'next') && await over(b, 'next'));
  await shot(a, '18-phone-next');
  await a.click('.next-choice.yes');
  await b.click('.next-choice.no');
  await tv.click('[data-act="next-view"]');
  check('결과: 참여 1명 · 불참 1명', await until(() => G(tv, ([x, y]) => { const t = window.__plan.nextTally(); return t.yes.length === 1 && t.yes[0].name === x && t.no.length === 1 && t.no[0].name === y; }, [A, B])));
  await shot(tv, '18-tv-next-result');
  await tv.click('[data-act="next-vote"]');
  check('마감하면 휴대폰은 하던 화면으로(적던 답 그대로)', await noOver(a) && await noOver(b) && (await a.inputValue('#qa-0')) === '동네 한 바퀴 달리기');
  await tv.keyboard.press('Escape');
  check('Esc로 2차 창 닫힘', !(await tv.isVisible('#next2')));
  await noHanja('계획·편집·2차 안내(TV·휴대폰)', tv, a, b);

  step('📝 설문 QR');
  await tv.click('#surveyBtn');
  check('창이 열리고 QR 그림·주소가 보임', await until(() => tv.evaluate((url) => { const i = document.querySelector('.sq-img'); return !document.querySelector('#surveyQr').hidden && i.complete && i.naturalWidth > 0 && document.querySelector('.sq-url').textContent === url; }, SURVEY_URL)));
  await shot(tv, '19-tv-survey-qr');
  const png = Buffer.from(await tv.evaluate(async () => { const r = await fetch(document.querySelector('.sq-img').src, { cache: 'no-store' }); return [...new Uint8Array(await r.arrayBuffer())]; }));
  const qrFile = path.join(OUT, 'served-survey-qr.png');
  fs.writeFileSync(qrFile, png);
  const shotFile = path.join(OUT, 'survey-modal-for-decode.png');
  await tv.screenshot({ path: shotFile });
  const decode = (f) => execFileSync('python3', ['-c', 'import cv2,sys; print(cv2.QRCodeDetector().detectAndDecode(cv2.imread(sys.argv[1]))[0])', f]).toString().trim();
  const d1 = decode(qrFile);
  const d2 = decode(shotFile);
  check('서비스되는 QR 그림을 해독하면 설문 주소', d1 === SURVEY_URL, d1);
  check('TV 화면 캡처에서 해독해도 설문 주소', d2 === SURVEY_URL, d2);
  await tv.keyboard.press('Escape');
  check('Esc로 닫히고 진행은 그대로', !(await tv.isVisible('#surveyQr')) && await G(tv, () => window.__plan.G.stage === 'y27'));

  step('🔄 전체 리셋');
  await tv.click('#steps [data-v="lobby"]');
  await tv.click('[data-act="reset"]');
  await shot(tv, '20-tv-reset-confirm');
  await tv.click('#cfYes');
  check('참가자·카드·답이 비워지고 방 코드는 그대로', await until(() => G(tv, (c) => { const g = window.__plan.G; return g.code === c && !g.players.length && !Object.keys(g.saju.cards).length && !Object.keys(g.y26.answers).length && !Object.keys(g.y27.answers).length; }, code)));
  check('휴대폰은 닉네임 적는 첫 화면으로(닉네임은 미리 채워짐)', await until(async () => (await a.isVisible('#nameInput')) && (await b.isVisible('#nameInput')), 30000) && (await a.inputValue('#nameInput')) === A);
  await a.click('#nameForm button');
  check('리셋 뒤 다시 입장', await until(async () => (await tvText(tv, '#lobbyPeople')).includes(A), 30000));
  check('고친 문항·공개 대상은 리셋해도 남음', await G(tv, () => window.__plan.qsOf('y27').length === 10 && window.__plan.qsOf('y27').some((q) => q.text === '올해 꼭 다시 만나고 싶은 사람') && window.__plan.qsOf('y26').map((q) => (q.show ? 1 : 0)).join('') === '1011101000'));
  await ctx(tv, 'stage');
  check('리셋 뒤 다시 시작하면 ① 돌아보기부터, 적었던 답은 지워져 있음', await panel(a, 'y26') && await a.evaluate(() => [...document.querySelectorAll('.qa-item textarea')].every((t) => t.value === '')) && !(await a.$('[data-act="sj-show"]')));
  await tv.click('#steps [data-v="saju"]');
  check('리셋 뒤 휴대폰의 생년월일도 지워져 있음(사주 입력부터 다시)', await panel(a, 'saju-form') && await a.evaluate(() => [...document.querySelectorAll('#sajuForm select')].every((s) => s.value === '')));
  check('사과폰 화면 오류 없음', errors.length === 0, errors.join(' | '));
} catch (e) {
  await wk.close();
  await T.finish(e);
}
await wk.close();
await T.finish();

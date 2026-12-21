// 전체 흐름 확인: TV 1대 + 직접 연결 휴대폰 1대(크롬) + 직접 연결이 막힌 휴대폰 1대(WebKit, iPhone → 예비 통로)
//   로컬: node flow.mjs / 배포 주소: BASE_URL=https://bitnana.github.io/hankyeon-talk node flow.mjs
//   WebKit 설치: npx playwright-core install webkit
// 입장 → ① 요즘의 나 → ② 오늘의 나(둘 다: 제출해도 TV에 안 보임 → 한 사람씩 공개 → 다음 사람 → TV 새로고침) → ③ 상황 질문 → ⚡ 즉석 논쟁(투표형·답변형, 닫은 뒤 하던 화면 복귀)
// → next? 2차 투표 → 설문 QR(해독) → 질문 편집 → TV 새로고침 뒤 유지 → 전체 리셋
// 캡처는 tests/out/local/ 또는 tests/out/live/ 에 남는다(SHOTS=0 이면 찍지 않음).
import { webkit, devices } from 'playwright-core';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { setup, sleep, openHost, join, until, G, NO_P2P } from './lib.mjs';

const live = !!process.env.BASE_URL;
const T = await setup({ port: 8821, shots: `tests/out/${live ? 'live' : 'local'}`, base: process.env.BASE_URL });
const { check, step, shot, BASE, OUT } = T;
const SURVEY_URL = 'https://naver.me/5ho2oHcm';
const A = '민지';
const B = '준호';

const via = (page) => page.evaluate(() => window.__play.via);
const panel = (page, view) => page.waitForSelector(`#panel[data-view="${view}"]`, { timeout: 20000 }).then(() => true, () => false);
const over = (page, view) => page.waitForSelector(`#over[data-view="${view}"]:not([hidden])`, { timeout: 20000 }).then(() => true, () => false);
const noOver = (page) => until(() => page.evaluate(() => document.querySelector('#over').hidden));
const tvText = (tv, sel = '#dynView') => tv.evaluate((s) => document.querySelector(s).innerText, sel);
const tvHas = (tv, ...words) => until(async () => { const t = await tvText(tv); return words.every((w) => t.includes(w)); });
const ctx = (tv, act) => tv.click(`#ctx [data-act="${act}"]`);
const snap = (tv) => G(tv, () => {
  const g = window.__talk.G;
  return JSON.stringify({ code: g.code, stage: g.stage, players: g.players.map((p) => [p.id, p.key, p.name]), now: g.now, today: g.today, q: g.q, debate: g.debate, next: g.next });
});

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
  await tv.waitForFunction(() => window.__talk && window.__talk.netOk && /^\d{4}$/.test(document.querySelector('#code').textContent), null, { timeout: 40000 });
  const code = await G(tv, () => window.__talk.G.code);
  check('비밀번호 1234로 TV 화면이 열리고 방 코드·QR이 보임', /^\d{4}$/.test(code) && await tv.isVisible('#qr svg'), code);
  check('TV 위쪽에 ⚡ 즉석 논쟁 · next? · 📝 설문 단추', (await tv.textContent('#debateBtn')).includes('즉석 논쟁') && (await tv.textContent('#nextBtn')).trim() === 'next?' && (await tv.textContent('#surveyBtn')).trim() === '📝 설문');
  check('설문 단추가 맨 오른쪽 위', await tv.evaluate(() => { const r = document.querySelector('#surveyBtn').getBoundingClientRect(); return r.right > innerWidth * 0.95 && r.top < innerHeight * 0.1; }));
  await sleep(1500);

  const { page: a } = await T.newPhone('크롬폰');
  const bctx = await wk.newContext({ ...devices['iPhone 14'], locale: 'ko-KR' });
  await bctx.addInitScript(NO_P2P);
  const b = await bctx.newPage();
  const errors = [];
  b.on('pageerror', (e) => errors.push(e.message));
  b.on('dialog', (d) => d.accept());

  await a.goto(`${BASE}/play.html?room=${code}`);
  await a.waitForSelector('#nameInput');
  check('휴대폰 첫 화면: 입력 칸은 닉네임 하나뿐(나이·사는 곳 없음)', await a.evaluate(() => document.querySelectorAll('#app input, #app select, #app textarea').length === 1));
  const joinText = await a.evaluate(() => document.querySelector('#app').innerText);
  check('휴대폰 입장 칸: 이름 대신 닉네임을 물음', joinText.includes('불리고 싶은 닉네임') && joinText.includes('오늘 불릴 닉네임을 적어 주세요 (실명 아니어도 돼요)') && (await a.getAttribute('#nameInput', 'placeholder')) === '닉네임' && !joinText.replace('이름·나이·사는 곳·직업은 묻지 않아요', '').includes('이름'), joinText.replace(/\n+/g, ' / '));
  check('TV 입장 화면: "닉네임만 적고 들어오면 돼요"', await tv.evaluate(() => { const t = document.querySelector('#lobby, .lobby-right')?.innerText || document.body.innerText; return t.includes('닉네임만 적고 들어오면 돼요') && t.includes('이름 · 나이 · 사는 곳 · 직업은 묻지 않아요'); }));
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

  step('① 요즘의 나 · 제출해도 TV에 안 보이고 한 사람씩 공개');
  const NOW_A = '주말마다 가는 동네 카페';
  const dom = (page) => page.evaluate(() => document.documentElement.innerHTML); // 화면에 안 보이는 곳까지 포함한 전체
  const seen = (page) => page.evaluate(() => JSON.stringify(window.__play.S)); // 그 휴대폰이 TV에게서 받은 것 전부
  const reveal = (tv) => tv.evaluate(() => { const r = document.querySelector('.reveal'); return r ? r.innerText : ''; });
  const cardSt = (tv, id) => tv.evaluate((i) => document.querySelector(`.card[data-id="${i}"]`).dataset.st, id);
  await tv.click('#steps [data-v="now"]');
  check('TV 안내 문구', await tvHas(tv, '사진첩 최근 사진 한 장', '가방 속 물건 하나', '이게 요즘의 나예요'));
  check('휴대폰에 입력 화면', await panel(a, 'now-form') && await panel(b, 'now-form'));
  await a.fill('#nowInput', NOW_A);
  await a.click('#nowForm button.btn-primary');
  check('한 명만 냈을 때: TV에 "제출 1 / 2명", 답은 안 보임', await tvHas(tv, '제출 1 / 2명') && !(await dom(tv)).includes(NOW_A));
  await b.click('[data-act="now-skip"]'); // 설명은 선택
  check('TV: 제출 2 / 2명 · 닉네임 카드 두 장이 뒤집힌 상태(제출 완료)', await tvHas(tv, A, B, '제출 2 / 2명', '제출 완료') && await tv.evaluate(() => document.querySelectorAll('.card.back').length === 2));
  check('TV 어디에도 낸 답이 없음(화면 글자·페이지 전체)', !(await tvText(tv)).includes(NOW_A) && !(await dom(tv)).includes(NOW_A) && !(await dom(tv)).includes('직접 보여 드릴게요'));
  check('휴대폰은 낸 뒤 완료 화면', await panel(a, 'now-sent') && await panel(b, 'now-sent'));
  check('다른 사람 휴대폰에도 답이 안 감(화면·받은 상태 모두)', !(await dom(b)).includes(NOW_A) && !(await seen(b)).includes(NOW_A));
  check('모두 공개하기 전에는 "전체 보기" 단추가 없음', !(await tv.$('#ctx [data-act="all-on"]')));
  await shot(tv, '03-tv-now-hidden');
  await shot(a, '03-phone-now-sent');
  const idA = await G(tv, (n) => window.__talk.G.players.find((p) => p.name === n).id, A);
  const idB = await G(tv, (n) => window.__talk.G.players.find((p) => p.name === n).id, B);
  await tv.click(`.card[data-id="${idA}"]`);
  check('닉네임 카드를 누르면 그 사람 답만 크게 공개', await until(async () => { const t = await reveal(tv); return t.includes(A) && t.includes(NOW_A); }) && !(await dom(tv)).includes('직접 보여 드릴게요'));
  check('다른 사람 카드는 뒤집힌 채 그대로', (await cardSt(tv, idA)) === 'on' && (await cardSt(tv, idB)) === 'back');
  check('공개된 사람 휴대폰에 "지금 내 차례" 안내', await until(async () => (await a.textContent('#spot')).includes('지금 내 차례')));
  check('다른 휴대폰에는 지금 공개된 사람의 답만 보임', await until(async () => { const t = await b.textContent('#spot'); return t.includes(A) && t.includes(NOW_A); }));
  await shot(tv, '04a-tv-now-reveal-1');
  await shot(a, '04b-phone-now-myturn');
  await shot(b, '04c-iphone-now-other');
  await ctx(tv, 'spot-next');
  check('"다음 사람" → 아직 안 깐 다음 사람만 공개', await until(() => G(tv, ([x, y]) => window.__talk.G.now.spot === y && window.__talk.G.now.said.includes(x), [idA, idB])) && await until(async () => { const t = await reveal(tv); return t.includes(B) && t.includes('직접 보여 드릴게요') && !t.includes(NOW_A); }));
  check('앞사람 카드는 "공개됨" 표시로 남고 답은 다시 가려짐', (await cardSt(tv, idA)) === 'opened' && !(await dom(tv)).includes(NOW_A));
  await shot(tv, '04d-tv-now-reveal-2');
  await tv.click(`.card[data-id="${idA}"]`);
  check('공개했던 카드를 다시 누르면 다시 볼 수 있음', await until(async () => (await reveal(tv)).includes(NOW_A)) && (await cardSt(tv, idB)) === 'opened');
  check('모두 공개한 뒤에는 "전체 보기" 단추가 나옴', await tv.isVisible('#ctx [data-act="all-on"]'));
  await ctx(tv, 'all-on');
  check('전체 보기: 공개한 답을 한 화면에 모아 봄', await until(() => tv.evaluate(() => !!document.querySelector('.v-people.all'))) && await tvHas(tv, A, NOW_A, B, '직접 보여 드릴게요'));
  await shot(tv, '04e-tv-now-all');

  step('② 오늘의 나 · 한 사람씩 공개 + TV 새로고침');
  const TODAY_A = ['흐림 뒤 맑음', '일은 많은데 기분은 괜찮아서'];
  const TODAY_B = ['밤편지', '요즘 자꾸 생각나는 사람이 있어서'];
  const none = (text, words) => words.every((w) => !text.includes(w));
  await tv.click('#steps [data-v="today"]');
  check('휴대폰에 날씨/노래 고르기', await panel(a, 'today-form') && await panel(b, 'today-form'));
  check('날씨 보기: 맑음·흐림·흐림 뒤 맑음·비·눈·천둥', await a.evaluate(() => { const t = document.querySelector('.weather').innerText; return ['맑음', '흐림', '흐림 뒤 맑음', '비', '눈', '천둥'].every((w) => t.includes(w)); }));
  await shot(a, '05-phone-today-form');
  await a.click('.w[data-v="clearing"]');
  await a.fill('#whyInput', TODAY_A[1]);
  await a.click('#todayForm button.btn-primary');
  await b.click('[data-act="kind"][data-v="song"]');
  await b.fill('#songInput', TODAY_B[0]);
  await b.fill('#whyInput', TODAY_B[1]);
  await shot(b, '05-iphone-today-song');
  await b.click('#todayForm button.btn-primary');
  check('TV: 제출 2 / 2명 · 닉네임 카드만 뒤집힌 채 보임', await tvHas(tv, A, B, '제출 2 / 2명') && await tv.evaluate(() => document.querySelectorAll('.card.back').length === 2));
  check('TV 어디에도 고른 날씨·노래·이유가 없음', none(await dom(tv), [TODAY_A[1], ...TODAY_B]) && none(await tvText(tv), TODAY_A));
  check('다른 사람 휴대폰에도 안 감', none(await seen(a), TODAY_B) && none(await seen(b), [TODAY_A[1], 'clearing']) && await panel(a, 'today-sent') && await panel(b, 'today-sent'));
  check('모두 공개하기 전에는 "전체 보기" 단추가 없음', !(await tv.$('#ctx [data-act="all-on"]')));
  await shot(tv, '06-tv-today-hidden');
  await ctx(tv, 'spot-next');
  check('"첫 사람 공개" → 첫 사람의 날씨와 이유만 크게', await until(async () => { const t = await reveal(tv); return t.includes(A) && TODAY_A.every((w) => t.includes(w)); }) && none(await dom(tv), TODAY_B));
  check('다른 휴대폰에는 지금 공개된 사람의 답만 보임', await until(async () => { const t = await b.textContent('#spot'); return t.includes(A) && TODAY_A.every((w) => t.includes(w)); }) && none(await seen(a), TODAY_B));
  await shot(tv, '07a-tv-today-reveal-1');
  await shot(b, '07b-iphone-today-other');
  // 한 명만 공개한 상태에서 TV를 새로고침해도 그대로여야 한다
  const mid = await snap(tv);
  await tv.reload();
  await tv.waitForFunction(() => window.__talk && window.__talk.G.players.length === 2 && window.__talk.G.players.every((p) => p.connected), null, { timeout: 60000 });
  check('TV 새로고침 뒤에도 공개 상태가 그대로(한 명 공개 · 한 명은 가려짐)', (await snap(tv)) === mid && await until(async () => { const t = await reveal(tv); return t.includes(A) && TODAY_A.every((w) => t.includes(w)); }) && (await cardSt(tv, idB)) === 'back' && none(await dom(tv), TODAY_B));
  await shot(tv, '07c-tv-today-after-reload');
  await tv.keyboard.press('ArrowRight');
  check('→ 키 = 다음 사람: 다음 사람의 노래와 이유만', await until(async () => { const t = await reveal(tv); return t.includes(B) && TODAY_B.every((w) => t.includes(w)) && none(t, TODAY_A); }) && (await cardSt(tv, idA)) === 'opened');
  check('새로고침 뒤에도 휴대폰에 차례 안내가 감', await until(async () => (await b.textContent('#spot')).includes('지금 내 차례')) && await until(async () => (await a.textContent('#spot')).includes(TODAY_B[0])));
  await shot(tv, '07d-tv-today-reveal-2');
  await ctx(tv, 'spot-off');
  check('"공개 닫기" → 닉네임 카드 화면(둘 다 공개됨 표시, 답은 가려짐)', await until(async () => (await cardSt(tv, idA)) === 'opened' && (await cardSt(tv, idB)) === 'opened') && none(await dom(tv), [TODAY_A[1], ...TODAY_B]));
  await shot(tv, '07e-tv-today-all-opened');

  step('③ 상황 질문');
  await tv.click('#steps [data-v="q"]');
  check('기본 질문 7개', (await tv.$$('.q-row')).length === 7 && await tvHas(tv, '갑자기 평일 하루 휴가가 생겼다', '지금 당장 그만둘 수 있다면'));
  await shot(tv, '08-tv-q-list');
  await tv.click('.q-row >> nth=1');
  check('질문이 TV와 휴대폰에 뜸', await tvHas(tv, '친구가 약속 1시간 전에 취소했다') && await panel(a, 'q-form') && await panel(b, 'q-form') && (await b.textContent('#panel')).includes('친구가 약속 1시간 전에 취소했다'));
  await a.fill('#qInput', '사실 조금 좋다. 집에 있고 싶었음');
  await a.click('#qForm button');
  check('TV: 답한 사람 수만 보이고 답 내용은 안 보임', await tvHas(tv, '답변 1 / 2명') && !(await tvText(tv)).includes('사실 조금 좋다'));
  // 사과폰은 답을 적다 만 상태로 둔다(즉석 논쟁이 떴다 닫힌 뒤에도 남아 있어야 한다)
  await b.fill('#qInput', '서운하지만 티는 안 냄');
  await shot(tv, '09-tv-q-collect');

  step('⚡ 즉석 논쟁 · 투표형(저장 목록에서)');
  await tv.click('#debateBtn');
  check('논쟁 만들기 창: 직접 입력 칸 + 형식 선택 + 저장 목록 5개', await tv.isVisible('#cpForm input[name="text"]') && await tv.isVisible('#cpType') && (await tv.$$('.cp-row')).length === 5);
  await shot(tv, '10-tv-debate-composer');
  await tv.click('.cp-row >> nth=0 >> [data-act="cp-go"]');
  check('두 휴대폰에 바로 투표 화면(하던 화면 위로)', await over(a, 'debate-vote') && await over(b, 'debate-vote') && (await b.textContent('#over')).includes('친구 결혼식 축의금'));
  await shot(b, '11-iphone-debate-vote');
  await a.click('.vote-opt[data-i="0"]');
  await b.click('.vote-opt[data-i="1"]');
  check('TV: 실시간 표 수(누가·어디에는 아직 안 보임)', await tvHas(tv, '투표 2 / 2명') && !(await tvText(tv)).includes('1표'));
  await shot(tv, '11-tv-debate-vote-live');
  await b.click('.vote-opt[data-i="0"]');
  check('공개 전에는 다시 고를 수 있음', await until(() => G(tv, (id) => window.__talk.G.debate.votes[id] === 0, idB)));
  await b.click('.vote-opt[data-i="1"]');
  await until(() => G(tv, (id) => window.__talk.G.debate.votes[id] === 1, idB));
  await ctx(tv, 'db-reveal');
  check('결과 공개 → 막대 결과(5만 원 1표 · 10만 원 1표)', await until(() => tv.evaluate(() => document.querySelectorAll('.vs-side .bar').length === 2)) && await tvHas(tv, '5만 원', '10만 원', '50%'));
  check('휴대폰에도 결과', await over(a, 'debate-vote-revealed') && await over(b, 'debate-vote-revealed'));
  await shot(tv, '12-tv-debate-vote-result');
  await shot(a, '12-phone-debate-result');
  await ctx(tv, 'db-close');
  check('논쟁 닫기 → 휴대폰은 하던 화면(상황 질문)으로', await noOver(a) && await noOver(b) && await a.isVisible('#panel[data-view="q-sent"]') && await b.isVisible('#panel[data-view="q-form"]'));
  check('사과폰: 적다 만 답이 그대로 남아 있음', (await b.inputValue('#qInput')) === '서운하지만 티는 안 냄', await b.inputValue('#qInput'));
  await shot(b, '13-iphone-back-with-draft');
  check('TV도 상황 질문 화면으로 돌아옴(답 1개 그대로)', await tvHas(tv, '친구가 약속 1시간 전에 취소했다', '답변 1 / 2명'));

  step('③ 상황 질문 · 답 공개 → 주인 공개');
  await b.click('#qForm button');
  await tvHas(tv, '답변 2 / 2명');
  await ctx(tv, 'q-open');
  check('답을 닉네임 없이 모두 보여 줌', await tvHas(tv, '사실 조금 좋다. 집에 있고 싶었음', '서운하지만 티는 안 냄', '누구 답일까요?') && await tv.evaluate(([x, y]) => { const t = document.querySelector('#dynView').innerText; return !t.includes(x) && !t.includes(y); }, [A, B]));
  check('휴대폰: 공개 안내', await panel(a, 'q-open') && await panel(b, 'q-open'));
  await shot(tv, '14-tv-q-open-hidden');
  await tv.click(`.card.ans[data-id="${idB}"]`);
  check('카드를 누르면 그 답의 주인만 공개', await until(() => tv.evaluate(([x, y]) => { const t = document.querySelector('#dynView').innerText; return t.includes(y) && !t.includes(x); }, [A, B])));
  await shot(tv, '15-tv-q-open-one');
  await ctx(tv, 'q-all');
  check('주인 모두 공개', await tvHas(tv, A, B));

  step('⚡ 즉석 논쟁 · 답변형(그 자리에서 입력)');
  await tv.click('#debateBtn');
  await tv.fill('#cpForm input[name="text"]', '깻잎 논쟁, 떼어 줘도 된다?');
  await tv.click('#cpType [data-v="text"]');
  check('형식을 바꿔도 적은 질문이 남음', (await tv.inputValue('#cpForm input[name="text"]')) === '깻잎 논쟁, 떼어 줘도 된다?');
  await tv.click('#cpForm button.btn-primary');
  check('두 휴대폰에 한 줄 의견 입력 화면', await over(a, 'debate-text') && await over(b, 'debate-text') && (await a.textContent('#over')).includes('깻잎 논쟁'));
  await a.fill('#sayInput', '젓가락으로 눌러 주는 건 매너');
  await a.click('#sayForm button');
  await b.fill('#sayInput', '내 연인이면 싫다');
  await shot(b, '16-iphone-debate-text');
  await b.click('#sayForm button');
  check('TV: 의견 수만 실시간', await tvHas(tv, '의견 2 / 2명') && !(await tvText(tv)).includes('젓가락'));
  await ctx(tv, 'db-reveal');
  check('의견 공개 → 닉네임 없이 모아서 표시', await tvHas(tv, '젓가락으로 눌러 주는 건 매너', '내 연인이면 싫다') && await tv.evaluate(([x, y]) => { const t = document.querySelector('#dynView').innerText; return !t.includes(x) && !t.includes(y); }, [A, B]));
  await shot(tv, '17-tv-debate-text-result');
  await ctx(tv, 'db-close');
  check('논쟁 닫기 → 휴대폰·TV 모두 상황 질문 화면으로(공개한 주인도 그대로)', await noOver(a) && await noOver(b) && await a.isVisible('#panel[data-view="q-open"]') && await tvHas(tv, A, B, '사실 조금 좋다'));

  step('next? · 2차 안내와 참여 투표');
  await tv.click('#nextBtn');
  const info = await tvText(tv, '#nxBody');
  check('2차 안내 글(그대로)', ['🍻 2차 안내', '원하는 분만 참여해요!', '2차는 게임 없이, 도란도란 이야기 나누는 시간이에요.', '지금 이 공간, 한켠에서 그대로', '2시간', '1인 5,000원', '먹고 싶은 걸 시켜서 n분의 1', '각자 준비'].every((w) => info.includes(w)));
  await shot(tv, '18-tv-next-info');
  await tv.click('[data-act="next-vote"]');
  check('투표 시작 → 두 휴대폰에 "2차 참여하시겠어요?"', await over(a, 'next') && await over(b, 'next') && (await b.textContent('#over')).includes('2차 참여하시겠어요?') && (await b.textContent('#over')).includes('참여할게요 🙋') && (await b.textContent('#over')).includes('오늘은 여기까지 👋'));
  check('투표 중에는 즉석 논쟁 단추가 잠김(겹치지 않게)', await tv.isDisabled('#debateBtn'));
  await shot(b, '19-iphone-next-vote');
  await a.click('.next-choice.yes');
  await b.click('.next-choice.no');
  await tv.click('[data-act="next-view"]');
  check('결과 보기: 참여 1 · 불참 1 (닉네임과 함께, 실시간)', await until(() => tv.evaluate(([x, y]) => document.querySelector('.nx-col.yes').innerText.includes(x) && document.querySelector('.nx-col.no').innerText.includes(y), [A, B])));
  await b.click('.next-choice.yes'); // 다시 고르기
  check('다시 고르면 결과가 바로 바뀜(참여 2 · 불참 0)', await until(() => tv.evaluate(([x, y]) => { const t = document.querySelector('.nx-col.yes').innerText; return t.includes(x) && t.includes(y) && document.querySelector('.nx-col.no .nx-n b').textContent === '0'; }, [A, B])));
  await shot(tv, '20-tv-next-result');
  await shot(b, '20-iphone-next-picked');
  await tv.click('[data-act="next-vote"]');
  check('투표 마감 → 휴대폰은 하던 화면으로', await noOver(a) && await noOver(b) && await b.isVisible('#panel[data-view="q-open"]'));
  check('마감 뒤 즉석 논쟁 단추가 다시 열림', !(await tv.isDisabled('#debateBtn')));
  await tv.keyboard.press('Escape');
  check('Esc로 2차 창 닫힘', !(await tv.isVisible('#next2')));

  step('📝 설문 QR');
  await tv.click('#surveyBtn');
  check('창이 열리고 QR 그림·주소가 보임', await until(() => tv.evaluate((url) => { const i = document.querySelector('.sq-img'); return !document.querySelector('#surveyQr').hidden && i.complete && i.naturalWidth > 0 && document.querySelector('.sq-url').textContent === url; }, SURVEY_URL)));
  await shot(tv, '21-tv-survey-qr');
  // 실제로 서비스되는 QR 그림을 받아서, 그리고 TV 화면 캡처에서도 해독해 본다
  const png = Buffer.from(await tv.evaluate(async () => { const r = await fetch(document.querySelector('.sq-img').src, { cache: 'no-store' }); return [...new Uint8Array(await r.arrayBuffer())]; }));
  const qrFile = path.join(OUT, 'served-survey-qr.png');
  fs.writeFileSync(qrFile, png);
  const shotFile = path.join(OUT, 'survey-modal-for-decode.png');
  await tv.screenshot({ path: shotFile });
  const decode = (f) => execFileSync('python3', ['-c', 'import cv2,sys; print(cv2.QRCodeDetector().detectAndDecode(cv2.imread(sys.argv[1]))[0])', f]).toString().trim();
  const d1 = decode(qrFile);
  const d2 = decode(shotFile);
  check('서비스되는 QR 그림을 해독하면 새 설문 주소', d1 === SURVEY_URL, d1);
  check('TV 화면 캡처에서 해독해도 새 설문 주소', d2 === SURVEY_URL, d2);
  await tv.keyboard.press('Escape');
  check('Esc로 닫히고 진행은 그대로', !(await tv.isVisible('#surveyQr')) && await G(tv, () => window.__talk.G.stage === 'q' && window.__talk.G.q.cur.open));

  step('🛠 질문·논쟁 편집');
  await tv.click('[data-act="ed-open"]');
  await tv.fill('#edForm input[name="text"]', '갑자기 100만 원이 생겼다. 제일 먼저 하는 건?');
  await tv.click('#edForm button.btn-primary');
  check('상황 질문 추가', await until(async () => (await tvText(tv, '#edBody')).includes('갑자기 100만 원이 생겼다')) && (await tv.$$('.ed-row')).length === 8);
  await tv.click('.ed-row >> nth=7 >> [data-act="ed-edit"]');
  await tv.fill('#edForm input[name="text"]', '갑자기 천만 원이 생겼다. 제일 먼저 하는 건?');
  await tv.click('#edForm button.btn-primary');
  check('상황 질문 수정', await until(async () => { const t = await tvText(tv, '#edBody'); return t.includes('갑자기 천만 원이 생겼다') && !t.includes('100만 원'); }));
  await tv.click('#edTabs [data-v="d"]');
  await tv.fill('#edForm input[name="text"]', '민트초코');
  await tv.fill('#edForm input[name="a"]', '좋아');
  await tv.fill('#edForm input[name="b"]', '치약 맛');
  await tv.click('#edForm button.btn-primary');
  check('즉석 논쟁 추가(투표형)', await until(async () => (await tvText(tv, '#edBody')).includes('민트초코')) && (await tv.$$('.ed-row')).length === 6);
  await shot(tv, '22-tv-editor');
  await tv.click('.ed-row >> nth=5 >> [data-act="ed-del"]');
  check('즉석 논쟁 삭제', await until(async () => (await tv.$$('.ed-row')).length === 5));
  await tv.click('[data-act="ed-close"]');

  step('TV 화면 새로고침');
  const before = await snap(tv);
  await tv.reload();
  await tv.waitForFunction(() => window.__talk && window.__talk.G.players.length === 2 && window.__talk.G.players.every((p) => p.connected), null, { timeout: 60000 });
  const after = await snap(tv);
  check('방 코드·단계·참가자·카드·답·공개한 주인·2차 투표가 그대로', after === before, `방 ${JSON.parse(after).code} · 단계 ${JSON.parse(after).stage}`);
  check('TV 화면도 같은 곳(답 공개 화면)', await tvHas(tv, '사실 조금 좋다', '서운하지만 티는 안 냄', A, B));
  await sleep(1500);
  check('크롬폰 저절로 다시 붙음(직접 연결)', (await via(a)) === 'direct', await via(a));
  check('사과폰 저절로 다시 붙음(예비 통로)', (await via(b)) === 'relay', await via(b));
  check('두 휴대폰 모두 끊김 안내 없이 같은 화면', await a.evaluate(() => document.querySelector('#net').hidden) && await b.evaluate(() => document.querySelector('#net').hidden) && await a.isVisible('#panel[data-view="q-open"]') && await b.isVisible('#panel[data-view="q-open"]'));
  await shot(tv, '23-tv-after-reload');
  await ctx(tv, 'q-done');
  check('고친 질문 목록도 새로고침 뒤 그대로(8개, 한 질문은 ✓)', await until(async () => (await tv.$$('.q-row')).length === 8) && await tvHas(tv, '갑자기 천만 원이 생겼다') && (await tv.$$('.q-row.done')).length === 1);
  await tv.click('#steps [data-v="now"]');
  check('① 요즘의 나로 돌아가도 전체 보기가 그대로', await tvHas(tv, A, '주말마다 가는 동네 카페', B, '직접 보여 드릴게요'));
  // 새로고침 뒤에도 두 휴대폰이 보내는 것이 도착하는지: 즉석 논쟁(직접 입력 투표형)을 한 번 더
  await tv.click('#debateBtn');
  await tv.fill('#cpForm input[name="text"]', '여행은');
  await tv.fill('#cpForm input[name="a"]', '계획형');
  await tv.fill('#cpForm input[name="b"]', '즉흥형');
  await tv.click('#cpForm button.btn-primary');
  check('새로고침 뒤 즉석 논쟁(직접 입력 투표형)이 두 휴대폰에 뜸', await over(a, 'debate-vote') && await over(b, 'debate-vote'));
  await a.click('.vote-opt[data-i="1"]');
  await b.click('.vote-opt[data-i="1"]');
  check('새로고침 뒤에도 두 휴대폰의 표가 TV에 도착', await tvHas(tv, '투표 2 / 2명'));
  await ctx(tv, 'db-reveal');
  check('결과: 즉흥형 2표 100%', await tvHas(tv, '즉흥형', '100%'));
  await shot(tv, '24-tv-after-reload-debate');
  await ctx(tv, 'db-close');
  check('닫으면 휴대폰은 ① 요즘의 나 화면으로', await noOver(a) && await noOver(b) && await a.isVisible('#panel[data-view="now-sent"]'));

  step('🔄 전체 리셋');
  await tv.click('#steps [data-v="lobby"]');
  await tv.click('[data-act="reset"]');
  await shot(tv, '25-tv-reset-confirm');
  await tv.click('#cfYes');
  check('참가자·내용이 비워지고 방 코드는 그대로', await until(() => G(tv, (c) => { const g = window.__talk.G; return g.code === c && !g.players.length && !Object.keys(g.now.cards).length && !g.q.cur; }, code)));
  check('휴대폰은 닉네임 적는 첫 화면으로(닉네임은 미리 채워짐)', await until(async () => (await a.isVisible('#nameInput')) && (await b.isVisible('#nameInput')), 30000) && (await a.inputValue('#nameInput')) === A);
  await a.click('#nameForm button');
  check('리셋 뒤 다시 입장', await until(async () => (await tvText(tv, '#lobbyPeople')).includes(A), 30000));
  check('질문·논쟁 목록은 리셋해도 남음', await G(tv, () => window.__talk.qs().length === 8));
  check('사과폰 화면 오류 없음', errors.length === 0, errors.join(' | '));
} catch (e) {
  await wk.close();
  await T.finish(e);
}
await wk.close();
await T.finish();

// 8명 화면 배치 확인(로컬, 크롬 8대): 긴 닉네임·긴 답이 들어가도 TV 카드가 잘리거나 넘치지 않는지 1920×1080 · 1366×768 에서 본다.
// 도감·답 카드는 1~8장일 때 배치가 다 달라서 장수를 바꿔 가며 본다. 휴대폰은 좁은 화면(360×640)에서 가로 넘침이 없는지 본다.
//   node layout8.mjs   → 캡처는 tests/out/layout8/
import { setup, sleep, openHost, join, until, G, fillSaju, hanja } from './lib.mjs';

const T = await setup({ port: 8822, shots: 'tests/out/layout8', base: process.env.BASE_URL });
const { check, step, shot, BASE } = T;
const NAMES = ['고래', '달빛', '밤식빵이에요', '초록', '모카', '여울', '여덟글자닉네임임', '하루'];
// 일주가 골고루, 이름이 긴 동물(푸른 호랑이·하얀 원숭이·검은 호랑이·붉은 원숭이)이 섞이게 고른 날짜
const BIRTHS = [
  { cal: 'solar', y: 1999, m: 12, d: 28, h: 5, mi: 30 }, { cal: 'solar', y: 2000, m: 1, d: 3 }, { cal: 'solar', y: 1999, m: 12, d: 16, h: 23, mi: 40 }, { cal: 'solar', y: 1999, m: 12, d: 10 },
  { cal: 'solar', y: 1992, m: 10, d: 24, h: 5, mi: 30 }, { cal: 'lunar', y: 1988, m: 5, d: 18, h: 10, mi: 20 }, { cal: 'solar', y: 1995, m: 3, d: 15 }, { cal: 'lunar', y: 2001, m: 4, leap: true, d: 9, h: 14, mi: 0 },
];
const ANS = ['건조기', '혼자 온천 여행', '바로 다른 친구한테 연락해서 약속을 다시 잡았던 그날의 나를 아주 많이 칭찬해 주고 싶어요 정말로', '러닝화', '일단 해 보자', '아침 산책과 따뜻한 보리차 한 잔', '퇴근길에 본 노을이 너무 예뻐서 한참을 서 있었던 날', '오히려 좋아'];

/** TV: 카드·줄이 잘리거나 화면 밖으로 나가지 않는지, 도감 그림이 글자와 겹치지 않는지 */
const fits = (tv) => tv.evaluate(() => {
  const bad = [];
  const hit = (a, b) => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;
  for (const c of document.querySelectorAll('#dynView .card, #dynView .q-row, #dynView .qa-side, #lobbyView .person, .card-owner')) {
    if (c.scrollHeight > c.clientHeight + 2 || c.scrollWidth > c.clientWidth + 2) bad.push('넘침: ' + c.innerText.slice(0, 20).replace(/\n/g, ' '));
    const r = c.getBoundingClientRect();
    if (r.width && (r.bottom > innerHeight + 1 || r.right > innerWidth + 1)) bad.push('밖: ' + c.innerText.slice(0, 20));
  }
  for (const c of document.querySelectorAll('#dynView .card.dex')) {
    const box = c.getBoundingClientRect();
    const art = c.querySelector('.dex-art').getBoundingClientRect();
    if (art.top < box.top - 1 || art.left < box.left - 1) bad.push('그림이 카드 밖: ' + c.innerText.slice(0, 10));
    for (const sel of ['.dex-name', '.dex-tag', '.dex-chips', '.card-owner']) if (hit(art, c.querySelector(sel).getBoundingClientRect())) bad.push(`그림과 ${sel} 겹침: ` + c.innerText.slice(0, 10));
    for (const sel of ['.dex-name', '.dex-tag', '.dex-chips']) {
      const r = c.querySelector(sel).getBoundingClientRect();
      if (r.right > box.right + 1 || r.left < box.left - 1 || hit(r, c.querySelector('.card-owner').getBoundingClientRect())) bad.push(`${sel} 넘침: ` + c.innerText.slice(0, 10));
    }
    const chips = [...c.querySelectorAll('.dex-chips span')].map((x) => x.getBoundingClientRect());
    if (chips.some((r) => r.right > box.right + 1)) bad.push('꽃·계절 넘침: ' + c.innerText.slice(0, 10));
  }
  for (const c of document.querySelectorAll('#dynView .q-title, #dynView .q-sub, #dynView .prog b')) {
    const r = c.getBoundingClientRect();
    if (r.left < 0 || r.right > innerWidth + 1) bad.push('밖: ' + c.innerText.slice(0, 20));
  }
  for (const c of document.querySelectorAll('#dynView .prog b')) if (c.scrollWidth > c.clientWidth + 1) bad.push('닉네임 잘림: ' + c.innerText);
  const list = document.querySelector('#dynView .qa-list');
  if (list && list.scrollHeight > list.clientHeight + 2) bad.push('문항 목록이 한 화면을 넘음');
  const v = document.querySelector('#dynView .view') || document.querySelector('#lobbyView');
  const m = document.querySelector('#main').getBoundingClientRect();
  if (v && !v.hidden && v.getBoundingClientRect().bottom > m.bottom + 1) bad.push('본문이 아래 띠를 넘음');
  const f = document.querySelector('#controls');
  if (f.scrollWidth > f.clientWidth + 1) bad.push('아래 띠 가로 넘침');
  if (document.documentElement.scrollWidth > innerWidth) bad.push('가로 넘침');
  return bad;
});
const phoneFits = (p) => p.evaluate(() => {
  const bad = [];
  if (document.documentElement.scrollWidth > innerWidth) bad.push('가로 넘침');
  for (const c of document.querySelectorAll('#panel .pillar, #panel .who-card, #panel .qa-item, #panel .five-row, #panel .seg button, #panel .btn, #top')) {
    const r = c.getBoundingClientRect();
    if (r.right > innerWidth + 1 || c.scrollWidth > c.clientWidth + 2) bad.push('넘침: ' + c.innerText.slice(0, 16).replace(/\n/g, ' '));
  }
  return bad;
});

try {
  const { page: tv } = await T.newHost();
  const code = await openHost(tv, BASE);
  await sleep(1000);
  step('휴대폰 8대 입장');
  const phones = [];
  for (let i = 0; i < NAMES.length; i++) {
    const { page } = await T.newPhone(NAMES[i], i === 2 ? { width: 360, height: 640 } : undefined);
    phones.push(page);
  }
  const small = phones[2];
  await Promise.all(phones.map((p, i) => join(p, BASE, code, NAMES[i])));
  check('8명 입장', await until(() => G(tv, () => window.__plan.G.players.filter((p) => p.connected).length === 8), 40000));
  const { page: ninth } = await T.newPhone('아홉째');
  await ninth.goto(`${BASE}/play.html?room=${code}`);
  await ninth.waitForSelector('#nameInput');
  await ninth.fill('#nameInput', '아홉째');
  await ninth.click('#nameForm button');
  check('9번째는 "꽉 찼어요" 안내', await until(async () => (await ninth.textContent('#app')).includes('꽉 찼어요'), 30000));
  await ninth.close();

  const both = async (name) => {
    for (const [w, h] of [[1920, 1080], [1366, 768]]) {
      await tv.setViewportSize({ width: w, height: h });
      await sleep(300);
      const bad = await fits(tv);
      check(`${name} · ${w}×${h} 잘림·넘침 없음`, bad.length === 0, [...new Set(bad)].join(' | '));
      await shot(tv, `${name}-${w}`);
    }
    await tv.setViewportSize({ width: 1920, height: 1080 });
  };
  const phoneOk = async (name) => {
    const bad = await phoneFits(small);
    check(`좁은 휴대폰(360×640) · ${name} 넘침 없음`, bad.length === 0, [...new Set(bad)].join(' | '));
    await shot(small, `phone360-${name}`, { fullPage: true });
  };
  await both('00-lobby');
  await phoneOk('00-lobby');

  step('① 사주 · 동물 도감');
  await tv.click('#ctx [data-act="stage"]');
  await small.waitForSelector('#sajuForm');
  await small.click('[data-act="sj-know"][data-v="yes"]');
  await phoneOk('01-saju-form');
  await both('01-saju-wait-0');
  await Promise.all(phones.map((p, i) => fillSaju(p, BIRTHS[i])));
  check('카드 8장', await until(() => G(tv, () => Object.keys(window.__plan.G.saju.cards).length === 8)));
  await phoneOk('02-saju-result');
  check('휴대폰 8대 모두 한자 없음', (await Promise.all(phones.map(hanja))).join('') === '');
  await both('02-saju-wait-8');
  await tv.click('#ctx [data-act="dex-open"]');
  await both('03-dex-8');
  await tv.click('#ctx [data-act="dex-all"]');
  await both('03-dex-8-shown');
  check('TV 도감 한자 없음', (await hanja(tv)) === '');
  // 카드 장수별 배치(1~7장): 도감 순서를 잠깐 줄여서 본다
  const full = await G(tv, () => [...window.__plan.G.saju.order]);
  for (const n of [1, 2, 3, 4, 5, 6, 7]) {
    await G(tv, ([o, k]) => { window.__plan.G.saju.order = o.slice(0, k); window.__plan.sync(); }, [full, n]);
    await both(`04-dex-${n}`);
  }
  await G(tv, (o) => { window.__plan.G.saju.order = o; window.__plan.sync(); }, full);

  step('② 2026 돌아보기');
  await tv.click('#steps [data-v="y26"]');
  await Promise.all(phones.map(async (p, i) => {
    await p.waitForSelector('#qa-0');
    for (let q = 0; q < 10; q++) if (q === 0 || (i + q) % 4 !== 3) await p.fill(`#qa-${q}`, q === 0 ? ANS[i] : ANS[(i + q) % ANS.length]);
    if (i % 2 === 0) await p.click('#qaDoneBtn');
  }));
  check('8명의 답이 TV에 모임', await until(() => G(tv, () => { const g = window.__plan.G.y26; const q = window.__plan.qsOf('y26'); return Object.keys(g.answers[q[0].id] || {}).length === 8 && g.done.length === 4; }), 30000));
  await phoneOk('03-qa');
  await both('05-qa-list');
  await tv.click('#ctx [data-act="qa-open"]');
  check('1번 문항 답 카드 8장', await until(async () => (await tv.$$('.card.ans')).length === 8));
  await both('06-qa-open-8');
  await tv.click('#ctx [data-act="qa-all"]');
  await both('06-qa-open-8-shown');
  await phoneOk('04-qa-on-tv');
  // 답 카드 장수별 배치(1~7장)
  const qid = await G(tv, () => window.__plan.G.y26.cur);
  const ord = await G(tv, (q) => [...window.__plan.G.y26.open[q].order], qid);
  for (const n of [1, 2, 3, 4, 5, 6, 7]) {
    await G(tv, ([q, o, k]) => { window.__plan.G.y26.open[q].order = o.slice(0, k); window.__plan.sync(); }, [qid, ord, n]);
    await both(`07-qa-open-${n}`);
  }
  await G(tv, ([q, o]) => { window.__plan.G.y26.open[q].order = o; window.__plan.sync(); }, [qid, ord]);

  step('문항 15개(최대) · 긴 문항');
  await tv.click('#ctx [data-act="qa-back"]');
  await tv.click('[data-act="ed-open"]');
  for (let i = 0; i < 5; i++) {
    await tv.fill('#edForm input[name="text"]', i === 0 ? '작년에 가장 고마웠던 사람과 그 사람에게 지금이라도 꼭 전하고 싶은 말을 한 문장으로 적어 본다면 무엇인가요' : `새로 넣은 문항 ${i + 1}`);
    await tv.click('#edForm button.btn-primary');
  }
  check('문항 15개까지 추가', await until(async () => (await tv.$$('.ed-row')).length === 15));
  await tv.fill('#edForm input[name="text"]', '열여섯째');
  await tv.click('#edForm button.btn-primary');
  check('16번째는 안내하고 넣지 않음', await until(async () => (await tv.textContent('.cp-err')).includes('15개까지')) && (await tv.$$('.ed-row')).length === 15);
  await shot(tv, '08-editor-15');
  await tv.click('[data-act="ed-close"]');
  await both('08-qa-list-15');
  await tv.click('.qa-row >> nth=10 >> .q-row');
  await both('09-qa-open-long-question');
  await phoneOk('05-qa-15');
  await tv.click('[data-act="ed-open"]');
  await tv.click('[data-act="ed-default"]');
  await tv.click('[data-act="ed-close"]');

  step('next? 2차 안내');
  await tv.click('#nextBtn');
  await tv.click('[data-act="next-vote"]');
  await Promise.all(phones.map((p, i) => p.waitForSelector('.next-choice').then(() => (i < 6 ? p.click(`.next-choice.${i % 3 ? 'yes' : 'no'}`) : null))));
  await tv.click('[data-act="next-view"]');
  check('투표 6명 도착', await until(() => G(tv, () => { const t = window.__plan.nextTally(); return t.yes.length + t.no.length === 6; })));
  for (const [w, h] of [[1920, 1080], [1366, 768]]) {
    await tv.setViewportSize({ width: w, height: h });
    await sleep(300);
    check(`2차 결과 창 · ${w}×${h} 화면 안`, await tv.evaluate(() => { const r = document.querySelector('.nx-box').getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight + 1 && document.querySelector('.nx-box').scrollHeight <= document.querySelector('.nx-box').clientHeight + 2; }));
    await shot(tv, `10-next-result-${w}`);
  }
  const bad = await phoneFits(small);
  check('좁은 휴대폰 · 2차 투표 화면 넘침 없음', bad.length === 0 && await small.evaluate(() => document.documentElement.scrollWidth <= innerWidth), bad.join(' | '));
  await shot(small, 'phone360-06-next');
} catch (e) {
  await T.finish(e);
}
await T.finish();

// 8명 화면 배치 확인(로컬, 크롬 8대): 긴 글이 들어가도 TV 카드가 잘리거나 넘치지 않는지 1920×1080 · 1366×768 에서 본다.
//   node layout8.mjs   → 캡처는 tests/out/layout8/
import { setup, sleep, openHost, join, until, G } from './lib.mjs';

const T = await setup({ port: 8822, shots: 'tests/out/layout8', base: process.env.BASE_URL });
const { check, step, shot, BASE } = T;
const NAMES = ['민지', '준호', '서연이에요', '도윤', '하은', '지우', '여덟글자이름이야', '수아'];
const NOW = ['주말마다 가는 동네 카페', '', '요즘 매일 들고 다니는 필름 카메라인데 아직 한 롤도 다 못 찍었어요 정말로요', '헬스장 락커 키', '고양이 간식', '새로 산 러닝화', '퇴근길 노을 사진', '읽다 만 책'];
const WHY = ['일은 많은데 기분은 괜찮아서', '요즘 자꾸 생각나는 사람이 있어서', '아침에 눈 뜨자마자 회사 가기 싫었는데 막상 오니까 또 괜찮아진 그런 하루라서요', '', '그냥', '비 오는 날이 좋아서', '번쩍번쩍 정신없는 하루', '무지개 뜰 것 같은 기분'];
const ANS = ['사실 조금 좋다. 집에 있고 싶었음', '서운하지만 티는 안 냄', '바로 다른 친구한테 연락해서 약속을 다시 잡는다. 나온 김에 놀아야 하니까 어쩔 수 없음', '이미 화장 다 했으면 화남', '넷플릭스 켠다', '혼자 영화 보러 감', '괜찮아~ 라고 보내고 안 괜찮음', '오히려 좋아'];
const SAY = ['젓가락으로 눌러 주는 건 매너', '내 연인이면 싫다', '상황에 따라 다르지만 굳이 내 앞에서 그럴 필요가 있나 싶긴 함 솔직히 말하면 그래', '떼 주는 게 뭐 어때서', '절대 안 됨', '깻잎을 안 먹으면 됨', '나는 괜찮은데 상대가 싫어할 듯', '관심 없음'];

/** 카드 글이 잘리지 않았는지: 카드 안쪽 내용이 카드 높이를 넘지 않고, 화면에 가로 넘침이 없는지 */
const fits = (tv) => tv.evaluate(() => {
  const bad = [];
  for (const c of document.querySelectorAll('#dynView .card, #dynView .q-row, #dynView .vs-side, #dynView .reveal, #dynView .reveal-main')) {
    if (c.scrollHeight > c.clientHeight + 2 || c.scrollWidth > c.clientWidth + 2) bad.push(c.innerText.slice(0, 20));
    const r = c.getBoundingClientRect();
    if (r.bottom > innerHeight + 1 || r.right > innerWidth + 1) bad.push('밖: ' + c.innerText.slice(0, 20));
  }
  const v = document.querySelector('#dynView .view');
  const m = document.querySelector('#main').getBoundingClientRect();
  if (v && v.getBoundingClientRect().bottom > m.bottom + 1) bad.push('본문이 아래 띠를 넘음');
  if (document.documentElement.scrollWidth > innerWidth) bad.push('가로 넘침');
  return bad;
});

try {
  const { page: tv } = await T.newHost();
  const code = await openHost(tv, BASE);
  await sleep(1000);
  step('휴대폰 8대 입장');
  const phones = [];
  for (const name of NAMES) {
    const { page } = await T.newPhone(name);
    phones.push(page);
  }
  await Promise.all(phones.map((p, i) => join(p, BASE, code, NAMES[i])));
  check('8명 입장', await until(() => G(tv, () => window.__talk.G.players.filter((p) => p.connected).length === 8), 40000));
  const { page: ninth } = await T.newPhone('아홉째');
  await ninth.goto(`${BASE}/play.html?room=${code}`);
  await ninth.waitForSelector('#nameInput');
  await ninth.fill('#nameInput', '아홉째');
  await ninth.click('#nameForm button');
  check('9번째는 "꽉 찼어요" 안내', await until(async () => (await ninth.textContent('#app')).includes('꽉 찼어요'), 30000));
  await ninth.close();
  const ids = await G(tv, (names) => names.map((n) => window.__talk.G.players.find((p) => p.name === n).id), NAMES);

  const both = async (name) => {
    for (const [w, h] of [[1920, 1080], [1366, 768]]) {
      await tv.setViewportSize({ width: w, height: h });
      await sleep(300);
      const bad = await fits(tv);
      check(`${name} · ${w}×${h} 잘림·넘침 없음`, bad.length === 0, bad.join(' | '));
      await shot(tv, `${name}-${w}`);
    }
    await tv.setViewportSize({ width: 1920, height: 1080 });
  };
  await both('00-lobby');

  step('① 요즘의 나');
  await tv.click('#steps [data-v="now"]');
  await Promise.all(phones.map(async (p, i) => {
    await p.waitForSelector('#nowInput');
    if (NOW[i]) { await p.fill('#nowInput', NOW[i]); await p.click('#nowForm button.btn-primary'); } else await p.click('[data-act="now-skip"]');
  }));
  check('카드 8장', await until(() => G(tv, () => Object.keys(window.__talk.G.now.cards).length === 8)));
  await both('01-now-hidden');
  await tv.click(`.card[data-id="${ids[2]}"]`);
  await both('02-now-reveal-long');
  await tv.click(`.card[data-id="${ids[1]}"]`);
  await both('02b-now-reveal-noline');
  for (const id of ids) await tv.click(`.card[data-id="${id}"]`);
  await both('02c-now-reveal-last');
  await tv.click('#ctx [data-act="all-on"]');
  check('① 전체 보기: 8명 답이 모두 보임', await until(async () => { const t = await tv.evaluate(() => document.querySelector('#dynView').innerText); return NOW.filter(Boolean).every((x) => t.includes([...x].slice(0, 40).join(''))); }));
  await both('02d-now-all');

  step('② 오늘의 나');
  await tv.click('#steps [data-v="today"]');
  const W = await G(tv, () => window.__talk.WEATHER.map((w) => w.id));
  await Promise.all(phones.map(async (p, i) => {
    await p.waitForSelector('#todayForm');
    if (i % 3 === 1) { await p.click('[data-act="kind"][data-v="song"]'); await p.fill('#songInput', i === 1 ? '밤편지' : '사랑은 늘 도망가 그리고 아주 긴 노래 제목이 여기에'); } else await p.click(`.w[data-v="${W[i]}"]`);
    if (WHY[i]) await p.fill('#whyInput', WHY[i]);
    await p.click('#todayForm button.btn-primary');
  }));
  check('카드 8장', await until(() => G(tv, () => Object.keys(window.__talk.G.today.cards).length === 8)));
  await both('03-today-hidden');
  await tv.click(`.card[data-id="${ids[2]}"]`);
  await both('04-today-reveal-long');
  await tv.click(`.card[data-id="${ids[7]}"]`);
  await both('05-today-reveal-song');
  for (const id of ids) await tv.click(`.card[data-id="${id}"]`);
  await tv.click('#ctx [data-act="all-on"]');
  await both('05b-today-all');

  step('③ 상황 질문');
  await tv.click('#steps [data-v="q"]');
  await both('06-q-list');
  await tv.click('.q-row >> nth=1');
  await Promise.all(phones.map(async (p, i) => { await p.waitForSelector('#qInput'); await p.fill('#qInput', ANS[i]); if (i < 5) await p.click('#qForm button'); }));
  await until(() => G(tv, () => Object.keys(window.__talk.G.q.cur.answers).length === 5));
  await both('07-q-collect');
  await Promise.all(phones.slice(5).map((p) => p.click('#qForm button')));
  await until(() => G(tv, () => Object.keys(window.__talk.G.q.cur.answers).length === 8));
  await tv.click('#ctx [data-act="q-open"]');
  await tv.click('.card.ans >> nth=0');
  await tv.click('.card.ans >> nth=5');
  await both('08-q-open');

  step('⚡ 즉석 논쟁');
  await tv.click('#debateBtn');
  await tv.click('.cp-row >> nth=2 >> [data-act="cp-go"]');
  await Promise.all(phones.map(async (p, i) => { await p.waitForSelector('.vote-opt'); if (i < 7) await p.click(`.vote-opt[data-i="${i < 5 ? 0 : 1}"]`); }));
  await until(() => G(tv, () => Object.keys(window.__talk.G.debate.votes).length === 7));
  await both('09-debate-vote-live');
  await tv.click('#ctx [data-act="db-reveal"]');
  await sleep(900);
  await both('10-debate-vote-result');
  check('막대 결과: 5표 71% · 2표 29%', await until(async () => { const t = await tv.evaluate(() => document.querySelector('#dynView').innerText); return t.includes('71%') && t.includes('29%'); }));
  await tv.click('#ctx [data-act="db-close"]');
  await tv.click('#debateBtn');
  await tv.click('.cp-row >> nth=4 >> [data-act="cp-go"]');
  await Promise.all(phones.map(async (p, i) => { await p.waitForSelector('#sayInput'); await p.fill('#sayInput', SAY[i]); await p.click('#sayForm button'); }));
  await until(() => G(tv, () => Object.keys(window.__talk.G.debate.answers).length === 8));
  await both('11-debate-text-live');
  await tv.click('#ctx [data-act="db-reveal"]');
  await both('12-debate-text-result');
  await tv.click('#ctx [data-act="db-close"]');

  step('next? 결과');
  await tv.click('#nextBtn');
  await tv.click('[data-act="next-vote"]');
  await Promise.all(phones.map(async (p, i) => { await p.waitForSelector('.next-choice'); if (i < 7) await p.click(`.next-choice.${i < 4 ? 'yes' : 'no'}`); }));
  await tv.click('[data-act="next-view"]');
  check('참여 4 · 불참 3 · 아직 1', await until(() => tv.evaluate(() => [...document.querySelectorAll('.nx-col .nx-n b')].map((x) => x.textContent).join() === '4,3,1')));
  await shot(tv, '13-next-result-1920');
  check('2차 결과 창이 화면 안에 들어옴', await tv.evaluate(() => { const r = document.querySelector('.nx-box').getBoundingClientRect(); const b = document.querySelector('.nx-box'); return r.top >= 0 && r.bottom <= innerHeight && b.scrollHeight <= b.clientHeight + 2; }));
  await shot(phones[6], '14-phone-long-name');
} catch (e) {
  await T.finish(e);
}
await T.finish();

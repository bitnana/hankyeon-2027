// 자동 확인 공통 도구: 작은 웹 서버, 브라우저 띄우기, 결과 기록
import { chromium } from 'playwright-core';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.md': 'text/plain; charset=utf-8' };

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** config.js 에 적힌 관리자 비밀번호(값을 따로 외워 두지 않게 파일에서 읽는다) */
export const ADMIN_PASSWORD = (fs.readFileSync(path.join(ROOT, 'config.js'), 'utf8').match(/adminPassword:\s*'([^']*)'/) || [])[1] ?? '';

// 휴대폰의 직접 연결(WebRTC)을 막는다: 중계 후보만 쓰게 하는데 PeerJS 기본 중계(TURN) 서버가 없어 직접 연결이 열리지 않는다.
// → 예비 통로(js/relay.js)로만 붙는 iPhone 상황을 만든다.
export const NO_P2P = () => {
  const O = window.RTCPeerConnection;
  window.RTCPeerConnection = function (cfg) { return new O({ ...(cfg || {}), iceTransportPolicy: 'relay' }); };
  window.RTCPeerConnection.prototype = O.prototype;
};

/**
 * 확인 한 벌(서버 + 브라우저 + 결과표)을 준비한다.
 * shots: 캡처를 둘 폴더(저장소 기준). base 를 주면 작은 서버를 띄우지 않고 그 주소(배포된 사이트)를 연다.
 */
export async function setup({ port, shots, base }) {
  const BASE = base ? base.replace(/\/$/, '') : `http://localhost:${port}`;
  const OUT = path.join(ROOT, shots);
  const results = [];
  const problems = [];
  let failed = 0;

  let server = null;
  if (!base) {
    server = http.createServer((req, res) => {
      const p = decodeURIComponent(new URL(req.url, BASE).pathname);
      const file = path.join(ROOT, p === '/' ? 'index.html' : p);
      if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end('not found'); }
      res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
      fs.createReadStream(file).pipe(res);
    });
    await new Promise((r) => server.listen(port, r));
  }

  const browser = await chromium.launch({
    channel: 'chrome',
    headless: !process.env.HEADED,
    args: ['--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--mute-audio'],
  });
  fs.mkdirSync(OUT, { recursive: true });

  function check(name, ok, detail = '') {
    results.push({ name, ok: !!ok, detail });
    if (!ok) failed++;
    console.log(`${ok ? '  ✓' : '  ✗'} ${name}${detail ? ` — ${detail}` : ''}`);
  }
  const step = (t) => console.log(`\n■ ${t}`);

  function watch(page, label) {
    page.on('pageerror', (e) => problems.push(`[${label}] pageerror: ${e.message}`));
    page.on('console', (m) => {
      if (m.type() !== 'error') return;
      const t = m.text();
      if (/PeerJS|peer-unavailable|Failed to load resource|ERR_|WebSocket|ICE/i.test(t)) return; // 재접속 시도 중 나오는 예상된 로그
      problems.push(`[${label}] console.error: ${t}`);
    });
    page.on('dialog', (d) => d.accept()); // confirm 창은 모두 "확인"
  }

  // 등장 효과가 끝난 뒤 찍는다. SHOTS=0 이면 찍지 않는다.
  const shot = async (page, name, opts = {}) => {
    if (process.env.SHOTS === '0') return;
    await sleep(700);
    await page.screenshot({ path: path.join(OUT, name + '.png'), ...opts });
  };

  async function newPhone(label, size = { width: 390, height: 844 }) {
    const ctx = await browser.newContext({ viewport: size, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'ko-KR' });
    const page = await ctx.newPage();
    watch(page, label);
    return { ctx, page };
  }

  /** TV 창. locked: true 면 관리자 비밀번호를 통과하지 않은 새 브라우저처럼 연다. */
  async function newHost({ locked = false, size = { width: 1920, height: 1080 } } = {}) {
    const ctx = await browser.newContext({ viewport: size, locale: 'ko-KR' });
    if (!locked) await ctx.addInitScript((pw) => { try { sessionStorage.setItem('plan27-admin-v1', pw); } catch { /* 무시 */ } }, ADMIN_PASSWORD);
    const page = await ctx.newPage();
    watch(page, 'TV');
    return { ctx, page };
  }

  /** 끝: 결과를 찍고 종료 코드를 정한다. err가 있으면 중간에 멈춘 것 */
  async function finish(err) {
    if (err) { failed++; console.error('\n확인 중단:', err); }
    const bad = results.filter((r) => !r.ok).length;
    console.log('\n──────── 결과 ────────');
    console.log(`통과 ${results.length - bad} / 실패 ${bad}${err ? ' (+중단 1)' : ''}`);
    for (const r of results.filter((x) => !x.ok)) console.log(`  ✗ ${r.name}${r.detail ? ` — ${r.detail}` : ''}`);
    if (problems.length) {
      console.log(`브라우저 콘솔 오류 ${problems.length}건:`);
      for (const p of [...new Set(problems)]) console.log('  - ' + p);
    } else console.log('브라우저 콘솔 오류 없음');
    if (process.env.SHOTS !== '0') console.log(`캡처: ${OUT}`);
    await browser.close();
    if (server) server.close();
    process.exit(failed || problems.length ? 1 : 0);
  }

  return { BASE, OUT, browser, watch, check, step, shot, newPhone, newHost, finish };
}

/** TV 화면의 진행 상태(G)에서 값을 읽는다. */
export const G = (tv, fn, arg) => tv.evaluate(fn, arg);

/** TV를 열고 방 코드를 돌려준다. */
export async function openHost(tv, BASE, fresh = true) {
  await tv.goto(`${BASE}/host.html${fresh ? '?new=1' : ''}`);
  await tv.waitForFunction(() => window.__plan && window.__plan.netOk && /^\d{4}$/.test(document.querySelector('#code').textContent), null, { timeout: 40000 });
  return tv.evaluate(() => window.__plan.G.code);
}

/** 휴대폰을 방에 넣는다(QR 주소 → 닉네임만 적고 입장). */
export async function join(page, BASE, code, name) {
  await page.goto(`${BASE}/play.html?room=${code}`);
  await page.waitForSelector('#nameInput', { timeout: 30000 });
  await page.fill('#nameInput', name);
  await page.click('#nameForm button');
  await page.waitForSelector('#room:not([hidden])', { timeout: 60000 });
}

/** 화면에 한자가 있으면 그 글자들을 돌려준다(보이지 않는 속성·숨은 요소까지 본다). 없으면 ''. */
export const hanja = (page) => page.evaluate(() => [...new Set(document.documentElement.outerHTML.match(/[\u2E80-\u2FDF\u3005-\u3007\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF]/g) || [])].join(''));

/** 휴대폰에서 사주 입력 칸을 채우고 결과를 본다. b = { cal: 'solar'|'lunar', y, m, d, leap, h, mi } (h 가 없으면 '모름') */
export async function fillSaju(page, b) {
  await page.waitForSelector('#sajuForm', { timeout: 20000 });
  await page.click(`[data-act="sj-cal"][data-v="${b.cal === 'lunar' ? 'lunar' : 'solar'}"]`);
  await page.selectOption('select[data-draft="sj.y"]', String(b.y));
  await page.selectOption('select[data-draft="sj.m"]', String(b.m));
  if (b.leap) await page.click('[data-act="sj-leap"]');
  await page.selectOption('select[data-draft="sj.d"]', String(b.d));
  if (b.h == null) await page.click('[data-act="sj-know"][data-v="no"]');
  else {
    await page.click('[data-act="sj-know"][data-v="yes"]');
    await page.selectOption('select[data-draft="sj.h"]', String(b.h));
    await page.selectOption('select[data-draft="sj.mi"]', String(b.mi ?? 0));
  }
  await page.click('#sajuForm button.btn-primary');
  await page.waitForSelector('.stage.saju-res', { timeout: 20000 });
}

/** 조건이 될 때까지 기다린다(안 되면 false). */
export async function until(fn, ms = 15000, gap = 150) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try { if (await fn()) return true; } catch { /* 다시 */ }
    await sleep(gap);
  }
  return false;
}

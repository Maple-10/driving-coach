const { chromium } = require('playwright');
const fs = require('fs');
// Browser check of the Test Pass: free-drive limits, web checkout and return,
// and the phone-app store flow, against a fake Firebase and a fake store.
// Run from the repo root: node tools/pass-check/check.cjs  (needs Playwright + Chromium)
const path = require('path');
const http = require('http');
const APP = path.join(__dirname, '../../app');
const fake = fs.readFileSync(path.join(__dirname, 'fake-firebase.mjs'), 'utf8');
const realCfg = fs.readFileSync(path.join(APP, 'config.js'), 'utf8');
const TYPES = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const server = http.createServer((req, res) => {
  const file = path.join(APP, decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (!file.startsWith(APP) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
}).listen(8765);
let ok = 0, bad = 0;
const check = (c, msg) => { if (c) { ok++; console.log('  ok  ', msg); } else { bad++; console.log('  FAIL', msg); } };
async function page(b, { web = true, native = null } = {}) {
  const p = await b.newPage({ viewport: { width: 390, height: 844 } });
  p.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  const cfg = realCfg.replace("webLink: null", web ? "webLink: 'https://pay.rev.cat/tok_TEST'" : 'webLink: null')
    .replace("iosKey: null", native ? "iosKey: 'appl_TEST'" : 'iosKey: null');
  await p.route('**/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: cfg }));
  await p.route('**/vendor/firebase.mjs', (r) => r.fulfill({ contentType: 'text/javascript', body: fake }));
  await p.route('https://pay.rev.cat/**', (r) => r.fulfill({ contentType: 'text/html', body: '<h1>checkout</h1>' }));
  if (native) await p.addInitScript(native);
  return p;
}
const settle = (p) => p.waitForTimeout(700);
(async () => {
  const b = await chromium.launch();
  console.log('Web');
  let p = await page(b);
  await p.goto('http://localhost:8765/index.html#/');
  await p.waitForFunction(() => window.__coach);
  await p.evaluate(() => window.__coach.local.set('consent', { at: Date.now(), version: 1 }));
  await p.goto('http://localhost:8765/index.html#/'); await p.reload(); await p.waitForSelector('.free-meter', { timeout: 5000 }).catch(() => {});
  check(/3 free drives left/.test(await p.textContent('.free-meter').catch(() => '')), 'Home shows 3 free drives left');
  const bl = () => p.evaluate(async (fn) => { const m = await import('./lib/billing.js'); return m[fn](); }, 'mayStartDrive');
  const count = (sec) => p.evaluate(async (s) => { const m = await import('./lib/billing.js'); await m.countDrive(s); }, sec);
  await count(30);
  check((await p.evaluate(() => window.__fake.docs['users/u_test']?.drivesUsed ?? 0)) === 0, 'a 30-second drive does not use a free drive');
  await count(600); await count(null);
  check((await p.evaluate(() => window.__fake.docs['users/u_test'].drivesUsed)) === 2, 'two real drives counted on the account');
  check(await bl() === true, 'third drive still allowed');
  await p.evaluate(() => { window.__fake.offline = true; });
  await count(900);
  check((await p.evaluate(() => window.__fake.docs['users/u_test'].drivesUsed)) === 2, 'offline drive not on account yet');
  check(await bl() === false, 'offline: limit still applies from the phone copy');
  await p.evaluate(() => { window.__fake.offline = false; });
  check(await bl() === false, 'back online: still blocked after 3 drives');
  check((await p.evaluate(() => window.__fake.docs['users/u_test'].drivesUsed)) === 3, 'offline drive uploaded to the account later');
  await p.goto('http://localhost:8765/index.html#/setup'); await settle(p);
  check(p.url().endsWith('#/pass/limit'), 'Start a drive goes to the Test Pass screen');
  check(/Your 3 free drives are done/.test(await p.textContent('main')), 'Test Pass screen says the free drives are done');
  await p.goto('http://localhost:8765/index.html#/upload'); await settle(p);
  check(p.url().endsWith('#/pass/limit'), 'Upload videos also goes to the Test Pass screen');
  await p.click('#buy'); await p.waitForURL(/pay\.rev\.cat/);
  const u = new URL(p.url());
  check(u.pathname === '/tok_TEST/u_test' && u.searchParams.get('email') === 'maple.test@example.com' && u.searchParams.get('currency') === 'CAD', `web checkout opens with the account id: ${u.pathname}${u.search}`);
  // RevenueCat sends them back; the account gets the claim a few seconds later.
  await p.goto('http://localhost:8765/index.html?paid=1&app_user_id=u_test');
  await p.waitForTimeout(1200);
  check(p.url().endsWith('/index.html#/pass/wait') && !p.url().includes('paid='), 'back from checkout: waiting screen, query removed');
  await p.evaluate(() => { window.__fake.claims.push('test_pass'); });
  await p.waitForURL(/#\/pass\/done/, { timeout: 8000 }).catch(() => {});
  check(p.url().endsWith('#/pass/done'), 'pass turns on once the account has it');
  check(await bl() === true, 'with the pass, drives are unlimited');
  await p.goto('http://localhost:8765/index.html#/'); await settle(p);
  check(!(await p.$('.free-meter')), 'Home hides the free-drive meter once they have the pass');
  await p.goto('http://localhost:8765/index.html#/settings'); await settle(p);
  check(/Active\. It keeps working until you pass\./.test(await p.textContent('main')), 'Settings shows the pass as active');
  await p.evaluate(() => { window.__fake.claims.length = 0; });
  check(await p.evaluate(async () => { const m = await import('./lib/billing.js'); return (await m.freshPassState()).hasPass; }) === false, 'a refund (claim removed) takes the pass away');
  await p.close();

  console.log('Payments not set up (no keys)');
  p = await page(b, { web: false });
  await p.goto('http://localhost:8765/index.html#/');
  await p.waitForFunction(() => window.__coach);
  await p.evaluate(() => window.__coach.local.set('consent', { at: Date.now(), version: 1 }));
  await p.reload(); await settle(p);
  check(!(await p.$('.free-meter')), 'no meter');
  await p.evaluate(async () => { const m = await import('./lib/billing.js'); for (let i = 0; i < 5; i++) await m.countDrive(600); });
  check(await p.evaluate(async () => (await import('./lib/billing.js')).mayStartDrive()) === true, 'nobody is limited');
  await p.goto('http://localhost:8765/index.html#/pass'); await settle(p);
  check(!p.url().includes('#/pass'), 'the Test Pass screen is not reachable');
  await p.close();

  console.log('iPhone app (fake store)');
  const nativeInit = () => {
    window.__store = { calls: [], owned: false, cancel: false };
    const S = window.__store;
    const info = () => ({ entitlements: { active: S.owned ? { test_pass: { identifier: 'test_pass' } } : {} } });
    const plugin = {
      configure: async (o) => { S.calls.push(['configure', o.appUserID, o.apiKey]); },
      logIn: async (o) => { S.calls.push(['logIn', o.appUserID]); return { customerInfo: info() }; },
      logOut: async () => { S.calls.push(['logOut']); },
      getCustomerInfo: async () => ({ customerInfo: info() }),
      getOfferings: async () => ({ current: { availablePackages: [{ identifier: '$rc_lifetime', product: { identifier: 'ca.dryv.testpass', priceString: '$39.99' } }] } }),
      purchasePackage: async ({ aPackage }) => { S.calls.push(['purchase', aPackage.product.identifier]); if (S.cancel) throw Object.assign(new Error('cancelled'), { code: '1', userCancelled: true }); S.owned = true; return { customerInfo: info() }; },
      restorePurchases: async () => ({ customerInfo: info() }),
    };
    window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'ios', registerPlugin: (n) => (n === 'Purchases' ? plugin : {}) };
  };
  p = await page(b, { web: false, native: nativeInit });
  await p.goto('http://localhost:8765/index.html#/');
  await p.waitForFunction(() => window.__coach);
  await p.evaluate(() => window.__coach.local.set('consent', { at: Date.now(), version: 1 }));
  await p.evaluate(async () => { const m = await import('./lib/billing.js'); for (let i = 0; i < 3; i++) await m.countDrive(600); });
  await p.goto('http://localhost:8765/index.html#/pass/limit'); await p.waitForTimeout(1200);
  check(/\$39\.99/.test(await p.textContent('#buy')), `shows the App Store's own price: "${(await p.textContent('#buy')).trim()}"`);
  check(/Paid through your app store account/.test(await p.textContent('main')) && !/Card payment/.test(await p.textContent('main')), 'no mention of card payment in the app (Apple rule)');
  await p.evaluate(() => { window.__store.cancel = true; });
  await p.click('#buy'); await settle(p);
  check(p.url().endsWith('#/pass/limit') && !(await p.$('.error')), 'cancelling the store sheet just returns, no error');
  await p.evaluate(() => { window.__store.cancel = false; });
  await p.click('#buy'); await p.waitForURL(/#\/pass\/done/, { timeout: 5000 }).catch(() => {});
  check(p.url().endsWith('#/pass/done'), 'buying in the app shows the pass right away');
  const calls = await p.evaluate(() => window.__store.calls);
  check(calls[0][0] === 'configure' && calls[0][1] === 'u_test' && calls[0][2] === 'appl_TEST', 'store uses the account id and the Apple key');
  check(calls.filter((c) => c[0] === 'configure').length === 1, 'store configured only once');
  check(await p.evaluate(async () => (await import('./lib/billing.js')).mayStartDrive()) === true, 'unlimited after buying (before the account hears)');
  await p.close();
  await b.close();
  server.close();
  console.log(`\n${ok} passed, ${bad} failed`);
  process.exit(bad ? 1 : 0);
})();

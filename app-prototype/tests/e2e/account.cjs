// Accounts end to end: the real page, the real account service (demo mode, temporary database), a real browser.
// Starts its own preview server and its own account service; never touches 8765 / 8767 or the real database.
//
//   node tests/e2e/account.cjs [appDir] [port]     the account service takes port + 1
//   ACCOUNT_PYTHON   python of the account service (default: account-service/.venv)
//   SHOTS            folder for screenshots (optional)
//   see lib.cjs for PLAYWRIGHT_DIR and BROWSER_PATH
'use strict';
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { withApp, newPage, openFreeControls, sleep, portFree, passPlayPrompts } = require('./lib.cjs');

const APP = path.resolve(process.argv[2] || path.join(__dirname, '..', '..'));
const PORT = Number(process.argv[3] || 8848);
const SERVICE_DIR = path.resolve(APP, '..', 'account-service');
const SERVICE = 'http://127.0.0.1:' + (PORT + 1);
const PYTHON = process.env.ACCOUNT_PYTHON || path.join(SERVICE_DIR, '.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
const SHOTS = process.env.SHOTS || '';
const ADMIN = '13800000000', ALICE = '13811110001', BOB = '13822220002', CAROL = '13833330003';
let checks = 0;
const pass = text => { checks += 1; console.log('PASS account: ' + text); };
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, name + '.png') }); };

async function startService(dataDir) {
  if (!(await portFree(PORT + 1))) throw new Error('port ' + (PORT + 1) + ' is in use; refusing to talk to an unknown service');
  const env = Object.assign({}, process.env, {
    ACCOUNT_DB_PATH: path.join(dataDir, 'accounts.sqlite3'), ACCOUNT_ALLOWED_ORIGINS: 'http://127.0.0.1:' + PORT,
    // Explicit, so a developer's own .env.local (fixed admin account) cannot clash with this phone-admin run.
    ACCOUNT_ADMIN_PHONES: ADMIN, ACCOUNT_ADMIN_USER: '', ACCOUNT_ADMIN_PASSWORD_HASH: '',
    ACCOUNT_SMS_MODE: 'demo', ACCOUNT_ENV: 'development', PYTHONUTF8: '1', PYTHONDONTWRITEBYTECODE: '1'
  });
  const child = spawn(PYTHON, [path.join(SERVICE_DIR, 'server.py'), '--port', String(PORT + 1)], { cwd: SERVICE_DIR, env, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = '';
  child.stdout.on('data', chunk => { log += chunk; });
  child.stderr.on('data', chunk => { log += chunk; });
  for (let i = 0; i < 100; i += 1) {
    if (await fetch(SERVICE + '/api/health').then(response => response.ok, () => false)) return { child, log: () => log };
    await sleep(100);
  }
  child.kill();
  throw new Error('the account service did not start: ' + log);
}

// A browser context of its own (its own localStorage: "another device") pointed at the test account service.
async function device(browser, base, viewport, api = SERVICE) {
  const app = await newPage(browser, viewport);
  await app.page.addInitScript(address => { window.BEATLAB_ACCOUNT_API = address; }, api);
  await app.page.goto(base);
  await app.page.waitForFunction(() => window.BeatLab && window.BeatAccount);
  return app;
}
const dialog = '#account-dialog';
async function openAccount(page) { await page.click('.avatar[data-account="open"]:visible'); await page.waitForSelector(dialog + '[open]'); }
async function signInWithCode(page, phone) {
  await openAccount(page);
  await page.fill(dialog + ' input[name="phone"]', phone);
  await page.click(dialog + ' [data-account="send-code"]');
  await page.waitForSelector(dialog + ' [data-role="demo-code"]');
  await page.click(dialog + ' [data-account="fill-code"]');
  await page.click(dialog + ' [data-role="submit"]');
  await page.waitForFunction(() => window.BeatAccount.user && !document.querySelector('#account-dialog').open);
}
const idle = page => page.waitForFunction(() => window.BeatAccount.syncState === 'idle');
const stored = (page, key) => page.evaluate(k => JSON.parse(localStorage.getItem(k)), key);
const token = page => page.evaluate(() => JSON.parse(localStorage.getItem('beatlab-account')).token);
async function api(method, route, bearer, body) {
  const response = await fetch(SERVICE + route, { method, headers: Object.assign({ Authorization: 'Bearer ' + bearer }, body ? { 'Content-Type': 'application/json' } : {}), body: body ? JSON.stringify(body) : undefined });
  return { status: response.status, body: await response.json() };
}
// Console noise the browser adds by itself for an answer the page handles (wrong password, revoked session, …).
const unexpected = problems => problems.filter(line => !/status of 40[13]|http 40[13] /.test(line));

async function main({ browser, base }) {
  // ---- guest ------------------------------------------------------------------------------------------------
  const first = await device(browser, base);
  const page = first.page;
  const serviceCalls = [];
  page.on('request', request => { if (request.url().startsWith(SERVICE)) serviceCalls.push(request.method() + ' ' + new URL(request.url()).pathname); });
  await page.reload();
  await page.waitForFunction(() => window.BeatLab && window.BeatAccount);
  await page.click('[data-favorite]');
  const guestFavorites = await stored(page, 'beatlab-favs');
  assert.equal(guestFavorites.length, 1);
  assert.equal(await page.textContent('.avatar'), '登录');
  assert.equal(await page.getAttribute('.avatar', 'aria-label'), '登录或注册');
  assert.deepEqual(serviceCalls, [], 'a guest never contacts the account service');
  assert.deepEqual(first.problems, []);
  pass('a guest plays as before: records in this browser, no request to the account service');

  // ---- sign up ----------------------------------------------------------------------------------------------
  await openAccount(page);
  await shot(page, 'login-empty');
  await page.click(dialog + ' [data-role="submit"]');
  assert.match(await page.textContent(dialog + ' [data-role="error"]'), /11 位手机号/);
  await page.fill(dialog + ' input[name="phone"]', ALICE);
  await page.click(dialog + ' [data-account="send-code"]');
  await page.waitForSelector(dialog + ' [data-role="demo-code"]');
  assert.match(await page.textContent(dialog + ' [data-role="demo"]'), /演示模式，没有发送短信/);
  assert.match(await page.textContent(dialog + ' [data-role="send"]'), /秒后重发/);
  assert.equal(await page.isDisabled(dialog + ' [data-role="send"]'), true);
  await page.fill(dialog + ' input[name="code"]', (await page.textContent(dialog + ' [data-role="demo-code"]')) === '000000' ? '111111' : '000000');
  await page.click(dialog + ' [data-role="submit"]');
  await page.waitForSelector(dialog + ' [data-role="error"]:not([hidden])');
  assert.match(await page.textContent(dialog + ' [data-role="error"]'), /验证码不正确或已过期/);
  await shot(page, 'login-demo-code');
  await page.click(dialog + ' [data-account="fill-code"]');
  await page.click(dialog + ' [data-role="submit"]');
  await page.waitForFunction(() => window.BeatAccount.user && !document.querySelector('#account-dialog').open);
  assert.match(await page.textContent('#toast'), /注册成功/);
  assert.equal(await page.textContent('.avatar'), '鼓');
  assert.equal(await page.getAttribute('.avatar', 'aria-label'), '我的账号：鼓手0001');
  const user = await page.evaluate(() => window.BeatAccount.user);
  assert.equal(user.phone, '138****0001');
  assert.ok(!(await page.evaluate(() => JSON.stringify(localStorage))).includes(ALICE), 'the full phone number is not kept in the browser');
  pass('a wrong code is refused with a reason; the right one registers and signs in (demo code shown, resend counts down)');

  // ---- the three records follow the account, the guest records stay ---------------------------------------------
  assert.equal(await page.locator('[data-favorite][aria-pressed="true"]').count(), 0, 'a new account starts empty');
  assert.deepEqual(await stored(page, 'beatlab-favs'), guestFavorites);
  await page.click('[data-favorite] >> nth=1');
  await page.click('[data-favorite] >> nth=2');
  await idle(page);
  const accountFavorites = await stored(page, `beatlab-acct-${user.id}-favorites`);
  assert.equal(accountFavorites.length, 2);
  assert.ok(!accountFavorites.includes(guestFavorites[0]));
  assert.deepEqual((await api('GET', '/api/account/data', await token(page))).body.favorites, accountFavorites);
  assert.deepEqual(await stored(page, 'beatlab-favs'), guestFavorites, 'guest records are not overwritten');
  pass('favourites saved while signed in go to the account and to the service; the guest list is untouched');

  // ---- nickname, password -------------------------------------------------------------------------------------
  await openAccount(page);
  await shot(page, 'account');
  assert.match(await page.textContent(dialog), /138\*\*\*\*0001/);
  assert.match(await page.textContent(dialog), /未设置，目前用验证码登录/);
  await page.fill(dialog + ' input[name="nickname"]', '<b>小鼓手</b>');
  await page.click(dialog + ' [data-form="nickname"] [data-role="submit"]');
  await page.waitForSelector(dialog + ' [data-role="notice"]:not([hidden])');
  assert.equal(await page.textContent(dialog + ' .acct-identity strong'), '<b>小鼓手</b>');
  assert.equal(await page.locator(dialog + ' .acct-identity strong b').count(), 0, 'a nickname is text, never markup');
  assert.equal(await page.textContent('.avatar'), '<');
  await page.fill(dialog + ' input[name="nickname"]', 'Leo 小鼓手');
  await page.click(dialog + ' [data-form="nickname"] [data-role="submit"]');
  await page.waitForFunction(() => window.BeatAccount.user.nickname === 'Leo 小鼓手');
  await page.click(dialog + ' [data-account="view-password"]');
  await page.click(dialog + ' [data-account="send-code"]');
  await page.waitForSelector(dialog + ' [data-role="demo-code"]');
  await page.click(dialog + ' [data-account="fill-code"]');
  await page.fill(dialog + ' input[name="newPassword"]', 'short1');
  await page.fill(dialog + ' input[name="confirmPassword"]', 'short1');
  await page.click(dialog + ' [data-role="submit"]');
  assert.match(await page.textContent(dialog + ' [data-role="error"]'), /8–64 位/);
  await page.fill(dialog + ' input[name="newPassword"]', 'drum1234');
  await page.click(dialog + ' [data-role="submit"]');
  assert.match(await page.textContent(dialog + ' [data-role="error"]'), /两次输入的新密码不一样/);
  await page.fill(dialog + ' input[name="confirmPassword"]', 'drum1234');
  await shot(page, 'password');
  await page.click(dialog + ' [data-role="submit"]');
  await page.waitForFunction(() => window.BeatAccount.user.hasPassword);
  assert.match(await page.textContent(dialog), /已设置，可以用手机号加密码登录/);
  pass('nickname is changed and shown as text; a password is set with a text-message code after local checks');

  // ---- sign out: back to the guest records, nothing of the account left behind --------------------------------------
  await page.click(dialog + ' [data-account="logout"]');
  await page.waitForFunction(() => !window.BeatAccount.user);
  assert.equal(await page.textContent('.avatar'), '登录');
  const keys = await page.evaluate(() => Object.keys(localStorage));
  assert.ok(!keys.some(key => key.startsWith('beatlab-acct-') || key === 'beatlab-account'), keys.join(','));
  assert.equal(await page.locator('[data-favorite][aria-pressed="true"]').count(), 1);
  assert.equal(await page.getAttribute(`[data-favorite="${guestFavorites[0]}"]`, 'aria-pressed'), 'true');
  pass('signing out shows the guest records again and removes the account records from this browser');

  // ---- another device: password sign-in, records arrive from the service ----------------------------------------
  const second = await device(browser, base);
  await openAccount(second.page);
  await second.page.click(dialog + ' [data-account="mode-password"]');
  await second.page.fill(dialog + ' input[name="phone"]', ALICE);
  await second.page.fill(dialog + ' input[name="password"]', 'wrong0000');
  await second.page.click(dialog + ' [data-role="submit"]');
  await second.page.waitForSelector(dialog + ' [data-role="error"]:not([hidden])');
  assert.match(await second.page.textContent(dialog + ' [data-role="error"]'), /手机号或密码不正确/);
  await second.page.fill(dialog + ' input[name="password"]', 'drum1234');
  await second.page.click(dialog + ' [data-role="submit"]');
  await second.page.waitForFunction(() => window.BeatAccount.user && !document.querySelector('#account-dialog').open);
  await second.page.waitForFunction(() => document.querySelectorAll('[data-favorite][aria-pressed="true"]').length === 2);
  assert.equal(await second.page.textContent('.avatar'), 'L');
  for (const id of accountFavorites) assert.equal(await second.page.getAttribute(`[data-favorite="${id}"]`, 'aria-pressed'), 'true');
  assert.deepEqual(unexpected(second.problems), []);
  pass('on another device a wrong password is refused, the right one signs in, and the favourites arrive from the service');

  // ---- drum keys belong to the page, not to the dialog --------------------------------------------------------
  await second.page.click('[data-nav="free"]');
  await second.page.click('[data-free-mode="drum"]');   // 自由演奏 asks: drums or piano
  await second.page.locator('.dg-x').click();
  await second.page.keyboard.press('KeyK');
  await second.page.waitForFunction(() => /底鼓/.test(document.querySelector('#last-pad').textContent));
  await second.page.keyboard.press('KeyJ');
  await second.page.waitForFunction(() => /军鼓/.test(document.querySelector('#last-pad').textContent));
  await openFreeControls(second.page);
  await openAccount(second.page);
  await second.page.focus(dialog + ' input[name="nickname"]');
  await second.page.keyboard.type('kk');
  assert.match(await second.page.inputValue(dialog + ' input[name="nickname"]'), /kk/, 'letters typed in a field stay in the field');
  await second.page.focus(dialog + ' [data-account="close"]');
  await second.page.keyboard.press('KeyK');
  await sleep(150);
  assert.match(await second.page.textContent('#last-pad'), /军鼓/, 'no drum hit while the dialog is open');
  await second.page.keyboard.press('Escape');
  await second.page.waitForFunction(() => !document.querySelector('#account-dialog').open);

  // ---- the dialog pauses a play-along; its result is saved to the account -----------------------------------------
  await second.page.keyboard.press('Escape'); // close the controls drawer
  await second.page.locator('.free-stage-view [data-nav="library"]').click();
  await second.page.click('[data-nav="lessons"]');
  await second.page.click('[data-lesson="pulse"]');
  await passPlayPrompts(second.page);   // signed in, no drum connected: the reminder to connect one
  await second.page.click('#dialog [data-action="start-play"]');
  await second.page.waitForFunction(() => window.BeatLab.getState().session && !window.BeatLab.getState().session.paused);
  await openAccount(second.page);
  assert.equal(await second.page.evaluate(() => window.BeatLab.getState().session.paused), true);
  await second.page.click(dialog + ' [data-account="close"]');
  await second.page.click('#pause-button');   // resume and let the short lesson run out
  await second.page.waitForFunction(() => window.BeatLab.getState().page === 'result', null, { timeout: 60000 });
  await second.page.click('[data-result-choice="local"]');   // a lesson has no board: keep it in my records only
  await idle(second.page);
  const cloud = (await api('GET', '/api/account/data', await token(second.page))).body;
  assert.equal(cloud.history.length, 1);
  assert.equal(cloud.history[0].itemId, 'pulse');
  assert.equal(cloud.history[0].title, '找到第一拍');
  pass('drum keys do not reach the page from the dialog; opening it pauses a play-along, and the finished result is saved to the account');

  // ---- what comes back from the service cannot inject markup into the page ------------------------------------------
  await second.page.route(SERVICE + '/api/account/data', async route => {
    if (route.request().method() !== 'GET') return route.continue();
    const entry = cloud.history[0];
    return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': base }, body: JSON.stringify({
      favorites: ['"><img src=x onerror="window.__xss=1">'],
      history: [{ ...entry, id: 'safe1', title: '<img src=x onerror="window.__xss=1">' }, { ...entry, id: 'x" onclick="window.__xss=1', title: 'bad id' },
        { ...entry, id: 'safe2', score: '<img src=x onerror="window.__xss=1">' }, { ...entry, id: 'safe3', cover: '"><img src=x onerror="window.__xss=1">' }],
      recording: null, updatedAt: null }) });
  });
  const pulled = second.page.waitForResponse(response => response.url() === SERVICE + '/api/account/data' && response.request().method() === 'GET');
  await second.page.reload();
  await pulled;
  await second.page.waitForFunction(() => window.BeatAccount && window.BeatAccount.user && window.BeatAccount.syncState === 'idle');
  await second.page.click('[data-nav="history"]');
  await second.page.waitForFunction(() => { const title = document.querySelector('.history-row h3'); return title && title.textContent.includes('onerror'); });
  assert.equal(await second.page.locator('.history-row').count(), 1, 'only the well-formed record is kept');
  assert.equal(await second.page.textContent('.history-row h3'), '<img src=x onerror="window.__xss=1">');
  assert.equal(await second.page.locator('.history-row h3 img, .history-row [onclick]').count(), 0);
  assert.equal(await second.page.evaluate(() => window.__xss), undefined);
  await second.page.unroute(SERVICE + '/api/account/data');
  pass('records from the service are filtered and shown as text: no markup or script gets into the page');

  // ---- phone width --------------------------------------------------------------------------------------------
  const phone = await device(browser, base, { width: 375, height: 667 });
  assert.equal(await phone.page.isVisible('.avatar[data-account="open"]'), true);
  const overflow = () => phone.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  assert.equal(await overflow(), 0);
  const bar = await phone.page.evaluate(() => { const b = document.querySelector('.topbar').getBoundingClientRect(), a = document.querySelector('.avatar').getBoundingClientRect(); return { inside: a.right <= b.right && a.left >= b.left, size: a.width }; });
  assert.ok(bar.inside && bar.size >= 36, JSON.stringify(bar));
  await shot(phone.page, 'mobile-topbar');
  await signInWithCode(phone.page, BOB);
  await openAccount(phone.page);
  const box = await phone.page.evaluate(() => { const r = document.querySelector('#account-dialog').getBoundingClientRect(); return { left: r.left, right: r.right, scroll: document.querySelector('#account-dialog').scrollWidth - document.querySelector('#account-dialog').clientWidth }; });
  assert.ok(box.left >= 0 && box.right <= 375 && box.scroll <= 0, JSON.stringify(box));
  assert.equal(await overflow(), 0);
  await shot(phone.page, 'mobile-account');
  await phone.page.click(dialog + ' [data-account="view-delete"]');
  await shot(phone.page, 'mobile-delete');

  // ---- delete the account -------------------------------------------------------------------------------------
  assert.match(await phone.page.textContent(dialog + ' .acct-warning'), /无法恢复/);
  const bobToken = await token(phone.page);
  await phone.page.click(dialog + ' [data-account="send-code"]');
  await phone.page.waitForSelector(dialog + ' [data-role="demo-code"]');
  await phone.page.click(dialog + ' [data-account="fill-code"]');
  await phone.page.click(dialog + ' [data-role="submit"]');
  await phone.page.waitForFunction(() => !window.BeatAccount.user && !document.querySelector('#account-dialog').open);
  assert.match(await phone.page.textContent('#toast'), /账号已注销/);
  assert.equal(await phone.page.textContent('.avatar'), '登录');
  assert.equal((await api('GET', '/api/account', bobToken)).status, 401);
  assert.ok(!(await phone.page.evaluate(() => Object.keys(localStorage))).some(key => key.startsWith('beatlab-acct-') || key === 'beatlab-account'));
  assert.deepEqual(phone.problems, []);
  pass('at phone width the account button and dialog fit the screen; deleting the account (with its own code) ends it at once');

  // ---- admin console ------------------------------------------------------------------------------------------
  const console_ = await newPage(browser);
  const admin = console_.page;
  await admin.goto(SERVICE + '/admin/');
  await admin.fill('#phone', ALICE);
  await admin.click('[data-mode="password"]');
  await admin.fill('#password', 'drum1234');
  await admin.click('#sign-in-submit');
  await admin.waitForSelector('#denied:not([hidden])');
  assert.equal(await admin.isHidden('#console'), true);
  assert.equal((await api('GET', '/api/admin/users', await admin.evaluate(() => sessionStorage.getItem('beatlab-admin-token')))).status, 403);
  await admin.click('#denied-out');
  await admin.waitForSelector('#sign-in:not([hidden])');
  await admin.click('[data-mode="code"]');
  await admin.fill('#phone', ADMIN);
  await admin.click('#send-code');
  await admin.waitForSelector('#demo-code');
  await admin.click('#sign-in-submit');
  await admin.waitForSelector('#overview:not([hidden])');
  await admin.click('[data-tab="users"]');
  await admin.waitForSelector('#users-body tr[data-user-id]');
  await shot(admin, 'admin-users');
  const table = await admin.textContent('#users-body');
  assert.ok(table.includes(ALICE), 'the console shows the full phone number');
  assert.ok(!table.includes(BOB), 'the deleted account is gone');
  assert.match(await admin.textContent('#users-count'), /共 2 个账号/);
  const aliceRow = `#users-body tr[data-user-id="${user.id}"]`;
  assert.match(await admin.textContent(aliceRow), /Leo 小鼓手/);
  const adminRow = '#users-body tr:has(.tag.admin)';
  assert.equal(await admin.locator(adminRow + ' button').count(), 0, 'no actions on an admin account');
  await admin.click(aliceRow + ' [data-action="disable"]');
  await admin.waitForSelector('#confirm[open]');
  assert.match(await admin.textContent('#confirm-text'), /无法再登录/);
  await shot(admin, 'admin-confirm');
  await admin.click('#confirm-ok');
  await admin.waitForFunction(selector => /已停用/.test(document.querySelector(selector).textContent), aliceRow);
  assert.match(await admin.textContent(aliceRow), /启用/);
  await admin.click('[data-tab="audit"]');
  await admin.waitForSelector('#audit-body tr');
  const audit = await admin.textContent('#audit-body');
  assert.match(audit, /管理员停用账号/);
  assert.match(audit, /用户自行注销/);
  assert.ok(!/138/.test(audit), 'the audit log holds ids only');
  await shot(admin, 'admin-audit');
  assert.deepEqual(unexpected(console_.problems), []);
  pass('the admin console refuses a non-admin, lists full phone numbers, disables one after confirmation and records it');

  // ---- a disabled account is signed out on its device; the page falls back to guest -------------------------------
  await second.page.reload();
  await second.page.waitForFunction(() => window.BeatAccount && !window.BeatAccount.user);
  assert.equal(await second.page.textContent('.avatar'), '登录');
  assert.equal(await second.page.evaluate(() => window.BeatLab.getState().historyCount), 0, 'the account history is no longer shown');
  await openAccount(second.page);
  await second.page.click(dialog + ' [data-account="mode-password"]');
  await second.page.fill(dialog + ' input[name="phone"]', ALICE);
  await second.page.fill(dialog + ' input[name="password"]', 'drum1234');
  await second.page.click(dialog + ' [data-role="submit"]');
  await second.page.waitForSelector(dialog + ' [data-role="error"]:not([hidden])');
  assert.match(await second.page.textContent(dialog + ' [data-role="error"]'), /已被停用/);
  pass('a disabled account is signed out on its device, cannot sign in again, and the page goes on as guest');

  // ---- the account service is not running ------------------------------------------------------------------------
  const offline = await device(browser, base, undefined, 'http://127.0.0.1:9');
  await openAccount(offline.page);
  await offline.page.fill(dialog + ' input[name="phone"]', ALICE);
  await offline.page.click(dialog + ' [data-account="send-code"]');
  await offline.page.waitForSelector(dialog + ' [data-role="error"]:not([hidden])');
  assert.match(await offline.page.textContent(dialog + ' [data-role="error"]'), /账号服务没有连接上/);
  assert.ok(await offline.page.$(dialog + ' input[name="phone"]'), 'the sign-in form is still there');
  assert.equal(await offline.page.$(dialog + ' [data-account="mode-test"]'), null, 'no test sign-in without a service that offers it');
  await shot(offline.page, 'unreachable');
  await offline.page.click(dialog + ' [data-account="close"]');
  await offline.page.click('[data-favorite]');
  assert.equal((await stored(offline.page, 'beatlab-favs')).length, 1);
  assert.ok(offline.problems.every(line => line.includes('127.0.0.1:9') || /ERR_CONNECTION_REFUSED|ERR_UNSAFE_PORT|Failed to load resource/.test(line)), offline.problems.join('\n'));
  pass('with the account service down the sign-in form stays, says so when a code is asked for, and the app keeps working as guest');

  // ---- without a configured service nothing changes (the Android app, a file opened directly) -------------------
  const plain = await newPage(browser);
  await plain.page.addInitScript(() => { window.ReactNativeWebView = { postMessage() {} }; });
  await plain.page.goto(base);
  await plain.page.waitForFunction(() => window.BeatLab && window.BeatAccount);
  assert.equal(await plain.page.evaluate(() => window.BeatAccount.configured), false);
  assert.equal(await plain.page.textContent('.avatar'), 'ME');
  await plain.page.click('.avatar');
  await plain.page.waitForFunction(() => window.BeatLab.getState().page === 'history');
  assert.equal(await plain.page.locator('#account-dialog').count(), 0);
  assert.deepEqual(plain.problems, []);
  pass('inside the Android app (no account service configured) the old button and behaviour are kept');

  // ---- a playable song reminds a guest to sign in; signing in from there goes on with the same song ----------------
  // Last on purpose: it registers one more account, and the admin console check above counts the accounts.
  const fresh = await device(browser, base);
  const guest = fresh.page;
  const showing = () => guest.evaluate(() => {
    const d = document.querySelector('#dialog'), passBy = d.querySelector('[data-action="prompt-guest"], [data-action="prompt-keys"]');
    return { open: d.open, reminder: passBy ? passBy.dataset.action : '', settings: !!d.querySelector('[data-action="start-play"]'), text: d.open ? d.innerText.replace(/\s+/g, ' ') : '' };
  });
  await guest.click('[data-nav="lessons"]');
  await guest.click('[data-lesson="pulse"]');
  let shown = await showing();
  assert.equal(shown.reminder, 'prompt-guest', JSON.stringify(shown));
  assert.match(shown.text, /登录后，记录跟着你走.*找到第一拍.*游客继续.*去登录/);
  await shot(guest, 'reminder-sign-in');
  // "去登录" opens the sign-in dialog in place of the reminder; closed without signing in, the reminder is back
  await guest.click('#dialog [data-action="prompt-login"]');
  await guest.waitForSelector(dialog + '[open]');
  assert.equal((await showing()).open, false);
  assert.match(await guest.textContent(dialog), /登录 \/ 注册/);
  await guest.click(dialog + ' [data-account="close"]');
  await guest.waitForFunction(() => document.querySelector('#dialog').open);
  shown = await showing();
  assert.equal(shown.reminder, 'prompt-guest', JSON.stringify(shown));
  assert.equal(await guest.evaluate(() => window.BeatAccount.user), null);
  // signed in from the reminder: the same lesson goes on, now with the reminder to connect the drum
  await guest.click('#dialog [data-action="prompt-login"]');
  await guest.waitForSelector(dialog + '[open]');
  await guest.fill(dialog + ' input[name="phone"]', CAROL);
  await guest.click(dialog + ' [data-account="send-code"]');
  await guest.waitForSelector(dialog + ' [data-role="demo-code"]');
  await guest.click(dialog + ' [data-account="fill-code"]');
  await guest.click(dialog + ' [data-role="submit"]');
  await guest.waitForFunction(() => window.BeatAccount.user && !document.querySelector('#account-dialog').open);
  await guest.waitForFunction(() => document.querySelector('#dialog').open);
  shown = await showing();
  assert.equal(shown.reminder, 'prompt-keys', JSON.stringify(shown));
  assert.match(shown.text, /还没有连接传感器鼓.*找到第一拍.*未连接.*先用键盘 \/ 触控玩.*去连接设备/);
  await shot(guest, 'reminder-drum');
  await guest.click('#dialog [data-action="prompt-keys"]');
  shown = await showing();
  assert.ok(shown.settings && !shown.reminder && /找到第一拍/.test(shown.text), JSON.stringify(shown));
  // signed in: the next song no longer asks to sign in, only for the drum
  await guest.keyboard.press('Escape');
  // lessons open in order (course-data.js): with the first counted as passed for this account, the second is open
  await guest.evaluate(() => localStorage.setItem('beatlab-lessons-passed-' + window.BeatAccount.user.id, JSON.stringify(['pulse'])));
  await guest.click('[data-nav="library"]');
  await guest.click('[data-nav="lessons"]');
  await guest.click('[data-lesson="alternating"]');
  shown = await showing();
  assert.equal(shown.reminder, 'prompt-keys', JSON.stringify(shown));
  assert.match(shown.text, /左右有来有回/);
  assert.deepEqual(unexpected(fresh.problems), []);
  pass('a playable song reminds a guest to sign in; closing the sign-in dialog returns to the reminder; signed in from it, the same song goes on with the drum reminder');

  // ---- local test sign-in: this demo service on this machine offers a tab that enters with the phone alone ---------
  // After the account counts of the admin console check: it registers one more account.
  const tester = await device(browser, base);
  await openAccount(tester.page);
  await tester.page.fill(dialog + ' input[name="phone"]', '13844440004');
  await tester.page.waitForSelector(dialog + ' [data-account="mode-test"]');
  assert.equal(await tester.page.inputValue(dialog + ' input[name="phone"]'), '13844440004', 'the tab arrives without clearing the form');
  await tester.page.click(dialog + ' [data-account="mode-test"]');
  assert.equal(await tester.page.$(dialog + ' input[name="code"]'), null, 'no code field');
  assert.equal(await tester.page.$(dialog + ' input[name="password"]'), null, 'no password field');
  assert.match(await tester.page.textContent(dialog + ' [data-role="submit"]'), /直接进入/);
  await shot(tester.page, 'login-test');
  await tester.page.click(dialog + ' [data-role="submit"]');
  await tester.page.waitForFunction(() => window.BeatAccount.user && !document.querySelector('#account-dialog').open);
  assert.match(await tester.page.textContent('#toast'), /测试账号已创建/);
  assert.equal(await tester.page.evaluate(() => window.BeatAccount.user.nickname), '鼓手0004');
  const throughProxy = await fetch(SERVICE + '/api/auth/login/test', { method: 'POST', body: JSON.stringify({ phone: '13855550005' }),
    headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '203.0.113.9' } });
  assert.equal(throughProxy.status, 404, 'through a proxy there is no test sign-in');
  assert.deepEqual(unexpected(tester.problems), []);
  pass('a local demo service offers a 测试账号 tab: the phone alone signs in (or up), no code; through a proxy it does not exist');
}

(async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'beatlab-account-e2e-'));
  if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
  let service;
  try {
    service = await startService(dataDir);
    await withApp(APP, String(PORT), main);
    console.log(`account: ${checks} checks passed`);
  } catch (error) {
    console.error(error);
    if (service) console.error('--- account service log ---\n' + service.log().split('\n').filter(line => !/验证码/.test(line)).slice(-25).join('\n'));
    process.exitCode = 1;
  } finally {
    if (service) service.child.kill();
    await sleep(300);
    fs.rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
})();

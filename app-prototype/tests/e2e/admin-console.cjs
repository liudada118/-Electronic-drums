// The operations console of the account service, end to end: the real service (temporary database, a fixed admin
// account made up for this run) and a real browser. No preview server is needed: the console is served by the
// account service itself. Never touches 8767 or the real database.
//
//   node tests/e2e/admin-console.cjs [port]
//   ACCOUNT_PYTHON   python of the account service (default: account-service/.venv)
//   SHOTS            folder for screenshots (optional)
//   see lib.cjs for PLAYWRIGHT_DIR and BROWSER_PATH
'use strict';
const assert = require('node:assert/strict');
const { spawn, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { newPage, sleep, portFree, loadPlaywright, BROWSER } = require('./lib.cjs');

const PORT = Number(process.argv[2] || 8851);
const SERVICE_DIR = path.resolve(__dirname, '..', '..', '..', 'account-service');
const SERVICE = 'http://127.0.0.1:' + PORT;
const PYTHON = process.env.ACCOUNT_PYTHON || path.join(SERVICE_DIR, '.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
const SHOTS = process.env.SHOTS || '';
// Made up for this run; the service only ever sees the hash.
const USER = 'operator', PASSWORD = 'sample-pass-1', MEMBER = '13811110001';
const MARKUP = '<img src=x onerror="window.__xss=1">';
let checks = 0;
const pass = text => { checks += 1; console.log('PASS admin console: ' + text); };
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, name + '.png') }); };
// Calendar day in China, the way license periods are entered.
const chinaDay = offset => new Date(Date.now() + offset * 86400e3).toLocaleDateString('sv-SE', { timeZone: 'Asia/Shanghai' });

async function startService(dataDir) {
  if (!(await portFree(PORT))) throw new Error('port ' + PORT + ' is in use; refusing to talk to an unknown service');
  const hashed = spawnSync(PYTHON, ['-c', 'import sys; from account_service.security import hash_password; print(hash_password(sys.argv[1]))', PASSWORD],
    { cwd: SERVICE_DIR, encoding: 'utf8' });
  if (hashed.status !== 0) throw new Error('could not hash the test password: ' + hashed.stderr);
  // Every admin setting is given here, so a developer's own .env.local cannot change what is tested.
  const env = Object.assign({}, process.env, {
    ACCOUNT_DB_PATH: path.join(dataDir, 'accounts.sqlite3'), ACCOUNT_ADMIN_PHONES: '', ACCOUNT_ADMIN_USER: USER,
    ACCOUNT_ADMIN_PASSWORD_HASH: hashed.stdout.trim(), ACCOUNT_SMS_MODE: 'demo', ACCOUNT_ENV: 'development',
    PYTHONUTF8: '1', PYTHONDONTWRITEBYTECODE: '1'
  });
  const child = spawn(PYTHON, [path.join(SERVICE_DIR, 'server.py'), '--port', String(PORT)], { cwd: SERVICE_DIR, env, stdio: ['ignore', 'pipe', 'pipe'] });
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

async function call(method, route, bearer, body) {
  const headers = {};
  if (bearer) headers.Authorization = 'Bearer ' + bearer;
  if (body) headers['Content-Type'] = 'application/json';
  const response = await fetch(SERVICE + route, { method, headers, body: body ? JSON.stringify(body) : undefined });
  return { status: response.status, body: await response.json() };
}
// Answers the page handles itself (a wrong password, a refused change or a rejected form) still show up in the
// browser console; the page shows them in its own message area.
const unexpected = problems => problems.filter(line => !/status of 40[0139]|http 40[0139] /.test(line));
const toast = page => page.textContent('#toast');
const songRow = title => `#songs-body tr:has(td.name:text-is("${title}"))`;
async function confirm(page) { await page.waitForSelector('#confirm[open]'); await page.click('#confirm-ok'); await page.waitForSelector('#confirm:not([open])', { state: 'attached' }); }

async function main(browser) {
  // A member account, so the account list is not empty.
  const code = (await call('POST', '/api/auth/code', null, { phone: MEMBER })).body.demoCode;
  assert.equal((await call('POST', '/api/auth/login', null, { phone: MEMBER, code })).status, 200);

  const view = await newPage(browser);
  const page = view.page;
  await page.goto(SERVICE + '/admin/');

  // ---- sign-in: user name and password only ----------------------------------------------------------------
  await page.waitForSelector('#fixed-sign-in:not([hidden])');
  for (const selector of ['#sign-in', '#phone', '#send-code', '#code', '[data-mode="code"]', '#console'])
    assert.equal(await page.isVisible(selector), false, selector + ' must not be shown with a fixed admin account');
  assert.ok(!/验证码|手机号/.test(await page.innerText('main')), 'nothing about phones or codes on the sign-in screen');
  await shot(page, 'admin-sign-in');
  await page.click('#fixed-submit');
  assert.match(await page.textContent('#fixed-error'), /请输入用户名和密码/);
  await page.fill('#admin-username', USER);
  await page.fill('#admin-password', 'wrong-password');
  await page.click('#fixed-submit');
  await page.waitForFunction(() => /用户名或密码不正确/.test(document.querySelector('#fixed-error').textContent));
  assert.equal(await page.isVisible('#console'), false);
  await page.fill('#admin-password', PASSWORD);
  await page.keyboard.press('Enter');
  await page.waitForSelector('#overview:not([hidden])');
  assert.equal(await page.textContent('#who-name'), USER);
  assert.equal(await page.inputValue('#admin-password'), '', 'the password does not stay in the form');
  await page.waitForFunction(() => document.querySelector('#ov-users').textContent === '1');
  assert.equal(await page.textContent('#ov-songs'), '0');
  await shot(page, 'admin-overview-empty');
  pass('the fixed admin account signs in with user name and password; no phone or code is asked for');

  // ---- a song starts as a draft and cannot go on the shelf without a license -------------------------------
  await page.click('[data-tab="songs"]');
  await page.waitForFunction(() => /曲库还是空的/.test(document.querySelector('#songs-body').textContent));
  await page.click('#song-new');
  await page.waitForSelector('#song-dialog[open]');
  await page.click('#song-save');
  await page.waitForSelector('#song-error:not([hidden])');
  assert.match(await page.textContent('#song-error'), /歌曲名/);
  await page.fill('#song-title', '示例歌曲');
  await page.fill('#song-artist', '示例乐队');
  await page.fill('#song-bpm', '96');
  await page.selectOption('#song-difficulty', 'hard');
  await page.fill('#song-tags', '流行， 入门');
  await page.click('#song-save');
  const row = songRow('示例歌曲');
  await page.waitForSelector(row);
  assert.match(await page.textContent(row), /示例乐队.*96.*困难.*草稿.*无授权.*0\/0/);
  assert.match(await page.textContent('#songs-count'), /共 1 首/);
  await page.click(row + ' [data-action="publish"]');
  await confirm(page);
  await page.waitForFunction(() => /没有生效中的授权/.test(document.querySelector('#toast').textContent));
  await page.waitForSelector(row + ' [data-action="publish"]');
  assert.match(await page.textContent(row), /草稿/);
  pass('a new song is a draft, and putting it on the shelf without a license is refused');

  // ---- license, then the shelf ------------------------------------------------------------------------------
  await page.click(row + ' [data-action="licenses"]');
  await page.waitForSelector('#license-dialog[open]');
  await page.waitForFunction(() => /还没有授权记录/.test(document.querySelector('#license-body').textContent));
  await page.fill('#license-provider', '示例版权方');
  await page.fill('#license-type', '录音授权');
  await page.fill('#license-starts', chinaDay(10));
  await page.fill('#license-expires', chinaDay(5));
  await page.click('#license-save');
  await page.waitForSelector('#license-error:not([hidden])');
  assert.match(await page.textContent('#license-error'), /到期日期不能早于开始日期/);
  await page.fill('#license-starts', chinaDay(-1));
  await page.fill('#license-expires', chinaDay(20));
  await page.click('#license-save');
  await page.waitForFunction(() => /示例版权方/.test(document.querySelector('#license-body').textContent));
  assert.match(await page.textContent('#license-body'), /录音授权.*即将到期/);
  assert.equal(await page.inputValue('#license-provider'), '', 'the form is cleared for the next license');
  await shot(page, 'admin-license');
  await page.click('#license-dialog [data-close]');
  // Plain DOM here, not Playwright selectors: waitForFunction runs in the page.
  const rowHas = (title, pattern) => page.waitForFunction(([name, source]) => {
    const line = [...document.querySelectorAll('#songs-body tr')].find(tr => tr.querySelector('td.name')?.textContent === name);
    return Boolean(line) && new RegExp(source).test(line.textContent);
  }, [title, pattern.source]);
  await rowHas('示例歌曲', /即将到期/);
  await page.click(row + ' [data-action="publish"]');
  await confirm(page);
  await page.waitForSelector(row + ' [data-action="unpublish"]');
  assert.match(await page.textContent(row), /已上架/);
  assert.ok(!/授权失效/.test(await page.textContent(row)));
  assert.equal(await page.locator(row + ' [data-action="delete"]').count(), 0, 'a song on the shelf has no delete button');
  pass('with a license in effect the song goes on the shelf; a period that runs backwards is refused');

  // ---- the last license of a song on the shelf cannot be taken away ----------------------------------------
  await page.click(row + ' [data-action="licenses"]');
  await page.waitForSelector('#license-body [data-action="revoke"]');
  await page.click('#license-body [data-action="revoke"]');
  await confirm(page);
  await page.waitForFunction(() => /失去生效中的授权/.test(document.querySelector('#toast').textContent));
  await page.waitForSelector('#license-body [data-action="revoke"]');
  assert.match(await page.textContent('#license-body'), /即将到期/);
  await page.click('#license-dialog [data-close]');
  pass('revoking the only license of a published song is refused, and the console says why');

  // ---- chart versions --------------------------------------------------------------------------------------
  await page.click(row + ' [data-action="charts"]');
  await page.waitForSelector('#chart-dialog[open]');
  await page.waitForFunction(() => /还没有谱面版本/.test(document.querySelector('#chart-body').textContent));
  const chart = { bpm: 96, notes: [{ pad: 'KICK', time: 0.5 }, { pad: 'SNARE', time: 1 }, { pad: 'HAT', time: 1.25 }] };
  await page.setInputFiles('#chart-file', { name: 'broken.json', mimeType: 'application/json', buffer: Buffer.from('{"notes": [') });
  await page.click('#chart-form button[type="submit"]');
  await page.waitForSelector('#chart-error:not([hidden])');
  assert.match(await page.textContent('#chart-error'), /不是有效的 JSON/);
  await page.setInputFiles('#chart-file', { name: 'chart.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(chart)) });
  await page.click('#chart-form button[type="submit"]');
  await page.waitForSelector('#chart-body tr:has-text("v1")');
  assert.match(await page.textContent('#chart-body tr:has-text("v1")'), /普通.*3.*已导入.*草稿/);
  await page.click('#chart-body tr:has-text("v1") [data-action="publish"]');
  await page.waitForFunction(() => /当前版本/.test(document.querySelector('#chart-body').textContent));
  await page.fill('#chart-notes', '120');
  await page.click('#chart-form button[type="submit"]');
  await page.waitForSelector('#chart-body tr:has-text("v2")');
  await page.click('#chart-body tr:has-text("v2") [data-action="publish"]');
  await page.waitForFunction(() => /已归档/.test(document.querySelector('#chart-body tr:last-child').textContent));
  assert.match(await page.textContent('#chart-body tr:has-text("v2")'), /120.*当前版本/);
  assert.equal(await page.locator('#chart-body tr:has-text("v2") [data-action="delete"]').count(), 0, 'the current version cannot be deleted');
  await page.click('#chart-body tr:has-text("v1") [data-action="publish"]');   // roll back
  await page.waitForFunction(() => /当前版本/.test(document.querySelector('#chart-body tr:last-child').textContent));
  assert.match(await page.textContent('#chart-body tr:has-text("v2")'), /已归档/);
  await shot(page, 'admin-charts');
  await page.click('#chart-dialog [data-close]');
  await rowHas('示例歌曲', /1\/2/);
  pass('chart versions: import a file, one current version per difficulty, an older version can be made current again');

  // ---- what comes from the service is shown as text --------------------------------------------------------
  await page.click('#song-new');
  await page.fill('#song-title', MARKUP);
  await page.click('#song-save');
  await page.waitForFunction(() => document.querySelectorAll('#songs-body tr').length === 2);
  assert.equal(await page.locator('#songs-body img, #songs-body [onerror]').count(), 0);
  assert.equal(await page.evaluate(() => window.__xss), undefined);
  assert.equal(await page.textContent('#songs-body tr:first-child td.name'), MARKUP);
  await page.fill('#song-query', '示例');
  await page.click('#song-search-form button[type="submit"]');
  await page.waitForFunction(() => document.querySelectorAll('#songs-body tr').length === 1);
  assert.match(await page.textContent('#songs-count'), /共 1 首/);
  await page.fill('#song-query', '');
  await page.selectOption('#song-status', 'draft');
  await page.waitForFunction(() => document.querySelectorAll('#songs-body tr').length === 1 && !/示例歌曲/.test(document.querySelector('#songs-body').textContent));
  await page.click('#songs-body [data-action="delete"]');
  await page.waitForSelector('#confirm[open]');
  assert.ok((await page.textContent('#confirm-text')).includes(MARKUP), 'the title is quoted as text in the confirmation');
  await confirm(page);
  await page.selectOption('#song-status', '');
  await page.waitForFunction(() => document.querySelectorAll('#songs-body tr').length === 1 && /示例歌曲/.test(document.querySelector('#songs-body').textContent));
  await shot(page, 'admin-songs');
  pass('titles are shown as text, never as markup; search, status filter and deleting a draft work');

  // ---- overview and audit ----------------------------------------------------------------------------------
  await page.click('[data-tab="overview"]');
  await page.waitForFunction(() => document.querySelector('#ov-songs').textContent === '1');
  assert.match(await page.textContent('#ov-songs-sub'), /已上架 1（授权有效 1）/);
  assert.equal(await page.textContent('#ov-licenses'), '1');
  assert.match(await page.textContent('#ov-licenses-sub'), /30 天内到期 1/);
  assert.match(await page.textContent('#expiring-body'), /示例歌曲.*已上架.*示例版权方/);
  assert.equal(await page.isVisible('#ov-uncovered'), false);
  await shot(page, 'admin-overview');
  await page.click('[data-tab="audit"]');
  await page.waitForSelector('#audit-body tr');
  const audit = await page.textContent('#audit-body');
  for (const expected of ['管理员登录', '新增歌曲', '新增授权', '上架歌曲', '谱面设为当前版本', '删除歌曲', '固定管理员', '示例版权方'])
    assert.ok(audit.includes(expected), 'the audit log shows: ' + expected);
  assert.ok(!audit.includes(MEMBER) && !audit.includes(PASSWORD));
  await shot(page, 'admin-audit');
  await page.click('[data-tab="users"]');
  await page.waitForSelector('#users-body tr[data-user-id]');
  assert.ok((await page.textContent('#users-body')).includes(MEMBER), 'the console shows full phone numbers');
  assert.equal(await page.locator('#users-body [data-action="disable"]').count(), 1);
  pass('the overview counts the library and lists the license about to end; every change is in the audit log');

  // ---- the session ------------------------------------------------------------------------------------------
  const bearer = await page.evaluate(() => sessionStorage.getItem('beatlab-admin-token'));
  assert.equal((await call('GET', '/api/account', bearer)).status, 403, 'the fixed admin account is not a member account');
  await page.reload();
  await page.waitForSelector('#overview:not([hidden])');
  assert.equal(await page.textContent('#who-name'), USER);
  await page.click('#sign-out');
  await page.waitForSelector('#fixed-sign-in:not([hidden])');
  assert.equal(await page.isVisible('#console'), false);
  assert.equal(await page.evaluate(() => sessionStorage.getItem('beatlab-admin-token')), null);
  assert.equal((await call('GET', '/api/admin/songs', bearer)).status, 401, 'signing out ends the session on the service');
  assert.deepEqual(unexpected(view.problems), []);
  pass('a reload keeps the session of this tab; signing out ends it on the service too');

  // ---- phone width ------------------------------------------------------------------------------------------
  const phone = await newPage(browser, { width: 375, height: 667 });
  await phone.page.goto(SERVICE + '/admin/');
  await phone.page.waitForSelector('#fixed-sign-in:not([hidden])');
  const overflow = () => phone.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  assert.equal(await overflow(), 0);
  await phone.page.fill('#admin-username', USER);
  await phone.page.fill('#admin-password', PASSWORD);
  await phone.page.click('#fixed-submit');
  await phone.page.waitForSelector('#overview:not([hidden])');
  assert.equal(await overflow(), 0);
  await phone.page.click('[data-tab="songs"]');
  await phone.page.waitForSelector(songRow('示例歌曲'));
  assert.equal(await overflow(), 0, 'the table scrolls inside its own frame');
  await phone.page.click(songRow('示例歌曲') + ' [data-action="licenses"]');
  await phone.page.waitForSelector('#license-dialog[open]');
  const box = await phone.page.evaluate(() => { const r = document.querySelector('#license-dialog').getBoundingClientRect(); return { left: r.left, right: r.right }; });
  assert.ok(box.left >= 0 && box.right <= 375, JSON.stringify(box));
  assert.equal(await overflow(), 0);
  await shot(phone.page, 'admin-mobile-license');
  assert.deepEqual(unexpected(phone.problems), []);
  pass('at phone width the sign-in, the song table and the license dialog fit the screen');
}

(async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'beatlab-admin-e2e-'));
  if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
  let service, browser;
  try {
    service = await startService(dataDir);
    browser = await loadPlaywright().chromium.launch({ executablePath: BROWSER, headless: true, args: ['--no-proxy-server'] });
    await main(browser);
    console.log(`admin console: ${checks} checks passed`);
  } catch (error) {
    console.error(error);
    if (service) console.error('--- account service log ---\n' + service.log().split('\n').filter(line => !/验证码/.test(line)).slice(-25).join('\n'));
    process.exitCode = 1;
  } finally {
    if (browser) await browser.close().catch(() => {});
    if (service) service.child.kill();
    await sleep(300);
    fs.rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
})();

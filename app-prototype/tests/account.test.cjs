// BeatAccount without a browser: where the service is, which keys the app uses, and how records travel.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createCore, resolveBase, sanitize, install } = require('../account.js');

const BASE = 'http://127.0.0.1:8767';
const ALICE = { id: 7, nickname: '鼓手0001', phone: '138****0001', role: 'user', hasPassword: false, onBoard: true };
const ENTRY = { id: 'mhzk3a1b', itemId: 'full-funkorama', title: 'Funkorama', cover: 'city', lesson: null, bpm: 101,
  difficulty: 'easy', speed: 1, score: 87, duration: 199.6, date: '2026-11-29T08:00:00.000Z' };

function memoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    map,
    get length() { return map.size; },
    key: index => [...map.keys()][index] ?? null,
    getItem: key => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => { map.set(key, String(value)); },
    removeItem: key => { map.delete(key); }
  };
}

// A stand-in account service: answers by "METHOD path", records every call, can be taken offline.
function fakeService(routes = {}) {
  const calls = [];
  const state = { offline: false, hold: null, data: { favorites: [], history: [], recording: null }, routes };
  const reply = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body });
  const fetch = async (url, init) => {
    const call = { method: init.method, path: url.slice(BASE.length), body: init.body ? JSON.parse(init.body) : undefined,
      auth: init.headers.Authorization || null, credentials: init.credentials };
    calls.push(call);
    if (state.offline) throw new TypeError('Failed to fetch');
    const held = state.hold && state.hold.method === call.method && call.path === '/api/account/data' ? state.hold : null;
    const stale = held && held.stale ? { ...state.data } : null;   // what the service knew when the request arrived
    if (held) { state.hold = null; await held.until; }
    const route = state.routes[`${call.method} ${call.path}`];
    if (route) return reply(...route(call));
    if (call.path === '/api/account/data' && call.method === 'GET') return reply(200, { ...(stale || state.data), updatedAt: null });
    if (call.path === '/api/account/data' && call.method === 'PUT') {
      // Merged the way the real service merges: per-item favourite changes, a clear that survives, the newer recording.
      const body = call.body, data = state.data;
      if (Array.isArray(body.favOps)) {
        const set = new Set(Array.isArray(data.favorites) ? data.favorites : []);
        body.favOps.forEach(op => { if (op.op === 'add') set.add(op.id); else set.delete(op.id); });
        data.favorites = [...set];
      } else if ('favorites' in body) data.favorites = body.favorites;
      if ('clearBefore' in body) {
        const cut = Date.parse(body.clearBefore) || 0, byId = new Map();
        [...(data.history || []), ...(body.history || [])].forEach(entry => { if (!byId.has(entry.id)) byId.set(entry.id, entry); });
        data.history = [...byId.values()].filter(entry => (Date.parse(entry.date) || 0) >= cut);
      } else if ('history' in body) data.history = body.history;
      if ('recording' in body) data.recording = body.recording;
      return reply(200, { updatedAt: 'now' });
    }
    if (call.path === '/api/account') return reply(200, { user: ALICE });
    if (call.path === '/api/auth/login') return reply(200, { token: 'token-alice', user: ALICE, isNew: true });
    if (call.path === '/api/auth/logout') return reply(200, { ok: true });
    return reply(404, { error: { code: 'not_found', message: '没有这个地址' } });
  };
  return { fetch, calls, state };
}

// Timers are collected instead of run: `flushTimers` plays the debounced upload when the test asks for it.
function harness({ storage = memoryStorage(), routes } = {}) {
  const service = fakeService(routes);
  const timers = new Map();
  let next = 1;
  const core = createCore({ storage, fetch: service.fetch, base: BASE,
    setTimeout: fn => { timers.set(next, fn); return next++; }, clearTimeout: id => timers.delete(id) });
  const events = [];
  core.onChange(reason => events.push(reason));
  const flushTimers = async () => { const pending = [...timers.values()]; timers.clear(); for (const fn of pending) fn(); await new Promise(resolve => setImmediate(resolve)); };
  // What app.js does: write under the key in force, then tell the account module.
  const save = (key, value) => { storage.setItem(core.storageKey(key), JSON.stringify(value)); core.dataChanged(key); };
  const read = key => JSON.parse(storage.getItem(core.storageKey(key)));
  return { core, storage, service, events, flushTimers, save, read };
}

function page({ protocol = 'http:', hostname = '127.0.0.1', meta = '', override, native = false } = {}) {
  return { location: { protocol, hostname }, BEATLAB_ACCOUNT_API: override, ReactNativeWebView: native ? {} : undefined,
    document: { querySelector: () => (meta === null ? null : { content: meta }) } };
}

test('the account service is found beside the desktop preview and nowhere else by default', () => {
  assert.equal(resolveBase(page()), BASE);
  assert.equal(resolveBase(page({ hostname: 'localhost' })), BASE);
  assert.equal(resolveBase(page({ native: true })), '', 'the Android app serves the pages from the phone itself');
  assert.equal(resolveBase(page({ protocol: 'file:', hostname: '' })), '');
  assert.equal(resolveBase(page({ protocol: 'https:', hostname: 'beatlab.example.com' })), '');
  assert.equal(resolveBase(page({ meta: null })), BASE);
});

test('a configured address must be https, or plain http on this machine only', () => {
  assert.equal(resolveBase(page({ meta: 'https://account.example.com/' })), 'https://account.example.com');
  assert.equal(resolveBase(page({ native: true, meta: 'https://account.example.com/api-root/' })), 'https://account.example.com/api-root');
  assert.equal(resolveBase(page({ override: 'http://127.0.0.1:9999' })), 'http://127.0.0.1:9999');
  assert.equal(resolveBase(page({ meta: 'https://a.example.com', override: 'https://b.example.com' })), 'https://b.example.com');
  for (const bad of ['http://account.example.com', 'ftp://account.example.com', 'javascript:alert(1)', 'https://user:pw@account.example.com',
    'https://account.example.com/?next=1', 'not a url']) {
    assert.equal(resolveBase(page({ meta: bad })), '', bad);
  }
});

test('without an account service the module is inert and the page keeps its old behaviour', () => {
  const account = install(page({ native: true }));
  assert.equal(account.configured, false);
  assert.equal(account.user, null);
  assert.equal(account.avatarHTML(), '');
  assert.equal(account.storageKey('beatlab-favs'), 'beatlab-favs');
  account.dataChanged('beatlab-favs');
  account.onChange(() => {});
});

test('a guest uses the plain keys and never contacts the service', async () => {
  const { core, service, save, storage, flushTimers } = harness();
  assert.equal(core.user, null);
  for (const key of ['beatlab-favs', 'beatlab-history', 'beatlab-recording', 'beatlab-sensor']) assert.equal(core.storageKey(key), key);
  save('beatlab-favs', ['song-a']);
  await flushTimers();
  assert.equal(await core.refresh(), false);
  assert.equal(await core.flush(), true);
  assert.equal(service.calls.length, 0);
  assert.equal(storage.getItem('beatlab-favs'), '["song-a"]');
});

test('signing in switches the three records to the account and leaves the guest records alone', async () => {
  const { core, storage, service, events, read } = harness({ storage: memoryStorage({ 'beatlab-favs': '["guest-song"]', 'beatlab-history': '[]' }) });
  service.state.data = { favorites: ['cloud-song'], history: [ENTRY], recording: null };
  assert.equal(await core.login('13811110001', '123456'), true);
  assert.ok(service.calls.every(call => call.credentials === 'same-origin'), 'login and account sync send cookies only to the page origin');
  assert.deepEqual(core.user, ALICE);
  assert.equal(core.storageKey('beatlab-favs'), 'beatlab-acct-7-favorites');
  assert.equal(core.storageKey('beatlab-history'), 'beatlab-acct-7-history');
  assert.equal(core.storageKey('beatlab-recording'), 'beatlab-acct-7-recording');
  assert.equal(core.storageKey('beatlab-sensor'), 'beatlab-sensor', 'device settings do not follow the account');
  assert.deepEqual(read('beatlab-favs'), ['cloud-song']);
  assert.deepEqual(read('beatlab-history'), [ENTRY]);
  assert.equal(storage.getItem('beatlab-favs'), '["guest-song"]', 'guest records are neither uploaded nor overwritten');
  assert.deepEqual(events.filter(reason => reason !== 'sync'), ['session', 'data'], 'keys switch first, data arrives after');
  assert.ok(!service.calls.some(call => call.method === 'PUT'), 'nothing of the guest was uploaded');
  assert.equal(JSON.parse(storage.getItem('beatlab-account')).token, 'token-alice');
});

test('the local test sign-in enters with the phone alone and then behaves like any sign-in', async () => {
  const { core, service, read } = harness({ routes: {
    'POST /api/auth/login/test': () => [200, { token: 'token-test', user: ALICE, isNew: false }]
  } });
  service.state.data = { favorites: ['cloud-song'], history: [], recording: null };
  assert.equal(await core.loginForTest('13811110001'), false);
  const call = service.calls.find(entry => entry.path === '/api/auth/login/test');
  assert.deepEqual(call.body, { phone: '13811110001' }, 'only the phone is sent: no code, no password');
  assert.equal(call.auth, null);
  assert.deepEqual(core.user, ALICE);
  assert.deepEqual(read('beatlab-favs'), ['cloud-song']);
});

test('the test sign-in is refused where the service does not offer it', async () => {
  const { core } = harness();   // the stand-in has no such route, as a production or non-demo service
  await assert.rejects(core.loginForTest('13811110001'), error => error.code === 'not_found' && error.status === 404);
  assert.equal(core.user, null);
});

test('a saved change is uploaded once, after a pause, with the token', async () => {
  const { core, service, save, flushTimers } = harness();
  await core.login('13811110001', '123456');
  service.calls.length = 0;
  save('beatlab-favs', ['song-a']);
  save('beatlab-favs', ['song-a', 'song-b']);
  assert.equal(core.syncState, 'pending');
  assert.equal(service.calls.length, 0, 'not on every click');
  await flushTimers();
  const puts = service.calls.filter(call => call.method === 'PUT');
  assert.equal(puts.length, 1);
  assert.deepEqual(puts[0].body.favOps.map(op => [op.id, op.op]), [['song-a', 'add'], ['song-b', 'add']], 'only the record that changed, as per-item changes');
  assert.ok(puts[0].body.favOps.every(op => typeof op.at === 'string' && op.at.length >= 20), 'each change carries its moment');
  assert.equal('favorites' in puts[0].body, false, 'the whole list is not sent once the account is known');
  assert.equal(puts[0].auth, 'Bearer token-alice');
  assert.equal(core.syncState, 'idle');
  assert.equal(core.pending, false);
});

test('changes made offline wait on the device and go up before anything is taken down', async () => {
  const storage = memoryStorage();
  const first = harness({ storage });
  await first.core.login('13811110001', '123456');
  first.service.state.offline = true;
  first.save('beatlab-history', [ENTRY]);
  await first.flushTimers();
  assert.equal(first.core.syncState, 'offline');
  assert.equal(first.core.pending, true);

  // The page is reloaded later, online again; the service still has the old (empty) history.
  const second = harness({ storage });
  assert.deepEqual(second.core.user, ALICE);
  assert.equal(await second.core.refresh(), true);
  const order = second.service.calls.map(call => `${call.method} ${call.path}`);
  assert.deepEqual(order, ['GET /api/account', 'PUT /api/account/data', 'GET /api/account/data']);
  assert.deepEqual(second.service.state.data.history, [ENTRY]);
  assert.deepEqual(second.read('beatlab-history'), [ENTRY], 'the offline play was not overwritten by the older copy');
  assert.equal(second.core.pending, false);
});

test('a record edited while its upload is on the way is sent again', async () => {
  const { core, service, save, flushTimers } = harness();
  await core.login('13811110001', '123456');
  let release;
  service.state.hold = { method: 'PUT', until: new Promise(resolve => { release = resolve; }) };   // the next upload waits here
  save('beatlab-favs', ['one']);
  const upload = core.flush();
  await new Promise(resolve => setImmediate(resolve));
  save('beatlab-favs', ['one', 'two']);   // while the first request is still out
  release();
  assert.equal(await upload, false, 'not everything has been sent yet');
  assert.equal(core.pending, true);
  await flushTimers();
  assert.deepEqual(service.calls.filter(call => call.method === 'PUT').map(call => call.body.favOps.map(op => op.id)), [['one'], ['one', 'two']]);
  assert.equal(core.pending, false);
  assert.equal(core.syncState, 'idle');
});

test('an answer that was already on its way does not undo an edit made in the meantime', async () => {
  const { core, service, save, read, flushTimers } = harness();
  await core.login('13811110001', '123456');
  service.state.data = { favorites: ['old'], history: [ENTRY], recording: null };
  let release;
  service.state.hold = { method: 'GET', stale: true, until: new Promise(resolve => { release = resolve; }) };
  const refreshed = core.refresh();                       // asks for the data; the answer (with 'old') is delayed
  await new Promise(resolve => setImmediate(resolve));
  save('beatlab-favs', ['new']);                          // edited here while that request is out ...
  await flushTimers();                                    // ... and uploaded before the old answer arrives
  // The two are merged, not replaced: this device only knew the empty list, so its 'new' is added to 'old'.
  assert.deepEqual(service.state.data.favorites, ['old', 'new']);
  assert.equal(core.pending, false);
  release();
  await refreshed;
  assert.deepEqual(read('beatlab-favs'), ['new'], 'the late answer did not bring the old list back');
  assert.deepEqual(read('beatlab-history'), [ENTRY], 'records that were not edited are still taken from the answer');
});

test('whatever comes back from the service is rebuilt field by field before the page sees it', async () => {
  const { core, service, read, storage } = harness();
  service.state.data = {
    favorites: ['song-a', '<img src=x onerror=alert(1)>', 7, 'song-a', 'song-b'],
    history: [ENTRY, { ...ENTRY, id: 'x" onclick="alert(1)' }, { ...ENTRY, cover: '../../evil' }, { ...ENTRY, score: '<b>9</b>' },
      { ...ENTRY, bpm: '120' }, { ...ENTRY, extra: '<script>', id: 'second' }, 'nope', null],
    recording: { notes: [{ pad: 'snare', velocity: 0.7, time: 0.5, extra: 1 }, { pad: '<i>', velocity: 0.5, time: 1 }, { pad: 'kick', velocity: 9, time: 1 }], duration: 2 }
  };
  await core.login('13811110001', '123456');
  assert.deepEqual(read('beatlab-favs'), ['song-a', 'song-b']);
  assert.deepEqual(read('beatlab-history'), [ENTRY, { ...ENTRY, id: 'second' }]);
  assert.deepEqual(read('beatlab-recording'), { notes: [{ pad: 'snare', velocity: 0.7, time: 0.5 }], duration: 2 });
  assert.ok(![...storage.map.values()].some(value => /<img|<script|onclick|\.\.\//.test(value)));
  assert.deepEqual(sanitize.history('nope'), []);
  assert.equal(sanitize.recording({ notes: 'x', duration: 1 }), null);
});

test('no recording on the account removes the local copy', async () => {
  const { core, service, storage } = harness();
  await core.login('13811110001', '123456');
  storage.setItem('beatlab-acct-7-recording', JSON.stringify({ notes: [], duration: 1 }));
  service.state.data.recording = null;
  await core.refresh();
  assert.equal(storage.getItem('beatlab-acct-7-recording'), null);
});

test('signing out uploads first, then removes the account records from this device', async () => {
  const { core, service, storage, save, events } = harness({ storage: memoryStorage({ 'beatlab-favs': '["guest-song"]' }) });
  await core.login('13811110001', '123456');
  save('beatlab-favs', ['song-a']);
  assert.equal(await core.logout(), true);
  assert.deepEqual(service.state.data.favorites, ['song-a'], 'the last change went up before signing out');
  assert.equal(core.user, null);
  assert.deepEqual([...storage.map.keys()].sort(), ['beatlab-favs'], 'only the guest records remain');
  assert.equal(core.storageKey('beatlab-favs'), 'beatlab-favs');
  assert.equal(events[events.length - 1], 'session');
  assert.ok(service.calls.some(call => call.path === '/api/auth/logout' && call.auth === 'Bearer token-alice'));
});

test('signing out with changes that cannot be sent asks first', async () => {
  const { core, service, save } = harness();
  await core.login('13811110001', '123456');
  service.state.offline = true;
  save('beatlab-favs', ['song-a']);
  assert.equal(await core.logout(), false, 'still signed in: the caller decides');
  assert.deepEqual(core.user, ALICE);
  assert.equal(await core.logout(true), true);
  assert.equal(core.user, null);
});

test('a session the service no longer accepts sends the page back to guest', async () => {
  const storage = memoryStorage({ 'beatlab-favs': '["guest-song"]' });
  const { core, service, events } = harness({ storage });
  await core.login('13811110001', '123456');
  service.state.routes['GET /api/account'] = () => [401, { error: { code: 'unauthorized', message: '登录已失效，请重新登录' } }];
  assert.equal(await core.refresh(), false);
  assert.equal(core.user, null);
  assert.equal(storage.getItem('beatlab-account'), null);
  assert.equal(storage.getItem('beatlab-acct-7-favorites'), null, 'nothing was pending, so nothing of the account stays behind');
  assert.equal(core.storageKey('beatlab-favs'), 'beatlab-favs');
  assert.equal(events[events.length - 1], 'session');
});

test('unsent changes survive an expired session and go up at the next sign-in of the same account', async () => {
  const storage = memoryStorage();
  const first = harness({ storage });
  await first.core.login('13811110001', '123456');
  first.service.state.offline = true;
  first.save('beatlab-favs', ['offline-song']);
  await first.flushTimers();
  first.service.state.offline = false;
  first.service.state.routes['GET /api/account'] = () => [401, { error: { code: 'unauthorized', message: '登录已失效' } }];
  await first.core.refresh();
  assert.equal(first.core.user, null);
  assert.equal(storage.getItem('beatlab-acct-7-favorites'), '["offline-song"]');

  const second = harness({ storage });
  await second.core.login('13811110001', '123456');
  assert.deepEqual(second.service.state.data.favorites, ['offline-song']);
  assert.equal(second.core.pending, false);
});

test('another person signing in on the same computer does not inherit the previous records', async () => {
  const storage = memoryStorage({ 'beatlab-acct-7-favorites': '["alice-song"]', 'beatlab-acct-7-dirty': '["favorites"]', 'beatlab-favs': '["guest-song"]' });
  const bob = { ...ALICE, id: 9, nickname: 'Bob' };
  const { core } = harness({ storage, routes: { 'POST /api/auth/login': () => [200, { token: 'token-bob', user: bob, isNew: false }] } });
  assert.equal(await core.login('13822220002', '123456'), false);
  assert.equal(core.user.id, 9);
  assert.ok(![...storage.map.keys()].some(key => key.startsWith('beatlab-acct-7-')));
  assert.equal(storage.getItem('beatlab-favs'), '["guest-song"]');
});

test('deleting the account clears this device and returns to guest', async () => {
  const { core, storage, save } = harness({ routes: { 'POST /api/account/delete': () => [200, { ok: true }] } });
  await core.login('13811110001', '123456');
  save('beatlab-favs', ['song-a']);
  await core.deleteAccount('123456');
  assert.equal(core.user, null);
  assert.deepEqual([...storage.map.keys()], []);
});

test('我的作品 stay on this device: under the account, kept on sign-out, removed with the account', async () => {
  const { core, service, storage, save } = harness({ routes: { 'POST /api/account/delete': () => [200, { ok: true }] } });
  assert.equal(core.storageKey('beatlab-works'), 'beatlab-works', 'a guest keeps the plain key');
  await core.login('13811110001', '123456');
  assert.equal(core.storageKey('beatlab-works'), 'beatlab-acct-7-works', 'works do not mix between people on one device');
  save('beatlab-works', [{ id: 'w1' }]);
  assert.equal(await core.flush(), true);
  assert.ok(!service.calls.some(call => call.body && 'works' in call.body), 'works are never uploaded');
  assert.equal(await core.logout(), true);
  assert.equal(storage.getItem('beatlab-acct-7-works'), '[{"id":"w1"}]', 'signing out keeps them for the next sign-in');
  assert.equal(core.storageKey('beatlab-works'), 'beatlab-works');
  await core.login('13811110001', '123456');
  assert.equal(storage.getItem(core.storageKey('beatlab-works')), '[{"id":"w1"}]', 'and the same person finds them again');
  await core.deleteAccount('123456');
  assert.equal(storage.getItem('beatlab-acct-7-works'), null, 'the account is gone, so are its works');
});

test('errors carry the message of the service; a wrong password does not sign anyone out', async () => {
  const { core } = harness({ routes: {
    'POST /api/auth/code': () => [429, { error: { code: 'code_too_frequent', message: '请 40 秒后再获取验证码', retryAfter: 40 } }],
    'PUT /api/account/password': () => [403, { error: { code: 'wrong_password', message: '当前密码不正确' } }],
    'POST /api/auth/login/password': () => [401, { error: { code: 'invalid_credentials', message: '手机号或密码不正确' } }]
  } });
  await assert.rejects(core.requestCode('13811110001'), error => error.code === 'code_too_frequent' && error.retryAfter === 40 && /40 秒/.test(error.message));
  await core.login('13811110001', '123456');
  await assert.rejects(core.setPassword({ newPassword: 'drum1234', currentPassword: 'x' }), error => error.code === 'wrong_password');
  await assert.rejects(core.loginWithPassword('13811110001', 'nope'), error => error.code === 'invalid_credentials');
  assert.deepEqual(core.user, ALICE, 'still signed in');
});

test('a service that cannot be reached is reported as such', async () => {
  const { core, service } = harness();
  service.state.offline = true;
  await assert.rejects(core.requestCode('13811110001'), error => error.code === 'network');
  assert.equal(core.user, null);
});

test('a damaged saved session is ignored', () => {
  for (const saved of ['not json', '{}', '{"token":"t"}', '{"token":"","user":{"id":7,"nickname":"a"}}', '{"token":"t","user":{"id":"7","nickname":"a"}}',
    '{"token":"t","user":{"id":7,"nickname":""}}']) {
    const { core } = harness({ storage: memoryStorage({ 'beatlab-account': saved }) });
    assert.equal(core.user, null, saved);
    assert.equal(core.storageKey('beatlab-favs'), 'beatlab-favs');
  }
});

// ---- scores, leaderboards and circles ----------------------------------------------------------------------------
const SCORE = { itemId: 'sunset', difficulty: 'easy', speed: 1, chartHash: 'ab'.repeat(32), events: [{ pad: 'kick', t: 1, rating: 'perfect', deltaMs: 4, noteId: 'n0' }],
  stats: { score: 96, hits: 40, perfect: 30, good: 10, miss: 1, wrong: 0, extra: 0, maxCombo: 12, total: 41 }, duration: 21.3 };
const RANKED = { rank: 1, userId: 9, nickname: '高手', score: 96, hits: 40, maxCombo: 30, submittedAt: '2026-12-01T08:00:00+00:00' };

test('a finished play is posted; the public board is read without the session, my best with it', async () => {
  const best = { id: 5, rank: 2, score: 88, hits: 30, maxCombo: 20, difficulty: 'easy', speed: 1, submittedAt: '2026-12-01T08:00:00+00:00' };
  const { core, service } = harness({ routes: {
    'POST /api/scores': () => [200, { ok: true, id: 5 }],
    'GET /api/leaderboard/sunset?period=all&difficulty=easy&speed=1': () => [200, { period: 'all', itemId: 'sunset', difficulty: 'easy', speed: 1, updatedAt: '2026-12-01T08:00:00+00:00',
      entries: [RANKED, { ...RANKED, rank: 2, userId: 10, score: 120 }, 'junk', { ...RANKED, rank: 3, userId: 11, nickname: '<img src=x>' }] }],
    'GET /api/leaderboard/sunset?period=week&difficulty=easy&speed=1': () => [200, { period: 'week', itemId: 'sunset', difficulty: 'easy', speed: 1, entries: [] }],
    'GET /api/leaderboard/sunset/me?period=all&difficulty=easy&speed=1': () => [200, { best }]
  } });
  await core.login('13811110001', '123456');
  service.calls.length = 0;
  await core.submitScore(SCORE);
  // The run was 基础 at 1×: that is the board it is ranked on.
  const board = await core.getLeaderboard('sunset', 'all', 'easy', 1);
  const week = await core.getLeaderboard('sunset', 'week', 'easy', 1);
  const mine = await core.getMyBest('sunset', 'all', 'easy', 1);
  assert.deepEqual(service.calls.map(call => [call.method, call.path, call.auth]), [
    ['POST', '/api/scores', 'Bearer token-alice'],
    ['GET', '/api/leaderboard/sunset?period=all&difficulty=easy&speed=1', null],
    ['GET', '/api/leaderboard/sunset?period=week&difficulty=easy&speed=1', null],
    ['GET', '/api/leaderboard/sunset/me?period=all&difficulty=easy&speed=1', 'Bearer token-alice']
  ]);
  assert.deepEqual(service.calls[0].body, SCORE, 'the strikes go up as they were judged');
  assert.deepEqual([board.period, board.difficulty, board.speed, board.itemId], ['all', 'easy', 1, 'sunset']);
  assert.equal(board.entries.length, 2, 'a score above 100 and an entry that is not a record are dropped');
  assert.deepEqual(board.entries[0], RANKED);
  assert.equal(board.entries[1].nickname, '<img src=x>', 'nicknames stay text: the page escapes them');
  assert.equal(week.period, 'week');
  assert.deepEqual(week.entries, []);
  assert.deepEqual(mine, { best }, 'my best names the saved run and its place on that board');
});

test('every board is one song at one difficulty and one speed; anything else asks for the standard board', async () => {
  // Answers with the board it was asked for, as the service does.
  const asked = call => {
    const query = new URL(call.path, BASE).searchParams;
    return [200, { period: query.get('period'), itemId: 'sunset', difficulty: query.get('difficulty'), speed: Number(query.get('speed')),
      updatedAt: '2026-12-01T08:00:00+00:00', entries: [RANKED] }];
  };
  const paths = [
    '/api/leaderboard/sunset?period=week&difficulty=easy&speed=0.75',
    '/api/leaderboard/sunset?period=all&difficulty=normal&speed=1.25',
    '/api/leaderboard/sunset?period=all&difficulty=normal&speed=1',
    '/api/circles/3/leaderboard/sunset?period=week&difficulty=easy&speed=1.25',
    '/api/circles/3/leaderboard/sunset?period=all&difficulty=normal&speed=1'
  ];
  const { core, service } = harness({ routes: Object.fromEntries(paths.map(path => ['GET ' + path, asked])) });
  await core.login('13811110001', '123456');
  service.calls.length = 0;
  const slow = await core.getLeaderboard('sunset', 'week', 'easy', 0.75);
  assert.deepEqual([slow.period, slow.difficulty, slow.speed, slow.itemId], ['week', 'easy', 0.75, 'sunset']);
  assert.deepEqual(slow.entries, [RANKED]);
  assert.equal((await core.getLeaderboard('sunset', 'all', 'normal', '1.25')).speed, 1.25, 'the text of a data- attribute is read as the speed');
  const fallback = await core.getLeaderboard('sunset', 'month', 'hard', 2);   // no such board: the standard one is asked for
  assert.deepEqual([fallback.period, fallback.difficulty, fallback.speed], ['all', 'normal', 1]);
  await core.getLeaderboard('sunset');
  const circle = await core.getCircleLeaderboard(3, 'sunset', 'week', 'easy', 1.25);
  assert.deepEqual([circle.period, circle.difficulty, circle.speed], ['week', 'easy', 1.25]);
  await core.getCircleLeaderboard(3, 'sunset');
  assert.deepEqual(service.calls.map(call => [call.path, call.auth]), [
    [paths[0], null], [paths[1], null], [paths[2], null], [paths[2], null],
    [paths[3], 'Bearer token-alice'], [paths[4], 'Bearer token-alice']
  ]);
  // A board that does not say which one it is, or names one that does not exist, reads as the standard board.
  const standard = { period: 'all', difficulty: 'normal', speed: 1, itemId: '', updatedAt: '', entries: [] };
  assert.deepEqual(sanitize.board({ period: 'month', difficulty: 'hard', speed: 2, itemId: '<x>', entries: 'x' }), standard);
  assert.deepEqual(sanitize.board(null), standard);
});

test('my best names its run and its rank on that board, inside a circle when one is given', async () => {
  const ME = '/api/leaderboard/sunset/me';
  const best = { id: 41, rank: 3, score: 92, hits: 50, maxCombo: 25, difficulty: 'easy', speed: 0.75, submittedAt: '2026-12-02T08:00:00+00:00' };
  const { core, service } = harness({ routes: {
    [`GET ${ME}?period=all&difficulty=easy&speed=0.75`]: () => [200, { best }],
    [`GET ${ME}?period=week&difficulty=easy&speed=0.75&circleId=3`]: () => [200, { best: { ...best, rank: 1 } }],
    [`GET ${ME}?period=all&difficulty=normal&speed=1`]: () => [200, { best: { ...best, difficulty: 'normal', speed: 1, rank: null } }],
    [`GET ${ME}?period=all&difficulty=normal&speed=1.25`]: () => [200, { best: null }],
    [`GET ${ME}?period=all&difficulty=normal&speed=1&circleId=4`]: () => [403, { error: { code: 'not_member', message: '你还不在这个圈子里' } }]
  } });
  await core.login('13811110001', '123456');
  service.calls.length = 0;
  assert.deepEqual(await core.getMyBest('sunset', 'all', 'easy', 0.75), { best });
  assert.deepEqual(await core.getMyBest('sunset', 'week', 'easy', 0.75, 3), { best: { ...best, rank: 1 } }, 'the rank inside the circle');
  assert.deepEqual(await core.getMyBest('sunset'), { best: { ...best, difficulty: 'normal', speed: 1, rank: 0 } },
    'off the public board: the service says null, the page gets 0');
  for (const notACircle of [0, -1, 1.5, '3', null]) await core.getMyBest('sunset', 'all', 'normal', 1, notACircle);
  assert.deepEqual(await core.getMyBest('sunset', 'all', 'normal', 1.25), { best: null }, 'no run on that board yet');
  await assert.rejects(core.getMyBest('sunset', 'all', 'normal', 1, 4), error => error.code === 'not_member' && error.status === 403);
  assert.deepEqual(service.calls.map(call => call.path), [
    `${ME}?period=all&difficulty=easy&speed=0.75`,
    `${ME}?period=week&difficulty=easy&speed=0.75&circleId=3`,
    ...Array(6).fill(`${ME}?period=all&difficulty=normal&speed=1`),
    `${ME}?period=all&difficulty=normal&speed=1.25`,
    `${ME}?period=all&difficulty=normal&speed=1&circleId=4`
  ], 'circleId is sent only for a real circle id');
  assert.ok(service.calls.every(call => call.auth === 'Bearer token-alice'));
  assert.deepEqual(sanitize.best({ ...best, id: '41', rank: -1 }), { ...best, id: 0, rank: 0 });
  assert.deepEqual(sanitize.best({ ...best, id: 2.5, rank: 0 }), { ...best, id: 0, rank: 0 });
  assert.deepEqual(sanitize.best({ score: 60 }), { id: 0, rank: 0, score: 60, hits: 0, maxCombo: 0, difficulty: '', speed: 1, submittedAt: '' });
});

test('the champion of every song is read without the session and rebuilt row by row', async () => {
  const champion = { itemId: 'sunset', userId: 9, nickname: '高手', score: 98 };
  const { core, service } = harness({ routes: {
    'GET /api/champions?period=all&difficulty=easy&speed=1': () => [200, { period: 'all', difficulty: 'easy', speed: 1, champions: [
      champion, { itemId: 'full-carefree', userId: 7, nickname: '<b>鼓手</b>', score: 100, hits: 99 },
      { ...champion, itemId: '../evil' }, { ...champion, userId: 0 }, { ...champion, userId: '9' }, { ...champion, nickname: '' }, { ...champion, score: 101 },
      { ...champion, score: '98' }, 'junk', null] }],
    'GET /api/champions?period=week&difficulty=normal&speed=1.25': () => [200, { period: 'week', difficulty: 'normal', speed: 1.25, champions: [] }]
  } });
  await core.login('13811110001', '123456');
  service.calls.length = 0;
  assert.deepEqual(await core.getChampions(), { period: 'all', difficulty: 'easy', speed: 1,
    champions: [champion, { itemId: 'full-carefree', userId: 7, nickname: '<b>鼓手</b>', score: 100 }] }, 'the cover key is 基础 · 1× · all time');
  assert.deepEqual(await core.getChampions('normal', 1.25, 'week'), { period: 'week', difficulty: 'normal', speed: 1.25, champions: [] });
  assert.deepEqual(service.calls.map(call => [call.method, call.path, call.auth]), [
    ['GET', '/api/champions?period=all&difficulty=easy&speed=1', null],
    ['GET', '/api/champions?period=week&difficulty=normal&speed=1.25', null]
  ]);
  const songs = Array.from({ length: 600 }, (_, index) => ({ ...champion, itemId: 'song-' + index }));
  assert.equal(sanitize.champions({ champions: songs }).champions.length, 500);
  const none = { period: 'all', difficulty: 'normal', speed: 1, champions: [] };
  assert.deepEqual(sanitize.champions({ period: 'month', difficulty: 'hard', speed: 3, champions: 'x' }), none);
  assert.deepEqual(sanitize.champions(null), none);
});

test('the public board can be left and joined again, and a profile answer without the field keeps the setting', async () => {
  const { core, storage, events } = harness({ routes: {
    'PATCH /api/account/board': call => [200, { onBoard: call.body.onBoard }],
    'GET /api/account': () => [200, { user: { id: 7, nickname: '鼓手0001', phone: '138****0001', role: 'user', hasPassword: false } }]
  } });
  await core.login('13811110001', '123456');
  assert.equal(core.user.onBoard, true);
  await core.toggleBoard(false);
  assert.equal(core.user.onBoard, false);
  assert.equal(JSON.parse(storage.getItem('beatlab-account')).user.onBoard, false, 'the setting survives a reload');
  assert.ok(events.includes('profile'));
  await core.refresh();
  assert.equal(core.user.onBoard, false, 'the profile did not mention it, so it did not change');
  await core.toggleBoard(true);
  assert.equal(core.user.onBoard, true);
  await assert.rejects(core.getMyBest('sunset'), error => error.code === 'not_found', 'an address the service does not have is an error, not a crash');
});

test('circles are created, listed, joined, kicked and left through the account service', async () => {
  const circle = { id: 3, name: '周末鼓手团', ownerId: 7, inviteCode: 'ABC123', memberCount: 2, visibility: 'private', memberCap: 0, createdAt: '2026-12-01T08:00:00+00:00' };
  const featured = { ...circle, id: 4, name: '精选鼓房', inviteCode: '', visibility: 'featured', memberCap: 50 };
  const members = [{ userId: 7, nickname: '鼓手0001', joinedAt: '2026-12-01T08:00:00+00:00' }, { userId: 9, nickname: 'Bob', joinedAt: '2026-12-01T09:00:00+00:00' }];
  const { core, service } = harness({ routes: {
    'POST /api/circles': () => [200, { circle }],
    'GET /api/circles': () => [200, { circles: [circle, featured, { id: 'x' }] }],
    'POST /api/circles/join': () => [200, { circle }],
    'GET /api/circles/3': () => [200, { circle, members: [members[0], members[1], 'junk'] }],
    'DELETE /api/circles/3': () => [200, { ok: true }],
    'DELETE /api/circles/3/leave': () => [200, { ok: true }],
    'DELETE /api/circles/3/members/9': () => [200, { ok: true }],
    'GET /api/circles/3/leaderboard/full-carefree?period=all&difficulty=normal&speed=1': () => [200, { period: 'all', itemId: 'full-carefree', entries: [RANKED] }],
    'GET /api/circles/3/leaderboard/full-carefree?period=week&difficulty=easy&speed=1.25': () => [200, { period: 'week', itemId: 'full-carefree', difficulty: 'easy', speed: 1.25, entries: [] }]
  } });
  await core.login('13811110001', '123456');
  service.calls.length = 0;
  assert.deepEqual(await core.createCircle('周末鼓手团'), { ...circle, members: [] });
  assert.deepEqual(await core.listCircles(), [circle, featured], 'visibility and the member cap travel with the circle');
  await core.joinCircle('ABC123');
  assert.deepEqual(await core.getCircle(3), { ...circle, members });
  await core.kickMember(3, 9);
  await core.leaveCircle(3);
  await core.disbandCircle(3);
  const board = await core.getCircleLeaderboard(3, 'full-carefree');
  assert.equal(board.difficulty, 'normal');
  assert.deepEqual(board.entries, [RANKED]);
  const fast = await core.getCircleLeaderboard(3, 'full-carefree', 'week', 'easy', 1.25);
  assert.deepEqual([fast.period, fast.difficulty, fast.speed, fast.entries], ['week', 'easy', 1.25, []]);
  assert.deepEqual(service.calls.map(call => [call.method, call.path, call.auth]), [
    ['POST', '/api/circles', 'Bearer token-alice'],
    ['GET', '/api/circles', 'Bearer token-alice'],
    ['POST', '/api/circles/join', 'Bearer token-alice'],
    ['GET', '/api/circles/3', 'Bearer token-alice'],
    ['DELETE', '/api/circles/3/members/9', 'Bearer token-alice'],
    ['DELETE', '/api/circles/3/leave', 'Bearer token-alice'],
    ['DELETE', '/api/circles/3', 'Bearer token-alice'],
    ['GET', '/api/circles/3/leaderboard/full-carefree?period=all&difficulty=normal&speed=1', 'Bearer token-alice'],
    ['GET', '/api/circles/3/leaderboard/full-carefree?period=week&difficulty=easy&speed=1.25', 'Bearer token-alice']
  ]);
  assert.deepEqual(service.calls[0].body, { name: '周末鼓手团' });
  assert.deepEqual(service.calls[2].body, { inviteCode: 'ABC123' });
  // A circle that does not say how it is shared, or gives an impossible cap, is a private circle with no limit.
  assert.deepEqual(sanitize.circle({ circle: { id: 5, name: 'x', visibility: 'secret', memberCap: 900 } }),
    { id: 5, name: 'x', ownerId: 0, inviteCode: '', memberCount: 0, visibility: 'private', memberCap: 0, createdAt: '', members: [] });
  assert.equal(sanitize.circle({ id: 5, name: 'x', visibility: 'featured', memberCap: 12.5 }).memberCap, 0);
  assert.equal(sanitize.circle({ id: 5, name: 'x', visibility: 'featured', memberCap: 200 }).memberCap, 200);
});

test('recommended circles are offered without their invite code and can be joined, dismissed or opened up', async () => {
  const circle = { id: 5, name: '公开鼓房', ownerId: 9, inviteCode: '', memberCount: 12, visibility: 'public', memberCap: 50, createdAt: '2026-12-01T08:00:00+00:00' };
  const { core, service } = harness({ routes: {
    'GET /api/circles/recommended': () => [200, { circles: [circle, { ...circle, id: 7, name: '<img src=x>' }, { ...circle, id: 6, visibility: 'featured', memberCap: 0 }, { id: 'x' }, 'junk'] }],
    'POST /api/circles/recommended/dismiss': () => [200, { ok: true }],
    'POST /api/circles/5/join': () => [200, { circle: { ...circle, memberCount: 13 } }],
    'PATCH /api/circles/5': call => [200, { circle: { ...circle, visibility: call.body.visibility, memberCap: call.body.memberCap } }]
  } });
  await core.login('13811110001', '123456');
  service.calls.length = 0;
  const { circles } = await core.getRecommendedCircles();
  assert.deepEqual(circles, [circle, { ...circle, id: 7, name: '<img src=x>' }, { ...circle, id: 6, visibility: 'featured', memberCap: 0 }],
    'a circle that is not a record is left out; names stay text; featured and public both come through');
  assert.deepEqual(sanitize.recommended({ circles: 'nope' }), { circles: [] });
  assert.deepEqual(sanitize.recommended(null), { circles: [] });
  assert.deepEqual(await core.dismissCircleRecommendation(5), { ok: true });
  const joined = await core.joinPublicCircle(5);
  assert.deepEqual(joined, { ...circle, memberCount: 13, members: [] }, 'joining by id needs no invite code');
  const opened = await core.updateCircle(5, 'public', 50);
  assert.deepEqual([opened.visibility, opened.memberCap], ['public', 50]);
  assert.deepEqual(service.calls.map(call => [call.method, call.path, call.auth]), [
    ['GET', '/api/circles/recommended', 'Bearer token-alice'],
    ['POST', '/api/circles/recommended/dismiss', 'Bearer token-alice'],
    ['POST', '/api/circles/5/join', 'Bearer token-alice'],
    ['PATCH', '/api/circles/5', 'Bearer token-alice']
  ]);
  assert.deepEqual(service.calls[1].body, { circleId: 5 });
  assert.deepEqual(service.calls[3].body, { visibility: 'public', memberCap: 50 });
});

test('a full circle and a circle someone else owns answer with the reason of the service', async () => {
  const { core } = harness({ routes: {
    'POST /api/circles/3/join': () => [409, { error: { code: 'circle_full', message: '这个圈子已经满员了' } }],
    'PATCH /api/circles/3': () => [403, { error: { code: 'not_owner', message: '只有圈子的创建者可以这样做' } }],
    'POST /api/circles/join': () => [409, { error: { code: 'circle_full', message: '这个圈子已经满员了' } }]
  } });
  await core.login('13811110001', '123456');
  await assert.rejects(core.joinPublicCircle(3), error => error.code === 'circle_full' && error.status === 409 && /满员/.test(error.message));
  await assert.rejects(core.joinCircle('ABC123'), error => error.code === 'circle_full', 'an invite code is refused on a full circle too');
  await assert.rejects(core.updateCircle(3, 'public', 20), error => error.code === 'not_owner' && error.status === 403);
  assert.deepEqual(core.user, ALICE, 'the session is untouched');
});

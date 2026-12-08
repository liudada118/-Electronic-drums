// BeatAccount: optional sign-in. A guest never contacts the account service and keeps the plain localStorage keys.
// Signed in, the three practice records (favourites, history, last recording) live under the account's own keys
// and are copied to and from the account service; app.js reads and writes them through storageKey().
// createCore has no DOM in it and is tested in Node; install() adds the dialog and the top-bar button.
(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root && root.document) root.BeatAccount = api.install(root);
})(typeof window !== 'undefined' ? window : null, function () {
  'use strict';

  const SESSION_KEY = 'beatlab-account';
  const FIELDS = { 'beatlab-favs': 'favorites', 'beatlab-history': 'history', 'beatlab-recording': 'recording' };
  const NAMES = Object.values(FIELDS);
  // 我的作品 (works.js, app.js): kept on this device only, under the account's own key so that one person's
  // works are not the next person's. Never uploaded; signing out keeps them, deleting the account removes them.
  const LOCAL = { 'beatlab-works': 'works' };
  const cacheKey = (id, name) => `beatlab-acct-${id}-${name}`;
  const PHONE = /^1[3-9]\d{9}$/;
  const CODE = /^\d{6}$/;

  // ---- what may come back from the account service (the same rules the service applies on the way in) ----------
  const ITEM_ID = /^[A-Za-z0-9_-]{1,80}$/, SHORT_ID = /^[A-Za-z0-9_-]{1,40}$/, WORD = /^[A-Za-z]{1,12}$/;
  const text = (value, pattern) => typeof value === 'string' && pattern.test(value);
  const number = (value, low, high) => typeof value === 'number' && Number.isFinite(value) && value >= low && value <= high;
  function historyEntry(r) {
    if (!r || typeof r !== 'object') return null;
    const ok = text(r.id, SHORT_ID) && text(r.itemId, ITEM_ID) && typeof r.title === 'string' && r.title.length >= 1 && r.title.length <= 120
      && text(r.cover, SHORT_ID) && (r.lesson == null || text(r.lesson, SHORT_ID)) && number(r.bpm, 1, 1000) && text(r.difficulty, WORD)
      && number(r.speed, 0.1, 4) && number(r.score, 0, 100) && number(r.duration, 0, 7200) && text(r.date, /^[0-9T:.Z+-]{10,35}$/);
    return ok ? { id: r.id, itemId: r.itemId, title: r.title, cover: r.cover, lesson: r.lesson == null ? null : r.lesson, bpm: r.bpm,
      difficulty: r.difficulty, speed: r.speed, score: r.score, duration: r.duration, date: r.date } : null;
  }
  // Leaderboards and circles carry other people's nicknames: rebuilt here, and still escaped wherever they are drawn.
  const positive = value => Number.isInteger(value) && value >= 1;
  const count = value => (Number.isInteger(value) && value >= 0 ? value : 0);
  const stamp = value => (text(value, /^[0-9T:.Z+-]{10,35}$/) ? value : '');
  const label = value => (typeof value === 'string' ? value.slice(0, 40) : '');   // nicknames are at most 20, circle names 30
  const list = (value, each) => (Array.isArray(value) ? value.map((item, index) => each(item, index)).filter(Boolean) : []);
  const periodOf = period => (period === 'week' ? 'week' : 'all');
  // A board is one song at one difficulty and one speed: 基础/进阶 runs and 0.75×/1×/1.25× runs never share a board.
  const difficultyOf = value => (value === 'easy' ? 'easy' : 'normal');
  const speedOf = value => {   // a page may hand over the text of a data- attribute: '1.25' is 1.25
    const speed = typeof value === 'string' ? Number(value) : value;
    return speed === 0.75 || speed === 1 || speed === 1.25 ? speed : 1;
  };
  const boardQuery = (period, difficulty, speed) => 'period=' + periodOf(period) + '&difficulty=' + difficultyOf(difficulty) + '&speed=' + speedOf(speed);
  function boardEntry(e, index) {
    if (!e || typeof e !== 'object' || !label(e.nickname) || !number(e.score, 0, 100)) return null;
    return { rank: positive(e.rank) ? e.rank : index + 1, userId: positive(e.userId) ? e.userId : 0, nickname: label(e.nickname), score: e.score,
      hits: count(e.hits), maxCombo: count(e.maxCombo), submittedAt: stamp(e.submittedAt) };
  }
  // The cover champion of each song: one row per song, the best player on that board.
  function championEntry(c) {
    if (!c || typeof c !== 'object' || !text(c.itemId, ITEM_ID) || !positive(c.userId) || !label(c.nickname) || !number(c.score, 0, 100)) return null;
    return { itemId: c.itemId, userId: c.userId, nickname: label(c.nickname), score: c.score };
  }
  // private: by invite code only; public: recommended and open to join; featured: picked by the operators.
  // memberCap 0 is no limit (private circles); recommended circles come without their invite code.
  const visibilityOf = value => (value === 'public' || value === 'featured' ? value : 'private');
  const capOf = value => (Number.isInteger(value) && value >= 0 && value <= 200 ? value : 0);
  function circleEntry(c) {
    if (!c || typeof c !== 'object' || !positive(c.id) || !label(c.name)) return null;
    return { id: c.id, name: label(c.name), ownerId: positive(c.ownerId) ? c.ownerId : 0, inviteCode: text(c.inviteCode, /^[A-Za-z0-9_-]{1,40}$/) ? c.inviteCode : '',
      memberCount: count(c.memberCount), visibility: visibilityOf(c.visibility), memberCap: capOf(c.memberCap), createdAt: stamp(c.createdAt) };
  }
  const memberEntry = m => (m && typeof m === 'object' && positive(m.userId) && label(m.nickname) ? { userId: m.userId, nickname: label(m.nickname), joinedAt: stamp(m.joinedAt) } : null);
  const sanitize = {
    favorites: value => Array.isArray(value) ? [...new Set(value.filter(id => text(id, ITEM_ID)))].slice(0, 500) : [],
    history: value => Array.isArray(value) ? value.map(historyEntry).filter(Boolean).slice(0, 100) : [],
    recording: value => {
      if (!value || typeof value !== 'object' || !Array.isArray(value.notes) || !number(value.duration, 0, 600)) return null;
      const notes = value.notes.filter(n => n && text(n.pad, WORD) && number(n.velocity, 0, 1) && number(n.time, 0, 600))
        .slice(0, 6000).map(n => ({ pad: n.pad, velocity: n.velocity, time: n.time }));
      return { notes, duration: value.duration };
    },
    // Not records: what the leaderboard and circle addresses answer.
    // { period, difficulty, speed, itemId, updatedAt, entries: [{ rank, userId, nickname, score, hits, maxCombo, submittedAt }] },
    // at most 100 entries.
    board: value => {
      const v = value && typeof value === 'object' ? value : {};
      return { period: periodOf(v.period), difficulty: difficultyOf(v.difficulty), speed: speedOf(v.speed), itemId: text(v.itemId, ITEM_ID) ? v.itemId : '',
        updatedAt: stamp(v.updatedAt), entries: list(v.entries, boardEntry).slice(0, 100) };
    },
    // id is the saved run; rank is its place on that board, 0 when it is not on it (the service says null).
    best: b => (b && typeof b === 'object' && number(b.score, 0, 100) ? { id: positive(b.id) ? b.id : 0, rank: positive(b.rank) ? b.rank : 0,
      score: b.score, hits: count(b.hits), maxCombo: count(b.maxCombo), difficulty: text(b.difficulty, WORD) ? b.difficulty : '',
      speed: number(b.speed, 0.1, 4) ? b.speed : 1, submittedAt: stamp(b.submittedAt) } : null),
    // { period, difficulty, speed, champions: [{ itemId, userId, nickname, score }] }, at most 500 songs.
    champions: value => {
      const v = value && typeof value === 'object' ? value : {};
      return { period: periodOf(v.period), difficulty: difficultyOf(v.difficulty), speed: speedOf(v.speed), champions: list(v.champions, championEntry).slice(0, 500) };
    },
    circles: value => list(Array.isArray(value) ? value : value && value.circles, circleEntry),
    // Public circles offered to someone who has none yet: { circles: [...] }, each like a circle in the list.
    recommended: value => ({ circles: sanitize.circles(value) }),
    // One circle with its members; accepts { circle, members } as well as the circle with `members` inside it.
    circle: value => {
      const v = value && typeof value === 'object' ? value : {};
      const inner = v.circle && typeof v.circle === 'object' ? v.circle : v;
      const found = circleEntry(inner);
      return found && Object.assign(found, { members: list(Array.isArray(v.members) ? v.members : inner.members, memberEntry) });
    }
  };
  function cleanUser(user) {
    if (!user || !Number.isInteger(user.id) || user.id < 1 || typeof user.nickname !== 'string' || !user.nickname) return null;
    return { id: user.id, nickname: user.nickname.slice(0, 40), phone: typeof user.phone === 'string' ? user.phone.slice(0, 20) : '',
      role: user.role === 'admin' ? 'admin' : 'user', hasPassword: user.hasPassword === true, onBoard: user.onBoard !== false };
  }

  // ---- where the account service is ----------------------------------------------------------------------------
  // Order: window.BEATLAB_ACCOUNT_API (set by a host page or a test before this script runs), then
  // <meta name="beatlab-account-api">, then the local service next to the desktop preview. Never the page address:
  // a link must not be able to point the sign-in form at someone else's server.
  function resolveBase(win) {
    const loopback = host => host === 'localhost' || host === '127.0.0.1' || host === '[::1]';
    const meta = win.document && win.document.querySelector && win.document.querySelector('meta[name="beatlab-account-api"]');
    const wanted = String(typeof win.BEATLAB_ACCOUNT_API === 'string' ? win.BEATLAB_ACCOUNT_API : (meta && meta.content) || '').trim();
    if (!wanted) {
      // The Android app serves these same pages from the phone itself: there is no service beside it.
      const page = win.location || {};
      return page.protocol === 'http:' && loopback(page.hostname) && !win.ReactNativeWebView ? 'http://127.0.0.1:8767' : '';
    }
    let url;
    try { url = new URL(wanted); } catch (_) { return ''; }
    if (url.username || url.password || url.search || url.hash) return '';
    // Phone numbers and passwords travel to it: https, or plain http only to this very machine.
    if (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback(url.hostname))) return '';
    return url.origin + url.pathname.replace(/\/+$/, '');
  }

  // ---- session, cache and synchronisation ----------------------------------------------------------------------
  function createCore(options) {
    const storage = options.storage, fetchImpl = options.fetch, base = options.base || '';
    const setTimer = options.setTimeout || setTimeout, clearTimer = options.clearTimeout || clearTimeout;
    const listeners = new Set();
    const revisions = { favorites: 0, history: 0, recording: 0 };
    let syncState = 'idle';   // idle | pending | syncing | offline
    let pushTimer = null, pushing = null, config = null;

    const get = key => { try { return storage.getItem(key); } catch (_) { return null; } };
    const set = (key, value) => { try { storage.setItem(key, value); return true; } catch (_) { return false; } };
    const remove = key => { try { storage.removeItem(key); } catch (_) { /* storage can be disabled */ } };
    const parse = (raw, fallback) => { try { const value = JSON.parse(raw); return value == null ? fallback : value; } catch (_) { return fallback; } };

    let session = (() => {
      const saved = parse(get(SESSION_KEY), null);
      const user = saved && cleanUser(saved.user);
      return user && typeof saved.token === 'string' && saved.token ? { token: saved.token, user } : null;
    })();

    function emit(reason) { listeners.forEach(fn => { try { fn(reason); } catch (_) { /* one listener must not stop the rest */ } }); }
    function setSync(state) { if (state !== syncState) { syncState = state; emit('sync'); } }
    const failure = (code, message) => Object.assign(new Error(message), { code });

    const dirtyKey = () => cacheKey(session.user.id, 'dirty');
    function dirty() { const list = session ? parse(get(dirtyKey()), []) : []; return Array.isArray(list) ? list.filter(name => NAMES.includes(name)) : []; }
    function setDirty(list) { if (list.length) set(dirtyKey(), JSON.stringify(list)); else remove(dirtyKey()); }
    // What this device last knew of the account: the favourites it shares with the service, when history was last
    // cleared, and when the recording was last saved. Two devices merge by these instead of overwriting each other.
    const metaKey = () => cacheKey(session.user.id, 'meta');
    function known() { const saved = parse(get(metaKey()), null); return saved && typeof saved === 'object' ? saved : {}; }
    function setKnown(patch) { if (session) set(metaKey(), JSON.stringify(Object.assign(known(), patch))); }
    function forget(id) { NAMES.concat('dirty', 'meta').forEach(name => remove(cacheKey(id, name))); }
    function forgetLocal(id) { Object.values(LOCAL).forEach(name => remove(cacheKey(id, name))); }
    function forgetOthers(keep) {
      const doomed = [];
      try {
        for (let i = 0; i < storage.length; i += 1) {
          const match = /^beatlab-acct-(\d+)-/.exec(storage.key(i) || '');
          if (match && Number(match[1]) !== keep) doomed.push(storage.key(i));
        }
      } catch (_) { /* storage can be disabled */ }
      doomed.forEach(remove);
    }
    function saveSession() { set(SESSION_KEY, JSON.stringify(session)); }
    // Expired, signed out elsewhere, disabled or deleted. Changes that never reached the service stay on this
    // device for the next sign-in of the same account; a cache with nothing pending is removed.
    function dropSession() {
      if (!session) return;
      if (!dirty().length) forget(session.user.id);
      session = null; remove(SESSION_KEY); clearTimer(pushTimer); pushTimer = null; syncState = 'idle';
      emit('session');
    }

    async function call(method, path, body, signed) {
      if (!base) throw failure('unconfigured', '这个版本还没有接入账号服务。');
      const used = signed === false ? null : session;
      const headers = {};
      if (body !== undefined) headers['Content-Type'] = 'application/json';
      if (used) headers.Authorization = 'Bearer ' + used.token;
      const abort = typeof AbortController === 'function' ? new AbortController() : null;
      const timer = abort ? setTimer(() => abort.abort(), 12000) : null;
      let response, payload = null;
      try {
        response = await fetchImpl(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body),
          cache: 'no-store', credentials: 'same-origin', referrerPolicy: 'no-referrer', signal: abort ? abort.signal : undefined });
        try { payload = await response.json(); } catch (_) { /* not JSON: treated as a failure below */ }
      } catch (_) {
        throw failure('network', '账号服务没有连接上，请稍后再试。');
      } finally {
        if (timer !== null) clearTimer(timer);
      }
      if (response.ok && payload) return payload;
      const detail = (payload && payload.error) || {};
      const error = failure(typeof detail.code === 'string' ? detail.code : 'http_' + response.status,
        typeof detail.message === 'string' ? detail.message : '账号服务暂时不可用，请稍后再试。');
      error.status = response.status;
      error.retryAfter = Number.isFinite(detail.retryAfter) ? detail.retryAfter : 0;
      if (response.status === 401 && used && session === used) dropSession();
      throw error;
    }

    function readLocal(name) { return sanitize[name](parse(get(cacheKey(session.user.id, name)), null)); }
    function writeLocal(name, value) {
      const key = cacheKey(session.user.id, name);
      if (value == null) remove(key); else set(key, JSON.stringify(value));
    }
    function schedulePush(delay) { clearTimer(pushTimer); pushTimer = setTimer(() => { pushTimer = null; push(); }, delay); }

    // Sends every field that changed on this device. Resolves true when nothing is left to send.
    async function push() {
      clearTimer(pushTimer); pushTimer = null;
      if (pushing) await pushing;
      if (!session) return true;
      const names = dirty();
      if (!names.length) { setSync('idle'); return true; }
      const owner = session, seen = {}, body = {}, state = known(), stamp = new Date().toISOString();
      names.forEach(name => { seen[name] = revisions[name]; });
      const unchanged = name => names.includes(name) && revisions[name] === seen[name];
      let sentRecordingAt = null;
      if (names.includes('favorites')) {
        const list = readLocal('favorites'), base = Array.isArray(state.favs) ? state.favs : null;
        if (base) {
          // Only what changed, each favourite with the moment it changed: a slow device cannot undo a newer change.
          const before = new Set(base), after = new Set(list), ops = [];
          list.forEach(id => { if (!before.has(id)) ops.push({ id, op: 'add', at: stamp }); });
          base.forEach(id => { if (!after.has(id)) ops.push({ id, op: 'remove', at: stamp }); });
          if (ops.length) body.favOps = ops;
        } else body.favorites = list;   // the first sync after an upgrade: the whole list, as before
      }
      if (names.includes('history')) {
        body.history = readLocal('history');
        body.clearBefore = state.clearedAt || '1970-01-01T00:00:00.000Z';
      }
      if (names.includes('recording')) {
        sentRecordingAt = state.recAt || stamp;
        body.recording = readLocal('recording');
        body.recUpdatedAt = sentRecordingAt;
      }
      if (!Object.keys(body).length) {   // added and removed again before it was sent: nothing to upload
        setDirty(dirty().filter(name => !unchanged(name)));
        setSync('idle');
        return true;
      }
      setSync('syncing');
      const run = (async () => {
        try {
          await call('PUT', '/api/account/data', body);
        } catch (error) {
          if (session !== owner) return false;
          // 400 / 413: the service will never take this. Stop resending; the next pull puts this device back in step.
          if (error.status === 400 || error.status === 413) { setDirty(dirty().filter(name => !unchanged(name))); setSync('idle'); }
          else setSync('offline');
          return false;
        }
        if (session !== owner) return false;
        const patch = {};
        if (names.includes('favorites') && unchanged('favorites')) patch.favs = readLocal('favorites');
        if (sentRecordingAt) patch.recAt = sentRecordingAt;
        if (Object.keys(patch).length) setKnown(patch);
        const rest = dirty().filter(name => !unchanged(name));   // edited again while the request was on its way
        setDirty(rest);
        if (rest.length) { setSync('pending'); schedulePush(800); return false; }
        setSync('idle');
        return true;
      })();
      pushing = run;
      try { return await run; } finally { if (pushing === run) pushing = null; }
    }

    // Takes the account's data from the service. A field is left alone when it has unsent local changes, or when
    // it was edited here while the request was out: the answer may predate that edit even if the edit has been
    // uploaded in the meantime.
    async function pull() {
      if (pushing) await pushing;   // let an upload that is on its way land first
      if (!session) return false;
      const owner = session, seen = Object.assign({}, revisions);
      let data;
      try { data = await call('GET', '/api/account/data'); } catch (_) { if (session === owner) setSync('offline'); return false; }
      if (session !== owner) return false;
      const pending = dirty();
      NAMES.forEach(name => { if (!pending.includes(name) && revisions[name] === seen[name]) writeLocal(name, sanitize[name](data[name])); });
      if (!pending.includes('favorites') && revisions.favorites === seen.favorites) setKnown({ favs: sanitize.favorites(data.favorites) });
      setSync(pending.length ? 'pending' : 'idle');
      emit('data');
      return true;
    }
    async function synchronise() { await push(); return pull(); }

    async function adopt(result) {
      const user = cleanUser(result && result.user);
      if (!user || typeof result.token !== 'string' || !result.token) throw failure('bad_response', '账号服务的回答不完整，请稍后再试。');
      session = { token: result.token, user };
      forgetOthers(user.id);   // a shared computer does not keep the previous person's records
      saveSession();
      emit('session');         // the app switches to this account's keys now, before any data arrives
      await synchronise();
    }
    function updateUser(user) {
      const clean = cleanUser(user);
      if (!clean || !session) return;
      if (typeof user.onBoard !== 'boolean') clean.onBoard = session.user.onBoard;   // an answer that does not say keeps what is known
      session.user = clean; saveSession(); emit('profile');
    }

    return {
      get base() { return base; },
      get user() { return session ? session.user : null; },
      get syncState() { return syncState; },
      get pending() { return dirty().length > 0; },
      onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },
      storageKey(key) {
        if (!session) return key;
        if (FIELDS[key]) return cacheKey(session.user.id, FIELDS[key]);
        if (LOCAL[key]) return cacheKey(session.user.id, LOCAL[key]);
        return key;
      },
      // app.js has just saved one of the three records under storageKey(key).
      dataChanged(key) {
        const name = FIELDS[key];
        if (!session || !name) return;
        revisions[name] += 1;
        if (name === 'recording') setKnown({ recAt: new Date().toISOString() });
        const list = dirty();
        if (!list.includes(name)) setDirty(list.concat(name));
        setSync('pending');
        schedulePush(800);
      },
      // The page cleared a record. The clear travels with the next upload, so an older entry on another device
      // cannot come back; favourites and the recording are kept.
      dataCleared(key) {
        if (!session || FIELDS[key] !== 'history') return;
        setKnown({ clearedAt: new Date().toISOString() });
      },
      async config() { if (!config) config = await call('GET', '/api/config', undefined, false); return config; },
      requestCode(phone) { return call('POST', '/api/auth/code', { phone }, false); },
      async login(phone, code) { const result = await call('POST', '/api/auth/login', { phone, code }, false); await adopt(result); return result.isNew === true; },
      async loginWithPassword(phone, password) { await adopt(await call('POST', '/api/auth/login/password', { phone, password }, false)); },
      // Local testing only: the service offers it (config().testLogin) on this machine in demo mode, nowhere else.
      async loginForTest(phone) { const result = await call('POST', '/api/auth/login/test', { phone }, false); await adopt(result); return result.isNew === true; },
      // Resolves false, and stays signed in, when changes could not be sent first and `force` is not set.
      async logout(force) {
        if (!session) return true;
        const owner = session;
        const sent = await push();
        if (session !== owner) return true;
        if (!sent && !force && dirty().length) return false;
        try { await call('POST', '/api/auth/logout'); } catch (_) { /* the token is dropped here either way */ }
        if (session === owner) { forget(owner.user.id); session = null; remove(SESSION_KEY); syncState = 'idle'; emit('session'); }
        return true;
      },
      // On page load and when coming back online: is the session still good, then both directions.
      async refresh() {
        if (!session) return false;
        const owner = session;
        try { const result = await call('GET', '/api/account'); if (session === owner) updateUser(result.user); }
        catch (_) { if (session === owner) setSync(dirty().length ? 'offline' : syncState); return false; }
        return session === owner ? synchronise() : false;
      },
      flush() { return session && dirty().length ? push() : Promise.resolve(true); },
      async rename(nickname) { updateUser((await call('PATCH', '/api/account', { nickname })).user); },
      requestAccountCode(purpose) { return call('POST', '/api/account/code', { purpose }); },
      async setPassword(fields) { updateUser((await call('PUT', '/api/account/password', fields)).user); },
      async deleteAccount(code) {
        const owner = session;
        await call('POST', '/api/account/delete', { code });
        // The account is gone from the service; its works, kept on this device alone, go with it.
        if (session === owner && owner) { forget(owner.user.id); forgetLocal(owner.user.id); session = null; remove(SESSION_KEY); clearTimer(pushTimer); pushTimer = null; syncState = 'idle'; emit('session'); }
      },
      // ---- scores, leaderboards and circles -------------------------------------------------------------------------
      // A finished play: the service replays its strikes through the same judge before the score counts.
      submitScore(body) { return call('POST', '/api/scores', body); },
      // The public board is read without the session (players who opted out are left off it by the service).
      // Every board is one song at one difficulty ('easy' | 'normal') and one speed (0.75 | 1 | 1.25).
      async getLeaderboard(itemId, period = 'all', difficulty = 'normal', speed = 1) {
        return sanitize.board(await call('GET', '/api/leaderboard/' + encodeURIComponent(itemId) + '?' + boardQuery(period, difficulty, speed), undefined, false));
      },
      // My best on that board, of all time or (period 'week') of this week, with its rank on the public board or,
      // given a circle, on that circle's board.
      async getMyBest(itemId, period = 'all', difficulty = 'normal', speed = 1, circleId = 0) {
        const circle = positive(circleId) ? '&circleId=' + circleId : '';
        return { best: sanitize.best((await call('GET', '/api/leaderboard/' + encodeURIComponent(itemId) + '/me?' + boardQuery(period, difficulty, speed) + circle)).best) };
      },
      // The best player of every song on one board key, for the song covers. Public, like the boards it comes from.
      async getChampions(difficulty = 'easy', speed = 1, period = 'all') {
        return sanitize.champions(await call('GET', '/api/champions?' + boardQuery(period, difficulty, speed), undefined, false));
      },
      // Take part in the public board, or not. Circle boards show every member either way.
      async toggleBoard(onBoard) {
        const owner = session, wanted = onBoard === true;
        const result = await call('PATCH', '/api/account/board', { onBoard: wanted });
        const user = result.user && typeof result.user === 'object' ? result.user : {};
        const now = typeof user.onBoard === 'boolean' ? user.onBoard : typeof result.onBoard === 'boolean' ? result.onBoard : wanted;
        if (session === owner && owner) updateUser(Object.assign({}, owner.user, user, { onBoard: now }));
        return result;
      },
      async createCircle(name) { return sanitize.circle(await call('POST', '/api/circles', { name })); },
      async listCircles() { return sanitize.circles(await call('GET', '/api/circles')); },
      async joinCircle(inviteCode) { return sanitize.circle(await call('POST', '/api/circles/join', { inviteCode })); },
      async getCircle(circleId) { return sanitize.circle(await call('GET', '/api/circles/' + encodeURIComponent(circleId))); },
      disbandCircle(circleId) { return call('DELETE', '/api/circles/' + encodeURIComponent(circleId)); },
      leaveCircle(circleId) { return call('DELETE', '/api/circles/' + encodeURIComponent(circleId) + '/leave'); },
      kickMember(circleId, userId) { return call('DELETE', '/api/circles/' + encodeURIComponent(circleId) + '/members/' + encodeURIComponent(userId)); },
      // Every member is on a circle board, whether or not they take part in the public one.
      async getCircleLeaderboard(circleId, itemId, period = 'all', difficulty = 'normal', speed = 1) {
        return sanitize.board(await call('GET', '/api/circles/' + encodeURIComponent(circleId) + '/leaderboard/' + encodeURIComponent(itemId) + '?' + boardQuery(period, difficulty, speed)));
      },
      // Public circles the service suggests to someone without one; a dismissed one is not suggested again.
      async getRecommendedCircles() { return sanitize.recommended(await call('GET', '/api/circles/recommended')); },
      dismissCircleRecommendation(circleId) { return call('POST', '/api/circles/recommended/dismiss', { circleId }); },
      // A public or featured circle is joined without its code; a full one answers circle_full.
      async joinPublicCircle(circleId) { return sanitize.circle(await call('POST', '/api/circles/' + encodeURIComponent(circleId) + '/join')); },
      // The owner opens a circle to recommendations (visibility 'public', with a member cap) or keeps it by invite code only.
      async updateCircle(circleId, visibility, memberCap) {
        return sanitize.circle(await call('PATCH', '/api/circles/' + encodeURIComponent(circleId), { visibility, memberCap }));
      }
    };
  }

  // ---- the dialog and the top-bar button -----------------------------------------------------------------------
  function install(win) {
    const doc = win.document;
    const base = resolveBase(win);
    const inert = { configured: false, user: null, storageKey: key => key, dataChanged() {}, dataCleared() {}, onChange() { return () => {}; }, avatarHTML: () => '', open() {} };
    if (!base || typeof win.fetch !== 'function') return inert;
    let storage;
    try { storage = win.localStorage; storage.getItem(SESSION_KEY); } catch (_) { return inert; }
    const core = createCore({ storage, fetch: win.fetch.bind(win), base });

    const esc = value => String(value).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
    const closeIcon = '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg>';
    const initial = name => Array.from(name.trim())[0] || '我';
    const ui = { view: 'login', mode: 'code', testLogin: false, verify: 'code', phone: '', cooldown: {}, busy: false };
    let dialog = null, ticker = null, toastTimer = null, pressedOnBackdrop = false, lastRefresh = 0;

    function avatarHTML() {
      const user = core.user;
      return user
        ? `<button class="avatar acct-avatar signed" data-account="open" aria-label="我的账号：${esc(user.nickname)}" title="我的账号">${esc(initial(user.nickname))}</button>`
        : '<button class="avatar acct-avatar" data-account="open" aria-label="登录或注册" title="登录或注册">登录</button>';
    }
    function toast(message) {
      const el = doc.getElementById('toast');
      if (!el) return;
      el.textContent = message; el.classList.add('visible');
      clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('visible'), 2700);
    }
    const $ = selector => dialog.querySelector(selector);
    const purpose = () => (ui.view === 'password' ? 'password' : ui.view === 'delete' ? 'delete' : 'login');
    const syncText = () => ({ idle: '已同步到云端', pending: '正在同步…', syncing: '正在同步…', offline: '有改动还没同步，联网后会自动重试' }[core.syncState]);
    const boardText = user => (user.onBoard ? '每首歌的最好成绩会出现在公开排行榜上' : '成绩不在公开排行榜上显示，圈子成员仍然看得到');

    const top = title => `<div class="dialog-top"><h2 id="account-title">${title}</h2><button class="icon-btn" type="button" data-account="close" aria-label="关闭">${closeIcon}</button></div>`;
    const feedback = '<div class="acct-demo" data-role="demo" hidden></div><p class="acct-error" data-role="error" role="alert" hidden></p><p class="acct-ok" data-role="notice" role="status" hidden></p>';
    const codeField = label => `<label class="acct-field"><span>${label}</span><span class="acct-inline"><input name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="6 位数字"><button class="btn secondary" type="button" data-account="send-code" data-role="send">获取验证码</button></span></label>`;
    const tab = ([id, label], current) => `<button type="button" data-account="${id}" aria-pressed="${id === current}" class="${id === current ? 'active' : ''}">${label}</button>`;
    const tabs = (items, current) => `<div class="acct-tabs" role="group">${items.map(item => tab(item, current)).join('')}</div>`;

    function viewHTML() {
      const user = core.user;
      if (ui.view === 'unreachable') {
        return `${top('账号')}<p class="device-copy">账号服务没有连接上。不登录也能照常使用，记录保存在这台设备上。</p><p class="acct-note">在这台电脑上使用时，需要先启动账号服务（account-service 目录下的 server.py）。</p><div class="dialog-footer"><button class="btn secondary" type="button" data-account="close">关闭</button><button class="btn" type="button" data-account="retry">重试</button></div>`;
      }
      if (ui.view === 'login' || !user) {
        if (ui.mode === 'test' && !ui.testLogin) ui.mode = 'code';
        const byCode = ui.mode === 'code', byTest = ui.mode === 'test';
        const modes = [['mode-code', '验证码登录'], ['mode-password', '密码登录']].concat(ui.testLogin ? [['mode-test', '测试账号']] : []);
        const secret = byCode ? codeField('验证码') : byTest ? '' : '<label class="acct-field"><span>密码</span><input name="password" type="password" autocomplete="current-password" maxlength="64"></label>';
        const note = byTest ? '本机测试用：输入任意 11 位手机号直接进入，不需要验证码，没有的账号会自动创建。'
          : byCode ? '第一次用验证码登录会自动注册。' : '还没设置过密码？先用验证码登录，再到「我的账号」里设置。';
        return `${top('登录 / 注册')}${tabs(modes, 'mode-' + ui.mode)}
          <form class="acct-form" data-form="login" novalidate>
            <label class="acct-field"><span>${byTest ? '测试账号（手机号）' : '手机号'}</span><input name="phone" type="tel" inputmode="numeric" autocomplete="tel-national" maxlength="13" placeholder="11 位手机号" value="${esc(ui.phone)}"></label>
            ${secret}
            ${feedback}<button class="btn wide" type="submit" data-role="submit">${byTest ? '直接进入' : byCode ? '登录 / 注册' : '登录'}</button>
          </form>
          <p class="acct-note">${note}${byTest ? '' : '不登录也能使用全部功能，记录保存在这台设备上。'}</p>`;
      }
      if (ui.view === 'password') {
        const byCurrent = user.hasPassword && ui.verify === 'current';
        return `${top(user.hasPassword ? '修改登录密码' : '设置登录密码')}${user.hasPassword ? tabs([['verify-current', '用当前密码'], ['verify-code', '用短信验证码']], byCurrent ? 'verify-current' : 'verify-code') : ''}
          <form class="acct-form" data-form="password" novalidate>
            ${byCurrent ? '<label class="acct-field"><span>当前密码</span><input name="currentPassword" type="password" autocomplete="current-password" maxlength="64"></label>' : codeField(`短信验证码（发到 ${esc(user.phone)}）`)}
            <label class="acct-field"><span>新密码</span><input name="newPassword" type="password" autocomplete="new-password" maxlength="64"><small>8–64 位，同时包含字母和数字</small></label>
            <label class="acct-field"><span>再输一次新密码</span><input name="confirmPassword" type="password" autocomplete="new-password" maxlength="64"></label>
            ${feedback}<div class="dialog-footer"><button class="btn secondary" type="button" data-account="view-account">返回</button><button class="btn" type="submit" data-role="submit">保存密码</button></div>
          </form>`;
      }
      if (ui.view === 'delete') {
        return `${top('注销账号')}<div class="acct-warning"><strong>注销后无法恢复</strong><ul><li>账号和所有设备上的登录状态立即删除</li><li>云端保存的收藏、成绩和录音一并删除</li><li>这台设备上的游客记录不受影响</li><li>同一个手机号以后可以重新注册，但会是一个全新的空账号</li></ul></div>
          <form class="acct-form" data-form="delete" novalidate>${codeField(`短信验证码（发到 ${esc(user.phone)}）`)}${feedback}
            <div class="dialog-footer"><button class="btn secondary" type="button" data-account="view-account">先不注销</button><button class="btn acct-danger" type="submit" data-role="submit">永久注销</button></div>
          </form>`;
      }
      return `${top('我的账号')}
        <div class="acct-identity"><span class="acct-badge">${esc(initial(user.nickname))}</span><div><strong>${esc(user.nickname)}</strong><small>${esc(user.phone)}${user.role === 'admin' ? ' · 管理员' : ''}</small></div></div>
        <form class="acct-form" data-form="nickname" novalidate><label class="acct-field"><span>昵称</span><span class="acct-inline"><input name="nickname" maxlength="20" autocomplete="nickname" value="${esc(user.nickname)}"><button class="btn secondary" type="submit" data-role="submit">保存</button></span></label></form>
        <div class="acct-row"><div><strong>登录密码</strong><small>${user.hasPassword ? '已设置，可以用手机号加密码登录' : '未设置，目前用验证码登录'}</small></div><button class="btn secondary" type="button" data-account="view-password">${user.hasPassword ? '修改密码' : '设置密码'}</button></div>
        <div class="acct-row"><div><strong>练习数据</strong><small>收藏、成绩和录音跟随这个账号 · <span data-role="sync">${syncText()}</span></small></div></div>
        <div class="acct-row"><div><strong>公开排行榜</strong><small data-role="board-state">${boardText(user)}</small></div><label class="board-toggle"><input type="checkbox" id="board-opt-in" value="on"${user.onBoard ? ' checked' : ''}> 参加排行榜</label></div>
        <div class="acct-row"><div><strong>我的圈子</strong><small>用邀请码和朋友、家人或同学组成圈子，在排行榜页面里一起比</small></div><button class="btn secondary" type="button" data-account="leaderboard">打开</button></div>
        ${user.role === 'admin' ? `<div class="acct-row"><div><strong>管理后台</strong><small>查看和管理所有账号</small></div><a class="btn secondary" href="${esc(base)}/admin/" target="_blank" rel="noopener">打开</a></div>` : ''}
        ${feedback}<div class="dialog-footer acct-footer"><button class="btn secondary" type="button" data-account="logout">退出登录</button><button class="acct-link-danger" type="button" data-account="view-delete">注销账号</button></div>`;
    }

    function show(view) {
      if (view) ui.view = view;
      if (!core.user && !['login', 'unreachable'].includes(ui.view)) ui.view = 'login';
      if (core.user && ui.view === 'login') ui.view = 'account';
      ui.busy = false;
      dialog.innerHTML = `<div class="dialog-body acct">${viewHTML()}</div>`;
      tick();
      const first = $('input:not([value]), input[value=""]') || $('input') || $('[data-account="close"]');
      if (first && dialog.open) first.focus();
    }
    function message(role, content, html) {
      ['error', 'notice'].forEach(name => { const el = $(`[data-role="${name}"]`); if (el && name !== role) el.hidden = true; });
      const el = $(`[data-role="${role}"]`);
      if (!el) return;
      el.hidden = !content;
      if (html) el.innerHTML = content; else el.textContent = content;
    }
    function busy(on) {
      ui.busy = on;
      dialog.querySelectorAll('button[type="submit"], [data-account="logout"], #board-opt-in').forEach(el => { el.disabled = on; });
      tick();
    }
    // The resend countdown on whichever "get a code" button is showing.
    function tick() {
      const button = dialog && $('[data-role="send"]');
      const left = Math.ceil(((ui.cooldown[purpose()] || 0) - Date.now()) / 1000);
      if (button) { button.disabled = ui.busy || left > 0; button.textContent = left > 0 ? `${left} 秒后重发` : '获取验证码'; }
      if (left > 0 && dialog.open) { if (!ticker) ticker = setInterval(tick, 500); }
      else if (ticker) { clearInterval(ticker); ticker = null; }
    }
    const field = name => { const el = $(`input[name="${name}"]`); return el ? el.value : ''; };
    const phoneValue = () => field('phone').replace(/[\s-]/g, '');

    async function guarded(work) {
      if (ui.busy) return;
      message('error', '');
      busy(true);
      try { await work(); }
      catch (error) {
        if (!dialog.open) return;
        // Signed out underneath us (expired, disabled, deleted): back to the sign-in form with the reason.
        if (!core.user && !['login', 'unreachable'].includes(ui.view)) { show('login'); message('error', error.message || '登录已失效，请重新登录'); return; }
        if (error.retryAfter > 0) { ui.cooldown[purpose()] = Date.now() + error.retryAfter * 1000; }
        message('error', error.message || '没有成功，请稍后再试');
      } finally { if (dialog.open) busy(false); }
    }

    async function sendCode() {
      const target = purpose();
      if (target === 'login') {
        ui.phone = phoneValue();
        if (!PHONE.test(ui.phone)) { message('error', '请输入 11 位手机号'); $('input[name="phone"]').focus(); return; }
      }
      await guarded(async () => {
        const result = target === 'login' ? await core.requestCode(ui.phone) : await core.requestAccountCode(target);
        ui.cooldown[target] = Date.now() + (Number(result.retryAfter) || 60) * 1000;
        const demo = $('[data-role="demo"]');
        if (typeof result.demoCode === 'string' && CODE.test(result.demoCode)) {
          demo.hidden = false;
          demo.innerHTML = `<span>演示模式，没有发送短信。验证码 <b data-role="demo-code">${esc(result.demoCode)}</b></span><button class="btn secondary" type="button" data-account="fill-code">填入</button>`;
        } else {
          demo.hidden = true;
          message('notice', '验证码已发送，5 分钟内有效');
        }
        $('input[name="code"]').focus();
      });
    }

    async function submit(form) {
      const kind = form.dataset.form;
      if (kind === 'login') {
        ui.phone = phoneValue();
        if (!PHONE.test(ui.phone)) { message('error', '请输入 11 位手机号'); return; }
        if (ui.mode === 'test') {
          await guarded(async () => { const fresh = await core.loginForTest(ui.phone); close(); toast(fresh ? '测试账号已创建，已登录' : '已用测试账号登录'); });
        } else if (ui.mode === 'code') {
          const code = field('code').trim();
          if (!CODE.test(code)) { message('error', '请输入 6 位验证码'); return; }
          await guarded(async () => { const fresh = await core.login(ui.phone, code); close(); toast(fresh ? '注册成功，已登录' : '已登录'); });
        } else {
          const password = field('password');
          if (!password) { message('error', '请输入密码'); return; }
          await guarded(async () => { await core.loginWithPassword(ui.phone, password); close(); toast('已登录'); });
        }
      } else if (kind === 'nickname') {
        const nickname = field('nickname').trim().replace(/\s+/g, ' ');
        if (!nickname || Array.from(nickname).length > 20) { message('error', '昵称需要 1–20 个字符'); return; }
        await guarded(async () => { await core.rename(nickname); show('account'); message('notice', '昵称已保存'); });
      } else if (kind === 'password') {
        const next = field('newPassword'), byCurrent = core.user.hasPassword && ui.verify === 'current';
        const fields = { newPassword: next };
        if (byCurrent) { fields.currentPassword = field('currentPassword'); if (!fields.currentPassword) { message('error', '请输入当前密码'); return; } }
        else { fields.code = field('code').trim(); if (!CODE.test(fields.code)) { message('error', '请输入 6 位验证码'); return; } }
        if (next.length < 8 || next.length > 64 || !/\p{L}/u.test(next) || !/\d/.test(next) || /\s/.test(next)) { message('error', '密码需要 8–64 位，同时包含字母和数字，不含空格'); return; }
        if (next !== field('confirmPassword')) { message('error', '两次输入的新密码不一样'); return; }
        await guarded(async () => { await core.setPassword(fields); show('account'); message('notice', '密码已保存，其他设备需要重新登录'); });
      } else if (kind === 'delete') {
        const code = field('code').trim();
        if (!CODE.test(code)) { message('error', '请输入 6 位验证码'); return; }
        await guarded(async () => { await core.deleteAccount(code); close(); toast('账号已注销'); });
      }
    }

    async function logout(force) {
      await guarded(async () => {
        if (await core.logout(force)) { close(); toast('已退出登录'); return; }
        message('error', '<span>有改动还没同步到云端，现在退出会丢掉这些改动。</span> <button class="acct-link-danger" type="button" data-account="logout-force">仍然退出</button>', true);
      });
    }

    // Take part in the public board or not; the box goes back if the service did not take the change.
    async function setBoard(box) {
      const wanted = box.checked;
      if (ui.busy) { box.checked = !wanted; return; }
      await guarded(async () => {
        try { await core.toggleBoard(wanted); } catch (error) { box.checked = !wanted; throw error; }
        const user = core.user, state = $('[data-role="board-state"]');
        if (!user) return;
        box.checked = user.onBoard;
        if (state) state.textContent = boardText(user);
        message('notice', user.onBoard ? '已参加公开排行榜' : '已退出公开排行榜，圈子里的成员仍然看得到你的成绩');
      });
    }

    function onClick(event) {
      if (event.target === dialog) { if (pressedOnBackdrop) close(); return; }
      const control = event.target.closest('[data-account]');
      if (!control || control.disabled) return;
      const action = control.dataset.account;
      if (action === 'close') close();
      else if (action === 'retry') open();
      else if (action === 'mode-code' || action === 'mode-password' || action === 'mode-test') { ui.phone = phoneValue(); ui.mode = action.slice(5); show('login'); }
      else if (action === 'verify-current' || action === 'verify-code') { ui.verify = action.slice(7); show('password'); }
      else if (action === 'view-account' || action === 'view-delete') show(action.slice(5));
      else if (action === 'view-password') { ui.verify = core.user.hasPassword ? 'current' : 'code'; show('password'); }
      else if (action === 'send-code') sendCode();
      else if (action === 'fill-code') { const code = $('[data-role="demo-code"]'); if (code) { $('input[name="code"]').value = code.textContent; $('[data-role="submit"]').focus(); } }
      else if (action === 'logout') logout(false);
      else if (action === 'logout-force') logout(true);
      // My circles and their boards live on the leaderboard page (leaderboard.js), not in this dialog.
      else if (action === 'leaderboard') { close(); if (win.BeatLab && typeof win.BeatLab.openLeaderboard === 'function') win.BeatLab.openLeaderboard('circles'); }
    }
    function onFieldChange(event) {
      const target = event.target;
      if (target.id === 'board-opt-in') setBoard(target);
    }

    function build() {
      dialog = doc.createElement('dialog');
      dialog.id = 'account-dialog';
      dialog.setAttribute('aria-labelledby', 'account-title');
      dialog.addEventListener('click', onClick);
      dialog.addEventListener('change', onFieldChange);
      dialog.addEventListener('pointerdown', event => { pressedOnBackdrop = event.target === dialog; });
      dialog.addEventListener('submit', event => { event.preventDefault(); submit(event.target); });
      // The drum keys (A S D F · H J K L) belong to the page underneath, not to this dialog.
      dialog.addEventListener('keydown', event => event.stopPropagation());
      dialog.addEventListener('close', () => { if (ticker) { clearInterval(ticker); ticker = null; } dialog.innerHTML = ''; });
      doc.body.appendChild(dialog);
    }
    function close() { if (dialog && dialog.open) dialog.close(); }
    async function open() {
      if (!dialog) build();
      if (win.BeatLab && win.BeatLab.pause) win.BeatLab.pause();   // a play-along does not run on behind the dialog
      const pageDialog = doc.getElementById('dialog');
      if (pageDialog && pageDialog.open) pageDialog.close();
      ui.view = core.user ? 'account' : 'login';
      if (!dialog.open) dialog.showModal();
      show();
      // The sign-in form stays up even when the service cannot be reached: the reason shows in the form once a code
      // is asked for.
      let config;
      try { config = await core.config(); } catch (_) { return; }
      // A local service in demo mode offers a test sign-in (phone alone). Its tab is added to the form already
      // showing, so whatever is being typed there stays put.
      if (config && config.testLogin === true && !ui.testLogin) {
        ui.testLogin = true;
        const row = dialog.open && ui.view === 'login' && !core.user && $('.acct-tabs');
        if (row && !row.querySelector('[data-account="mode-test"]')) row.insertAdjacentHTML('beforeend', tab(['mode-test', '测试账号'], 'mode-' + ui.mode));
      }
      if (core.user) { lastRefresh = Date.now(); core.refresh(); }
    }

    core.onChange(reason => {
      doc.querySelectorAll('.avatar[data-account]').forEach(el => { el.outerHTML = avatarHTML(); });
      if (!dialog || !dialog.open) return;
      const sync = $('[data-role="sync"]');
      if (sync) sync.textContent = syncText();
      if (reason === 'session' && !core.user && !['login', 'unreachable'].includes(ui.view) && !ui.busy) show('login');
    });
    doc.addEventListener('click', event => { const button = event.target.closest && event.target.closest('[data-account="open"]'); if (button && !(dialog && dialog.contains(button))) open(); });
    win.addEventListener('online', () => { core.refresh(); });
    doc.addEventListener('visibilitychange', () => {
      if (doc.hidden) core.flush();
      else if (core.user && Date.now() - lastRefresh > 5 * 60 * 1000) { lastRefresh = Date.now(); core.refresh(); }   // another device may have played since
    });
    if (core.user) { lastRefresh = Date.now(); core.refresh(); }

    return {
      configured: true,
      get user() { return core.user; },
      get syncState() { return core.syncState; },
      storageKey: core.storageKey,
      dataChanged: core.dataChanged,
      dataCleared: core.dataCleared,
      onChange: core.onChange,
      flush: core.flush,
      avatarHTML, open, close,
      // Scores, boards and circles: the dialog above for people, these for the pages that show them.
      submitScore: core.submitScore,
      getLeaderboard: core.getLeaderboard,
      getMyBest: core.getMyBest,
      getChampions: core.getChampions,
      toggleBoard: core.toggleBoard,
      createCircle: core.createCircle,
      listCircles: core.listCircles,
      joinCircle: core.joinCircle,
      getCircle: core.getCircle,
      disbandCircle: core.disbandCircle,
      leaveCircle: core.leaveCircle,
      kickMember: core.kickMember,
      getCircleLeaderboard: core.getCircleLeaderboard,
      getRecommendedCircles: core.getRecommendedCircles,
      dismissCircleRecommendation: core.dismissCircleRecommendation,
      joinPublicCircle: core.joinPublicCircle,
      updateCircle: core.updateCircle
    };
  }

  return { createCore, resolveBase, sanitize, install };
});

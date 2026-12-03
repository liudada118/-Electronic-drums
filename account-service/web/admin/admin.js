// Admin console for the BEATLAB account service. Same origin as the API; the token lives in sessionStorage,
// so closing the tab signs out. Everything from the service is written with textContent, never as markup.
(() => {
  'use strict';
  const TOKEN_KEY = 'beatlab-admin-token';
  const $ = id => document.getElementById(id);
  const PHONE = /^1[3-9]\d{9}$/, CODE = /^\d{6}$/;
  const ACTIONS = {
    'account.create': '注册', 'account.delete': '用户自行注销', 'password.set': '设置密码', 'password.change': '修改密码',
    'admin.login': '管理员登录',
    'admin.disable': '管理员停用账号', 'admin.enable': '管理员启用账号', 'admin.logout': '管理员强制下线',
    'admin.clear-password': '管理员清除密码', 'admin.delete': '管理员删除账号',
    'song.create': '新增歌曲', 'song.update': '修改歌曲', 'song.publish': '上架歌曲', 'song.unpublish': '下架歌曲',
    'song.archive': '归档歌曲', 'song.delete': '删除歌曲',
    'license.create': '新增授权', 'license.update': '修改授权', 'license.revoke': '作废授权', 'license.delete': '删除授权',
    'chart.create': '新增谱面版本', 'chart.publish': '谱面设为当前版本', 'chart.unpublish': '谱面转为草稿',
    'chart.archive': '归档谱面', 'chart.delete': '删除谱面版本'
  };
  const SONG_STATUS = { draft: '草稿', published: '已上架', archived: '已归档' };
  const CHART_STATUS = { draft: '草稿', published: '当前版本', archived: '已归档' };
  const DIFFICULTY = { easy: '简单', normal: '普通', hard: '困难', expert: '专家' };
  const LICENSE_STATE = { none: '无授权', active: '有效', expiring: '即将到期', pending: '尚未生效', expired: '已过期', revoked: '已作废' };
  const LICENSE_TAG = { none: 'none', active: '', expiring: 'warn', pending: 'warn', expired: 'off', revoked: 'off' };
  const state = {
    token: null, user: null, adminLogin: false, mode: 'code', tab: 'overview',
    usersPage: 1, auditPage: 1, songsPage: 1, cooldownUntil: 0,
    song: null, licenseSong: null, chartSong: null
  };
  let toastTimer = null, ticker = null;
  try { state.token = sessionStorage.getItem(TOKEN_KEY); } catch (_) { /* storage can be disabled */ }

  function toast(message) {
    const el = $('toast');
    el.textContent = message; el.classList.add('visible');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('visible'), 2700);
  }
  function setToken(token) {
    state.token = token;
    try { if (token) sessionStorage.setItem(TOKEN_KEY, token); else sessionStorage.removeItem(TOKEN_KEY); } catch (_) { /* kept in memory */ }
  }
  async function api(method, path, body) {
    const headers = {};
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (state.token) headers.Authorization = 'Bearer ' + state.token;
    let response, payload = null;
    try {
      response = await fetch(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), cache: 'no-store' });
      payload = await response.json().catch(() => null);
    } catch (_) {
      throw Object.assign(new Error('没有连接上账号服务，请稍后再试。'), { code: 'network' });
    }
    if (response.ok && payload) return payload;
    const detail = (payload && payload.error) || {};
    const error = Object.assign(new Error(typeof detail.message === 'string' ? detail.message : '请求没有成功，请稍后再试。'),
      { code: detail.code || 'http_' + response.status, status: response.status, retryAfter: Number(detail.retryAfter) || 0 });
    if (response.status === 401 && state.token && !path.startsWith('/api/admin/login')) { setToken(null); state.user = null; route(); }
    throw error;
  }
  const time = iso => (iso ? new Date(iso).toLocaleString('zh-CN', { hour12: false }) : '—');
  // License periods are calendar days in China, whatever the time zone of this browser.
  const day = iso => (iso ? new Date(iso).toLocaleDateString('zh-CN', { timeZone: 'Asia/Shanghai' }) : '—');
  const period = item => `${item.startsAt ? day(item.startsAt) : '不限'} 至 ${item.expiresAt ? day(item.expiresAt) : '长期'}`;
  function cell(row, text, className) {
    const td = document.createElement('td');
    if (className) td.className = className;
    if (text instanceof Node) td.appendChild(text); else td.textContent = text;
    row.appendChild(td);
    return td;
  }
  function tag(text, className) { const el = document.createElement('span'); el.className = 'tag' + (className ? ' ' + className : ''); el.textContent = text; return el; }
  function button(label, className, action, onClick) {
    const el = document.createElement('button');
    el.type = 'button'; el.className = 'btn small ' + className; el.textContent = label; el.dataset.action = action;
    el.addEventListener('click', onClick);
    return el;
  }
  function emptyRow(body, columns, text) {
    const row = document.createElement('tr');
    const td = cell(row, text, 'empty');
    td.colSpan = columns;
    body.replaceChildren(row);
  }
  const licenseTag = value => tag(LICENSE_STATE[value] || value, LICENSE_TAG[value] === undefined ? 'off' : LICENSE_TAG[value]);

  // ---- which screen ---------------------------------------------------------------------------------------------
  function route() {
    const signedIn = Boolean(state.token && state.user);
    const admin = signedIn && state.user.role === 'admin';
    $('fixed-sign-in').hidden = signedIn || !state.adminLogin;
    $('sign-in').hidden = signedIn || state.adminLogin;
    $('denied').hidden = !signedIn || admin;
    $('console').hidden = !admin;
    $('who').hidden = !signedIn;
    $('who-name').textContent = signedIn
      ? (state.user.phone ? `${state.user.nickname} · ${state.user.phone}` : state.user.nickname)
      : '';
    if (!signedIn) {
      if (state.adminLogin) $('admin-username').focus();
      else $('phone').focus();
      return;
    }
    if (admin) setTab(state.tab);
  }
  async function restore() {
    if (state.token) {
      // The fixed admin account has no member profile: it is looked up on the admin side.
      try { state.user = (await api('GET', state.adminLogin ? '/api/admin/me' : '/api/account')).user; }
      catch (_) { setToken(null); state.user = null; }
    }
    route();
  }
  async function signOut() {
    try { await api('POST', '/api/auth/logout'); } catch (_) { /* the token is dropped here either way */ }
    setToken(null); state.user = null;
    $('users-body').replaceChildren(); $('audit-body').replaceChildren(); $('songs-body').replaceChildren();
    route();
  }

  // ---- sign-in --------------------------------------------------------------------------------------------------
  function fixedError(message) { const el = $('fixed-error'); el.textContent = message; el.hidden = !message; }
  async function fixedSignIn(event) {
    event.preventDefault();
    const username = $('admin-username').value.trim();
    const password = $('admin-password').value;
    if (!username || !password) { fixedError('请输入用户名和密码'); return; }
    fixedError('');
    $('fixed-submit').disabled = true;
    try {
      const result = await api('POST', '/api/admin/login', { username, password });
      setToken(result.token);
      state.user = result.user;
      $('admin-password').value = '';
      route();
    } catch (error) { fixedError(error.message); }
    $('fixed-submit').disabled = false;
  }

  function signInError(message) { const el = $('sign-in-error'); el.textContent = message; el.hidden = !message; }
  function setMode(mode) {
    state.mode = mode;
    document.querySelectorAll('[data-mode]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.mode === mode)));
    $('code-field').hidden = mode !== 'code';
    $('password-field').hidden = mode !== 'password';
    $('demo').hidden = true;
    signInError('');
  }
  function tick() {
    const left = Math.ceil((state.cooldownUntil - Date.now()) / 1000);
    $('send-code').disabled = left > 0;
    $('send-code').textContent = left > 0 ? `${left} 秒后重发` : '获取验证码';
    if (left > 0) { if (!ticker) ticker = setInterval(tick, 500); } else if (ticker) { clearInterval(ticker); ticker = null; }
  }
  async function sendCode() {
    const phone = $('phone').value.replace(/[\s-]/g, '');
    if (!PHONE.test(phone)) { signInError('请输入 11 位手机号'); return; }
    signInError('');
    $('send-code').disabled = true;
    try {
      const result = await api('POST', '/api/auth/code', { phone });
      state.cooldownUntil = Date.now() + (Number(result.retryAfter) || 60) * 1000;
      const demo = $('demo');
      demo.hidden = typeof result.demoCode !== 'string';
      if (!demo.hidden) {
        const code = document.createElement('b');
        code.id = 'demo-code'; code.textContent = result.demoCode;
        demo.replaceChildren('演示模式，没有发送短信。验证码 ', code);
        $('code').value = result.demoCode;
      } else toast('验证码已发送，5 分钟内有效');
      $('code').focus();
    } catch (error) {
      if (error.retryAfter) state.cooldownUntil = Date.now() + error.retryAfter * 1000;
      signInError(error.message);
    }
    tick();
  }
  async function signIn(event) {
    event.preventDefault();
    const phone = $('phone').value.replace(/[\s-]/g, '');
    if (!PHONE.test(phone)) { signInError('请输入 11 位手机号'); return; }
    let request;
    if (state.mode === 'code') {
      const code = $('code').value.trim();
      if (!CODE.test(code)) { signInError('请输入 6 位验证码'); return; }
      request = ['/api/auth/login', { phone, code }];
    } else {
      if (!$('password').value) { signInError('请输入密码'); return; }
      request = ['/api/auth/login/password', { phone, password: $('password').value }];
    }
    signInError('');
    $('sign-in-submit').disabled = true;
    try {
      const result = await api('POST', request[0], request[1]);
      setToken(result.token); state.user = result.user;
      $('code').value = ''; $('password').value = ''; $('demo').hidden = true;
      route();
    } catch (error) { signInError(error.message); }
    $('sign-in-submit').disabled = false;
  }

  // ---- pagers and confirm ----------------------------------------------------------------------------------------
  function pager(container, data, go) {
    const pages = Math.max(1, Math.ceil(data.total / data.pageSize));
    const label = document.createElement('span');
    label.textContent = `第 ${data.page} / ${pages} 页`;
    const button = (text, target) => {
      const el = document.createElement('button');
      el.type = 'button'; el.className = 'btn secondary small'; el.textContent = text;
      el.disabled = target < 1 || target > pages;
      el.addEventListener('click', () => go(target));
      return el;
    };
    container.replaceChildren(button('上一页', data.page - 1), label, button('下一页', data.page + 1));
  }
  function confirmAction(title, text, okLabel, danger) {
    const dialog = $('confirm');
    $('confirm-title').textContent = title; $('confirm-text').textContent = text;
    $('confirm-ok').textContent = okLabel; $('confirm-ok').className = 'btn' + (danger ? ' danger' : '');
    dialog.returnValue = 'cancel';
    dialog.showModal();
    return new Promise(resolve => dialog.addEventListener('close', () => resolve(dialog.returnValue === 'ok'), { once: true }));
  }

  // ---- overview -------------------------------------------------------------------------------------------------
  async function loadOverview() {
    try {
      const data = await api('GET', '/api/admin/overview');
      $('ov-users').textContent = String(data.users.total);
      $('ov-users-sub').textContent = `${data.users.active} 正常 · 7 天新增 ${data.users.new7d}`;
      $('ov-songs').textContent = String(data.songs.total);
      $('ov-songs-sub').textContent = `已上架 ${data.songs.published}（授权有效 ${data.songs.live}）· 草稿 ${data.songs.draft}`;
      $('ov-licenses').textContent = String(data.licenses.inEffect);
      $('ov-licenses-sub').textContent = `${data.licenses.warningDays} 天内到期 ${data.licenses.expiring} · 已过期 ${data.licenses.expired}`;
      $('ov-charts').textContent = String(data.charts.total);
      $('ov-charts-sub').textContent = `当前版本 ${data.charts.published}`;
      $('expiring-title').textContent = `${data.licenses.warningDays} 天内到期的授权`;
      // Published songs whose license has lapsed: the one list that needs someone to act today.
      const uncovered = $('ov-uncovered');
      uncovered.hidden = !data.uncovered.length;
      uncovered.textContent = data.uncovered.length
        ? `有 ${data.uncovered.length} 首已上架的歌没有生效中的授权：${data.uncovered.map(item => `《${item.title}》`).join('、')}。请补授权或下架。`
        : '';
      const rows = data.expiring.map(item => {
        const row = document.createElement('tr');
        cell(row, String(item.songId)); cell(row, item.title, 'name'); cell(row, SONG_STATUS[item.songStatus] || item.songStatus);
        cell(row, item.provider); cell(row, day(item.expiresAt));
        return row;
      });
      if (rows.length) $('expiring-body').replaceChildren(...rows);
      else emptyRow($('expiring-body'), 5, `${data.licenses.warningDays} 天内没有到期的授权`);
    } catch (error) { toast(error.message); }
  }

  // ---- songs ----------------------------------------------------------------------------------------------------
  function songRow(song) {
    const row = document.createElement('tr');
    row.dataset.songId = String(song.id);
    cell(row, String(song.id));
    cell(row, song.title, 'name');
    cell(row, song.artist || '—');
    cell(row, song.bpm == null ? '—' : String(song.bpm));
    cell(row, DIFFICULTY[song.difficulty] || song.difficulty);
    // "published" alone is not enough: without a license in effect the song is on the shelf in name only.
    cell(row, song.status === 'published' && !song.live ? tag('已上架 · 授权失效', 'off')
      : tag(SONG_STATUS[song.status] || song.status, song.status === 'published' ? '' : 'none'));
    const license = cell(row, licenseTag(song.licenseState));
    if (song.license) license.title = `${song.license.provider} · ${period(song.license)}`;
    cell(row, `${song.publishedCharts}/${song.charts}`);
    cell(row, time(song.updatedAt));
    const actions = document.createElement('div');
    actions.className = 'row-actions';
    actions.append(
      button('编辑', 'secondary', 'edit', () => openSong(song)),
      button('授权', 'secondary', 'licenses', () => openLicenses(song)),
      button('谱面', 'secondary', 'charts', () => openCharts(song)),
      song.status === 'published' ? button('下架', 'secondary', 'unpublish', () => togglePublish(song))
        : button('上架', '', 'publish', () => togglePublish(song))
    );
    // A song on the shelf is taken down first; the service refuses to delete it otherwise.
    if (song.status !== 'published') actions.appendChild(button('删除', 'danger', 'delete', () => removeSong(song)));
    cell(row, actions);
    return row;
  }
  async function loadSongs(page) {
    state.songsPage = page;
    const params = new URLSearchParams({ page: String(page), pageSize: '20' });
    if ($('song-query').value.trim()) params.set('query', $('song-query').value.trim());
    if ($('song-status').value) params.set('status', $('song-status').value);
    try {
      const data = await api('GET', '/api/admin/songs?' + params);
      if (!data.items.length && page > 1) { loadSongs(page - 1); return; }
      if (data.items.length) $('songs-body').replaceChildren(...data.items.map(songRow));
      else emptyRow($('songs-body'), 10, '曲库还是空的，先新增一首歌');
      $('songs-count').textContent = `共 ${data.total} 首`;
      pager($('songs-pager'), data, loadSongs);
    } catch (error) { if (state.token) emptyRow($('songs-body'), 10, error.message); }
  }
  function openSong(song) {
    state.song = song;
    $('song-dialog-title').textContent = song ? '编辑歌曲' : '新增歌曲';
    $('song-title').value = song ? song.title : '';
    $('song-artist').value = song ? song.artist : '';
    $('song-bpm').value = song && song.bpm != null ? String(song.bpm) : '';
    $('song-difficulty').value = song ? song.difficulty : 'normal';
    $('song-audio').value = song ? song.audioUrl : '';
    $('song-cover').value = song ? song.coverUrl : '';
    $('song-tags').value = song ? song.tags.join(', ') : '';
    $('song-error').hidden = true;
    if (!$('song-dialog').open) $('song-dialog').showModal();
    $('song-title').focus();
  }
  async function saveSong(event) {
    event.preventDefault();
    const payload = {
      title: $('song-title').value.trim(), artist: $('song-artist').value.trim(),
      difficulty: $('song-difficulty').value, audioUrl: $('song-audio').value.trim(),
      coverUrl: $('song-cover').value.trim(),
      tags: $('song-tags').value.split(/[,，]/).map(item => item.trim()).filter(Boolean)
    };
    const bpm = $('song-bpm').value.trim();
    payload.bpm = bpm ? Number(bpm) : null;
    $('song-error').hidden = true;
    $('song-save').disabled = true;
    try {
      if (state.song) await api('PATCH', `/api/admin/songs/${state.song.id}`, payload);
      else await api('POST', '/api/admin/songs', payload);
      $('song-dialog').close();
      toast(state.song ? '歌曲已更新' : '歌曲已创建');
      loadSongs(state.songsPage);
    } catch (error) { const el = $('song-error'); el.textContent = error.message; el.hidden = false; }
    $('song-save').disabled = false;
  }
  async function togglePublish(song) {
    const publish = song.status !== 'published';
    if (!(await confirmAction(publish ? '上架这首歌？' : '下架这首歌？',
      publish ? '上架要求这首歌有生效中的授权，否则会被拒绝。' : '下架后状态回到草稿，授权记录和谱面版本都保留。',
      publish ? '上架' : '下架', !publish))) return;
    try {
      await api('PATCH', `/api/admin/songs/${song.id}`, { status: publish ? 'published' : 'draft' });
      toast(publish ? '已上架' : '已下架');
    } catch (error) { toast(error.message); }
    loadSongs(state.songsPage);
  }
  async function removeSong(song) {
    if (!(await confirmAction('永久删除这首歌？',
      `《${song.title}》的歌曲信息、授权记录和全部谱面版本会一起删除，无法恢复。`, '永久删除', true))) return;
    try { await api('DELETE', `/api/admin/songs/${song.id}`); toast('已删除'); }
    catch (error) { toast(error.message); }
    loadSongs(state.songsPage);
  }

  // ---- licenses -------------------------------------------------------------------------------------------------
  async function openLicenses(song) {
    state.licenseSong = song;
    $('license-song').textContent = `《${song.title}》 · ${song.artist || '未知艺人'}`;
    $('license-form').reset();
    $('license-status').value = 'active';
    $('license-error').hidden = true;
    if (!$('license-dialog').open) $('license-dialog').showModal();
    try {
      const detail = (await api('GET', `/api/admin/songs/${song.id}`)).song;
      const rows = detail.licenseList.map(item => {
        const row = document.createElement('tr');
        cell(row, item.provider, 'name');
        cell(row, item.licenseType || '—');
        cell(row, period(item));
        cell(row, licenseTag(item.state));
        const actions = document.createElement('div');
        actions.className = 'row-actions';
        if (item.status === 'active') actions.appendChild(button('作废', 'secondary', 'revoke', () => revokeLicense(item)));
        actions.appendChild(button('删除', 'danger', 'delete', () => removeLicense(item)));
        cell(row, actions);
        return row;
      });
      if (rows.length) $('license-body').replaceChildren(...rows);
      else emptyRow($('license-body'), 5, '还没有授权记录');
    } catch (error) { toast(error.message); }
  }
  async function saveLicense(event) {
    event.preventDefault();
    const payload = {
      provider: $('license-provider').value.trim(), licenseType: $('license-type').value.trim(),
      status: $('license-status').value, note: $('license-note').value.trim(),
      startsAt: $('license-starts').value || null, expiresAt: $('license-expires').value || null
    };
    $('license-error').hidden = true;
    $('license-save').disabled = true;
    try {
      await api('POST', `/api/admin/songs/${state.licenseSong.id}/licenses`, payload);
      toast('授权已保存');
      const song = (await api('GET', `/api/admin/songs/${state.licenseSong.id}`)).song;
      state.licenseSong = song;
      openLicenses(song);
      loadSongs(state.songsPage);
    } catch (error) { const el = $('license-error'); el.textContent = error.message; el.hidden = false; }
    $('license-save').disabled = false;
  }
  async function revokeLicense(license) {
    if (!(await confirmAction('作废这条授权？', '作废后这首歌如果已经上架，并且没有别的有效授权，服务会拒绝这次操作。', '作废', true))) return;
    try { await api('PATCH', `/api/admin/licenses/${license.id}`, { status: 'revoked' }); toast('已作废'); }
    catch (error) { toast(error.message); }
    openLicenses(state.licenseSong);
    loadSongs(state.songsPage);
  }
  async function removeLicense(license) {
    if (!(await confirmAction('删除这条授权？', '授权记录会被永久删除；已经上架时会先要求下架。', '删除', true))) return;
    try { await api('DELETE', `/api/admin/licenses/${license.id}`); toast('已删除'); }
    catch (error) { toast(error.message); }
    openLicenses(state.licenseSong);
    loadSongs(state.songsPage);
  }

  // ---- charts ---------------------------------------------------------------------------------------------------
  async function openCharts(song) {
    state.chartSong = song;
    $('chart-song').textContent = `《${song.title}》 · ${song.artist || '未知艺人'}`;
    $('chart-form').reset();
    $('chart-error').hidden = true;
    if (!$('chart-dialog').open) $('chart-dialog').showModal();
    try {
      const detail = (await api('GET', `/api/admin/songs/${song.id}`)).song;
      const rows = detail.chartList.map(item => {
        const row = document.createElement('tr');
        cell(row, 'v' + item.version);
        cell(row, DIFFICULTY[item.difficulty] || item.difficulty);
        cell(row, String(item.noteCount));
        cell(row, item.hasData ? '已导入' : '—');
        cell(row, tag(CHART_STATUS[item.status] || item.status, item.status === 'published' ? '' : 'none'));
        const actions = document.createElement('div');
        actions.className = 'row-actions';
        // Making an older version current again is the rollback; the version it replaces is archived by the service.
        if (item.status === 'published') actions.appendChild(button('转为草稿', 'secondary', 'unpublish', () => setChart(item, 'draft')));
        else {
          actions.appendChild(button('设为当前', '', 'publish', () => setChart(item, 'published')));
          actions.appendChild(button('删除', 'danger', 'delete', () => removeChart(item)));
        }
        cell(row, actions);
        return row;
      });
      if (rows.length) $('chart-body').replaceChildren(...rows);
      else emptyRow($('chart-body'), 6, '还没有谱面版本');
    } catch (error) { toast(error.message); }
  }
  function chartError(message) { const el = $('chart-error'); el.textContent = message; el.hidden = !message; }
  async function addChart(event) {
    event.preventDefault();
    const payload = { difficulty: $('chart-difficulty').value };
    // Left empty, the note count is taken from the imported file by the service.
    if ($('chart-notes').value.trim()) payload.noteCount = Number($('chart-notes').value);
    if ($('chart-duration').value.trim()) payload.durationMs = Number($('chart-duration').value);
    chartError('');
    const file = $('chart-file').files[0];
    if (file) {
      if (file.size > 256 * 1024) { chartError('谱面文件不能超过 256 KB'); return; }
      try { payload.data = JSON.parse(await file.text()); }
      catch (_) { chartError('这个文件不是有效的 JSON'); return; }
      if (payload.data === null || typeof payload.data !== 'object') { chartError('谱面文件需要是 JSON 对象或数组'); return; }
    }
    try {
      await api('POST', `/api/admin/songs/${state.chartSong.id}/charts`, payload);
      toast('已新增版本');
      openCharts(state.chartSong);
      loadSongs(state.songsPage);
    } catch (error) { chartError(error.message); }
  }
  async function setChart(chart, status) {
    try { await api('PATCH', `/api/admin/charts/${chart.id}`, { status }); toast('已更新'); }
    catch (error) { toast(error.message); }
    openCharts(state.chartSong);
    loadSongs(state.songsPage);
  }
  async function removeChart(chart) {
    if (!(await confirmAction('删除这个谱面版本？', `v${chart.version} 会被永久删除，无法恢复。`, '删除', true))) return;
    try { await api('DELETE', `/api/admin/charts/${chart.id}`); toast('已删除'); }
    catch (error) { toast(error.message); }
    openCharts(state.chartSong);
    loadSongs(state.songsPage);
  }

  // ---- accounts -------------------------------------------------------------------------------------------------
  const PROMPTS = {
    disable: user => ['停用这个账号？', `${user.nickname}（${user.phone}）会立即在所有设备上退出，并且无法再登录，直到重新启用。数据会保留。`, '停用', true],
    enable: user => ['重新启用这个账号？', `${user.nickname}（${user.phone}）可以再次登录。`, '启用', false],
    logout: user => ['让这个账号在所有设备上退出？', `${user.nickname}（${user.phone}）需要重新登录，数据不受影响。`, '强制下线', false],
    'clear-password': user => ['清除这个账号的密码？', `${user.nickname}（${user.phone}）会在所有设备上退出，之后只能用验证码登录，可以再自行设置新密码。`, '清除密码', true],
    delete: user => ['永久删除这个账号？', `${user.nickname}（${user.phone}）的账号、登录状态和云端练习数据会立即删除，无法恢复。`, '永久删除', true]
  };
  async function act(user, action) {
    if (!(await confirmAction(...PROMPTS[action](user)))) return;
    try {
      if (action === 'delete') await api('DELETE', `/api/admin/users/${user.id}`);
      else await api('POST', `/api/admin/users/${user.id}/${action}`);
      toast('已完成：' + ACTIONS['admin.' + action].replace('管理员', ''));
    } catch (error) { toast(error.message); }
    loadUsers(state.usersPage);
  }
  function userRow(user) {
    const row = document.createElement('tr');
    row.dataset.userId = user.id;
    cell(row, String(user.id));
    const name = cell(row, user.nickname, 'name');
    if (user.role === 'admin') name.appendChild(tag('管理员', 'admin'));
    cell(row, user.phone);
    cell(row, tag(user.status === 'active' ? '正常' : '已停用', user.status === 'active' ? '' : 'off'));
    cell(row, user.hasPassword ? '已设置' : '—');
    cell(row, String(user.sessions));
    cell(row, time(user.createdAt));
    cell(row, time(user.lastLoginAt));
    const actions = document.createElement('div');
    actions.className = 'row-actions';
    if (user.role === 'admin') actions.textContent = '由服务端配置管理';
    else {
      const add = (label, action, danger) => actions.appendChild(button(label, danger ? 'danger' : 'secondary', action,
        () => act(user, action)));
      if (user.status === 'active') add('停用', 'disable'); else add('启用', 'enable');
      if (user.sessions > 0) add('强制下线', 'logout');
      if (user.hasPassword) add('清除密码', 'clear-password');
      add('删除', 'delete', true);
    }
    cell(row, actions);
    return row;
  }
  async function loadUsers(page) {
    state.usersPage = page;
    const params = new URLSearchParams({ page: String(page), pageSize: '20' });
    if ($('query').value.trim()) params.set('query', $('query').value.trim());
    if ($('status').value) params.set('status', $('status').value);
    try {
      const data = await api('GET', '/api/admin/users?' + params);
      if (!data.items.length && page > 1) { loadUsers(page - 1); return; }
      if (data.items.length) $('users-body').replaceChildren(...data.items.map(userRow)); else emptyRow($('users-body'), 9, '没有符合条件的账号');
      $('users-count').textContent = `共 ${data.total} 个账号`;
      pager($('users-pager'), data, loadUsers);
    } catch (error) { if (state.token) emptyRow($('users-body'), 9, error.message); }
  }
  async function loadAudit(page) {
    state.auditPage = page;
    try {
      const data = await api('GET', `/api/admin/audit?page=${page}&pageSize=50`);
      const rows = data.items.map(item => {
        const row = document.createElement('tr');
        cell(row, time(item.createdAt)); cell(row, ACTIONS[item.action] || item.action);
        cell(row, item.actorId == null ? '—' : item.actorId === 0 ? '固定管理员' : String(item.actorId));
        cell(row, item.targetId == null ? '—' : String(item.targetId));
        cell(row, item.detail || '—', 'name');
        return row;
      });
      if (rows.length) $('audit-body').replaceChildren(...rows); else emptyRow($('audit-body'), 5, '还没有记录');
      pager($('audit-pager'), data, loadAudit);
    } catch (error) { if (state.token) emptyRow($('audit-body'), 5, error.message); }
  }

  // ---- tabs -----------------------------------------------------------------------------------------------------
  function setTab(tab) {
    state.tab = tab;
    document.querySelectorAll('[data-tab]').forEach(item => item.setAttribute('aria-pressed', String(item.dataset.tab === tab)));
    ['overview', 'songs', 'users', 'audit'].forEach(name => { $(name).hidden = name !== tab; });
    if (tab === 'overview') loadOverview();
    else if (tab === 'songs') loadSongs(state.songsPage);
    else if (tab === 'users') loadUsers(state.usersPage);
    else loadAudit(1);
  }

  // ---- wiring ---------------------------------------------------------------------------------------------------
  document.querySelectorAll('[data-mode]').forEach(item => item.addEventListener('click', () => setMode(item.dataset.mode)));
  document.querySelectorAll('[data-tab]').forEach(item => item.addEventListener('click', () => setTab(item.dataset.tab)));
  document.querySelectorAll('[data-close]').forEach(item => item.addEventListener('click', () => item.closest('dialog').close()));
  $('send-code').addEventListener('click', sendCode);
  $('sign-in-form').addEventListener('submit', signIn);
  $('fixed-form').addEventListener('submit', fixedSignIn);
  $('search-form').addEventListener('submit', event => { event.preventDefault(); loadUsers(1); });
  $('status').addEventListener('change', () => loadUsers(1));
  $('song-search-form').addEventListener('submit', event => { event.preventDefault(); loadSongs(1); });
  $('song-status').addEventListener('change', () => loadSongs(1));
  $('song-new').addEventListener('click', () => openSong(null));
  $('song-form').addEventListener('submit', saveSong);
  $('license-form').addEventListener('submit', saveLicense);
  $('chart-form').addEventListener('submit', addChart);
  $('sign-out').addEventListener('click', signOut);
  $('denied-out').addEventListener('click', signOut);

  (async () => {
    try {
      const config = await api('GET', '/api/config');
      state.adminLogin = Boolean(config.adminLogin);
    } catch (_) { state.adminLogin = false; }
    restore();
  })();
})();

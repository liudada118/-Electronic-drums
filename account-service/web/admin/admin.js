// Admin console for the BEATLAB account service. Same origin as the API; the token lives in sessionStorage,
// so closing the tab signs out. Everything from the service is written with textContent, never as markup.
(() => {
  'use strict';
  const TOKEN_KEY = 'beatlab-admin-token';
  const $ = id => document.getElementById(id);
  const PHONE = /^1[3-9]\d{9}$/, CODE = /^\d{6}$/;
  const ACTIONS = {
    'account.create': '注册', 'account.delete': '用户自行注销', 'password.set': '设置密码', 'password.change': '修改密码',
    'admin.disable': '管理员停用账号', 'admin.enable': '管理员启用账号', 'admin.logout': '管理员强制下线',
    'admin.clear-password': '管理员清除密码', 'admin.delete': '管理员删除账号'
  };
  const state = { token: null, user: null, mode: 'code', usersPage: 1, auditPage: 1, cooldownUntil: 0 };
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
    if (response.status === 401 && state.token) { setToken(null); state.user = null; route(); }
    throw error;
  }
  const time = iso => (iso ? new Date(iso).toLocaleString('zh-CN', { hour12: false }) : '—');
  function cell(row, text, className) {
    const td = document.createElement('td');
    if (className) td.className = className;
    if (text instanceof Node) td.appendChild(text); else td.textContent = text;
    row.appendChild(td);
    return td;
  }
  function tag(text, className) { const el = document.createElement('span'); el.className = 'tag' + (className ? ' ' + className : ''); el.textContent = text; return el; }
  function emptyRow(body, columns, text) {
    const row = document.createElement('tr');
    const td = cell(row, text, 'empty');
    td.colSpan = columns;
    body.replaceChildren(row);
  }

  // ---- which screen ---------------------------------------------------------------------------------------------
  function route() {
    const signedIn = Boolean(state.token && state.user);
    const admin = signedIn && state.user.role === 'admin';
    $('sign-in').hidden = signedIn;
    $('denied').hidden = !signedIn || admin;
    $('console').hidden = !admin;
    $('who').hidden = !signedIn;
    $('who-name').textContent = signedIn ? `${state.user.nickname} · ${state.user.phone}` : '';
    if (!signedIn) { $('phone').focus(); return; }
    if (admin) loadUsers(1);
  }
  async function restore() {
    if (state.token) {
      try { state.user = (await api('GET', '/api/account')).user; } catch (_) { setToken(null); state.user = null; }
    }
    route();
  }
  async function signOut() {
    try { await api('POST', '/api/auth/logout'); } catch (_) { /* the token is dropped here either way */ }
    setToken(null); state.user = null;
    $('users-body').replaceChildren(); $('audit-body').replaceChildren();
    route();
  }

  // ---- sign-in --------------------------------------------------------------------------------------------------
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

  // ---- accounts -------------------------------------------------------------------------------------------------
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
      const button = (label, action, danger) => {
        const el = document.createElement('button');
        el.type = 'button'; el.className = 'btn small ' + (danger ? 'danger' : 'secondary'); el.textContent = label; el.dataset.action = action;
        el.addEventListener('click', () => act(user, action));
        actions.appendChild(el);
      };
      if (user.status === 'active') button('停用', 'disable'); else button('启用', 'enable');
      if (user.sessions > 0) button('强制下线', 'logout');
      if (user.hasPassword) button('清除密码', 'clear-password');
      button('删除', 'delete', true);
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
        cell(row, item.actorId == null ? '—' : String(item.actorId)); cell(row, item.targetId == null ? '—' : String(item.targetId));
        return row;
      });
      if (rows.length) $('audit-body').replaceChildren(...rows); else emptyRow($('audit-body'), 4, '还没有记录');
      pager($('audit-pager'), data, loadAudit);
    } catch (error) { if (state.token) emptyRow($('audit-body'), 4, error.message); }
  }
  function setTab(tab) {
    document.querySelectorAll('[data-tab]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.tab === tab)));
    $('users').hidden = tab !== 'users';
    $('audit').hidden = tab !== 'audit';
    if (tab === 'audit') loadAudit(1); else loadUsers(state.usersPage);
  }

  document.querySelectorAll('[data-mode]').forEach(button => button.addEventListener('click', () => setMode(button.dataset.mode)));
  document.querySelectorAll('[data-tab]').forEach(button => button.addEventListener('click', () => setTab(button.dataset.tab)));
  $('send-code').addEventListener('click', sendCode);
  $('sign-in-form').addEventListener('submit', signIn);
  $('search-form').addEventListener('submit', event => { event.preventDefault(); loadUsers(1); });
  $('status').addEventListener('change', () => loadUsers(1));
  $('sign-out').addEventListener('click', signOut);
  $('denied-out').addEventListener('click', signOut);
  restore();
})();

/* BeatLocalSerial: a serial-shaped adapter for the same-origin local service.
   It never touches navigator.serial or opens a COM device in the browser. */
(function () {
  'use strict';

  const STORE = 'beatlab-local-port';
  const portsByPath = new Map();
  const location = window.location || {};
  const supported = !window.ReactNativeWebView && location.protocol === 'http:' &&
    (location.hostname === '127.0.0.1' || location.hostname === 'localhost');

  function failure(message, name = 'Error', status, code) {
    const error = new Error(message);
    error.name = name;
    if (status !== undefined) error.status = status;
    if (code) error.code = code;
    return error;
  }

  function checkSupported() {
    if (!supported) throw failure('本机串口模式需要通过本机 HTTP 页面打开。', 'NotSupportedError');
  }

  function errorMessage(data, fallback) {
    if (data && typeof data.message === 'string' && data.message) return data.message;
    if (data && typeof data.error === 'string' && data.error) return data.error;
    if (data && data.error && typeof data.error.message === 'string') return data.error.message;
    return fallback;
  }

  async function responseError(response) {
    let data = null;
    try { data = await response.json(); } catch (_) { /* a proxy may return a non-JSON failure */ }
    const code = data && (data.code || (data.error && data.error.code));
    return failure(errorMessage(data, `本机串口服务请求失败（${response.status}）。`), 'Error', response.status, code);
  }

  function request(url, options = {}) {
    checkSupported();
    return window.fetch(url, Object.assign({
      mode: 'same-origin', credentials: 'same-origin', cache: 'no-store',
    }, options));
  }

  async function jsonRequest(url, body) {
    const options = body === undefined ? {} : {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    };
    const response = await request(url, options);
    if (!response.ok) throw await responseError(response);
    try { return await response.json(); } catch (_) {
      throw failure('本机串口服务返回了无效数据。');
    }
  }

  function usbId(value) {
    return Number.isInteger(value) && value >= 0 && value <= 65535 ? value : null;
  }

  function metadata(value) {
    if (!value || typeof value.path !== 'string' || !value.path.trim()) return null;
    return {
      path: value.path,
      label: typeof value.label === 'string' && value.label ? value.label : value.path,
      usbVendorId: usbId(value.usbVendorId),
      usbProductId: usbId(value.usbProductId),
    };
  }

  async function listPorts() {
    const data = await jsonRequest('/api/drum/ports');
    if (!data || data.available !== true) {
      throw failure(errorMessage(data, '本机串口服务暂不可用。'), 'NotSupportedError');
    }
    if (!Array.isArray(data.ports)) throw failure('本机串口服务返回了无效的端口列表。');
    const seen = new Set();
    return data.ports.map(metadata).filter((item) => {
      if (!item || seen.has(item.path)) return false;
      seen.add(item.path);
      const existing = portsByPath.get(item.path);
      if (existing) existing.update(item);
      return true;
    });
  }

  function rememberedPath() {
    try { return window.localStorage.getItem(STORE); } catch (_) { return null; }
  }

  function remember(path) {
    try { window.localStorage.setItem(STORE, path); } catch (_) { /* storage can be disabled */ }
  }

  function waitForEmptyPoll(signal) {
    return new Promise((resolve) => {
      if (signal.aborted) return resolve();
      const finish = () => {
        clearTimeout(timer);
        signal.removeEventListener('abort', finish);
        resolve();
      };
      const timer = setTimeout(finish, 100);
      signal.addEventListener('abort', finish, { once: true });
    });
  }

  function createPort(initialMetadata) {
    let info = initialMetadata;
    let session = null;
    let opening = false;
    let closing = null;
    let stream = null;
    let readerState = null;

    const port = {
      get path() { return info.path; },
      get label() { return info.label; },
      get isOpen() { return session !== null; },
      readable: null,
      getInfo() {
        const result = {};
        if (info.usbVendorId !== null) result.usbVendorId = info.usbVendorId;
        if (info.usbProductId !== null) result.usbProductId = info.usbProductId;
        return result;
      },
      async open(options = {}) {
        checkSupported();
        if (opening || closing || session) throw failure('这个串口已经打开，或仍在处理上一次连接。', 'InvalidStateError');
        const baudRate = Number(options.baudRate);
        if (!Number.isInteger(baudRate) || baudRate <= 0) throw new TypeError('请选择有效的串口波特率。');
        opening = true;
        try {
          const data = await jsonRequest('/api/drum/open', { port: info.path, baudRate });
          if (!data || typeof data.session !== 'string' || !data.session) throw failure('本机串口服务没有返回连接凭据。');
          session = data.session;
          const state = { token: session, stopped: false, abort: null, inFlight: null, controller: null };
          readerState = state;
          stream = new ReadableStream({
            start(controller) { state.controller = controller; },
            pull(controller) {
              if (state.stopped) return undefined;
              // ReadableStream serializes pull calls; the additional guard also protects
              // against any future caller invoking a read before a previous poll settles.
              if (state.inFlight) return state.inFlight;
              state.abort = new AbortController();
              const signal = state.abort.signal;
              state.inFlight = (async () => {
                try {
                  const response = await request(`/api/drum/read?session=${encodeURIComponent(state.token)}`, { signal });
                  if (!response.ok) throw await responseError(response);
                  const bytes = new Uint8Array(await response.arrayBuffer());
                  if (state.stopped) return;
                  if (bytes.length) controller.enqueue(bytes);
                  else await waitForEmptyPoll(signal);
                } catch (error) {
                  if (!state.stopped) {
                    state.stopped = true;
                    port.readable = null;
                    controller.error(error);
                  }
                } finally {
                  state.abort = null;
                  state.inFlight = null;
                }
              })();
              return state.inFlight;
            },
            cancel() {
              state.stopped = true;
              if (state.abort) state.abort.abort();
              return state.inFlight || undefined;
            },
          }, { highWaterMark: 0 });
          port.readable = stream;
          remember(info.path);
        } finally {
          opening = false;
        }
      },
      close() {
        if (opening) return Promise.reject(failure('串口还在打开，请等待连接操作结束。', 'InvalidStateError'));
        if (closing) return closing;
        if (!session) return Promise.resolve();
        if (stream && stream.locked) return Promise.reject(failure('请先停止读取并释放串口读取锁。', 'InvalidStateError'));
        const token = session;
        closing = (async () => {
          const state = readerState;
          if (state) {
            state.stopped = true;
            if (state.abort) state.abort.abort();
            if (state.inFlight) await state.inFlight;
            try { state.controller.close(); } catch (_) { /* already cancelled or errored */ }
          }
          port.readable = null;
          try {
            await jsonRequest('/api/drum/close', { session: token });
          } catch (error) {
            // A positively identified expired token is already closed. Other failures
            // keep the token so the caller can retry instead of losing its ownership.
            if (!(error.status === 410 && error.code === 'session_invalid')) throw error;
          }
          if (session === token) {
            session = null;
            stream = null;
            readerState = null;
          }
        })().finally(() => { closing = null; });
        return closing;
      },
      addEventListener() {},
      removeEventListener() {},
    };
    const entry = { port, update(value) { info = value; } };
    portsByPath.set(info.path, entry);
    return port;
  }

  function cachedPort(info) {
    const entry = portsByPath.get(info.path);
    if (entry) { entry.update(info); return entry.port; }
    return createPort(info);
  }

  async function getPorts() {
    if (!supported) return [];
    const path = rememberedPath();
    if (!path) return [];
    const present = (await listPorts()).find((item) => item.path === path);
    return present ? [cachedPort(present)] : [];
  }

  async function requestPort(options = {}) {
    const available = await listPorts();
    let chosen;
    if (typeof options.path === 'string' && options.path) chosen = available.find((item) => item.path === options.path);
    else if (available.length === 1) chosen = available[0];
    if (!chosen) throw failure(available.length ? '请先在端口列表中选择要连接的鼓。' : '没有检测到串口，请检查鼓的 USB 连接。', 'NotFoundError');
    return cachedPort(chosen);
  }

  window.BeatLocalSerial = {
    supported, listPorts, getPorts, requestPort,
    addEventListener() {}, removeEventListener() {},
  };
})();

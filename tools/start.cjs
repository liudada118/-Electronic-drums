// `npm start` (or `npm run dev`) in the project root: the prototype page, the account service and the HIFIVE service
// in one window, every line marked with the service it came from. Ctrl+C stops what this script started.
// No dependencies, nothing to install. A service whose port is already taken is left alone (most likely it is already
// running); one that cannot start (no virtual environment, a bad setting) is reported and the others go on.
//
//   BEATLAB_PAGE_PORT           port of the page (default 8765)
//   ACCOUNT_HOST, ACCOUNT_PORT  where the account service listens, read as the service reads them: the environment,
//                               then account-service/.env.local (default 127.0.0.1:8767). Nothing else is read there.
//   BEATLAB_HIFIVE_PORT         port of the HIFIVE service (default 8766)
//   PYTHON                      Python for the page server (default: python, or python3 outside Windows)
//
// The page looks for the account service at 127.0.0.1:8767 and the account service accepts the page only from port
// 8765 (ACCOUNT_ALLOWED_ORIGINS): other ports are for running a second copy next to the first, not for daily use.
'use strict';
const { spawn, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const WINDOWS = process.platform === 'win32';
const COLOR = Boolean(process.stdout.isTTY) && !process.env.NO_COLOR;
const READY_WITHIN = 30000;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

const venvPython = folder => path.join(ROOT, folder, '.venv', WINDOWS ? 'Scripts' : 'bin', WINDOWS ? 'python.exe' : 'python');
function accountSetting(key, fallback) {
  let value = process.env[key];
  if (value === undefined) {
    try {
      const line = fs.readFileSync(path.join(ROOT, 'account-service', '.env.local'), 'utf8').split(/\r?\n/)
        .map(text => text.trim()).find(text => text.startsWith(key + '='));
      if (line) value = line.slice(key.length + 1).trim().replace(/^(["'])(.*)\1$/, '$2');
    } catch (_) { /* no .env.local: the service uses its defaults too */ }
  }
  return String(value || '').trim() || fallback;
}
// An address to reach a server on this computer, and that address in a URL.
const reach = host => (['', '0.0.0.0', '::', '[::]'].includes(host) ? '127.0.0.1' : host.replace(/^\[|\]$/g, ''));
const inUrl = host => (host.includes(':') ? `[${host}]` : host);

const pagePort = Number(process.env.BEATLAB_PAGE_PORT || 8765);
const hifivePort = Number(process.env.BEATLAB_HIFIVE_PORT || 8766);
const accountHost = reach(accountSetting('ACCOUNT_HOST', '127.0.0.1'));
const accountPort = Number(accountSetting('ACCOUNT_PORT', '8767'));
const accountUrl = `http://${inUrl(accountHost)}:${accountPort}`;

const services = [
  { label: '页面', title: '原型页面', folder: 'app-prototype', python: process.env.PYTHON || (WINDOWS ? 'python' : 'python3'),
    args: ['-B', 'serve.py', '--port', String(pagePort)], host: '127.0.0.1', port: pagePort,
    links: [`http://127.0.0.1:${pagePort}`] },
  { label: '账号', title: '账号服务', folder: 'account-service', python: venvPython('account-service'), venv: true,
    args: ['server.py'], host: accountHost, port: accountPort, links: [accountUrl, `管理后台 ${accountUrl}/admin/`] },
  { label: 'HIFIVE', title: 'HIFIVE 曲库服务', folder: 'hifive-integration', python: venvPython('hifive-integration'), venv: true,
    args: ['server.py', '--port', String(hifivePort)], host: '127.0.0.1', port: hifivePort, links: [`http://127.0.0.1:${hifivePort}`] },
];

// ---- output: one line at a time, with the name of the service in front -------------------------------------------
const width = text => [...text].reduce((sum, ch) => sum + (ch.codePointAt(0) > 0x2e7f ? 2 : 1), 0);
const LABEL = Math.max(...['启动', ...services.map(service => service.label)].map(width));
const COLORS = { 启动: 32, 页面: 36, 账号: 35, HIFIVE: 33 };
function say(label, text) {
  const padded = label + ' '.repeat(LABEL - width(label));
  process.stdout.write(`${COLOR ? `\x1b[${COLORS[label] || 37}m${padded}\x1b[0m` : padded} | ${text}\n`);
}
function lines(stream, label) {
  let rest = '';
  stream.setEncoding('utf8');
  stream.on('data', chunk => {
    const parts = (rest + chunk).split(/\r?\n/);
    rest = parts.pop();
    parts.forEach(line => say(label, line));
  });
  stream.on('end', () => { if (rest) say(label, rest); rest = ''; });
}

// ---- ports ---------------------------------------------------------------------------------------------------------
function answers(host, port) {
  return new Promise(resolve => {
    const socket = net.connect({ host, port });
    const finish = ok => { socket.destroy(); resolve(ok); };
    socket.setTimeout(500, () => finish(false));
    socket.once('connect', () => finish(true));
    socket.once('error', () => finish(false));
  });
}
// Something answers there, or the port cannot be taken: either way a second copy would not start.
async function portTaken(host, port) {
  if (await answers(host, port)) return true;
  return new Promise(resolve => {
    const probe = net.createServer();
    probe.once('error', () => resolve(true));
    probe.once('listening', () => probe.close(() => resolve(false)));
    probe.listen(port, host);
  });
}

// ---- the services --------------------------------------------------------------------------------------------------
let stopping = false, forceTimer = null;
const alive = () => services.filter(service => service.child && !service.ended);

function start(service) {
  const child = spawn(service.python, service.args, {
    cwd: path.join(ROOT, service.folder),
    // UTF-8 through the pipe (a Windows console would otherwise turn the Chinese messages into question marks),
    // and every line at once rather than when a buffer is full.
    env: Object.assign({}, process.env, { PYTHONUTF8: '1', PYTHONIOENCODING: 'utf-8', PYTHONUNBUFFERED: '1' }),
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  service.child = child;
  lines(child.stdout, service.label);
  lines(child.stderr, service.label);
  child.once('error', error => {
    if (service.ended) return;
    service.ended = true;
    service.status = 'failed';
    say(service.label, error.code === 'ENOENT'
      ? `没有找到 Python（${service.python}）。装好 Python 3.11 后再试，或用环境变量 PYTHON 指定它。`
      : `没有启动：${error.message}`);
    settle();
  });
  child.once('close', (code, signal) => {
    if (service.ended) return;
    service.ended = true;
    if (stopping) say(service.label, '已停止');
    else { service.status = 'failed'; say(service.label, `已退出（${signal || `代码 ${code}`}）`); }
    settle();
  });
}

async function waitReady(service) {
  const deadline = Date.now() + READY_WITHIN;
  while (!service.ended && !stopping && Date.now() < deadline) {
    if (await answers(service.host, service.port)) { service.status = 'running'; return; }
    await sleep(300);
  }
  if (!service.ended && !stopping) service.status = 'slow';
}

function summary() {
  say('启动', '————————————————');
  for (const service of services) {
    const note = {
      running: service.links.join(' · '),
      existing: `${service.links.join(' · ')}（之前已在运行，这次没有重新启动）`,
      missing: '未启动：没有虚拟环境（见上面的说明）',
      failed: '没有启动成功，原因见上面的输出',
      slow: `${READY_WITHIN / 1000} 秒内没有响应，见上面的输出`,
    }[service.status];
    say('启动', `${service.title}：${note}`);
  }
  if (alive().length) say('启动', '按 Ctrl+C 停止这里启动的服务。');
}

function settle() {
  if (alive().length) return;
  clearTimeout(forceTimer);
  if (stopping) say('启动', '已全部停止。');
  else if (services.some(service => service.status === 'failed')) process.exitCode = 1;
}

function kill(service) {
  // The whole tree: on Windows a virtual environment's python.exe starts the real interpreter as a child.
  if (WINDOWS) spawnSync('taskkill', ['/pid', String(service.child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
  else service.child.kill('SIGKILL');
}
function stop(signal) {
  if (stopping) { alive().forEach(kill); return; }   // a second Ctrl+C: at once
  stopping = true;
  process.exitCode = 0;
  if (!alive().length) return;
  say('启动', '正在停止…');
  // Ctrl+C in the window reaches the services as well, and they stop by themselves. Anything else is passed on;
  // Windows has no gentle way to pass it, so there they are ended right away.
  if (signal !== 'SIGINT') {
    if (WINDOWS) { alive().forEach(kill); return; }
    alive().forEach(service => service.child.kill(signal));
  }
  forceTimer = setTimeout(() => alive().forEach(kill), 3000);
  forceTimer.unref();
}
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK']) {
  if (os.constants.signals[signal] !== undefined) process.on(signal, () => stop(signal));
}
process.on('exit', () => alive().forEach(kill));   // even after an unexpected error, nothing is left running

async function main() {
  for (const service of services) {
    if (stopping) return;
    if (Number.isInteger(service.port) && await portTaken(service.host, service.port)) {
      service.status = 'existing';
      say(service.label, `${service.host}:${service.port} 已被占用，多半是它已经在运行，这次不再启动。要换成新代码，先关掉旧的再运行一次。`);
      continue;
    }
    if (service.venv && !fs.existsSync(service.python)) {
      service.status = 'missing';
      const python = WINDOWS ? '.\\.venv\\Scripts\\python.exe' : '.venv/bin/python';
      say(service.label, `没有找到虚拟环境 ${path.relative(ROOT, service.python)}，这次不启动。先在 ${service.folder} 目录里运行：python -m venv .venv，然后 ${python} -m pip install -r requirements.txt`);
      continue;
    }
    start(service);
  }
  const started = services.filter(service => service.child);
  if (!started.length) { summary(); return; }
  await Promise.all(started.map(waitReady));
  if (!stopping) summary();
}

main().catch(error => { say('启动', `出错了：${error.stack || error}`); process.exitCode = 1; alive().forEach(kill); });

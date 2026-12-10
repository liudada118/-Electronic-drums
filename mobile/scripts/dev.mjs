// Hot start on a phone: starts Metro where the phone can reach it and opens the installed debug app.
//   npm start                 extra arguments go to `expo start`, e.g. `npm start -- --clear`
//   ANDROID_SERIAL            which phone to use when several are attached
//
// Plain `expo start` is not enough for this app:
// - it is not an Expo Go app (it has its own native module), so the "a" key of Expo's menu cannot open it;
// - with `--localhost` Node binds Metro to the IPv6 loopback on this kind of PC, and adb's port
//   forwarding only connects over IPv4, so the phone gets no answer;
// - the app allows clear-text HTTP to loopback only, so Metro has to be reached through that forward.
import { spawn, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 8081;
const INSTALL_HINT = '先装调试版，步骤见 README 的「真机热启动」。';

/** Serials of the attached phones that are ready, from the output of `adb devices`. */
export function parseDevices(text) {
  return String(text).split(/\r?\n/).slice(1)
    .map((line) => line.trim().split(/\s+/))
    .filter((parts) => parts.length >= 2 && parts[1] === 'device')
    .map((parts) => parts[0]);
}

function adb(serial, ...args) {
  const result = spawnSync('adb', serial ? ['-s', serial, ...args] : args, { encoding: 'utf8', timeout: 20000 });
  return { ok: result.status === 0, text: `${result.stdout || ''}${result.stderr || ''}`.trim(), missing: result.error?.code === 'ENOENT' };
}

/** The phone to use, or null with the reason printed. */
function pickPhone() {
  const listed = adb(null, 'devices');
  if (listed.missing) { console.log('[BEATLAB] 找不到 adb，只启动 Metro。'); return null; }
  const serials = parseDevices(listed.text);
  const wanted = process.env.ANDROID_SERIAL;
  if (wanted) {
    if (serials.includes(wanted)) return wanted;
    console.log(`[BEATLAB] ANDROID_SERIAL 指定的手机 ${wanted} 没有连上，只启动 Metro。`);
    return null;
  }
  // Wireless debugging lists one phone twice (the address it was connected by and the one found on the network).
  const phones = new Map();
  for (const serial of serials) {
    const id = adb(serial, 'shell', 'getprop', 'ro.serialno').text || serial;
    if (!phones.has(id)) phones.set(id, serial);
  }
  if (!phones.size) { console.log('[BEATLAB] 没有连上手机（adb devices 为空），只启动 Metro。'); return null; }
  if (phones.size > 1) {
    console.log(`[BEATLAB] 连着 ${phones.size} 台手机，用 ANDROID_SERIAL 指定一台：${[...phones.values()].join('、')}。只启动 Metro。`);
    return null;
  }
  return phones.values().next().value;
}

async function metroRunning() {
  try {
    const response = await fetch(`http://127.0.0.1:${PORT}/status`, { signal: AbortSignal.timeout(1500) });
    return (await response.text()).includes('packager-status:running');
  } catch {
    return false;
  }
}

/** Opens the debug app on the phone so that it loads its script from Metro. Returns false with the reason printed. */
function openApp(serial, appId) {
  if (!adb(serial, 'shell', 'pm', 'path', appId).text.includes('package:')) {
    console.log(`[BEATLAB] 手机上还没有安装应用。${INSTALL_HINT}`);
    return false;
  }
  if (!adb(serial, 'shell', 'dumpsys', 'package', appId).text.includes('DEBUGGABLE')) {
    console.log(`[BEATLAB] 手机上装的是发布版，它的脚本打在包里，不会连 Metro，改代码不会生效。${INSTALL_HINT}`);
    return false;
  }
  const forward = adb(serial, 'reverse', `tcp:${PORT}`, `tcp:${PORT}`);
  if (!forward.ok) {
    console.log(`[BEATLAB] 端口转发没有设置成功：${forward.text}`);
    return false;
  }
  adb(serial, 'shell', 'am', 'force-stop', appId);
  const started = adb(serial, 'shell', 'am', 'start', '-n', `${appId}/.MainActivity`);
  if (!started.ok || /Error/.test(started.text)) {
    console.log(`[BEATLAB] 应用没有打开：${started.text}`);
    return false;
  }
  console.log(`[BEATLAB] 已在手机 ${serial} 上打开应用。改 App.tsx 或 src/ 下的文件，保存后自动刷新。`);
  return true;
}

async function main() {
  const appId = JSON.parse(readFileSync(path.join(root, 'app.json'), 'utf8')).expo.android.package;
  const serial = pickPhone();

  if (await metroRunning()) {
    console.log(`[BEATLAB] Metro 已经在 ${PORT} 端口运行，不再启动第二个。`);
    if (serial) openApp(serial, appId);
    return;
  }

  // ipv4first: `--localhost` then binds 127.0.0.1, the address adb's forward connects to.
  const cli = path.join(root, 'node_modules', 'expo', 'bin', 'cli');
  const metro = spawn(process.execPath, ['--dns-result-order=ipv4first', cli, 'start', '--localhost', '--port', String(PORT), ...process.argv.slice(2)], { cwd: root, stdio: 'inherit' });
  let running = true;
  metro.on('exit', (code) => { running = false; process.exitCode = code ?? 1; });

  if (!serial) return;
  for (let waited = 0; running && waited < 120; waited += 1) {
    if (await metroRunning()) { openApp(serial, appId); return; }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  if (running) console.log(`[BEATLAB] Metro 两分钟内没有就绪，没有打开手机上的应用。`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => { console.error(error.message); process.exit(1); });
}

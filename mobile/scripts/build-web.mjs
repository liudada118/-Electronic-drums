// Copies the BEATLAB pages into the Android module's assets and adds the app's host script.
// The prototype folder stays the single source of the pages; nothing is edited there.
import { cp, mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const defaultSource = path.resolve(root, '..', '电子鼓', 'app-prototype');
export const defaultTarget = path.join(root, 'modules', 'beatlab-drum', 'android', 'src', 'main', 'assets', 'beatlab-web');
/** The iOS module bundles the same pages as a folder resource (see modules/beatlab-drum/ios/BeatlabDrum.podspec). */
export const iosTarget = path.join(root, 'modules', 'beatlab-drum', 'ios', 'Resources', 'beatlab-web');
const hostDir = path.join(root, 'web-host');

const PAGE_FILES = /\.(html|js|css)$/i;
// wav: the drum recordings; txt: the credit that has to travel with them.
const ASSET_FILES = /\.(svg|png|jpg|jpeg|webp|mp3|wav|json|txt|woff2)$/i;
const VIEWPORT = '<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no">';

/** Adds the host stylesheet after the page's own and the host script just before app.js. */
export function injectHost(html) {
  const stylesheets = [...html.matchAll(/<link rel="stylesheet"[^>]*>/g)];
  const appScript = html.match(/[ \t]*<script defer src="app\.js[^"]*"><\/script>/);
  if (!stylesheets.length || !appScript) throw new Error('index.html 的结构变了：找不到样式表或 app.js 的引用');
  if (html.includes('mobile-host.js')) throw new Error('index.html 已经包含 mobile-host.js');
  const lastSheet = stylesheets[stylesheets.length - 1];
  const indent = appScript[0].match(/^[ \t]*/)[0];
  let result = html.slice(0, lastSheet.index + lastSheet[0].length)
    + `\n${indent}<link rel="stylesheet" href="mobile-host.css">`
    + html.slice(lastSheet.index + lastSheet[0].length);
  result = result.replace(appScript[0], `${indent}<script defer src="mobile-host.js"></script>\n${appScript[0]}`);
  // Stop the page from zooming when a pad is tapped twice quickly.
  const viewport = result.match(/<meta name="viewport"[^>]*>/);
  if (!viewport) throw new Error('index.html 缺少 viewport 设置');
  result = result.replace(viewport[0], VIEWPORT);
  // The account service this build signs in to. Empty leaves the account features off, as in the source page.
  const account = (process.env.BEATLAB_ACCOUNT_API || '').trim();
  if (account) {
    const meta = result.match(/<meta name="beatlab-account-api"[^>]*>/);
    if (!meta) throw new Error('index.html 缺少 beatlab-account-api');
    result = result.replace(meta[0], `<meta name="beatlab-account-api" content="${account}">`);
  }
  return result;
}

/** Puts the app's loading screen (web-host/splash.html) right after <body>, so it is there from the first frame. */
export function injectSplash(html) {
  const body = html.match(/<body\b[^>]*>/i);
  if (!body) throw new Error('index.html 的结构变了：找不到 <body> 标签，放不进启动动画');
  if (html.includes('id="beatlab-splash"')) throw new Error('index.html 已经包含启动动画');
  const splash = readFileSync(path.join(hostDir, 'splash.html'), 'utf8').trim();
  const at = body.index + body[0].length;
  return `${html.slice(0, at)}\n${splash}${html.slice(at)}`;
}

async function copyTree(from, to, keep, skip) {
  let count = 0;
  for (const entry of await readdir(from, { withFileTypes: true })) {
    const source = path.join(from, entry.name);
    const target = path.join(to, entry.name);
    if (entry.isDirectory()) {
      if (!skip.includes(entry.name)) count += await copyTree(source, target, keep, skip);
    } else if (keep.test(entry.name)) {
      await mkdir(to, { recursive: true });
      await cp(source, target);
      count += 1;
    }
  }
  return count;
}

export async function buildWeb({ source = process.env.BEATLAB_WEB_DIR || defaultSource, target = defaultTarget } = {}) {
  if (!existsSync(path.join(source, 'index.html'))) {
    throw new Error(`找不到 BEATLAB 页面：${source}\n可用环境变量 BEATLAB_WEB_DIR 指定 app-prototype 的位置。`);
  }
  await rm(target, { recursive: true, force: true });
  await mkdir(target, { recursive: true });
  let files = 0;
  // Pages: only what sits next to index.html (tests, notes and screenshots stay behind).
  for (const entry of await readdir(source, { withFileTypes: true })) {
    if (entry.isFile() && PAGE_FILES.test(entry.name)) {
      await cp(path.join(source, entry.name), path.join(target, entry.name));
      files += 1;
    }
  }
  if (existsSync(path.join(source, 'assets'))) {
    // Licence scans are evidence for the project, not something the app shows.
    files += await copyTree(path.join(source, 'assets'), path.join(target, 'assets'), ASSET_FILES, ['license-evidence']);
  }
  for (const name of ['mobile-host.js', 'mobile-host.css']) {
    if (existsSync(path.join(target, name))) throw new Error(`页面里已经有 ${name}，与宿主脚本重名`);
    await cp(path.join(hostDir, name), path.join(target, name));
    files += 1;
  }
  const index = path.join(target, 'index.html');
  await writeFile(index, injectSplash(injectHost(await readFile(index, 'utf8'))));

  // The page calls these; a build without them would install and then not work.
  const app = await readFile(path.join(target, 'app.js'), 'utf8');
  // MAT_ZONES: the round zones of 鼓面改造 (2026-12-22), which the host's ZONE_PADS and the native zones follow.
  for (const needed of ['receiveHit', 'silent', 'pause:', 'MAT_ZONES', 'tomHi']) {
    if (!app.includes(needed)) throw new Error(`app.js 缺少宿主需要的接口（${needed}），请确认 app-prototype 是 2026-12-22 之后的圆形鼓区版本`);
  }
  // The studio kit is recordings; a build without them would fall back to the synthesized stand-in on every pad.
  const audio = existsSync(path.join(target, 'audio.js')) ? await readFile(path.join(target, 'audio.js'), 'utf8') : '';
  const sampleDir = (audio.match(/SAMPLE_DIR = '([^']+)'/) || [])[1];
  if (sampleDir) {
    const wanted = [...audio.matchAll(/file: '([^']+\.wav)'/g)].map((match) => match[1]);
    const missing = wanted.filter((name) => !existsSync(path.join(target, sampleDir, name)));
    if (!wanted.length || missing.length) throw new Error(`鼓采样没有打包完整：${missing.join('、') || '找不到采样列表'}（应在 ${sampleDir}）`);
    if (!existsSync(path.join(target, sampleDir, 'ATTRIBUTION.txt'))) throw new Error(`鼓采样缺少署名文件 ${sampleDir}ATTRIBUTION.txt`);
  }
  let bytes = 0;
  const measure = async (directory) => {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const full = path.join(directory, entry.name);
      if (entry.isDirectory()) await measure(full);
      else bytes += (await stat(full)).size;
    }
  };
  await measure(target);
  return { source, target, files, bytes };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const result = await buildWeb();
    // The same pages for the iOS build: one build, two copies, so the platforms never drift apart.
    await rm(iosTarget, { recursive: true, force: true });
    await mkdir(path.dirname(iosTarget), { recursive: true });
    await cp(result.target, iosTarget, { recursive: true });
    console.log(`BEATLAB 页面已打包：${result.files} 个文件，${(result.bytes / 1024 / 1024).toFixed(1)} MB\n  来自 ${result.source}\n  写入 ${result.target}\n  以及 ${iosTarget}`);
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}

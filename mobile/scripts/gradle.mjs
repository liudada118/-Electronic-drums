// Runs the generated Android project's Gradle wrapper: `node scripts/gradle.mjs assembleRelease`.
//   BEATLAB_GRADLE_HOME      puts Gradle's download cache on another drive, for this command only
//   BEATLAB_CENTRAL_MIRROR   reads Maven Central from this mirror URL, for this command only
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const android = path.join(root, 'android');
const wrapper = path.join(android, process.platform === 'win32' ? 'gradlew.bat' : 'gradlew');

if (!existsSync(wrapper)) {
  console.error('还没有生成安卓工程。先运行：npm run prebuild:android');
  process.exit(1);
}
const tasks = process.argv.slice(2);
if (!tasks.length) {
  console.error('用法：node scripts/gradle.mjs <Gradle 任务>，例如 assembleRelease');
  process.exit(1);
}
const env = { ...process.env };
if (env.BEATLAB_GRADLE_HOME) env.GRADLE_USER_HOME = env.BEATLAB_GRADLE_HOME;
// Large archives need longer than Gradle's default 30 s without data before it gives up.
const args = ['-Dorg.gradle.internal.http.socketTimeout=180000', '-Dorg.gradle.internal.http.connectionTimeout=60000'];
if (env.BEATLAB_CENTRAL_MIRROR) args.push('--init-script', path.join(root, 'scripts', 'central-mirror.init.gradle'));
const result = spawnSync(wrapper, [...args, ...tasks], { cwd: android, env, stdio: 'inherit', shell: process.platform === 'win32' });
process.exit(result.status ?? 1);

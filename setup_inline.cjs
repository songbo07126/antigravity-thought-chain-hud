'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execSync, spawn } = require('node:child_process');
const { patchAsar, stripBlock, buildInjectedBlock, buildInlineBlock } = require('./asar_patcher.cjs');

const homeDir = process.env.TEST_HOME_OVERRIDE || os.homedir();
const hudInstallDir = path.join(homeDir, '.gemini', 'config', 'plugins', 'thought-chain-inline-hud', 'hud');
const srcHudDir = path.join(__dirname, 'hud');

function sleepMs(ms) {
  try {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
  } catch {
    const end = Date.now() + ms;
    while (Date.now() < end) {}
  }
}

function findAsarPath() {
  const customIdx = process.argv.indexOf('--asar');
  if (customIdx !== -1 && process.argv[customIdx + 1]) {
    return process.argv[customIdx + 1];
  }
  const localApp = process.env.LOCALAPPDATA || path.join(homeDir, 'AppData', 'Local');
  const progFiles = process.env.ProgramFiles || 'C:\\Program Files';
  const candidates = [
    path.join(localApp, 'Programs', 'Antigravity', 'resources', 'app.asar'),
    path.join(localApp, 'Antigravity', 'resources', 'app.asar'),
    path.join(progFiles, 'Antigravity', 'resources', 'app.asar'),
    'D:\\Programs\\Antigravity\\resources\\app.asar',
    'D:\\Antigravity\\resources\\app.asar',
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return null;
}

function isFileUnlocked(filePath) {
  try {
    const fd = fs.openSync(filePath, 'r+');
    fs.closeSync(fd);
    return true;
  } catch {
    return false;
  }
}

function killAndWaitUnlock(asarPath) {
  if (process.platform !== 'win32' || process.env.TEST_HOME_OVERRIDE) return;
  if (isFileUnlocked(asarPath)) return;
  try {
    execSync('taskkill /F /T /IM Antigravity.exe >nul 2>nul', { stdio: 'ignore' });
  } catch {
    // not running
  }
  for (let i = 0; i < 20; i++) {
    if (isFileUnlocked(asarPath)) return;
    sleepMs(300);
  }
}

function relaunchAntigravity(asarPath) {
  if (process.platform !== 'win32' || process.env.TEST_HOME_OVERRIDE) return;
  const exePath = path.resolve(path.dirname(asarPath), '..', 'Antigravity.exe');
  if (fs.existsSync(exePath)) {
    try {
      const child = spawn(exePath, [], { detached: true, stdio: 'ignore' });
      child.unref();
      console.log('[完成] 已自动重新启动 Antigravity。');
    } catch {
      console.log('[提示] 请手动重新打开 Antigravity App。');
    }
  }
}

function run() {
  const isUninstall = process.argv.includes('--uninstall');
  const noRelaunch = process.argv.includes('--no-relaunch');

  console.log('========================================================');
  if (isUninstall) {
    console.log('  正在卸载「左侧聊天流思考链 HUD」补丁...');
  } else if (noRelaunch) {
    console.log('  正在覆盖更新「左侧聊天流思考链 HUD」(不自动重启)');
  } else {
    console.log('  正在安装「左侧聊天流思考链 HUD」补丁 (适配 Electron 沙箱)');
  }
  console.log('========================================================\n');

  const asarPath = findAsarPath();
  if (!asarPath || !fs.existsSync(asarPath)) {
    console.error('[错误] 未自动找到 Antigravity 的 resources\\app.asar！');
    console.error('请用命令行指定路径运行：');
    console.error('  node setup_inline.cjs --asar "你的安装目录\\resources\\app.asar"');
    process.exit(1);
  }
  console.log('[1/3] 已定位 app.asar:', asarPath);

  killAndWaitUnlock(asarPath);

  if (isUninstall) {
    try {
      const res = patchAsar(asarPath, {
        'dist/main.js': (txt) => stripBlock(txt),
        'dist/preload.js': (txt) => stripBlock(txt),
      });
      if (fs.existsSync(hudInstallDir)) {
        fs.rmSync(path.dirname(hudInstallDir), { recursive: true, force: true });
      }
      console.log('[2/3] 已无损清除注入块 (猫猫观察窗与汉化补丁保持完好):', Object.keys(res.matched).join(', '));
      console.log('[3/3] 卸载完成！');
      if (!noRelaunch) relaunchAntigravity(asarPath);
    } catch (err) {
      console.error('\n[错误] 写入 app.asar 被系统拦截:', err.message);
      console.error('请先手动彻底退出 Antigravity（包括右下角托盘图标），再重新双击本脚本！');
      process.exit(1);
    }
    return;
  }

  fs.mkdirSync(hudInstallDir, { recursive: true });
  fs.cpSync(srcHudDir, hudInstallDir, { recursive: true, force: true });
  const mainBridgePath = path.join(hudInstallDir, 'main_bridge.cjs');
  const preloadSource = fs.readFileSync(path.join(srcHudDir, 'preload_hud.cjs'), 'utf8');
  console.log('[2/3] 已同步主进程桥接脚本到独立目录:', hudInstallDir);

  const bakPath = `${asarPath}.thought.bak`;
  if (!fs.existsSync(bakPath)) {
    fs.copyFileSync(asarPath, bakPath);
  }

  try {
    const res = patchAsar(asarPath, {
      'dist/main.js': (txt) => stripBlock(txt) + buildInjectedBlock(mainBridgePath),
      'dist/preload.js': (txt) => stripBlock(txt) + buildInlineBlock(preloadSource),
    });

    if (!res.matched['dist/main.js'] || !res.matched['dist/preload.js']) {
      console.error('[错误] 未在 app.asar 内找到 dist/main.js 或 dist/preload.js，未作破坏性修改。');
      process.exit(1);
    }
  } catch (err) {
    console.error('\n[错误] 写入 app.asar 被占用或权限拦截:', err.message);
    console.error('请先手动彻底退出 Antigravity（包括右下角系统托盘图标），然后再双击一次本脚本即可！');
    process.exit(1);
  }

  console.log('[3/3] 已无损注入 dist/main.js (require) 与 dist/preload.js (沙箱内联)！\n');
  console.log('========================================================');
  if (noRelaunch) {
    console.log('  覆盖更新完成（未自动重启 Antigravity）！');
    console.log('  下次手动打开 Antigravity 时新版本即自动生效。');
  } else {
    console.log('  安装成功 (v2.7.1)！');
    console.log('  打开 Antigravity 进入对话并发送请求即可实时查看思考链，');
    console.log('  输出完毕后自动收起隐藏。');
  }
  console.log('========================================================');
  if (!noRelaunch) {
    relaunchAntigravity(asarPath);
  }
}

run();

'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execSync, spawn } = require('node:child_process');
const { patchAsar, stripBlock, buildInjectedBlock } = require('./asar_patcher.cjs');

const homeDir = process.env.TEST_HOME_OVERRIDE || os.homedir();
const hudInstallDir = path.join(homeDir, '.gemini', 'config', 'plugins', 'thought-chain-monitor', 'hud');
const srcHudDir = path.join(__dirname, 'hud');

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

function killAntigravity() {
  if (process.platform !== 'win32' || process.env.TEST_HOME_OVERRIDE) return;
  try {
    execSync('taskkill /F /IM Antigravity.exe >nul 2>nul', { stdio: 'ignore' });
  } catch {
    // not running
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
  console.log('========================================================');
  console.log(isUninstall
    ? '  正在卸载「左侧聊天流思考链 HUD」补丁...'
    : '  正在安装「左侧聊天流思考链 HUD」补丁 (无损共存猫猫/汉化)');
  console.log('========================================================\n');

  const asarPath = findAsarPath();
  if (!asarPath || !fs.existsSync(asarPath)) {
    console.error('[错误] 未自动找到 Antigravity 的 resources\\app.asar！');
    console.error('请用命令行指定路径运行：');
    console.error('  node setup_inline.cjs --asar "你的安装目录\\resources\\app.asar"');
    process.exit(1);
  }
  console.log('[1/3] 已定位 app.asar:', asarPath);

  killAntigravity();

  if (isUninstall) {
    const res = patchAsar(asarPath, {
      'dist/main.js': (txt) => stripBlock(txt),
      'dist/preload.js': (txt) => stripBlock(txt),
    });
    if (fs.existsSync(hudInstallDir)) {
      fs.rmSync(hudInstallDir, { recursive: true, force: true });
    }
    console.log('[2/3] 已无损清除注入块 (猫猫观察窗与汉化补丁保持完好):', Object.keys(res.matched).join(', '));
    console.log('[3/3] 卸载完成！');
    relaunchAntigravity(asarPath);
    return;
  }

  // 复制 hud 脚本到固定插件目录
  fs.mkdirSync(hudInstallDir, { recursive: true });
  fs.cpSync(srcHudDir, hudInstallDir, { recursive: true, force: true });
  const mainBridgePath = path.join(hudInstallDir, 'main_bridge.cjs');
  const preloadHudPath = path.join(hudInstallDir, 'preload_hud.cjs');
  console.log('[2/3] 已同步思考链 HUD 脚本到:', hudInstallDir);

  // 首次备份
  const bakPath = `${asarPath}.thought.bak`;
  if (!fs.existsSync(bakPath)) {
    fs.copyFileSync(asarPath, bakPath);
  }

  const res = patchAsar(asarPath, {
    'dist/main.js': (txt) => stripBlock(txt) + buildInjectedBlock(mainBridgePath),
    'dist/preload.js': (txt) => stripBlock(txt) + buildInjectedBlock(preloadHudPath),
  });

  if (!res.matched['dist/main.js'] || !res.matched['dist/preload.js']) {
    console.error('[错误] 未在 app.asar 内找到 dist/main.js 或 dist/preload.js，未作破坏性修改。');
    process.exit(1);
  }

  console.log('[3/3] 已无损注入 dist/main.js 与 dist/preload.js！(猫猫挂件与汉化不受影响)\n');
  console.log('========================================================');
  console.log('  安装成功！');
  console.log('  打开 Antigravity 进入任意对话，输入框正上方即会显示');
  console.log('  带暖金边框的可折叠思考链时间线，点击任意行可展开全文！');
  console.log('========================================================');
  relaunchAntigravity(asarPath);
}

run();

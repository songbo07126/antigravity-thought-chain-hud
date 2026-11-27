<p align="center">
  <img src="assets/logo.png" width="128" alt="Antigravity 反重力 思考链 HUD 插件">
</p>

<h1 align="center">Antigravity 思考链内嵌 HUD（反重力）</h1>

<p align="center">
  <b>反重力 Antigravity 插件</b> · 把可折叠的「思考链 + 命令时间线」直接嵌进左侧聊天流输入框正上方。
  <br>
  <code>antigravity-thought-chain-hud</code> · Windows · MIT
</p>

> 关键词：Antigravity（反重力）、Gemini、思考链 / Thinking / Chain-of-Thought、工具调用（tool calls）、内嵌 HUD、Electron 沙箱注入、app.asar 补丁。

---

## 这是什么

Antigravity（反重力）客户端**本身没有原生的思考链展示**——模型的思考过程只写在本地日志里，界面上看不到。这个补丁把**当前这一轮**的思考链与工具调用压缩成几行胶囊，贴在输入框上方：不占版面、不打断对话，点一下就地展开全文。

## 特性

- **单行时间线**：暖金边框状态胶囊 + `思考 · …` / `运行命令 · …` 单行条目，红点徽章显示非零退出码。
- **原地展开**：点任意一行就地展开完整思考内容、命令参数与输出，再点收起。
- **自动隐显**：只在当前会话真正运行任务时出现；空闲、欢迎页、空白新建对话时整条隐藏，不挡输入框。
- **精确会话匹配**：渲染层上报当前会话线索（URL 里的 UUID、左侧选中项标题、聊天区文本），主进程只读对应的那一条日志；匹配不到就不显示，不会把别的会话的思考链盖到当前对话上。
- **五模型动态配色**：胶囊内嵌轻量 canvas 粒子引擎，按当前模型切换专属动效——
  Neon 绯红流光 / Argon 紫罗兰彗星 / Hydrogen 深海星尘 / Carbon 暖金星云 / Flash 鎏金流星；空闲时不绘制，零 CPU 占用。
- **重复调用告警**：同一工具 + 同样参数连续出现 ≥3 次时标注 `重复 ×N`。
- **沙箱适配**：Electron 20+ 的渲染进程默认 `sandbox: true`，`preload` 里无法 `require` 外部文件——本补丁把渲染层脚本**内联**注入，绕开这一限制。

## 安装

> 需要 **Node.js 18+**（`node` 在 PATH 中），Antigravity 已安装且至少启动过一次。

1. 下载本仓库（`Code → Download ZIP` 解压，或 `git clone`）。
2. **完全退出 Antigravity**，然后双击 **`双击安装左侧聊天流补丁.bat`**。
   脚本会：结束进程树 → 备份 `app.asar` → 复制 `hud/` 到
   `%USERPROFILE%\.gemini\config\plugins\thought-chain-inline-hud\hud` → 注入脚本并重算完整性 → 自动重启应用。
3. 若装在自定义目录导致没自动找到，可手动指定：

   ```bat
   node setup_inline.cjs --asar "你的安装目录\resources\app.asar"
   ```

### 覆盖更新（不自动重启）

已经装过、只想换到新版本时，用 **`双击覆盖更新左侧聊天流补丁.bat`**：

- 做的是同样的注入，但**不会主动结束进程、也不会自动重启** Antigravity；
- `app.asar` 没被占用时直接静默写入；被占用时先结束进程完成覆盖，然后停住；
- 更新完你方便的时候再手动打开 Antigravity，新版本即生效。

对应命令行参数：`node setup_inline.cjs --no-relaunch`。

### 怎么确认真的生效了

看 `%APPDATA%\Antigravity\logs\main.log`，出现下面这行即代表渲染层已连通主进程：

```
[TCHUD] renderer connected
```

没有这行就说明注入没跑起来（常见原因：客户端被官方更新覆盖、注入写入被占用，重跑一次安装即可）。

## 使用

| 操作 | 效果 |
|---|---|
| 点顶部胶囊 | 收起 / 展开整条时间线 |
| 点任意一行 | 原地展开该行的完整思考或命令输出 |
| 切换会话 | 面板跟着当前会话走，无需手动选 |
| 新建/欢迎页 | 直接不显示，不遮挡首页输入框 |

## 卸载

双击 **`双击卸载左侧聊天流补丁.bat`**：只摘除本补丁的块标记，并删除 `thought-chain-inline-hud` hud 目录，猫猫观察窗与汉化补丁不受影响。

若想彻底还原，也可用安装时留下的备份覆盖回去：

```powershell
$res = "$env:LOCALAPPDATA\Programs\Antigravity\resources"
Copy-Item "$res\app.asar.thought.bak" "$res\app.asar" -Force
```

## 工作原理

```
主进程 dist/main.js   ──require──▶  hud/main_bridge.cjs
        ▲                           读 ~/.gemini/antigravity*/brain/<id>/.system_generated/logs
        │ ipcMain.handle('thought-chain-hud:snapshot')
        │
渲染进程 dist/preload.js ──内联注入──▶ hud/preload_hud.cjs
        └─ 把时间线插到 [data-testid="agent-input-box"] 上方，每 1.2s 拉一次快照
```

几个关键取舍：

- **preload 必须内联**：沙箱化的 preload 只允许 `require('electron')` 与少数内置模块，外部 `.cjs` 会被拒绝且静默失败。
- **main 保持 `require`**：主进程无沙箱；把 bridge 内联进 `dist/main.js` 会覆盖主入口自己的 `module.exports`，所以维持外部 require。
- **注入块可摘除**：所有修改都夹在 `THOUGHT_CHAIN_HUD_BEGIN/END` 之间，卸载时按标记摘掉，并重算 asar 的 offset 与 SHA-256 `integrity`。
- **hud 独立目录**：存在 `.gemini/config/plugins/thought-chain-inline-hud`，不与侧边栏版插件互相覆盖。

## 兼容性与已知限制

- 适配 Antigravity **2.35.2 / Electron 44**；官方更新会覆盖 `app.asar`，**更新后需重新双击安装一次**。
- 依赖 `[data-testid="agent-input-box"]` 等 DOM 选择器，客户端改版后若定位失效会退化为浮动兜底位置（仍能显示，但不在输入框正上方）。
- 单轮步骤只展示尾部约 40 行，单条内容超 3000 字符会折叠。
- 安装过程会强制结束 Antigravity，执行中的任务会被中断。

## 隐私

面板只读本地 `brain` 日志，**没有任何网络请求**，内容不出本机。注意界面会显示会话原文（含工具参数与文件路径），分享屏幕或截图时请留意。

## 目录结构

```
antigravity-thought-chain-hud/
├─ 双击安装左侧聊天流补丁.bat
├─ 双击覆盖更新左侧聊天流补丁.bat   # 同上，但不自动重启（--no-relaunch）
├─ 双击卸载左侧聊天流补丁.bat
├─ setup_inline.cjs        # 定位 asar、备份、拷贝 hud、注入、重启
├─ asar_patcher.cjs        # asar 读写：重排 offset、重算 integrity、内联/摘除块
├─ hud/
│  ├─ main_bridge.cjs      # 主进程：读日志 → 结构化快照 → ipcMain.handle
│  └─ preload_hud.cjs      # 渲染进程：胶囊/时间线 UI 与粒子动效
└─ assets/logo.png
```

## 反馈

我平时不常登 GitHub，Issue 可能没法及时发现和回复，见谅。有问题欢迎先开个 Issue 留档，我看到后会尽量处理。

## License

[MIT](LICENSE)

## 致谢

注入与共存思路参考 [antigravity-observer](https://github.com/yunjuanyunshu114-byte/antigravity-observer)、[antigravity-chinese](https://github.com/yiheng8023/antigravity-chinese)，粒子动效视觉参考 [agy-capsule](https://github.com/Lumidarin/agy-capsule)。

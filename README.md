# Antigravity 左侧聊天流内嵌思考链 HUD (`thought-chain-inline-hud`)

直接将极简可折叠的「思考链与命令时间线」嵌入 Google Antigravity 2.0 左侧聊天流（输入框正上方），复刻暖金边框状态胶囊 + 单行 `思考 · ...` / `运行命令 · ...` / `• 退出码` 样式，支持点击任意行原地展开全文，且与猫猫观察窗（`antigravity-observer`）和汉化补丁无损共存。

## 安装（Windows 一键双击）

1. 在仓库页面点 `Code → Download ZIP` 下载并完整解压到任意文件夹（或直接 `git clone` 本仓库）。
2. 双击运行 **`双击安装左侧聊天流补丁.bat`**（会自动关闭 Antigravity、备份原文件、注入补丁并自动重启）。
3. 如果你的 Antigravity 装在自定义目录导致未自动找到，可在当前文件夹打开终端运行：
   ```bash
   node setup_inline.cjs --asar "你的安装目录\resources\app.asar"
   ```

## 使用说明

- **折叠/展开**：点击顶部带暖金边框的 `⌃ 正在运行命令 · ...` 胶囊即可收起或展开整条思考时间线。
- **查看全文**：点击任意一行 `思考 · ...` 或 `运行命令 · ...` 即可原地展开完整思考内容、命令参数和输出。
- **切换子任务**：点击胶囊右侧的小下拉框，可随时在「自动跟随最新活跃」和后台浏览器子任务之间切换。
- **更新客户端后恢复**：与猫猫观察窗一样，Antigravity 官方更新版本后会覆盖 `app.asar`，重新双击一次 `双击安装左侧聊天流补丁.bat` 即可恢复。

## 卸载

双击运行 **`双击卸载左侧聊天流补丁.bat`**，仅移除本补丁块，不会影响你的猫猫观察窗和汉化补丁。

## 隐私说明

补丁只是把 `hud/` 下的两个脚本复制到 `%USERPROFILE%\.gemini\config\plugins\thought-chain-monitor\hud`，然后在本机 `app.asar` 内追加一个 `require` 块。它读取的仍是本地 `brain` 日志，**没有任何网络请求**，内容不外传。注意面板会把会话原文（含工具参数、文件路径）显示在界面上，分享屏幕时请留意。

## 目录结构

```
thought-chain-inline-hud/
├─ 双击安装左侧聊天流补丁.bat   # 一键安装（自动关应用、备份、注入、重启）
├─ 双击卸载左侧聊天流补丁.bat   # 一键卸载（只摘掉本补丁块）
├─ setup_inline.cjs             # 安装/卸载主逻辑：定位 app.asar、拷贝 hud、注入
├─ asar_patcher.cjs             # asar 读写：重算 offset 与 SHA256 integrity
└─ hud/
   ├─ main_bridge.cjs           # 主进程侧：读 brain 日志，注册 ipcMain handler
   └─ preload_hud.cjs           # 渲染进程侧：把时间线插到输入框上方
```

## License

[MIT](LICENSE)

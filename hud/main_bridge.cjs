'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const BOOKKEEPING_TYPES = new Set(['CONVERSATION_HISTORY', 'CHECKPOINT']);

function getBrainRoots() {
  const roots = [];
  const seen = new Set();
  const home = os.homedir();
  const candidates = [
    ['App', path.join(home, '.gemini', 'antigravity', 'brain')],
    ['IDE', path.join(home, '.gemini', 'antigravity-ide', 'brain')],
    ['CLI', path.join(home, '.gemini', 'antigravity-cli', 'brain')],
  ];
  for (const [label, dir] of candidates) {
    try {
      if (fs.existsSync(dir) && fs.statSync(dir).isDirectory()) {
        const abs = path.resolve(dir);
        if (!seen.has(abs)) {
          seen.add(abs);
          roots.push({ label, dir: abs });
        }
      }
    } catch {
      // ignore
    }
  }
  return roots;
}

function findTranscriptFiles(convDir) {
  const logsDir = path.join(convDir, '.system_generated', 'logs');
  if (!fs.existsSync(logsDir)) return [];
  for (const fname of ['transcript_full.jsonl', 'transcript.jsonl']) {
    const fpath = path.join(logsDir, fname);
    try {
      if (fs.existsSync(fpath) && fs.statSync(fpath).isFile() && fs.statSync(fpath).size > 0) {
        return [fpath];
      }
    } catch {
      // ignore
    }
  }
  for (const sub of ['chunks/transcript_full', 'chunks/transcript']) {
    const cdir = path.join(logsDir, ...sub.split('/'));
    try {
      if (fs.existsSync(cdir) && fs.statSync(cdir).isDirectory()) {
        const files = fs.readdirSync(cdir).filter((f) => f.endsWith('.jsonl')).sort().map((f) => path.join(cdir, f));
        if (files.length > 0) return files;
      }
    } catch {
      // ignore
    }
  }
  return [];
}

function cleanUserPrompt(raw) {
  if (!raw) return '';
  const m = raw.match(/<USER_REQUEST>\s*([\s\S]*?)\s*<\/USER_REQUEST>/i);
  let text = m ? m[1] : raw;
  text = text.replace(/<ADDITIONAL_METADATA>[\s\S]*?<\/ADDITIONAL_METADATA>/gi, '');
  text = text.replace(/<USER_SETTINGS_CHANGE>[\s\S]*?<\/USER_SETTINGS_CHANGE>/gi, '');
  return text.trim();
}

function readJsonlRecords(files, maxLines = 180) {
  const rawLines = [];
  for (const fpath of files) {
    try {
      rawLines.push(...fs.readFileSync(fpath, 'utf8').split(/\r?\n/));
    } catch {
      continue;
    }
  }
  const sliced = maxLines && rawLines.length > maxLines ? rawLines.slice(-maxLines) : rawLines;
  const records = [];
  for (const line of sliced) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      const obj = JSON.parse(trimmed);
      if (obj && typeof obj === 'object') records.push(obj);
    } catch {
      // skip in-flight line
    }
  }
  records.sort((a, b) => (Number(a.step_index) || 0) - (Number(b.step_index) || 0));
  return records;
}

function classifyTool(name) {
  const n = String(name || '').toLowerCase();
  if (n.includes('command') || n.includes('bash') || n.includes('shell')) return { kind: 'cmd', label: '运行命令' };
  if (n.includes('browser')) return { kind: 'browser', label: '浏览器' };
  if (n.includes('subagent') || n.includes('send_message') || n.includes('manage_task')) return { kind: 'subagent', label: '子任务' };
  if (n.includes('view_file') || n.includes('read_file') || n.includes('list_dir') || n.includes('grep') || n.includes('find')) return { kind: 'read', label: '读取查看' };
  if (n.includes('write') || n.includes('replace') || n.includes('edit')) return { kind: 'write', label: '写入修改' };
  if (n.includes('search') || n.includes('url')) return { kind: 'search', label: '搜索浏览' };
  return { kind: 'tool', label: name || '调用工具' };
}

function summarizeToolCall(tc) {
  if (!tc || typeof tc !== 'object') {
    const cls = classifyTool(tc);
    return { name: String(tc || 'tool'), kind: cls.kind, label: cls.label, title: '', raw_args: '' };
  }
  const name = tc.name || tc.tool_name || (tc.function && tc.function.name) || 'unknown_tool';
  const cls = classifyTool(name);
  let args = tc.args ?? tc.arguments ?? (tc.function && tc.function.arguments) ?? {};
  if (typeof args === 'string') {
    try { args = JSON.parse(args); } catch {
      return { name, kind: cls.kind, label: cls.label, title: args.slice(0, 90), raw_args: args.slice(0, 1200) };
    }
  }
  if (!args || typeof args !== 'object') {
    return { name, kind: cls.kind, label: cls.label, title: String(args).slice(0, 90), raw_args: String(args).slice(0, 1200) };
  }

  const titleKeys = [
    'Description', 'description', 'explanation', 'Instruction', 'CommandLine',
    'AbsolutePath', 'TargetFile', 'Url', 'url', 'Query', 'query',
    'Role', 'Action', 'DirectoryPath', 'SearchPath', 'Prompt', 'Message',
  ];
  let title = '';
  for (const k of titleKeys) {
    if (args[k] !== undefined && args[k] !== null && args[k] !== '') {
      let val = String(args[k]).replace(/\s+/g, ' ').trim();
      if (k === 'AbsolutePath' || k === 'TargetFile') {
        const segs = val.split(/[/\\]/);
        val = segs.length > 2 ? segs.slice(-2).join('/') : val;
      }
      if (val.length > 88) val = val.slice(0, 85) + '...';
      title = val;
      break;
    }
  }
  if (!title) {
    const first = Object.entries(args)[0];
    if (first) title = `${first[0]}: ${String(first[1]).replace(/\s+/g, ' ').slice(0, 70)}`;
  }

  let rawStr = '';
  try { rawStr = JSON.stringify(args, null, 2); } catch { rawStr = String(args); }
  if (rawStr.length > 1600) rawStr = rawStr.slice(0, 1600) + '\n... (已截断)';
  return { name, kind: cls.kind, label: cls.label, title, raw_args: rawStr };
}

function extractExitCode(text) {
  if (!text) return null;
  const m = String(text).match(/exit\s*(?:status|code)\s*[:=]?\s*(\d+)/i);
  if (m) {
    const code = Number(m[1]);
    return Number.isFinite(code) && code !== 0 ? code : null;
  }
  return null;
}

function listSessions(limit = 20) {
  const roots = getBrainRoots();
  const sessions = [];
  const now = Date.now();
  for (const { label, dir } of roots) {
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { continue; }
    for (const ent of entries) {
      if (!ent.isDirectory()) continue;
      const convDir = path.join(dir, ent.name);
      const files = findTranscriptFiles(convDir);
      if (files.length === 0) continue;
      let mtimeMs = 0;
      try { mtimeMs = Math.max(...files.map((f) => fs.statSync(f).mtimeMs)); } catch { continue; }

      let title = '';
      let firstUserSnippet = '';
      try {
        const head = fs.readFileSync(files[0], 'utf8').split(/\r?\n/).slice(0, 20);
        for (const ln of head) {
          if (!ln.trim()) continue;
          try {
            const obj = JSON.parse(ln);
            if (obj.type === 'USER_INPUT' || obj.source === 'USER_EXPLICIT') {
              const cleaned = cleanUserPrompt(String(obj.content || ''));
              if (cleaned) {
                title = cleaned.split(/\r?\n/)[0].slice(0, 44);
                firstUserSnippet = cleaned.replace(/\s+/g, ' ').slice(0, 60);
                break;
              }
            }
          } catch { /* ignore */ }
        }
      } catch { /* ignore */ }
      if (!title) title = `会话 ${ent.name.slice(0, 8)}`;

      const updatedAgo = Math.max(0, Math.floor((now - mtimeMs) / 1000));
      sessions.push({
        id: `${label}::${ent.name}`,
        conv_id: ent.name,
        flavor: label,
        title,
        firstUserSnippet,
        mtimeMs,
        updated_ago: updatedAgo,
        is_active: updatedAgo < 15,
      });
    }
  }
  sessions.sort((a, b) => b.mtimeMs - a.mtimeMs);
  return sessions.slice(0, limit);
}

/** 根据渲染层传来的当前会话线索（URL UUID / 活跃标题 / 对话文本片段）精确匹配用户当前所在会话 */
function matchCurrentSession(sessions, viewHint) {
  if (!viewHint || typeof viewHint !== 'object') return null;

  const hintUuid = String(viewHint.uuid || '').toLowerCase();
  if (hintUuid) {
    const byId = sessions.find((s) => s.conv_id.toLowerCase() === hintUuid);
    if (byId) return byId;
  }

  const chatText = String(viewHint.chatText || '').replace(/\s+/g, ' ');
  if (chatText) {
    // 优先匹配最近刚更新且用户提示词出现在当前聊天内容中的会话
    for (const s of sessions) {
      if (s.firstUserSnippet && s.firstUserSnippet.length >= 4 && chatText.includes(s.firstUserSnippet)) {
        return s;
      }
    }
  }

  const activeSidebarTitle = String(viewHint.activeTitle || '').replace(/\s+/g, ' ').trim();
  if (activeSidebarTitle) {
    for (const s of sessions) {
      if (s.title && activeSidebarTitle.includes(s.title.slice(0, 16))) {
        return s;
      }
    }
  }

  return null;
}

function getSnapshot(viewHint) {
  const sessions = listSessions(20);
  if (sessions.length === 0) {
    return { matched: false, activeId: '', model: '', turnKey: '', rows: [], banner: { text: '', active: false } };
  }

  const target = matchCurrentSession(sessions, viewHint);
  if (!target) {
    // 用户不在已知会话内（例如在欢迎页、新建空白对话或未匹配到当前会话）-> 不展示胶囊
    return { matched: false, activeId: '', model: '', turnKey: '', rows: [], banner: { text: '', active: false } };
  }

  const rootObj = getBrainRoots().find((r) => r.label === target.flavor);
  if (!rootObj) {
    return { matched: false, activeId: '', model: '', turnKey: '', rows: [], banner: { text: '', active: false } };
  }
  const files = findTranscriptFiles(path.join(rootObj.dir, target.conv_id));
  const records = readJsonlRecords(files, 160);
  const rows = [];
  let prevFp = null;
  let repeatStreak = 0;
  let detectedModel = '';

  let startIdx = 0;
  let turnKey = `${target.id}:0`;
  for (let i = records.length - 1; i >= 0; i--) {
    const r = records[i];
    if (!detectedModel) {
      const m = r.model || r.model_name || r.modelName || '';
      if (m) detectedModel = String(m);
    }
    if (r.type === 'USER_INPUT' || r.source === 'USER_EXPLICIT') {
      startIdx = i + 1;
      turnKey = `${target.id}:${r.step_index ?? i}`;
      break;
    }
  }
  const recent = records.slice(startIdx);

  let anyRunning = false;
  let lastMeaningful = null;
  for (const r of recent) {
    const rtype = String(r.type || 'UNKNOWN');
    if (BOOKKEEPING_TYPES.has(rtype)) continue;
    lastMeaningful = r;
    const status = String(r.status || 'DONE');
    if (status.toUpperCase() === 'RUNNING') anyRunning = true;
    if (r.model || r.model_name || r.modelName) {
      detectedModel = String(r.model || r.model_name || r.modelName);
    }
    const stepIdx = Number(r.step_index) || 0;
    const thinking = String(r.thinking || '').trim();
    const rawContent =
      typeof r.content === 'string'
        ? r.content
        : r.content !== undefined && r.content !== null
          ? JSON.stringify(r.content, null, 2)
          : '';
    const trimmedContent = rawContent.length > 3000 ? rawContent.slice(0, 3000) + '\n... (已截断)' : rawContent;

    if (thinking) {
      const firstLine = thinking.split(/\r?\n/).find((l) => l.trim()) || thinking;
      rows.push({
        kind: 'thinking',
        label: '思考',
        summary: firstLine.trim().slice(0, 120),
        detail: thinking,
        step_index: stepIdx,
        status,
        exit_code: null,
        repeat_streak: 0,
      });
    }

    const rawTcs = Array.isArray(r.tool_calls) ? r.tool_calls : [];
    for (const tc of rawTcs) {
      const item = summarizeToolCall(tc);
      const fp = `${item.name}:${item.title.slice(0, 40)}`;
      if (fp === prevFp) repeatStreak += 1;
      else { prevFp = fp; repeatStreak = 1; }
      rows.push({
        kind: item.kind,
        label: item.label,
        summary: item.title || item.name,
        detail: item.raw_args,
        step_index: stepIdx,
        status,
        exit_code: null,
        repeat_streak: repeatStreak >= 3 ? repeatStreak : 0,
      });
    }

    const isToolResult = !thinking && rawTcs.length === 0 && rtype !== 'PLANNER_RESPONSE';
    if (isToolResult) {
      const exitCode = extractExitCode(trimmedContent) || (rtype === 'ERROR_MESSAGE' ? 1 : null);
      if (rows.length > 0 && rows[rows.length - 1].kind !== 'thinking') {
        if (exitCode !== null) rows[rows.length - 1].exit_code = exitCode;
        if (trimmedContent.trim()) rows[rows.length - 1].output = trimmedContent.trim();
      }
    }
  }

  const lastIsFinalAnswer = Boolean(
    lastMeaningful &&
    String(lastMeaningful.type || '') === 'PLANNER_RESPONSE' &&
    String(lastMeaningful.status || 'DONE').toUpperCase() !== 'RUNNING' &&
    (!Array.isArray(lastMeaningful.tool_calls) || lastMeaningful.tool_calls.length === 0)
  );

  const tailRows = rows.slice(-40);
  const lastRow = tailRows.length > 0 ? tailRows[tailRows.length - 1] : null;
  const isRunningNow = !lastIsFinalAnswer && (anyRunning || target.is_active);
  let bannerText = '思考链监控就绪';
  if (lastRow) {
    bannerText = isRunningNow
      ? `正在${lastRow.label} · ${lastRow.summary}`
      : `${lastRow.label} · ${lastRow.summary}`;
  }

  return {
    matched: true,
    activeId: target.id,
    model: detectedModel,
    turnKey,
    rows: tailRows,
    banner: { text: bannerText.slice(0, 72), active: isRunningNow, count: tailRows.length },
  };
}

function initMainBridge() {
  if (global.__THOUGHT_CHAIN_HUD_MAIN_INIT__) return;
  global.__THOUGHT_CHAIN_HUD_MAIN_INIT__ = true;
  let loggedConnect = false;
  try {
    const { ipcMain } = require('electron');
    if (ipcMain && typeof ipcMain.handle === 'function') {
      ipcMain.handle('thought-chain-hud:snapshot', (_event, viewHint) => {
        if (!loggedConnect) {
          loggedConnect = true;
          try { console.log('[TCHUD] renderer connected'); } catch { /* ignore */ }
        }
        try {
          return getSnapshot(viewHint);
        } catch (err) {
          return { matched: false, activeId: '', model: '', turnKey: '', rows: [], banner: { text: '', active: false }, error: err.message };
        }
      });
    }
  } catch {
    // non-electron environment
  }
}

initMainBridge();
module.exports = { getSnapshot, initMainBridge };

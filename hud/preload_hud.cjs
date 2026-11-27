if (typeof window === 'undefined' || window.__THOUGHT_CHAIN_HUD_RENDERER_INIT__) return;
window.__THOUGHT_CHAIN_HUD_RENDERER_INIT__ = true;

let ipcRenderer = null;
try {
  ipcRenderer = require('electron').ipcRenderer;
} catch {
  return;
}
if (!ipcRenderer || typeof ipcRenderer.invoke !== 'function') return;

const STYLE_ID = 'thought-chain-inline-hud-style';
const ROOT_ID = 'thought-chain-inline-hud-root';

let collapsed = false;
let selectedId = '';
let autoFollow = true;
let lastHash = '';
const expandedSet = new Set();

function injectStyles() {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
    #${ROOT_ID} {
      width: 100%;
      max-width: 820px;
      margin: 0 auto 8px auto;
      padding: 0 4px;
      box-sizing: border-box;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "Microsoft YaHei", sans-serif;
      z-index: 40;
      pointer-events: none;
    }
    #${ROOT_ID}.is-hidden {
      display: none !important;
    }
    #${ROOT_ID}.floating-fallback {
      position: fixed;
      left: 268px;
      bottom: 148px;
      width: min(640px, calc(100vw - 320px));
      z-index: 50;
    }
    .tc-top-bar {
      display: flex;
      align-items: center;
      gap: 8px;
      margin-bottom: 6px;
      flex-wrap: wrap;
      pointer-events: none;
    }
    .tc-banner-btn {
      pointer-events: auto;
      display: inline-flex;
      align-items: center;
      gap: 8px;
      max-width: 100%;
      padding: 5px 12px;
      background: rgba(15, 21, 35, 0.86);
      backdrop-filter: blur(8px);
      -webkit-backdrop-filter: blur(8px);
      border: 1px solid rgba(214, 173, 102, 0.80);
      box-shadow: 0 0 12px rgba(214, 173, 102, 0.16);
      border-radius: 8px;
      color: #eef3fb;
      font-size: 12.5px;
      font-weight: 500;
      cursor: pointer;
      user-select: none;
      transition: background 0.14s ease;
    }
    .tc-banner-btn:hover { background: rgba(25, 34, 54, 0.95); }
    .tc-chev {
      font-size: 11px;
      color: #9ba9c4;
      transition: transform 0.15s ease;
      flex-shrink: 0;
    }
    .tc-banner-btn.is-collapsed .tc-chev { transform: rotate(180deg); }
    .tc-banner-text {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      max-width: 480px;
    }
    .tc-session-select {
      pointer-events: auto;
      background: rgba(15, 21, 35, 0.76);
      color: #9ba9c4;
      border: 1px solid rgba(139, 158, 194, 0.24);
      border-radius: 6px;
      padding: 3px 6px;
      font-size: 11px;
      max-width: 190px;
      outline: none;
      opacity: 0.78;
      transition: opacity 0.15s;
    }
    .tc-session-select:hover, .tc-session-select:focus { opacity: 1; color: #e6edf7; }
    .tc-list {
      pointer-events: auto;
      display: flex;
      flex-direction: column;
      gap: 5px;
      max-height: 220px;
      overflow-y: auto;
      padding-right: 4px;
    }
    .tc-list.is-collapsed { display: none; }
    .tc-list::-webkit-scrollbar { width: 5px; }
    .tc-list::-webkit-scrollbar-thumb { background: rgba(147, 161, 186, 0.28); border-radius: 99px; }
    .tc-row-wrap {
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      max-width: 100%;
    }
    .tc-pill {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      max-width: 100%;
      padding: 3.5px 10px;
      background: rgba(16, 22, 36, 0.80);
      backdrop-filter: blur(6px);
      -webkit-backdrop-filter: blur(6px);
      border: 1px solid rgba(255, 255, 255, 0.06);
      border-radius: 6px;
      cursor: pointer;
      transition: background 0.12s ease, border-color 0.12s ease;
    }
    .tc-pill:hover {
      background: rgba(28, 37, 58, 0.94);
      border-color: rgba(139, 158, 194, 0.30);
    }
    .tc-ico {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 15px;
      height: 15px;
      color: #93a1ba;
      flex-shrink: 0;
      font-size: 11.5px;
      font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
    }
    .tc-lbl {
      color: #93a1ba;
      font-size: 12px;
      white-space: nowrap;
      flex-shrink: 0;
    }
    .tc-sep { color: #66758f; flex-shrink: 0; }
    .tc-sum {
      color: #e6edf7;
      font-size: 12.5px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .tc-exit {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 1px 8px;
      margin-left: 4px;
      border-radius: 999px;
      background: rgba(54, 42, 68, 0.94);
      color: #d7deee;
      font-size: 11px;
      white-space: nowrap;
      flex-shrink: 0;
    }
    .tc-exit-dot {
      width: 5px;
      height: 5px;
      border-radius: 50%;
      background: #f06a78;
    }
    .tc-warn {
      padding: 1px 7px;
      margin-left: 4px;
      border-radius: 999px;
      background: rgba(210, 153, 34, 0.22);
      color: #e3b341;
      font-size: 10.5px;
      white-space: nowrap;
      flex-shrink: 0;
    }
    .tc-detail {
      display: none;
      width: 100%;
      margin-top: 4px;
      padding: 7px 10px;
      background: rgba(10, 14, 24, 0.94);
      border: 1px solid rgba(139, 158, 194, 0.22);
      border-radius: 6px;
      color: #cdd8eb;
      font-size: 12px;
      line-height: 1.5;
      white-space: pre-wrap;
      word-break: break-word;
      max-height: 220px;
      overflow-y: auto;
    }
    .tc-row-wrap.is-exp .tc-detail { display: block; }
    .tc-out {
      margin-top: 6px;
      padding-top: 6px;
      border-top: 1px dashed rgba(139, 158, 194, 0.24);
      color: #93a1ba;
      font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
      font-size: 11px;
    }
  `;
  (document.head || document.documentElement).appendChild(style);
}

function esc(s) {
  return String(s || '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

function iconFor(kind) {
  switch (kind) {
    case 'thinking':
      return '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="9" cy="9" r="3.5"/><circle cx="15" cy="9" r="3.5"/><circle cx="9" cy="15" r="3.5"/><circle cx="15" cy="15" r="3.5"/></svg>';
    case 'cmd': return '&gt;_';
    case 'browser': return '🌐';
    case 'subagent': return '⚡';
    case 'read': return '📄';
    case 'write': return '✏️';
    default: return '•';
  }
}

/** 判断当前是否在「欢迎页 / 新建空白对话页」，避免把旧对话的思考链盖在首页输入框上 */
function isWelcomeOrEmptyPage() {
  const bodyText = (document.body && document.body.innerText) ? document.body.innerText.slice(0, 600) : '';
  if (/欢迎回来|Welcome back|Where should we start|我们从哪里继续/i.test(bodyText)) {
    // 首页同时没有多条对话消息气泡时，判定为欢迎页
    const msgCount = document.querySelectorAll('[data-testid*="message"], [data-testid*="turn"], article').length;
    if (msgCount < 2) return true;
  }
  return false;
}

/** 多级探测聊天输入框外层容器，确保插在输入框正上方且不遮挡输入区 */
function findComposerAnchor() {
  const selectors = [
    '[data-testid="agent-input-box"]',
    '[data-testid*="composer"]',
    '[data-testid*="chat-input"]',
    '[data-testid*="prompt-input"]',
  ];
  for (const sel of selectors) {
    const el = document.querySelector(sel);
    if (el && el.parentElement) return el;
  }
  const candidates = Array.from(document.querySelectorAll('textarea, [contenteditable="true"]'));
  for (const el of candidates) {
    const rect = el.getBoundingClientRect();
    if (rect.width > 240 && rect.bottom > window.innerHeight * 0.65) {
      let cur = el;
      // 向上找最外层但高度不超过 240px 的输入卡片容器，防止插到输入框内部导致遮挡
      while (cur && cur.parentElement && cur.parentElement !== document.body) {
        const pRect = cur.parentElement.getBoundingClientRect();
        if (pRect.height > 240 || pRect.width > window.innerWidth * 0.92) break;
        cur = cur.parentElement;
      }
      if (cur && cur.parentElement) return cur;
    }
  }
  return null;
}

function ensureMounted() {
  if (!document.body) return null;
  injectStyles();
  let root = document.getElementById(ROOT_ID);

  if (!root) {
    root = document.createElement('div');
    root.id = ROOT_ID;
    root.innerHTML = `
      <div class="tc-top-bar">
        <button type="button" class="tc-banner-btn" id="tc-banner-btn">
          <span class="tc-chev">⌃</span>
          <span class="tc-banner-text" id="tc-banner-text">思考链实时监控已就绪</span>
        </button>
        <select class="tc-session-select" id="tc-session-select" title="切换主任务或后台子任务">
          <option value="">🟢 自动跟随最新活跃</option>
        </select>
      </div>
      <div class="tc-list" id="tc-list"></div>
    `;

    const btn = root.querySelector('#tc-banner-btn');
    btn.addEventListener('click', () => {
      collapsed = !collapsed;
      btn.classList.toggle('is-collapsed', collapsed);
      const listEl = root.querySelector('#tc-list');
      if (listEl) listEl.classList.toggle('is-collapsed', collapsed);
    });

    const sel = root.querySelector('#tc-session-select');
    sel.addEventListener('change', () => {
      if (!sel.value) {
        autoFollow = true;
        selectedId = '';
      } else {
        autoFollow = false;
        selectedId = sel.value;
      }
      expandedSet.clear();
      lastHash = '';
      pollOnce();
    });
  }

  // 在欢迎页/空白新建页自动隐藏，绝不挡首页输入框
  if (isWelcomeOrEmptyPage()) {
    root.classList.add('is-hidden');
    return root;
  }
  root.classList.remove('is-hidden');

  const anchor = findComposerAnchor();
  if (anchor && anchor.parentElement) {
    root.classList.remove('floating-fallback');
    if (root.parentElement !== anchor.parentElement || root.nextSibling !== anchor) {
      anchor.parentElement.insertBefore(root, anchor);
    }
  } else if (!root.parentElement) {
    root.classList.add('floating-fallback');
    document.body.appendChild(root);
  }
  return root;
}

async function pollOnce() {
  const root = ensureMounted();
  if (!root || root.classList.contains('is-hidden')) return;
  try {
    const snap = await ipcRenderer.invoke('thought-chain-hud:snapshot', autoFollow ? '' : selectedId);
    if (!snap) return;

    const sel = root.querySelector('#tc-session-select');
    const sessions = snap.sessions || [];
    if (sel && sessions.length > 0) {
      const curVal = autoFollow ? '' : (selectedId || snap.activeId);
      const opts = ['<option value="">🟢 自动跟随最新活跃</option>'].concat(
        sessions.slice(0, 12).map((s) => {
          const dot = s.is_active ? '🟢 ' : '';
          return `<option value="${esc(s.id)}" ${s.id === curVal ? 'selected' : ''}>${dot}${esc(s.title)}</option>`;
        })
      );
      const nextSelHtml = opts.join('');
      if (sel.dataset.lastHtml !== nextSelHtml) {
        sel.innerHTML = nextSelHtml;
        sel.dataset.lastHtml = nextSelHtml;
        sel.value = curVal;
      }
    }

    const rows = snap.rows || [];
    const banner = snap.banner || { text: '思考链监控就绪' };
    const hash = `${snap.activeId}|${rows.length}|${banner.text}|${rows.length ? JSON.stringify(rows[rows.length - 1]) : ''}`;
    if (hash === lastHash) return;
    lastHash = hash;

    const bannerTextEl = root.querySelector('#tc-banner-text');
    if (bannerTextEl) bannerTextEl.textContent = banner.text;

    const listEl = root.querySelector('#tc-list');
    if (!listEl) return;

    const wasAtBottom = (listEl.scrollHeight - listEl.scrollTop - listEl.clientHeight) < 40;

    if (rows.length === 0) {
      listEl.innerHTML = '';
      return;
    }

    listEl.innerHTML = rows.map((r, idx) => {
      const expCls = expandedSet.has(idx) ? ' is-exp' : '';
      const exitHtml = r.exit_code !== null && r.exit_code !== undefined
        ? `<span class="tc-exit"><span class="tc-exit-dot"></span>退出码 ${esc(r.exit_code)}</span>`
        : '';
      const warnHtml = r.repeat_streak >= 3
        ? `<span class="tc-warn">重复 ×${r.repeat_streak}</span>`
        : '';
      const hasDetail = Boolean((r.detail && r.detail.trim()) || (r.output && r.output.trim()));
      const detailHtml = hasDetail
        ? `<div class="tc-detail">${esc(r.detail || '')}${r.output ? `<div class="tc-out">${esc(r.output)}</div>` : ''}</div>`
        : '';
      return `
        <div class="tc-row-wrap${expCls}" data-idx="${idx}">
          <div class="tc-pill" title="点击展开或收起详情">
            <span class="tc-ico">${iconFor(r.kind)}</span>
            <span class="tc-lbl">${esc(r.label)}</span>
            <span class="tc-sep">·</span>
            <span class="tc-sum">${esc(r.summary)}</span>
            ${exitHtml}${warnHtml}
          </div>
          ${detailHtml}
        </div>
      `;
    }).join('');

    listEl.querySelectorAll('.tc-pill').forEach((pill) => {
      pill.addEventListener('click', () => {
        const wrap = pill.parentElement;
        const idx = Number(wrap.getAttribute('data-idx'));
        if (expandedSet.has(idx)) {
          expandedSet.delete(idx);
          wrap.classList.remove('is-exp');
        } else {
          expandedSet.add(idx);
          wrap.classList.add('is-exp');
        }
      });
    });

    if (wasAtBottom) {
      listEl.scrollTop = listEl.scrollHeight;
    }
  } catch {
    // ignore transient IPC error
  }
}

function start() {
  ensureMounted();
  pollOnce();
  setInterval(pollOnce, 1200);
  if (document.body) {
    const mo = new MutationObserver(() => ensureMounted());
    mo.observe(document.body, { childList: true, subtree: true });
  }
}

if (document.readyState === 'loading') {
  window.addEventListener('DOMContentLoaded', start, { once: true });
} else {
  start();
}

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
let lastHash = '';
let lastTurnKey = '';
let wasActive = false;
let currentTheme = 'flash';
let fxLoopRunning = false;
const expandedSet = new Set();

const MODEL_FX = {
  neon: {
    mode: 'streak',
    count: 9,
    speedMin: 1.4,
    speedMax: 2.6,
    head: 'rgba(255, 224, 232, 0.95)',
    tail: 'rgba(244, 78, 122, 0.0)',
    glow: 'rgba(244, 78, 122, 0.7)',
  },
  argon: {
    mode: 'comet',
    count: 11,
    speedMin: 1.1,
    speedMax: 2.2,
    head: 'rgba(240, 236, 255, 0.96)',
    tail: 'rgba(138, 110, 248, 0.0)',
    glow: 'rgba(148, 122, 255, 0.8)',
  },
  hydrogen: {
    mode: 'stardust',
    count: 16,
    speedMin: 0.2,
    speedMax: 0.55,
    head: 'rgba(220, 248, 255, 0.9)',
    tail: 'rgba(56, 182, 214, 0.25)',
    glow: 'rgba(56, 182, 214, 0.65)',
  },
  carbon: {
    mode: 'nebula',
    count: 12,
    speedMin: 0.15,
    speedMax: 0.45,
    head: 'rgba(245, 220, 188, 0.82)',
    tail: 'rgba(179, 137, 86, 0.2)',
    glow: 'rgba(196, 152, 98, 0.55)',
  },
  flash: {
    mode: 'streak',
    count: 10,
    speedMin: 1.5,
    speedMax: 2.8,
    head: 'rgba(255, 244, 200, 0.95)',
    tail: 'rgba(227, 178, 50, 0.0)',
    glow: 'rgba(227, 178, 50, 0.75)',
  },
};

function injectStyles() {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
    #${ROOT_ID} {
      width: 100%;
      max-width: 820px;
      margin: 0 auto 6px auto;
      padding: 0 4px;
      box-sizing: border-box;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "Microsoft YaHei", sans-serif;
      z-index: 40;
      pointer-events: none;
      --tc-border: rgba(217, 167, 38, 0.80);
      --tc-glow: rgba(217, 167, 38, 0.24);
      --tc-grad: linear-gradient(90deg, rgba(42, 33, 10, 0.92) 0%, rgba(132, 98, 20, 0.85) 68%, rgba(28, 23, 14, 0.92) 100%);
      --tc-dot: #e3b232;
    }
    #${ROOT_ID}.theme-neon {
      --tc-border: rgba(232, 72, 112, 0.84);
      --tc-glow: rgba(232, 72, 112, 0.26);
      --tc-grad: linear-gradient(90deg, rgba(52, 14, 28, 0.94) 0%, rgba(146, 34, 68, 0.86) 70%, rgba(30, 14, 22, 0.94) 100%);
      --tc-dot: #f0527b;
    }
    #${ROOT_ID}.theme-argon {
      --tc-border: rgba(130, 102, 242, 0.86);
      --tc-glow: rgba(130, 102, 242, 0.28);
      --tc-grad: linear-gradient(90deg, rgba(22, 18, 58, 0.94) 0%, rgba(78, 52, 168, 0.88) 70%, rgba(18, 16, 40, 0.94) 100%);
      --tc-dot: #8c70ff;
    }
    #${ROOT_ID}.theme-hydrogen {
      --tc-border: rgba(46, 164, 194, 0.84);
      --tc-glow: rgba(46, 164, 194, 0.26);
      --tc-grad: linear-gradient(90deg, rgba(12, 38, 54, 0.94) 0%, rgba(28, 108, 134, 0.88) 70%, rgba(14, 28, 38, 0.94) 100%);
      --tc-dot: #38b6d6;
    }
    #${ROOT_ID}.theme-carbon {
      --tc-border: rgba(168, 130, 84, 0.78);
      --tc-glow: rgba(168, 130, 84, 0.22);
      --tc-grad: radial-gradient(circle at 46% 50%, rgba(122, 94, 64, 0.58) 0%, rgba(24, 22, 20, 0.94) 55%, rgba(18, 17, 16, 0.96) 100%);
      --tc-dot: #b38956;
    }
    #${ROOT_ID}.theme-flash {
      --tc-border: rgba(217, 167, 38, 0.84);
      --tc-glow: rgba(217, 167, 38, 0.25);
      --tc-grad: linear-gradient(90deg, rgba(44, 34, 10, 0.94) 0%, rgba(138, 102, 20, 0.86) 70%, rgba(26, 22, 12, 0.94) 100%);
      --tc-dot: #e3b232;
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
      margin-bottom: 5px;
      flex-wrap: wrap;
      pointer-events: none;
    }
    .tc-banner-btn {
      pointer-events: auto;
      position: relative;
      overflow: hidden;
      display: inline-flex;
      align-items: center;
      gap: 8px;
      max-width: 100%;
      padding: 5px 13px;
      background: var(--tc-grad);
      border: 1px solid var(--tc-border);
      box-shadow: 0 0 14px var(--tc-glow);
      border-radius: 999px;
      color: #f4f7fc;
      font-size: 12.5px;
      font-weight: 500;
      cursor: pointer;
      user-select: none;
      transition: filter 0.14s ease, border-color 0.25s ease;
    }
    .tc-banner-btn:hover { filter: brightness(1.12); }
    .tc-fx-canvas {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      pointer-events: none;
      z-index: 0;
    }
    .tc-banner-btn > *:not(.tc-fx-canvas) {
      position: relative;
      z-index: 1;
    }
    .tc-model-dot {
      width: 7px;
      height: 7px;
      border-radius: 50%;
      background: var(--tc-dot);
      box-shadow: 0 0 7px var(--tc-dot);
      flex-shrink: 0;
    }
    .tc-chev {
      font-size: 11px;
      color: rgba(240, 244, 252, 0.85);
      transition: transform 0.15s ease;
      flex-shrink: 0;
    }
    .tc-banner-btn.is-collapsed .tc-chev { transform: rotate(180deg); }
    .tc-banner-text {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      max-width: 520px;
      text-shadow: 0 1px 2px rgba(0, 0, 0, 0.45);
    }
    .tc-list {
      pointer-events: auto;
      display: flex;
      flex-direction: column;
      gap: 5px;
      max-height: 210px;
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
      border-color: var(--tc-border);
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

function startParticleEngine(root) {
  if (fxLoopRunning) return;
  fxLoopRunning = true;
  const particles = [];

  function spawn(w, h, cfg, randomX) {
    return {
      x: randomX ? Math.random() * w : -20 - Math.random() * 40,
      y: 3 + Math.random() * Math.max(8, h - 6),
      vx: cfg.speedMin + Math.random() * (cfg.speedMax - cfg.speedMin),
      vy: cfg.mode === 'stardust' || cfg.mode === 'nebula' ? (Math.random() - 0.5) * 0.18 : 0,
      len: cfg.mode === 'comet' ? 14 + Math.random() * 18 : 16 + Math.random() * 24,
      r: cfg.mode === 'stardust' ? 1 + Math.random() * 1.6 : 1.1 + Math.random() * 1.1,
      alpha: 0.35 + Math.random() * 0.55,
    };
  }

  function frame() {
    requestAnimationFrame(frame);
    if (!root || root.classList.contains('is-hidden')) return;
    const canvas = root.querySelector('#tc-fx-canvas');
    const btn = root.querySelector('#tc-banner-btn');
    if (!canvas || !btn) return;
    const rect = btn.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cw = Math.round(rect.width * dpr);
    const ch = Math.round(rect.height * dpr);
    if (canvas.width !== cw || canvas.height !== ch) {
      canvas.width = cw;
      canvas.height = ch;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const w = rect.width;
    const h = rect.height;
    const cfg = MODEL_FX[currentTheme] || MODEL_FX.flash;

    while (particles.length < cfg.count) {
      particles.push(spawn(w, h, cfg, true));
    }
    if (particles.length > cfg.count) {
      particles.length = cfg.count;
    }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    for (let i = 0; i < particles.length; i++) {
      const p = particles[i];
      p.x += p.vx;
      p.y += p.vy;
      if (p.y < 2 || p.y > h - 2) p.vy = -p.vy;
      if (p.x > w + 30) {
        particles[i] = spawn(w, h, cfg, false);
        continue;
      }

      ctx.save();
      ctx.globalAlpha = p.alpha;
      if (cfg.mode === 'streak' || cfg.mode === 'comet') {
        const g = ctx.createLinearGradient(p.x - p.len, p.y, p.x, p.y);
        g.addColorStop(0, cfg.tail);
        g.addColorStop(1, cfg.head);
        ctx.strokeStyle = g;
        ctx.lineWidth = cfg.mode === 'comet' ? 1.5 : 1.2;
        ctx.beginPath();
        ctx.moveTo(p.x - p.len, p.y);
        ctx.lineTo(p.x, p.y);
        ctx.stroke();

        ctx.fillStyle = cfg.head;
        ctx.shadowColor = cfg.glow;
        ctx.shadowBlur = cfg.mode === 'comet' ? 6 : 4;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = cfg.head;
        ctx.shadowColor = cfg.glow;
        ctx.shadowBlur = 5;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }
  requestAnimationFrame(frame);
}

function resolveModelTheme(backendModel) {
  const candidates = [];
  if (backendModel) candidates.push(String(backendModel));
  const btns = document.querySelectorAll('button, [role="button"]');
  for (const b of btns) {
    const rect = b.getBoundingClientRect();
    if (rect.top > window.innerHeight * 0.65 && rect.height > 0 && rect.height < 48) {
      const txt = (b.textContent || '').trim();
      if (/\b(Neon|Argon|Hydrogen|Carbon|Flash)\b/i.test(txt)) {
        candidates.unshift(txt);
        break;
      }
    }
  }
  const combined = candidates.join(' ');
  if (/neon/i.test(combined)) return 'neon';
  if (/argon/i.test(combined)) return 'argon';
  if (/hydrogen/i.test(combined)) return 'hydrogen';
  if (/carbon/i.test(combined)) return 'carbon';
  if (/flash/i.test(combined)) return 'flash';
  return 'flash';
}

function applyTheme(root, theme) {
  if (!root || currentTheme === theme) return;
  root.classList.remove('theme-neon', 'theme-argon', 'theme-hydrogen', 'theme-carbon', 'theme-flash');
  root.classList.add('theme-' + theme);
  currentTheme = theme;
}

function isWelcomeOrEmptyPage() {
  const headings = document.querySelectorAll('h1, h2, h3, [role="heading"]');
  for (const h of headings) {
    const t = (h.textContent || '').trim();
    if (/欢迎回来|我们从哪里继续|Welcome back|Where should we start/i.test(t)) {
      const rect = h.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) return true;
    }
  }
  const btns = document.querySelectorAll('button, [role="button"]');
  let starterHits = 0;
  for (const b of btns) {
    const t = (b.textContent || '').trim();
    if (/Brief me on my meetings|Catch up on my recent meeting notes|Turn a doc into a slide deck/i.test(t)) {
      starterHits += 1;
      if (starterHits >= 2) return true;
    }
  }
  return false;
}

/** 采集当前所在会话的线索（UUID / 聊天区正文 / 左侧选中项标题）发给主进程做精确匹配 */
function collectCurrentViewHint(anchor) {
  let uuid = '';
  const urlMatch = window.location.href.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
  if (urlMatch) uuid = urlMatch[0];

  if (!uuid) {
    const convAttr = document.querySelector('[data-conversation-id], [data-session-id]');
    if (convAttr) {
      const val = convAttr.getAttribute('data-conversation-id') || convAttr.getAttribute('data-session-id') || '';
      const m = val.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
      if (m) uuid = m[0];
    }
  }

  let activeTitle = '';
  const activeNav = document.querySelector('[aria-selected="true"], [aria-current="page"], [aria-current="true"]');
  if (activeNav) {
    const r = activeNav.getBoundingClientRect();
    if (r.left < 320 && r.width > 0) {
      activeTitle = (activeNav.textContent || '').trim().slice(0, 60);
    }
  }

  // 读取主聊天流区域文本（避开左侧边栏和我们自己的 HUD 节点）
  let chatText = '';
  const chatContainer = (anchor && anchor.parentElement) || document.querySelector('main');
  if (chatContainer) {
    const rootEl = document.getElementById(ROOT_ID);
    const pieces = [];
    for (const child of chatContainer.children) {
      if (rootEl && (child === rootEl || child.contains(rootEl))) continue;
      if (anchor && (child === anchor || child.contains(anchor))) continue;
      const t = (child.innerText || '').trim();
      if (t) pieces.push(t);
    }
    chatText = pieces.join(' ').slice(0, 6000);
  }

  return { uuid, activeTitle, chatText };
}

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

function setCollapsedState(root, nextCollapsed) {
  collapsed = nextCollapsed;
  const btn = root.querySelector('#tc-banner-btn');
  const listEl = root.querySelector('#tc-list');
  if (btn) btn.classList.toggle('is-collapsed', collapsed);
  if (listEl) listEl.classList.toggle('is-collapsed', collapsed);
}

function ensureMounted() {
  if (!document.body) return null;
  injectStyles();
  let root = document.getElementById(ROOT_ID);

  if (!root) {
    root = document.createElement('div');
    root.id = ROOT_ID;
    root.className = 'theme-flash is-hidden';
    root.innerHTML = `
      <div class="tc-top-bar">
        <button type="button" class="tc-banner-btn" id="tc-banner-btn">
          <canvas class="tc-fx-canvas" id="tc-fx-canvas"></canvas>
          <span class="tc-chev">⌃</span>
          <span class="tc-model-dot"></span>
          <span class="tc-banner-text" id="tc-banner-text">思考链实时监控</span>
        </button>
      </div>
      <div class="tc-list" id="tc-list"></div>
    `;

    const btn = root.querySelector('#tc-banner-btn');
    btn.addEventListener('click', () => {
      setCollapsedState(root, !collapsed);
    });

    startParticleEngine(root);
  }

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
  return { root, anchor };
}

async function pollOnce() {
  const mounted = ensureMounted();
  if (!mounted || !mounted.root) return;
  const { root, anchor } = mounted;

  if (isWelcomeOrEmptyPage()) {
    root.classList.add('is-hidden');
    wasActive = false;
    return;
  }

  try {
    const viewHint = collectCurrentViewHint(anchor);
    const snap = await ipcRenderer.invoke('thought-chain-hud:snapshot', viewHint);
    if (!snap || !snap.matched) {
      root.classList.add('is-hidden');
      wasActive = false;
      return;
    }

    const rows = snap.rows || [];
    const banner = snap.banner || { text: '', active: false };
    const turnKey = snap.turnKey || '';

    if (turnKey && turnKey !== lastTurnKey) {
      lastTurnKey = turnKey;
      expandedSet.clear();
      if (banner.active) {
        setCollapsedState(root, false);
      }
    }

    if (wasActive && !banner.active) {
      expandedSet.clear();
      setCollapsedState(root, true);
    } else if (!wasActive && banner.active) {
      setCollapsedState(root, false);
    }
    wasActive = Boolean(banner.active);

    // 严格规则：仅在当前会话匹配且该会话 AI 正在操作时展示胶囊，否则彻底隐藏
    const shouldShow = Boolean(snap.matched && banner.active && rows.length > 0);
    if (!shouldShow) {
      root.classList.add('is-hidden');
      return;
    }
    root.classList.remove('is-hidden');

    const theme = resolveModelTheme(snap.model || '');
    applyTheme(root, theme);

    const hash = `${snap.activeId}|${turnKey}|${theme}|${rows.length}|${banner.text}|${rows.length ? JSON.stringify(rows[rows.length - 1]) : ''}`;
    if (hash === lastHash) return;
    lastHash = hash;

    const bannerTextEl = root.querySelector('#tc-banner-text');
    if (bannerTextEl) bannerTextEl.textContent = banner.text;

    const listEl = root.querySelector('#tc-list');
    if (!listEl) return;

    const wasAtBottom = (listEl.scrollHeight - listEl.scrollTop - listEl.clientHeight) < 40;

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

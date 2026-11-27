'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');

const BLOCK_BEGIN = '// ===== THOUGHT_CHAIN_HUD_BEGIN =====';
const BLOCK_END = '// ===== THOUGHT_CHAIN_HUD_END =====';

function sha256Hex(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function computeIntegrity(buf, blockSize = 4 * 1024 * 1024) {
  const blocks = [];
  for (let off = 0; off < buf.length; off += blockSize) {
    blocks.push(sha256Hex(buf.subarray(off, Math.min(buf.length, off + blockSize))));
  }
  if (blocks.length === 0) blocks.push(sha256Hex(Buffer.alloc(0)));
  return {
    algorithm: 'SHA256',
    hash: sha256Hex(buf),
    blockSize,
    blocks,
  };
}

function readAsar(asarPath) {
  const raw = fs.readFileSync(asarPath);
  const headerSize = raw.readUInt32LE(4);
  const jsonLen = raw.readUInt32LE(12);
  const headerJson = raw.subarray(16, 16 + jsonLen).toString('utf8');
  const header = JSON.parse(headerJson);
  const dataOffset = 8 + headerSize;
  return { raw, header, dataOffset };
}

function walkFiles(node, prefix, out) {
  if (!node || !node.files) return;
  for (const [name, entry] of Object.entries(node.files)) {
    const rel = prefix ? `${prefix}/${name}` : name;
    if (entry.files) {
      walkFiles(entry, rel, out);
    } else {
      out.push({ rel, entry });
    }
  }
}

function stripBlock(content) {
  const re = new RegExp(
    `\\r?\\n?${BLOCK_BEGIN.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[\\s\\S]*?${BLOCK_END.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\r?\\n?`,
    'g'
  );
  return content.replace(re, '\n');
}

/** 用于主进程 dist/main.js（非沙箱，保持外部 require，避免覆盖 module.exports） */
function buildInjectedBlock(targetScriptPath) {
  const escaped = targetScriptPath.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
  return `\n${BLOCK_BEGIN}\ntry { require('${escaped}'); } catch (e) { try { console.error('[TCHUD] main load failed:', e); } catch (_) {} }\n${BLOCK_END}\n`;
}

/** 用于沙箱渲染层 dist/preload.js（Electron 20+ sandbox:true 禁止 require 外部绝对路径，必须内联源码） */
function buildInlineBlock(sourceCode) {
  const cleaned = String(sourceCode || '').replace(/^\uFEFF/, '').trim();
  return `\n${BLOCK_BEGIN}\n;(function () {\n  try {\n${cleaned}\n  } catch (e) {\n    try { console.error('[TCHUD] preload error:', e); } catch (_) {}\n  }\n})();\n${BLOCK_END}\n`;
}

function patchAsar(asarPath, replacements) {
  const { raw, header, dataOffset } = readAsar(asarPath);
  const allFiles = [];
  walkFiles(header, '', allFiles);

  const chunks = [];
  let cursor = 0;
  const matched = {};

  for (const item of allFiles) {
    const { rel, entry } = item;
    if (entry.unpacked || entry.link !== undefined) {
      continue;
    }
    const oldOff = Number(entry.offset);
    const oldSize = Number(entry.size);
    let buf = raw.subarray(dataOffset + oldOff, dataOffset + oldOff + oldSize);

    if (Object.prototype.hasOwnProperty.call(replacements, rel)) {
      const transform = replacements[rel];
      const oldText = buf.toString('utf8');
      const newText = transform(oldText);
      buf = Buffer.from(newText, 'utf8');
      matched[rel] = true;
      entry.size = buf.length;
      if (entry.integrity) {
        entry.integrity = computeIntegrity(buf, entry.integrity.blockSize || 4 * 1024 * 1024);
      }
    }

    entry.offset = String(cursor);
    chunks.push(buf);
    cursor += buf.length;
  }

  const newHeaderStr = JSON.stringify(header);
  const newHeaderBuf = Buffer.from(newHeaderStr, 'utf8');
  const padLen = (4 - (newHeaderBuf.length % 4)) % 4;
  const paddedHeaderBuf = padLen > 0 ? Buffer.concat([newHeaderBuf, Buffer.alloc(padLen)]) : newHeaderBuf;

  const headerPickleSize = 8 + paddedHeaderBuf.length;
  const preamble = Buffer.alloc(16);
  preamble.writeUInt32LE(4, 0);
  preamble.writeUInt32LE(headerPickleSize, 4);
  preamble.writeUInt32LE(4 + paddedHeaderBuf.length, 8);
  preamble.writeUInt32LE(newHeaderBuf.length, 12);

  const outBuf = Buffer.concat([preamble, paddedHeaderBuf, ...chunks]);
  const tmpPath = `${asarPath}.thought-tmp`;
  fs.writeFileSync(tmpPath, outBuf);
  fs.renameSync(tmpPath, asarPath);

  return { matched, totalBytes: outBuf.length };
}

module.exports = {
  BLOCK_BEGIN,
  BLOCK_END,
  readAsar,
  stripBlock,
  buildInjectedBlock,
  buildInlineBlock,
  patchAsar,
};

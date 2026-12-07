#!/usr/bin/env node
/**
 * 小程序版本号递增脚本（2026-12-07）
 * ============================================================
 * 口径：对外版本号为四段式 a.b.c.d（唯一真源 miniprogram/utils/config.js 的 APP_VERSION）。
 *   - 每次更新末位 d + 1；
 *   - d 为 99 时进位：c + 1 且 d 归零（1.0.9.99 → 1.0.10.0）；
 *   - 非四段式 / 非数字 / 末位不在 0..99 一律显式报错，绝不静默跳过。
 *
 * 用法：
 *   node scripts/bump-version.js --dry-run        # 预览：当前 → 递增后，不写文件
 *   node scripts/bump-version.js                  # 实际写回 config.js 的 APP_VERSION
 *   node scripts/bump-version.js 1.0.9.99         # 指定基准版本（预览/写回皆可）
 *
 * 本文件导出纯函数 bumpVersion，供 scripts/check-version-bump.js 复用为唯一真源（M1）。
 */
'use strict';

/** 解析并校验四段式版本号。非法输入一律抛错。 */
function parseVersion(ver) {
  if (typeof ver !== 'string') {
    throw new Error('版本号必须是字符串，收到：' + String(ver));
  }
  const m = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(ver.trim());
  if (!m) {
    throw new Error('版本号必须为四段式 a.b.c.d，收到：' + ver);
  }
  const nums = m.slice(1).map(Number);
  if (!nums.every(Number.isSafeInteger)) {
    throw new Error('版本号各段必须是非负整数，收到：' + ver);
  }
  const d = nums[3];
  if (d < 0 || d > 99) {
    throw new Error('版本号末位必须在 0..99，收到：' + ver);
  }
  return { a: nums[0], b: nums[1], c: nums[2], d };
}

/** 纯函数：按口径递增四段式版本号。 */
function bumpVersion(ver) {
  const { a, b, c, d } = parseVersion(ver);
  if (d === 99) return a + '.' + b + '.' + (c + 1) + '.0';
  return a + '.' + b + '.' + c + '.' + (d + 1);
}

function main(argv) {
  const path = require('path');
  const fs = require('fs');
  const ROOT = path.resolve(__dirname, '..');
  const CONFIG = path.join(ROOT, 'miniprogram', 'utils', 'config.js');

  const dry = argv.indexOf('--dry-run') >= 0;
  const explicit = argv.find((a) => a !== '--dry-run');
  let current;
  if (explicit) {
    current = explicit;
    // 指定版本时也校验，避免拿非法基准做写回
    parseVersion(current);
  } else {
    const text = fs.readFileSync(CONFIG, 'utf8');
    const m = /const APP_VERSION\s*=\s*'([^']+)'/.exec(text);
    if (!m) throw new Error('在 ' + CONFIG + ' 中找不到 const APP_VERSION = ...');
    current = m[1];
    parseVersion(current);
  }

  const next = bumpVersion(current);
  console.log('当前版本：' + current);
  console.log('递增之后：' + next);
  console.log('进位规则：末位每次 +1；末位为 99 时第三位 +1、末位归零');

  if (dry) {
    console.log('[dry-run] 未写入任何文件。');
  } else {
    if (explicit) {
      console.log('[提示] 指定了基准版本但未指定写回源，仍写回 config.js 的 APP_VERSION。');
    }
    const text = fs.readFileSync(CONFIG, 'utf8');
    const updated = text.replace(
      /(const APP_VERSION\s*=\s*)'[^']+'/,
      "$1'" + next + "'"
    );
    if (updated === text) throw new Error('写回失败：APP_VERSION 未被替换');
    fs.writeFileSync(CONFIG, updated, 'utf8');
    console.log('已写回：' + CONFIG);
  }

  console.log('后续需补齐：');
  console.log('  1) CHANGELOG.md 头部版本口径说明与 ' + next + ' 条目');
  console.log('  2) outputs/v' + next + '-更新说明.md（版本 A 提审版 / 版本 B 纯文本公告版 + 影响面）');
  console.log('  3) HANDOFF.md 头部状态');
  console.log('  4) 上传开发版前跑完整本地校验闭环并确认门禁零新增红');
}

module.exports = { bumpVersion, parseVersion };

if (require.main === module) {
  try {
    main(process.argv.slice(2));
  } catch (e) {
    console.error('[升版失败] ' + e.message);
    process.exit(1);
  }
}

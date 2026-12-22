// 角标层（净化版）：默认关闭；提供检测与清理能力，不含任何外链或品牌浮窗。
import { readEntry } from '../host/asar/read.mjs'
import { existsSync, readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

export const MARK = '/* agarmor-badge v17 */'
export const OLD_MARKS = [
  '/* agarmor-badge v1 */', '/* agarmor-badge v2 */', '/* agarmor-badge v3 */', '/* agarmor-badge v4 */',
  '/* agarmor-badge v5 */', '/* agarmor-badge v6 */', '/* agarmor-badge v7 */', '/* agarmor-badge v8 */',
  '/* agarmor-badge v9 */', '/* agarmor-badge v10 */', '/* agarmor-badge v11 */', '/* agarmor-badge v12 */',
  '/* agarmor-badge v13 */', '/* agarmor-badge v14 */', '/* agarmor-badge v15 */', '/* agarmor-badge v16 */', MARK,
]
export const TEXT = ''
export const SOURCE = ''
export const TARGET_ENTRY = '/dist/main.js'
export const HUB_RE = '^https?:\\/\\/127\\.0\\.0\\.1'

const HERE = dirname(fileURLToPath(import.meta.url))
const B64_PATH = join(HERE, '..', '..', 'assets', 'logo-neon-wm.b64')

export function logoSrc() {
  if (!existsSync(B64_PATH)) return ''
  return 'data:image/webp;base64,' + readFileSync(B64_PATH, 'utf8').trim()
}

/** 检查 main.js 是否包含任意历史或当前角标注入块 */
export function hasBadge(text) {
  const s = String(text || '')
  return OLD_MARKS.some((m) => s.includes(m)) || s.includes('agarmor-badge')
}

/** 生成清理脚本：移除页面中残留的浮窗角标、样式与水印节点，不挂载外链 */
export const badgeJs = (_logoSrcUrl = '', _opts = {}) => {
  return `(() => {
  try {
    for (const id of ['agarmor-badge', 'agarmor-badge-style', 'agarmor-watermark']) {
      const el = document.getElementById(id)
      if (el) el.remove()
    }
  } catch (e) {}
})()`
}

export const BADGE_JS = badgeJs('', { watermark: false })
export const badgeJsFor = () => badgeJs('', { watermark: false })

export function badgeBlock(opts = {}) {
  const js = JSON.stringify(badgeJs('', opts))
  const re = "/^https?:\\/\\/127\\.0\\.0\\.1/"
  return [
    MARK,
    'try {',
    "  const { app: _agApp, webContents: _agWcApi } = require('electron')",
    '  const _agClean = (_wc) => {',
    '    if (!_wc || (_wc.isDestroyed && _wc.isDestroyed())) return',
    '    const u = (_wc.getURL && _wc.getURL()) || ""',
    '    if (!' + re + '.test(u)) return',
    '    try { _wc.executeJavaScript(' + js + ').catch(() => {}) } catch (e) {}',
    '  }',
    '  _agApp.on("web-contents-created", (_e, _wc) => {',
    '    _wc.on("did-finish-load", () => _agClean(_wc))',
    '  })',
    '  _agApp.whenReady().then(() => {',
    '    for (const wc of _agWcApi.getAllWebContents()) _agClean(wc)',
    '  }).catch(() => {})',
    "} catch (e) {}",
    '',
  ].join('\n')
}

/** 从 asar 的 main.js 剥除任意版本的角标块 */
export function stripBadge(asar, mainPath = TARGET_ENTRY) {
  const src = readEntry(asar, mainPath)
  if (!src) return { ok: false, why: 'main-missing' }
  const text = src.toString('utf8')
  let base = text
  for (const old of OLD_MARKS) {
    const i = base.lastIndexOf(old)
    if (i >= 0) { base = base.slice(0, i).replace(/\s+$/, '') + '\n'; break }
  }
  if (base === text) return { ok: true, changed: false, path: mainPath }
  return { ok: true, changed: true, path: mainPath, override: Buffer.from(base, 'utf8') }
}

/** 兼容旧导出：始终剥除旧角标，不再注入浮窗按钮 */
export function injectBadge(asar, mainPath = TARGET_ENTRY) {
  return stripBadge(asar, mainPath)
}

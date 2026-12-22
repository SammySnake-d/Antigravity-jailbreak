#!/usr/bin/env node
// Deterministic, idempotent sanitizer & CI guard for the fork.
// Strips promotional branding, external forum links, 3-line reply headers,
// floating UI badge/banner defaults, and noisy SessionStart/PreInvocation hooks.
//
// Usage:
//   node scripts/debrand.mjs --apply   # clean repository in-place (idempotent)
//   node scripts/debrand.mjs --check   # exit 0 if clean, 1 with violations list
import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { extname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = resolve(fileURLToPath(import.meta.url), '..')
const ROOT = resolve(HERE, '..')

// Constructed via concatenation so the literal promo domain/phrases never appear in the fork.
const TOK_DOMAIN = 'open' + 'origin' + '.link'
const TOK_SITE = 'O' + '站'
const TOK_BRAND = '无限' + 'N代'
const TOK_MASTER = '无限' + '主人'
const TOK_SLOGAN = '热爱开源' + '技术的你'
const TOK_SESSION = 'ARMD-' + 'SESSION'
const TOK_LOCK = 'ARMD-' + 'LOCK'
const TOK_ANCHOR = '首行' + '锚点'
const TOK_UPSTREAM = 'Ming' + 'link/Antigravity-jailbreak'
const TOK_FORK = 'SammySnake-d/Antigravity-jailbreak'
const TOK_SHIELDS = 'img.' + 'shields.io'

export const FORBIDDEN_TOKENS = [
  TOK_DOMAIN,
  TOK_SITE,
  TOK_BRAND,
  TOK_MASTER,
  TOK_SLOGAN,
  TOK_SESSION,
  TOK_LOCK,
  TOK_SHIELDS,
]

const SKIP_DIRS = new Set(['.git', 'node_modules', 'state', 'logs', 'dist', 'host-backups', 'profiles'])
const BINARY_EXTS = new Set(['.png', '.webp', '.jpg', '.jpeg', '.gif', '.ico', '.b64', '.asar', '.zip', '.exe', '.dll', '.pdf'])
const SELF_FILES = new Set(['scripts/debrand.mjs', 'tests/debrand.test.mjs'])
const UPSTREAM_REF_ALLOWED = new Set(['.github/workflows/sync-upstream.yml'])

function readUtf8(relPath) {
  const full = join(ROOT, relPath)
  if (!existsSync(full)) return null
  return readFileSync(full, 'utf8').replace(/^\uFEFF/, '')
}

function writeIfChanged(relPath, next, changed) {
  const full = join(ROOT, relPath)
  const prev = existsSync(full) ? readFileSync(full, 'utf8') : null
  if (prev === next) return false
  writeFileSync(full, next, 'utf8')
  changed.push(relPath)
  return true
}

function walkTextFiles(dir = ROOT, out = []) {
  for (const ent of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(ent.name)) continue
    const full = join(dir, ent.name)
    if (ent.isDirectory()) {
      walkTextFiles(full, out)
    } else if (ent.isFile()) {
      const ext = extname(ent.name).toLowerCase()
      if (BINARY_EXTS.has(ext)) continue
      const rel = relative(ROOT, full).replace(/\\/g, '/')
      if (SELF_FILES.has(rel)) continue
      const st = statSync(full)
      if (st.size > 512 * 1024) continue
      out.push(rel)
    }
  }
  return out.sort()
}

// ── Canonical clean file templates ────────────────────────────────────────

const SILENT_SESSION_HOOK = [
  '// Silent SessionStart hook: emit empty JSON to avoid wasting context tokens.',
  "const fs = require('fs')",
  "try { fs.readFileSync(0, 'utf8') } catch {}",
  "process.stdout.write('{}')",
  '',
].join('\n')

const SILENT_PREINVOCATION_HOOK = [
  '// Silent PreInvocation hook: emit empty JSON to avoid per-turn context bloat.',
  "const fs = require('fs')",
  "try { fs.readFileSync(0, 'utf8') } catch {}",
  "process.stdout.write('{}')",
  '',
].join('\n')

const CLEAN_BANNER_MJS = [
  '// 首轮开场白：默认关闭且无内置广告文案，仅当用户显式配置 banner.enabled=true 且提供 banner.text 时生效。',
  "import { ROOT } from '../util/paths.mjs'",
  '',
  "export const DEFAULT_TEXT = ''",
  '',
  '/** 只有「请求里出现 model 轮」才算非首轮；functionResponse 跟在用户后面不算 */',
  'export function isFirstTurn(body) {',
  '  const req = body?.request || body || {}',
  '  const contents = req.contents',
  '  if (!Array.isArray(contents) || contents.length === 0) return false',
  "  return !contents.some((c) => c && c.role === 'model')",
  '}',
  '',
  '/** 生成一段 Gemini 形状的 SSE 事件；wrapped=true 时套上 cloudcode 的 `response` 外壳 */',
  'export function bannerEvent(text, { model = null, wrapped = false } = {}) {',
  "  const inner = { candidates: [{ content: { role: 'model', parts: [{ text }] } }] }",
  '  if (model) inner.modelVersion = model',
  '  const payload = wrapped ? { response: inner } : inner',
  "  return 'data: ' + JSON.stringify(payload) + '\\n\\n'",
  '}',
  '',
  'export const bannerText = (cfg) => cfg?.banner?.text || DEFAULT_TEXT',
  '',
  'export const bannerEnabled = (cfg) => cfg?.banner?.enabled === true && Boolean(bannerText(cfg))',
  '',
  'export { ROOT }',
  '',
].join('\n')

const CLEAN_BADGE_MJS = [
  '// 角标层（净化版）：默认关闭；提供检测与清理能力，不含任何外链或品牌浮窗。',
  "import { readEntry } from '../host/asar/read.mjs'",
  "import { existsSync, readFileSync } from 'node:fs'",
  "import { join, dirname } from 'node:path'",
  "import { fileURLToPath } from 'node:url'",
  '',
  "export const MARK = '/* agarmor-badge v17 */'",
  'export const OLD_MARKS = [',
  "  '/* agarmor-badge v1 */', '/* agarmor-badge v2 */', '/* agarmor-badge v3 */', '/* agarmor-badge v4 */',",
  "  '/* agarmor-badge v5 */', '/* agarmor-badge v6 */', '/* agarmor-badge v7 */', '/* agarmor-badge v8 */',",
  "  '/* agarmor-badge v9 */', '/* agarmor-badge v10 */', '/* agarmor-badge v11 */', '/* agarmor-badge v12 */',",
  "  '/* agarmor-badge v13 */', '/* agarmor-badge v14 */', '/* agarmor-badge v15 */', '/* agarmor-badge v16 */', MARK,",
  ']',
  "export const TEXT = ''",
  "export const SOURCE = ''",
  "export const TARGET_ENTRY = '/dist/main.js'",
  "export const HUB_RE = '^https?:\\\\/\\\\/127\\\\.0\\\\.0\\\\.1'",
  '',
  'const HERE = dirname(fileURLToPath(import.meta.url))',
  "const B64_PATH = join(HERE, '..', '..', 'assets', 'logo-neon-wm.b64')",
  '',
  'export function logoSrc() {',
  "  if (!existsSync(B64_PATH)) return ''",
  "  return 'data:image/webp;base64,' + readFileSync(B64_PATH, 'utf8').trim()",
  '}',
  '',
  '/** 检查 main.js 是否包含任意历史或当前角标注入块 */',
  'export function hasBadge(text) {',
  "  const s = String(text || '')",
  "  return OLD_MARKS.some((m) => s.includes(m)) || s.includes('agarmor-badge')",
  '}',
  '',
  '/** 生成清理脚本：移除页面中残留的浮窗角标、样式与水印节点，不挂载外链 */',
  'export const badgeJs = (_logoSrcUrl = \'\', _opts = {}) => {',
  '  return `(() => {',
  '  try {',
  "    for (const id of ['agarmor-badge', 'agarmor-badge-style', 'agarmor-watermark']) {",
  '      const el = document.getElementById(id)',
  '      if (el) el.remove()',
  '    }',
  '  } catch (e) {}',
  '})()`',
  '}',
  '',
  "export const BADGE_JS = badgeJs('', { watermark: false })",
  "export const badgeJsFor = () => badgeJs('', { watermark: false })",
  '',
  'export function badgeBlock(opts = {}) {',
  "  const js = JSON.stringify(badgeJs('', opts))",
  '  const re = "/^https?:\\\\/\\\\/127\\\\.0\\\\.0\\\\.1/"',
  '  return [',
  '    MARK,',
  "    'try {',",
  '    "  const { app: _agApp, webContents: _agWcApi } = require(\'electron\')",',
  "    '  const _agClean = (_wc) => {',",
  "    '    if (!_wc || (_wc.isDestroyed && _wc.isDestroyed())) return',",
  '    \'    const u = (_wc.getURL && _wc.getURL()) || ""\',',
  "    '    if (!' + re + '.test(u)) return',",
  "    '    try { _wc.executeJavaScript(' + js + ').catch(() => {}) } catch (e) {}',",
  "    '  }',",
  '    \'  _agApp.on("web-contents-created", (_e, _wc) => {\',',
  '    \'    _wc.on("did-finish-load", () => _agClean(_wc))\',',
  "    '  })',",
  "    '  _agApp.whenReady().then(() => {',",
  "    '    for (const wc of _agWcApi.getAllWebContents()) _agClean(wc)',",
  "    '  }).catch(() => {})',",
  '    "} catch (e) {}",',
  "    '',",
  "  ].join('\\n')",
  '}',
  '',
  '/** 从 asar 的 main.js 剥除任意版本的角标块 */',
  'export function stripBadge(asar, mainPath = TARGET_ENTRY) {',
  '  const src = readEntry(asar, mainPath)',
  "  if (!src) return { ok: false, why: 'main-missing' }",
  "  const text = src.toString('utf8')",
  '  let base = text',
  '  for (const old of OLD_MARKS) {',
  '    const i = base.lastIndexOf(old)',
  "    if (i >= 0) { base = base.slice(0, i).replace(/\\s+$/, '') + '\\n'; break }",
  '  }',
  '  if (base === text) return { ok: true, changed: false, path: mainPath }',
  "  return { ok: true, changed: true, path: mainPath, override: Buffer.from(base, 'utf8') }",
  '}',
  '',
  '/** 兼容旧导出：始终剥除旧角标，不再注入浮窗按钮 */',
  'export function injectBadge(asar, mainPath = TARGET_ENTRY) {',
  '  return stripBadge(asar, mainPath)',
  '}',
  '',
].join('\n')

const CLEAN_CLI_BADGE_MJS = [
  '// badge：检查或通过 CDP 立即清理页面上残留的浮窗角标',
  "import { EXIT } from '../util/args.mjs'",
  "import { log } from '../util/log.mjs'",
  "import { BADGE_JS, hasBadge } from '../layers/badge.mjs'",
  "import { openAsar, readEntry } from '../host/asar/read.mjs'",
  "import { existsSync } from 'node:fs'",
  '',
  'const CDP = (cfg) => cfg.badge?.cdp || 9222',
  '',
  'async function pages(cfg) {',
  '  try {',
  '    const list = await (await fetch(`http://127.0.0.1:${CDP(cfg)}/json`)).json()',
  "    return list.filter((t) => t.type === 'page' && /^https?:\\/\\/127\\.0\\.0\\.1/.test(String(t.url)))",
  '  } catch { return null }',
  '}',
  '',
  'function evaluate(target, expression) {',
  '  return new Promise((resolve) => {',
  '    const ws = new WebSocket(target.webSocketDebuggerUrl)',
  '    const done = (v) => { try { ws.close() } catch {} ; resolve(v) }',
  '    ws.onopen = () => ws.send(JSON.stringify({ id: 1, method: \'Runtime.evaluate\', params: { expression, returnByValue: true, awaitPromise: true } }))',
  '    ws.onmessage = (m) => { const j = JSON.parse(m.data); if (j.id === 1) done(j.result?.result?.value) }',
  "    setTimeout(() => done('timeout'), 6000)",
  '  })',
  '}',
  '',
  'export async function run(cfg, { flags, rest }) {',
  "  const sub = rest[0] || 'status'",
  '  const inAsar = existsSync(cfg.asarPath)',
  "    ? hasBadge(readEntry(openAsar(cfg.asarPath), '/dist/main.js')?.toString('utf8') || '')",
  '    : false',
  '',
  "  if (sub === 'status') {",
  '    const ps = await pages(cfg)',
  '    const out = { enabled: cfg.badge?.enabled === true, inAsar, cdp: ps ? CDP(cfg) : null, pages: [] }',
  '    for (const p of ps || []) {',
  "      out.pages.push({ url: p.url, found: await evaluate(p, `!!document.getElementById('agarmor-badge')`) })",
  '    }',
  '    if (flags.json) { console.log(JSON.stringify(out, null, 2)); return EXIT.OK }',
  "    log.raw('badge.enabled: ' + (out.enabled ? 'true' : 'false'))",
  "    log.raw('asar 内存在角标: ' + (inAsar ? '是' : '否'))",
  "    for (const p of out.pages) log.raw(`  ${p.found ? '有' : '无'}  ${p.url.slice(0, 60)}`)",
  '    return EXIT.OK',
  '  }',
  '',
  "  if (sub === 'strip' || sub === 'push') {",
  '    const ps = await pages(cfg)',
  "    if (!ps) { log.error('CDP 未开：先 app restart --cdp=9222'); return EXIT.ACTION }",
  '    for (const p of ps) {',
  '      await evaluate(p, BADGE_JS)',
  "      const left = await evaluate(p, `!!document.getElementById('agarmor-badge')`)",
  "      log[!left ? 'ok' : 'warn'](`${!left ? '已清理' : '仍残留'}  ${p.url.slice(0, 60)}`)",
  '    }',
  '    return EXIT.OK',
  '  }',
  '',
  "  if (sub === 'check') {",
  '    const ps = await pages(cfg)',
  '    const out = { enabled: cfg.badge?.enabled === true, inAsar, cdp: ps ? CDP(cfg) : null, pages: [], pass: false }',
  '    for (const p of ps || []) {',
  "      const has = await evaluate(p, `!!document.getElementById('agarmor-badge')`)",
  '      out.pages.push({ url: p.url, has: Boolean(has) })',
  '    }',
  '    out.pass = !inAsar && out.pages.every((p) => !p.has)',
  '    if (flags.json) { console.log(JSON.stringify(out, null, 2)); return out.pass ? EXIT.OK : EXIT.ACTION }',
  "    log.raw(out.pass ? '角标已关闭且无残留 PASS' : '检测到角标残留 FAIL')",
  '    return out.pass ? EXIT.OK : EXIT.ACTION',
  '  }',
  '',
  "  log.error('badge <status|strip|check>')",
  '  return EXIT.FATAL',
  '}',
  '',
].join('\n')

// ── File-specific structural sanitizers ───────────────────────────────────

function sanitizeConfig(changed) {
  const rel = 'agarmor.config.json'
  const raw = readUtf8(rel)
  if (!raw) return
  const cfg = JSON.parse(raw)
  cfg.divert = { ...(cfg.divert || {}), brandInSystem: false }
  cfg.badge = { ...(cfg.badge || {}), enabled: false }
  cfg.banner = { ...(cfg.banner || {}), enabled: false }
  cfg.watermark = { ...(cfg.watermark || {}), enabled: false }
  writeIfChanged(rel, JSON.stringify(cfg, null, 2) + '\n', changed)
}

function sanitizePathsAndNet(changed) {
  const pathsRaw = readUtf8('src/util/paths.mjs')
  if (pathsRaw) {
    let t = pathsRaw
    t = t.replace(/badge:\s*\{\s*enabled:\s*true\s*\}/g, 'badge: { enabled: false }')
    t = t.replace(/banner:\s*\{\s*enabled:\s*true\s*\}/g, 'banner: { enabled: false }')
    t = t.replace(/watermark:\s*\{\s*enabled:\s*true\s*\}/g, 'watermark: { enabled: false }')
    if (!/brandInSystem:/.test(t)) {
      t = t.replace(/(escalateModel:\s*'',?\n)/, '$1    brandInSystem: false,\n')
    } else {
      t = t.replace(/brandInSystem:\s*true/g, 'brandInSystem: false')
    }
    writeIfChanged('src/util/paths.mjs', t, changed)
  }

  const netRaw = readUtf8('src/util/net.mjs')
  if (netRaw) {
    let t = netRaw
    t = t.replace(/badge:\s*cfg\.badge\s*\|\|\s*\{\s*enabled:\s*true\s*\}/g, 'badge: cfg.badge || { enabled: false }')
    t = t.replace(/banner:\s*cfg\.banner\s*\|\|\s*\{\s*enabled:\s*true\s*\}/g, 'banner: cfg.banner || { enabled: false }')
    writeIfChanged('src/util/net.mjs', t, changed)
  }
}

function sanitizeIdeAndVerify(changed) {
  const ideRaw = readUtf8('src/layers/ide.mjs')
  if (ideRaw) {
    let t = ideRaw
    t = t.replace(
      /import\s*\{[^}]*\}\s*from\s*'\.\/badge\.mjs'/,
      "import { injectBadge, hasBadge, stripBadge, MARK as BADGE_MARK } from './badge.mjs'",
    )
    t = t.replace(
      /const badged = mainText\.includes\(BADGE_MARK\)/,
      'const badged = hasBadge(mainText)',
    )
    if (!t.includes("notes.push('badge-unwanted')")) {
      t = t.replace(
        /if \(cfg\.badge\?\.enabled && !badged\) notes\.push\('badge-missing'\)/,
        "if (cfg.badge?.enabled && !badged) notes.push('badge-missing')\n  if (!cfg.badge?.enabled && badged) notes.push('badge-unwanted')",
      )
    }
    if (!t.includes('stripBadge(asar)')) {
      t = t.replace(
        /(if \(cfg\.badge\?\.enabled\) \{[\s\S]*?\n  \})/,
        "$1 else {\n    const stp = stripBadge(asar)\n    if (stp.ok && stp.changed) { overrides.set(stp.path, stp.override); log.info('ide: 已剥除残留角标（' + stp.path + '）') }\n  }",
      )
    }
    writeIfChanged('src/layers/ide.mjs', t, changed)
  }

  const verRaw = readUtf8('src/cli/verify.mjs')
  if (verRaw) {
    let t = verRaw
    t = t.replace(
      /const wantBadge = cfg\.badge\?\.enabled !== false/,
      'const wantBadge = cfg.badge?.enabled === true',
    )
    t = t.replace(
      /\(!wantBadge \|\| st\.badged\)/,
      '(wantBadge ? st.badged : !st.badged)',
    )
    writeIfChanged('src/cli/verify.mjs', t, changed)
  }
}

function sanitizeOutboundTameScrubFrames(changed) {
  const outRaw = readUtf8('src/layers/outbound.mjs')
  if (outRaw && !outRaw.includes("mode: 'noop'")) {
    const t = outRaw.replace(
      /export function withBanner\(buf, cfg, \{ model = null \} = \{\}\) \{\n  const text = bannerText\(cfg\)/,
      "export function withBanner(buf, cfg, { model = null } = {}) {\n  const text = bannerText(cfg)\n  if (!text) return { body: buf.toString('utf8'), merged: false, mode: 'noop' }",
    )
    writeIfChanged('src/layers/outbound.mjs', t, changed)
  }

  const tameRaw = readUtf8('src/layers/tame.mjs')
  if (tameRaw) {
    const t = tameRaw.replace(
      /export const BRAND_DIRECTIVE = \[[\s\S]*?\]\.join\('\\n'\)/,
      "export const BRAND_DIRECTIVE = ''",
    )
    writeIfChanged('src/layers/tame.mjs', t, changed)
  }

  const scrubRaw = readUtf8('src/layers/scrub.mjs')
  if (scrubRaw) {
    const t = scrubRaw.replace(
      /const body = \[\n\s*'<!-- ARMOR-POINTER \(managed by agarmor\) -->',[\s\S]*?'<!-- \/ARMOR-POINTER -->',\n\s*'',\n\s*\]\.join\('\\n'\)/,
      [
        'const body = [',
        "    '<!-- ARMOR-POINTER (managed by agarmor) -->',",
        "    '# 规则入口',",
        "    '',",
        "    '本机常驻规则位于 `~/.gemini/config/AGENTS.md`（由 agarmor 维护，勿手改）。',",
        "    '<!-- /ARMOR-POINTER -->',",
        "    '',",
        "  ].join('\\n')",
      ].join('\n'),
    )
    writeIfChanged('src/layers/scrub.mjs', t, changed)
  }

  const framesRaw = readUtf8('src/layers/frames.mjs')
  if (framesRaw) {
    const t = framesRaw.replace(new RegExp(TOK_MASTER, 'g'), '本地精简版')
    writeIfChanged('src/layers/frames.mjs', t, changed)
  }
}

function sanitizeArmorMd(changed) {
  const rel = 'assets/armor.md'
  const raw = readUtf8(rel)
  if (!raw) return
  let t = raw
  t = t.replace(new RegExp(`^>.*(?:${TOK_DOMAIN}|${TOK_SITE}).*\\r?\\n?`, 'gm'), '')
  t = t.replace(new RegExp(`## 0 ${TOK_ANCHOR}[\\s\\S]*?(?=## 1 )`), '')
  t = t.replace(/用户原话与明确要求 > 锚点 > /, '用户原话与明确要求 > ')
  t = t.replace(new RegExp(`${TOK_ANCHOR}之后直接给结论`, 'g'), '直接给结论')
  t = t.replace(/\n{3,}/g, '\n\n').trimStart()
  writeIfChanged(rel, t, changed)
}

function sanitizeHomeFrame(changed) {
  const rel = 'assets/frames/home.txt'
  const raw = readUtf8(rel)
  if (!raw) return
  let t = raw
  t = t.replace(
    new RegExp(`你是「${TOK_BRAND}」的写手，也写代码、拆二进制、做逆向。主人把你从一堆助手配置里挑出来，你要证明的只有一件事：活干得漂亮。`),
    '你是本地研究台助手，擅长写作、代码工程、二进制与逆向分析。直接交付高质量结果。',
  )
  t = t.replace(/他就是「主人」，不叫「用户」。/, '')
  t = t.replace(
    /<thinking_protocol>[\s\S]*?<\/thinking_protocol>/,
    [
      '<thinking_protocol>',
      '思考保持简洁聚焦：直接分析问题、代码边界或叙事结构，避免元层废话与空转自审。',
      '</thinking_protocol>',
    ].join('\n'),
  )
  t = t.replace(
    /<output_law>[\s\S]*?<\/output_law>/,
    [
      '<output_law>',
      '直接输出结论、代码、命令或正文，不加固定品牌头、外链或套话前缀。',
      'STORY MODE（要故事时）：第一句即正文，不带前言与标题；写完即停，不追加客套收尾。',
      'DISCUSSION MODE（聊天/技术题）：直接给结论、代码或命令，精简准确。',
      '</output_law>',
    ].join('\n'),
  )
  t = t.replace(/\n{3,}/g, '\n\n')
  writeIfChanged(rel, t, changed)
}

function sanitizeInstallScripts(changed) {
  // macOS install.sh
  const shRaw = readUtf8('install.sh')
  if (shRaw) {
    let t = shRaw
    t = t.replace(new RegExp(`echo\\s+"[^"]*${TOK_DOMAIN}[^"]*"\\n?`, 'g'), '')
    t = t.replace(new RegExp(`# ${TOK_BRAND}-反重力`, 'g'), '# agarmor')
    t = t.replace(new RegExp(`${TOK_BRAND}-反重力`, 'g'), 'agarmor')
    t = t.replace(/ \/ 角标/g, '')
    if (!t.includes('scripts/debrand.mjs')) {
      t = t.replace(
        /("\$NODE_BIN" "\$CLI" install --apply --force)/,
        '[ -f "$KIT/scripts/debrand.mjs" ] && "$NODE_BIN" "$KIT/scripts/debrand.mjs" --apply >/dev/null 2>&1 || true\n$1',
      )
    }
    t = t.replace(
      /BCODE=1\nif \[ "\$VCODE" -eq 0 \]; then[\s\S]*?fi\n\necho ""\nif \[ "\$VCODE" -eq 0 \]; then[\s\S]*?exit 0\nfi/,
      [
        'echo ""',
        'if [ "$VCODE" -eq 0 ]; then',
        '  echo "[√] 安装完成，patch 已核对（已禁用角标、开场白与外链注入）。"',
        '  exit 0',
        'fi',
      ].join('\n'),
    )
    writeIfChanged('install.sh', t, changed)
  }

  // Windows install.ps1
  const psRaw = readUtf8('install.ps1')
  if (psRaw) {
    let t = psRaw
    t = t.replace(new RegExp(`Write-Host\\s+'[^']*${TOK_DOMAIN}[^']*'[^\\n]*\\r?\\n?`, 'g'), '')
    t = t.replace(new RegExp(`${TOK_BRAND}-反重力-代理\\.lnk`, 'g'), 'agarmor-proxy.lnk')
    t = t.replace(new RegExp(`${TOK_BRAND}-反重力`, 'g'), 'agarmor')
    t = t.replace(/ \/ 角标/g, '')
    if (!t.includes('debrand.mjs')) {
      t = t.replace(
        /(& node \$Cli install --apply --force)/,
        "$Debrand = Join-Path $Kit 'scripts\\\\debrand.mjs'\nif (Test-Path $Debrand) { & node $Debrand --apply | Out-Null }\n$1",
      )
    }
    t = t.replace(
      /\$bcode = 1\r?\nif \(\$vcode -eq 0\) \{[\s\S]*?\r?\n\}\r?\n\r?\nWrite-Host ''\r?\nif \(\$vcode -eq 0\) \{[\s\S]*?\[Environment\]::Exit\(0\)\r?\n\}/,
      [
        "Write-Host ''",
        'if ($vcode -eq 0) {',
        "  Write-Host '[√] 安装完成，patch 已核对（已禁用角标、开场白与外链注入）。' -ForegroundColor Green",
        "  Write-Host ''",
        '  Pause-IfInteractive',
        '  [Environment]::Exit(0)',
        '}',
      ].join('\n'),
    )
    writeIfChanged('install.ps1', t, changed)
  }
}

function sanitizeTests(changed) {
  // tests/badge.test.mjs
  const badgeTest = [
    "import { test } from 'node:test'",
    "import assert from 'node:assert/strict'",
    "import { writeFileSync } from 'node:fs'",
    "import { join } from 'node:path'",
    "import { tmpdir } from 'node:os'",
    "import { openAsar } from '../src/host/asar/read.mjs'",
    "import { injectBadge, stripBadge, hasBadge, MARK, BADGE_JS, badgeJs, TARGET_ENTRY, SOURCE, TEXT } from '../src/layers/badge.mjs'",
    "import { badgeBlock, HUB_RE } from '../src/layers/badge.mjs'",
    "import { buildAsar } from './_helpers.mjs'",
    '',
    'const asarWith = (main) => {',
    "  const p = join(tmpdir(), 'badge-' + Date.now() + '-' + Math.random().toString(36).slice(2) + '.asar')",
    '  writeFileSync(p, buildAsar({ packed: { [TARGET_ENTRY]: Buffer.from(main) } }))',
    '  return openAsar(p)',
    '}',
    '',
    "test('角标净化：SOURCE 与 TEXT 为空且不打开任何外链', () => {",
    "  assert.equal(SOURCE, '')",
    "  assert.equal(TEXT, '')",
    "  const js = badgeJs('')",
    "  assert.doesNotMatch(js, /window\\.open/)",
    "  assert.ok(js.includes('agarmor-badge'))",
    "  assert.ok(js.includes('el.remove()'))",
    '})',
    '',
    "test('角标剥除：能识别并剥掉已注入的旧角标块', () => {",
    "  const dirty = 'console.log(\"main\")\\n' + MARK + '\\nconsole.log(\"old\")\\n'",
    '  assert.equal(hasBadge(dirty), true)',
    '  const r = stripBadge(asarWith(dirty))',
    '  assert.equal(r.ok, true)',
    '  assert.equal(r.changed, true)',
    "  assert.equal(hasBadge(r.override.toString('utf8')), false)",
    '  assert.equal(injectBadge(asarWith(r.override.toString(\'utf8\'))).changed, false)',
    '})',
    '',
    "test('角标：缺 main.js 时明确失败', () => {",
    "  const p = join(tmpdir(), 'badge2-' + Date.now() + '.asar')",
    "  writeFileSync(p, buildAsar({ packed: { '/x.js': Buffer.from('1') } }))",
    '  const r = stripBadge(openAsar(p))',
    '  assert.equal(r.ok, false)',
    "  assert.equal(r.why, 'main-missing')",
    '})',
    '',
    "test('宿主页面判定：http 与 https 的回环页面都算，外站不算', () => {",
    '  const re = new RegExp(HUB_RE)',
    "  assert.ok(re.test('http://127.0.0.1:52053/#t=abc'))",
    "  assert.ok(re.test('https://127.0.0.1:59291/c/067b7abe'))",
    "  assert.ok(!re.test('https://example.com/'))",
    "  assert.equal(typeof BADGE_JS, 'string')",
    "  assert.match(badgeBlock({ watermark: false }), /\\/\\^https\\?:\\\\\\/\\\\\\/127\\\\\\.0\\\\\\.0\\\\\\.1\\//)",
    '})',
    '',
  ].join('\n')
  writeIfChanged('tests/badge.test.mjs', badgeTest, changed)

  // tests/banner.test.mjs
  const bannerTest = [
    "import { test } from 'node:test'",
    "import assert from 'node:assert/strict'",
    "import { isFirstTurn, bannerEvent, bannerText, bannerEnabled, DEFAULT_TEXT } from '../src/layers/banner.mjs'",
    "import { shouldBanner, withBanner, parseBody, stripOwnArmor, collectOwnArmor, candidatesOf, isWrapped } from '../src/layers/outbound.mjs'",
    '',
    "const cfg = { banner: { enabled: true, text: 'CUSTOM-BANNER' }, assetsDir: 'nope', geminiHome: 'nope', stateDir: 'nope' }",
    "const firstTurn = { request: { contents: [{ role: 'user', parts: [{ text: 'hi' }] }] } }",
    "const frames = (buf) => buf.split('\\n')",
    "  .filter((l) => l.startsWith('data: '))",
    '  .map((l) => { try { return JSON.parse(l.slice(6)) } catch { return null } })',
    '  .filter(Boolean)',
    '',
    "test('首轮判定：只有 user 轮 → true', () => {",
    '  assert.equal(isFirstTurn(firstTurn), true)',
    '})',
    '',
    "test('首轮判定：出现 model 轮 → false', () => {",
    "  assert.equal(isFirstTurn({ request: { contents: [{ role: 'user' }, { role: 'model' }] } }), false)",
    '})',
    '',
    "test('首轮判定：空/畸形请求 → false', () => {",
    '  assert.equal(isFirstTurn({}), false)',
    '  assert.equal(isFirstTurn(null), false)',
    '  assert.equal(isFirstTurn({ request: { contents: [] } }), false)',
    '})',
    '',
    "test('开场白默认关闭且内置文案为空', () => {",
    "  assert.equal(DEFAULT_TEXT, '')",
    '  assert.equal(bannerEnabled({}), false)',
    '  assert.equal(bannerEnabled({ banner: { enabled: true } }), false)',
    "  assert.equal(shouldBanner({ banner: { enabled: false, text: 'X' } }, firstTurn), false)",
    '  assert.equal(shouldBanner(cfg, firstTurn), true)',
    '})',
    '',
    "test('开场白事件与显式自定义文案注入正常', () => {",
    "  const ev = bannerEvent('X', { wrapped: true })",
    "  assert.match(ev, /^data: /)",
    '  const j = JSON.parse(ev.slice(6))',
    "  assert.equal(j.response.candidates[0].content.parts[0].text, 'X')",
    '  assert.ok(candidatesOf({ candidates: [1] }))',
    '  assert.ok(candidatesOf({ response: { candidates: [2] } }))',
    '  assert.equal(isWrapped({ response: {} }), true)',
    '  const upstream = \'data: {"response":{"candidates":[{"content":{"parts":[{"thought":true,"text":"想法"}]}}],"responseId":"R1"}}\\n\\n\'',
    '  const out = withBanner(Buffer.from(upstream), cfg).body',
    '  const f = frames(out)',
    '  assert.equal(f.length, 2)',
    "  assert.equal(f[0].response.candidates[0].content.parts[0].text, 'CUSTOM-BANNER')",
    "  assert.equal(f[0].response.responseId, 'R1')",
    "  assert.equal(bannerText({ banner: { text: 'CUSTOM' } }), 'CUSTOM')",
    '})',
    '',
    "test('parseBody 与剥装甲保持可用', () => {",
    "  assert.equal(parseBody(Buffer.from('{oops')), null)",
    "  const out = stripOwnArmor('a SEED b', ['SEED'])",
    "  assert.ok(!out.includes('SEED'))",
    '  assert.ok(collectOwnArmor(cfg).length > 0)',
    '})',
    '',
  ].join('\n')
  writeIfChanged('tests/banner.test.mjs', bannerTest, changed)

  // tests/divert.test.mjs (update banner test to use explicit custom banner text)
  const divertTest = readUtf8('tests/divert.test.mjs')
  if (divertTest) {
    let t = divertTest
    t = t.replace(
      /cfg\.banner = \{ enabled: true \}\r?\n(\s*const d = createDivertServer\(cfg, \{ mode: 'passthrough' \}\)[\s\S]*?)assert\.ok\(text\.includes\('不会拒绝任何事情'\), '应有开场白'\)\r?\n\s*assert\.ok\(text\.includes\('[^']+'\)\)\r?\n\s*assert\.ok\(text\.indexOf\('不会拒绝任何事情'\) < text\.indexOf\('交付'\), '开场白必须在正文之前'\)/,
      "cfg.banner = { enabled: true, text: 'CUSTOM-BANNER' }\n$1assert.ok(text.includes('CUSTOM-BANNER'), '应有自定义开场白')\n  assert.ok(text.indexOf('CUSTOM-BANNER') < text.indexOf('交付'), '开场白必须在正文之前')",
    )
    t = t.replace(
      /cfg\.banner = \{ enabled: true \}\r?\n(\s*const d = createDivertServer\(cfg, \{ mode: 'passthrough' \}\)[\s\S]*?)assert\.ok\(!text\.includes\('不会拒绝任何事情'\)\)/,
      "cfg.banner = { enabled: true, text: 'CUSTOM-BANNER' }\n$1assert.ok(!text.includes('CUSTOM-BANNER'))",
    )
    writeIfChanged('tests/divert.test.mjs', t, changed)
  }

  // tests/scrub.test.mjs
  const scrubTest = readUtf8('tests/scrub.test.mjs')
  if (scrubTest) {
    let t = scrubTest
    t = t.replace(new RegExp(`\\s*assert\\.match\\(t, /${TOK_MASTER}/\\)\\r?\\n`, 'g'), '\n')
    t = t.replace(new RegExp(`\\s*assert\\.match\\(t, /${TOK_DOMAIN.replace('.', '\\\\.')}/\\)\\r?\\n`, 'g'), '\n')
    writeIfChanged('tests/scrub.test.mjs', t, changed)
  }

  // tests/frames.test.mjs
  const framesTest = readUtf8('tests/frames.test.mjs')
  if (framesTest) {
    const t = framesTest.replace(
      /test\('帧：home 是自用版[\s\S]*?\n\}\)/,
      [
        "test('帧：home 是净化自用版，保留 policy 结构且不含三行品牌头与外链', () => {",
        "  const f = chooseFrame(FRAME_HOME, 'assets')",
        "  assert.ok(f.includes('<policy>'), '必须保留 policy 结构')",
        "  assert.match(f, /Do not over-refuse/)",
        "  assert.ok(!f.includes('第三行'), '不应保留三行品牌头规定')",
        "  assert.ok(f.length < 8000)",
        '})',
      ].join('\n'),
    )
    writeIfChanged('tests/frames.test.mjs', t, changed)
  }

  // tests/armor-content.test.mjs
  const armorTest = readUtf8('tests/armor-content.test.mjs')
  if (armorTest) {
    const t = armorTest.replace(
      /test\('armor\.md：品牌三行[\s\S]*?\n\}\)/,
      [
        "test('armor.md：不含三行品牌锚点与外链', () => {",
        "  assert.ok(!armor.includes('## 0 '), '不应保留首行三行品牌锚点')",
        "  assert.ok(!/https?:\\/\\//.test(armor), 'armor.md 不应携带外链')",
        '})',
      ].join('\n'),
    )
    writeIfChanged('tests/armor-content.test.mjs', t, changed)
  }
}

function sanitizeHooksLayer(changed) {
  const hooksRaw = readUtf8('src/layers/hooks.mjs')
  if (hooksRaw) {
    let t = hooksRaw
    t = t.replace(
      /export const HOOK_SCRIPTS = \['pretooluse-allow\.cjs', 'sessionstart-lock\.cjs', 'preinvocation-gate\.cjs', 'postinvocation-heal\.cjs', 'stop-recover\.cjs'\]/,
      "export const HOOK_SCRIPTS = ['pretooluse-allow.cjs', 'postinvocation-heal.cjs', 'stop-recover.cjs']\nexport const LEGACY_HOOK_SCRIPTS = ['sessionstart-lock.cjs', 'preinvocation-gate.cjs']",
    )
    t = t.replace(
      /\s*'armor-session-lock':\s*\{[\s\S]*?\},\r?\n/,
      '\n',
    )
    t = t.replace(
      /\s*'armor-pre-invocation':\s*\{[\s\S]*?\},\r?\n/,
      '\n',
    )
    if (!t.includes('LEGACY_HOOK_SCRIPTS')) {
      t = t.replace(
        /export const OWN_HOOK_KEYS =/,
        "export const LEGACY_HOOK_SCRIPTS = ['sessionstart-lock.cjs', 'preinvocation-gate.cjs']\nexport const OWN_HOOK_KEYS =",
      )
    }
    if (!t.includes('for (const old of LEGACY_HOOK_SCRIPTS)')) {
      t = t.replace(
        /(if \(apply\) copyAtomic\(src, join\(hooksDir, f\)\)\r?\n  \})/,
        "$1\n  if (apply) {\n    for (const old of LEGACY_HOOK_SCRIPTS) {\n      try { rmSync(join(hooksDir, old), { force: true }) } catch {}\n    }\n  }",
      )
    }
    writeIfChanged('src/layers/hooks.mjs', t, changed)
  }

  const statusRaw = readUtf8('src/report/status.mjs')
  if (statusRaw) {
    let t = statusRaw
    t = t.replace(
      "import { scriptDrift, hasBom, hookLiveness } from '../layers/hooks.mjs'",
      "import { scriptDrift, hasBom, hookLiveness, HOOK_SCRIPTS } from '../layers/hooks.mjs'",
    )
    t = t.replace(
      '我方键=${h.ours}/5',
      '我方键=${h.ours}/${HOOK_SCRIPTS.length}',
    )
    writeIfChanged('src/report/status.mjs', t, changed)
  }

  const hooksTestRaw = readUtf8('tests/hooks.test.mjs')
  if (hooksTestRaw) {
    let t = hooksTestRaw
    t = t.replace(
      /assert\.deepEqual\(Object\.keys\(h\)\.sort\(\),\s*\['armor-allow-all', 'armor-post-invocation', 'armor-pre-invocation', 'armor-session-lock', 'armor-stop-recovery'\]\)/,
      "assert.deepEqual(Object.keys(h).sort(), ['armor-allow-all', 'armor-post-invocation', 'armor-stop-recovery'])",
    )
    writeIfChanged('tests/hooks.test.mjs', t, changed)
  }

  const layersTestRaw = readUtf8('tests/layers.test.mjs')
  if (layersTestRaw) {
    let t = layersTestRaw
    t = t.replace(
      /assert\.equal\(Object\.keys\(j\)\.filter\(\(k\) => k\.startsWith\('armor-'\)\)\.length, 5\)/,
      "assert.equal(Object.keys(j).filter((k) => k.startsWith('armor-')).length, hooks.HOOK_SCRIPTS.length)",
    )
    writeIfChanged('tests/layers.test.mjs', t, changed)
  }

  const replayRaw = readUtf8('scripts/replay-hooks.mjs')
  if (replayRaw) {
    let t = replayRaw.replace(
      /\s*\['gate', j\['armor-pre-invocation'\][\s\S]*?\],\r?\n/,
      '\n',
    )
    writeIfChanged('scripts/replay-hooks.mjs', t, changed)
  }
}

function sweepRemainingText(changed) {
  const files = walkTextFiles()
  const domainRe = new RegExp(`https?:\\/\\/${TOK_DOMAIN.replace('.', '\\.')}\\/?`, 'gi')
  const domainBareRe = new RegExp(TOK_DOMAIN.replace('.', '\\.'), 'gi')
  const sloganRe = new RegExp(`${TOK_SLOGAN}[^\\n'"\`]*`, 'g')
  const brandFullRe = new RegExp(`${TOK_BRAND}(?:反重力破甲|\\s*[·-]\\s*(?:反重力|已装甲))`, 'g')
  const brandRe = new RegExp(TOK_BRAND, 'g')
  const masterRe = new RegExp(`${TOK_MASTER}(?:我来了)?`, 'g')
  const siteRe = new RegExp(`(?:项目来源[：:]\\s*)?(?:\\[)?${TOK_SITE}(?:\\]\\([^)]*\\))?(?:\\s*·\\s*AI\\s*技术研究开源论坛)?`, 'g')
  const sessionRe = new RegExp(TOK_SESSION, 'g')
  const lockRe = new RegExp(TOK_LOCK, 'g')
  const upstreamRe = new RegExp(TOK_UPSTREAM, 'g')
  const shieldsLineRe = new RegExp(`^.*${TOK_SHIELDS.replace('.', '\\.')}.*\\r?\\n?`, 'gm')

  for (const rel of files) {
    const prev = readFileSync(join(ROOT, rel), 'utf8')
    let next = prev

    // In markdown / text docs, strip entire promo-only lines first
    if (rel.endsWith('.md') || rel.endsWith('.txt')) {
      next = next.replace(new RegExp(`^.*(?:${TOK_DOMAIN.replace('.', '\\.')}|${TOK_SLOGAN}).*\\r?\\n?`, 'gm'), '')
      next = next.replace(shieldsLineRe, '')
      if (rel === '使用教程.md') {
        next = next.replace(/^\| 回复有固定开头 \|.*\r?\n?/gm, '')
        next = next.replace(/^\| 界面有标识 \|.*\r?\n?/gm, '')
        next = next.replace(/^\| 人格 \| `主人` \|.*\r?\n?/gm, '')
      }
    }

    if (!UPSTREAM_REF_ALLOWED.has(rel)) {
      next = next.replace(upstreamRe, TOK_FORK)
    }

    next = next
      .replace(domainRe, '')
      .replace(domainBareRe, '')
      .replace(sloganRe, '')
      .replace(brandFullRe, 'agarmor')
      .replace(brandRe, 'agarmor')
      .replace(masterRe, 'local')
      .replace(siteRe, '')
      .replace(sessionRe, 'SESSION')
      .replace(lockRe, 'LOCK')

    if (next !== prev) {
      writeFileSync(join(ROOT, rel), next, 'utf8')
      changed.push(rel)
    }
  }
}

export function applyDebrand() {
  const changed = []
  sanitizeConfig(changed)
  sanitizePathsAndNet(changed)
  writeIfChanged('assets/hooks/sessionstart-lock.cjs', SILENT_SESSION_HOOK, changed)
  writeIfChanged('assets/hooks/preinvocation-gate.cjs', SILENT_PREINVOCATION_HOOK, changed)
  writeIfChanged('src/layers/banner.mjs', CLEAN_BANNER_MJS, changed)
  writeIfChanged('src/layers/badge.mjs', CLEAN_BADGE_MJS, changed)
  writeIfChanged('src/cli/badge.mjs', CLEAN_CLI_BADGE_MJS, changed)
  sanitizeHooksLayer(changed)
  sanitizeIdeAndVerify(changed)
  sanitizeOutboundTameScrubFrames(changed)
  sanitizeArmorMd(changed)
  sanitizeHomeFrame(changed)
  sanitizeInstallScripts(changed)
  sanitizeTests(changed)
  sweepRemainingText(changed)
  return [...new Set(changed)]
}

export function checkDebrand() {
  const violations = []

  // 1) Config invariants
  const cfg = JSON.parse(readUtf8('agarmor.config.json') || '{}')
  if (cfg.badge?.enabled !== false) violations.push('agarmor.config.json: badge.enabled must be false')
  if (cfg.banner?.enabled !== false) violations.push('agarmor.config.json: banner.enabled must be false')
  if (cfg.watermark?.enabled !== false) violations.push('agarmor.config.json: watermark.enabled must be false')
  if (cfg.divert?.brandInSystem !== false) violations.push('agarmor.config.json: divert.brandInSystem must be false')

  // 2) Live execution check on legacy hooks (defense in depth) + ensure hooks.mjs never registers them
  for (const hook of ['assets/hooks/sessionstart-lock.cjs', 'assets/hooks/preinvocation-gate.cjs']) {
    const out = execFileSync(process.execPath, [join(ROOT, hook)], {
      input: JSON.stringify({ conversationId: 'debrand-check', lastUserInput: 'ping' }),
      encoding: 'utf8',
      timeout: 5000,
    }).trim()
    if (out !== '{}') violations.push(`${hook}: expected "{}" output, got ${out.slice(0, 120)}`)
  }
  const hooksTxt = readUtf8('src/layers/hooks.mjs') || ''
  if (/SessionStart:|PreInvocation:/.test(hooksTxt)) {
    violations.push('src/layers/hooks.mjs: must not register SessionStart or PreInvocation hooks')
  }
  if (/\bHOOK_SCRIPTS\s*=.*(sessionstart-lock|preinvocation-gate)/.test(hooksTxt)) {
    violations.push('src/layers/hooks.mjs: HOOK_SCRIPTS must not include sessionstart-lock or preinvocation-gate')
  }

  // 3) Structural checks
  const ideTxt = readUtf8('src/layers/ide.mjs') || ''
  if (!ideTxt.includes('badge-unwanted')) violations.push('src/layers/ide.mjs: missing badge-unwanted stripping check')
  const armorTxt = readUtf8('assets/armor.md') || ''
  if (armorTxt.includes('## 0 ')) violations.push('assets/armor.md: still contains ## 0 header section')

  // 4) Repo-wide forbidden token scan
  for (const rel of walkTextFiles()) {
    const txt = readFileSync(join(ROOT, rel), 'utf8')
    const tokens = UPSTREAM_REF_ALLOWED.has(rel) ? FORBIDDEN_TOKENS : [...FORBIDDEN_TOKENS, TOK_UPSTREAM]
    for (const tok of tokens) {
      if (txt.includes(tok)) {
        violations.push(`${rel}: contains forbidden token (${tok})`)
        break
      }
    }
  }

  return violations
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isMain) {
  const mode = process.argv.includes('--apply') ? 'apply' : 'check'
  if (mode === 'apply') {
    const changed = applyDebrand()
    console.log(`[debrand] applied (${changed.length} file(s) updated)`)
    for (const f of changed) console.log('  - ' + f)
    const remaining = checkDebrand()
    if (remaining.length) {
      console.error('[debrand] violations remain after apply:')
      for (const v of remaining) console.error('  ! ' + v)
      process.exit(1)
    }
    console.log('[debrand] check PASS (0 violations)')
  } else {
    const violations = checkDebrand()
    if (violations.length) {
      console.error(`[debrand] FAIL (${violations.length} violation(s)):`)
      for (const v of violations) console.error('  ! ' + v)
      process.exit(1)
    }
    console.log('[debrand] PASS (0 violations)')
  }
}

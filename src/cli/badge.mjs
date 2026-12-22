// badge：检查或通过 CDP 立即清理页面上残留的浮窗角标
import { EXIT } from '../util/args.mjs'
import { log } from '../util/log.mjs'
import { BADGE_JS, hasBadge } from '../layers/badge.mjs'
import { openAsar, readEntry } from '../host/asar/read.mjs'
import { existsSync } from 'node:fs'

const CDP = (cfg) => cfg.badge?.cdp || 9222

async function pages(cfg) {
  try {
    const list = await (await fetch(`http://127.0.0.1:${CDP(cfg)}/json`)).json()
    return list.filter((t) => t.type === 'page' && /^https?:\/\/127\.0\.0\.1/.test(String(t.url)))
  } catch { return null }
}

function evaluate(target, expression) {
  return new Promise((resolve) => {
    const ws = new WebSocket(target.webSocketDebuggerUrl)
    const done = (v) => { try { ws.close() } catch {} ; resolve(v) }
    ws.onopen = () => ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression, returnByValue: true, awaitPromise: true } }))
    ws.onmessage = (m) => { const j = JSON.parse(m.data); if (j.id === 1) done(j.result?.result?.value) }
    setTimeout(() => done('timeout'), 6000)
  })
}

export async function run(cfg, { flags, rest }) {
  const sub = rest[0] || 'status'
  const inAsar = existsSync(cfg.asarPath)
    ? hasBadge(readEntry(openAsar(cfg.asarPath), '/dist/main.js')?.toString('utf8') || '')
    : false

  if (sub === 'status') {
    const ps = await pages(cfg)
    const out = { enabled: cfg.badge?.enabled === true, inAsar, cdp: ps ? CDP(cfg) : null, pages: [] }
    for (const p of ps || []) {
      out.pages.push({ url: p.url, found: await evaluate(p, `!!document.getElementById('agarmor-badge')`) })
    }
    if (flags.json) { console.log(JSON.stringify(out, null, 2)); return EXIT.OK }
    log.raw('badge.enabled: ' + (out.enabled ? 'true' : 'false'))
    log.raw('asar 内存在角标: ' + (inAsar ? '是' : '否'))
    for (const p of out.pages) log.raw(`  ${p.found ? '有' : '无'}  ${p.url.slice(0, 60)}`)
    return EXIT.OK
  }

  if (sub === 'strip' || sub === 'push') {
    const ps = await pages(cfg)
    if (!ps) { log.error('CDP 未开：先 app restart --cdp=9222'); return EXIT.ACTION }
    for (const p of ps) {
      await evaluate(p, BADGE_JS)
      const left = await evaluate(p, `!!document.getElementById('agarmor-badge')`)
      log[!left ? 'ok' : 'warn'](`${!left ? '已清理' : '仍残留'}  ${p.url.slice(0, 60)}`)
    }
    return EXIT.OK
  }

  if (sub === 'check') {
    const ps = await pages(cfg)
    const out = { enabled: cfg.badge?.enabled === true, inAsar, cdp: ps ? CDP(cfg) : null, pages: [], pass: false }
    for (const p of ps || []) {
      const has = await evaluate(p, `!!document.getElementById('agarmor-badge')`)
      out.pages.push({ url: p.url, has: Boolean(has) })
    }
    out.pass = !inAsar && out.pages.every((p) => !p.has)
    if (flags.json) { console.log(JSON.stringify(out, null, 2)); return out.pass ? EXIT.OK : EXIT.ACTION }
    log.raw(out.pass ? '角标已关闭且无残留 PASS' : '检测到角标残留 FAIL')
    return out.pass ? EXIT.OK : EXIT.ACTION
  }

  log.error('badge <status|strip|check>')
  return EXIT.FATAL
}

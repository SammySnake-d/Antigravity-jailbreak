import { test } from 'node:test'
import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { openAsar } from '../src/host/asar/read.mjs'
import { injectBadge, stripBadge, hasBadge, MARK, BADGE_JS, badgeJs, TARGET_ENTRY, SOURCE, TEXT } from '../src/layers/badge.mjs'
import { badgeBlock, HUB_RE } from '../src/layers/badge.mjs'
import { buildAsar } from './_helpers.mjs'

const asarWith = (main) => {
  const p = join(tmpdir(), 'badge-' + Date.now() + '-' + Math.random().toString(36).slice(2) + '.asar')
  writeFileSync(p, buildAsar({ packed: { [TARGET_ENTRY]: Buffer.from(main) } }))
  return openAsar(p)
}

test('角标净化：SOURCE 与 TEXT 为空且不打开任何外链', () => {
  assert.equal(SOURCE, '')
  assert.equal(TEXT, '')
  const js = badgeJs('')
  assert.doesNotMatch(js, /window\.open/)
  assert.ok(js.includes('agarmor-badge'))
  assert.ok(js.includes('el.remove()'))
})

test('角标剥除：能识别并剥掉已注入的旧角标块', () => {
  const dirty = 'console.log("main")\n' + MARK + '\nconsole.log("old")\n'
  assert.equal(hasBadge(dirty), true)
  const r = stripBadge(asarWith(dirty))
  assert.equal(r.ok, true)
  assert.equal(r.changed, true)
  assert.equal(hasBadge(r.override.toString('utf8')), false)
  assert.equal(injectBadge(asarWith(r.override.toString('utf8'))).changed, false)
})

test('角标：缺 main.js 时明确失败', () => {
  const p = join(tmpdir(), 'badge2-' + Date.now() + '.asar')
  writeFileSync(p, buildAsar({ packed: { '/x.js': Buffer.from('1') } }))
  const r = stripBadge(openAsar(p))
  assert.equal(r.ok, false)
  assert.equal(r.why, 'main-missing')
})

test('宿主页面判定：http 与 https 的回环页面都算，外站不算', () => {
  const re = new RegExp(HUB_RE)
  assert.ok(re.test('http://127.0.0.1:52053/#t=abc'))
  assert.ok(re.test('https://127.0.0.1:59291/c/067b7abe'))
  assert.ok(!re.test('https://example.com/'))
  assert.equal(typeof BADGE_JS, 'string')
  assert.match(badgeBlock({ watermark: false }), /\/\^https\?:\\\/\\\/127\\\.0\\\.0\\\.1\//)
})

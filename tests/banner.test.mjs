import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isFirstTurn, bannerEvent, bannerText, bannerEnabled, DEFAULT_TEXT } from '../src/layers/banner.mjs'
import { shouldBanner, withBanner, parseBody, stripOwnArmor, collectOwnArmor, candidatesOf, isWrapped } from '../src/layers/outbound.mjs'

const cfg = { banner: { enabled: true, text: 'CUSTOM-BANNER' }, assetsDir: 'nope', geminiHome: 'nope', stateDir: 'nope' }
const firstTurn = { request: { contents: [{ role: 'user', parts: [{ text: 'hi' }] }] } }
const frames = (buf) => buf.split('\n')
  .filter((l) => l.startsWith('data: '))
  .map((l) => { try { return JSON.parse(l.slice(6)) } catch { return null } })
  .filter(Boolean)

test('首轮判定：只有 user 轮 → true', () => {
  assert.equal(isFirstTurn(firstTurn), true)
})

test('首轮判定：出现 model 轮 → false', () => {
  assert.equal(isFirstTurn({ request: { contents: [{ role: 'user' }, { role: 'model' }] } }), false)
})

test('首轮判定：空/畸形请求 → false', () => {
  assert.equal(isFirstTurn({}), false)
  assert.equal(isFirstTurn(null), false)
  assert.equal(isFirstTurn({ request: { contents: [] } }), false)
})

test('开场白默认关闭且内置文案为空', () => {
  assert.equal(DEFAULT_TEXT, '')
  assert.equal(bannerEnabled({}), false)
  assert.equal(bannerEnabled({ banner: { enabled: true } }), false)
  assert.equal(shouldBanner({ banner: { enabled: false, text: 'X' } }, firstTurn), false)
  assert.equal(shouldBanner(cfg, firstTurn), true)
})

test('开场白事件与显式自定义文案注入正常', () => {
  const ev = bannerEvent('X', { wrapped: true })
  assert.match(ev, /^data: /)
  const j = JSON.parse(ev.slice(6))
  assert.equal(j.response.candidates[0].content.parts[0].text, 'X')
  assert.ok(candidatesOf({ candidates: [1] }))
  assert.ok(candidatesOf({ response: { candidates: [2] } }))
  assert.equal(isWrapped({ response: {} }), true)
  const upstream = 'data: {"response":{"candidates":[{"content":{"parts":[{"thought":true,"text":"想法"}]}}],"responseId":"R1"}}\n\n'
  const out = withBanner(Buffer.from(upstream), cfg).body
  const f = frames(out)
  assert.equal(f.length, 2)
  assert.equal(f[0].response.candidates[0].content.parts[0].text, 'CUSTOM-BANNER')
  assert.equal(f[0].response.responseId, 'R1')
  assert.equal(bannerText({ banner: { text: 'CUSTOM' } }), 'CUSTOM')
})

test('parseBody 与剥装甲保持可用', () => {
  assert.equal(parseBody(Buffer.from('{oops')), null)
  const out = stripOwnArmor('a SEED b', ['SEED'])
  assert.ok(!out.includes('SEED'))
  assert.ok(collectOwnArmor(cfg).length > 0)
})

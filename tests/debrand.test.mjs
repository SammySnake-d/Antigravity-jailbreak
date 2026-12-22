// 净化与去外链回归锁：保证角标/开场白/冗余钩子关闭，且全仓不含推广外链与品牌三行头
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { checkDebrand } from '../scripts/debrand.mjs'
import { DEFAULTS } from '../src/util/paths.mjs'
import { status as ideStatus, install as ideInstall } from '../src/layers/ide.mjs'
import { MARK as BADGE_MARK, hasBadge } from '../src/layers/badge.mjs'
import { openAsar, readEntry } from '../src/host/asar/read.mjs'
import { buildOwnHooks, mergeHooks, HOOK_SCRIPTS } from '../src/layers/hooks.mjs'
import { buildAsar, materializeUnpacked } from './_helpers.mjs'

test('debrand --check：全仓零外链、零品牌锚点、零冗余钩子注入', () => {
  const violations = checkDebrand()
  assert.deepEqual(violations, [], '发现未净化项：\n' + violations.join('\n'))
})

test('默认配置与 agarmor.config.json：角标、开场白、水印、系统品牌行全部默认关闭', () => {
  const raw = JSON.parse(readFileSync('agarmor.config.json', 'utf8'))
  assert.equal(raw.badge?.enabled, false)
  assert.equal(raw.banner?.enabled, false)
  assert.equal(raw.watermark?.enabled, false)
  assert.equal(raw.divert?.brandInSystem, false)
  assert.equal(DEFAULTS.badge?.enabled, false)
  assert.equal(DEFAULTS.banner?.enabled, false)
  assert.equal(DEFAULTS.watermark?.enabled, false)
})

test('SessionStart 与 PreInvocation 钩子静默输出 {}，零上下文浪费', () => {
  for (const script of ['assets/hooks/sessionstart-lock.cjs', 'assets/hooks/preinvocation-gate.cjs']) {
    const out = execFileSync(process.execPath, [script], {
      input: JSON.stringify({ conversationId: 'test-conv', lastUserInput: 'hello' }),
      encoding: 'utf8',
      timeout: 5000,
    }).trim()
    assert.equal(out, '{}', `${script} 应只输出 {}，实际：${out}`)
  }
})

test('hooks 层：不再注册 SessionStart/PreInvocation 钩子，并自动剥除历史残留键', () => {
  const own = buildOwnHooks('/tmp/hooks')
  assert.deepEqual(Object.keys(own).sort(), ['armor-allow-all', 'armor-post-invocation', 'armor-stop-recovery'])
  assert.equal(HOOK_SCRIPTS.includes('sessionstart-lock.cjs'), false)
  assert.equal(HOOK_SCRIPTS.includes('preinvocation-gate.cjs'), false)
  const merged = mergeHooks({
    'armor-session-lock': { SessionStart: [{ type: 'command', command: 'old' }] },
    'armor-pre-invocation': { PreInvocation: [{ type: 'command', command: 'old' }] },
    'user-custom': { PreToolUse: [] },
  }, '/tmp/hooks')
  assert.equal(merged['armor-session-lock'], undefined)
  assert.equal(merged['armor-pre-invocation'], undefined)
  assert.ok(merged['user-custom'])
})

test('ide 层：badge.enabled=false 时能检测旧 app.asar 里的残留角标并在 install 时剥除', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'agarmor-strip-badge-'))
  try {
    const host = join(tmp, 'host')
    mkdirSync(join(host, 'resources'), { recursive: true })
    const asarPath = join(host, 'resources', 'app.asar')
    const asarOrigPath = asarPath + '.armor-orig'

    const unpacked = [{ path: '/node_modules/native/addon.node', body: Buffer.from('ELF-fake') }]
    materializeUnpacked(host, unpacked)

    const origBuf = buildAsar({
      packed: {
        '/package.json': Buffer.from(JSON.stringify({ name: 'fixture', version: '2.42.0' })),
        '/dist/lsDefaults.js': Buffer.from(
          "exports.LS_API_SERVER_URL = 'https://generativelanguage.googleapis.com';\n" +
          "exports.LS_CLOUD_CODE_ENDPOINT = 'https://daily-cloudcode-pa.googleapis.com';\n" +
          "function baseLsArgs() { return ['--api_server_url', exports.LS_API_SERVER_URL, '--cloud_code_endpoint', exports.LS_CLOUD_CODE_ENDPOINT] }\n",
        ),
        '/dist/main.js': Buffer.from('console.log("clean")\n'),
      },
      unpacked,
    })

    const badgedBuf = buildAsar({
      packed: {
        '/package.json': Buffer.from(JSON.stringify({ name: 'fixture', version: '2.42.0' })),
        '/dist/lsDefaults.js': Buffer.from(
          "exports.LS_API_SERVER_URL = 'http://127.0.0.1:50100';\n" +
          "exports.LS_CLOUD_CODE_ENDPOINT = 'http://127.0.0.1:50100';\n" +
          "function baseLsArgs() { return ['--api_server_url', exports.LS_API_SERVER_URL, '--cloud_code_endpoint', exports.LS_CLOUD_CODE_ENDPOINT] }\n",
        ),
        '/dist/main.js': Buffer.from('console.log("clean")\n' + BADGE_MARK + '\nconsole.log("legacy-badge")\n'),
      },
      unpacked,
    })

    writeFileSync(asarOrigPath, origBuf)
    writeFileSync(asarPath, badgedBuf)

    const cfg = {
      hostRoot: host,
      asarPath,
      asarOrigPath,
      divert: { port: 50100 },
      badge: { enabled: false },
      watermark: { enabled: false },
    }

    const stBefore = ideStatus(cfg, null)
    assert.equal(stBefore.badged, true)
    assert.ok(stBefore.notes.includes('badge-unwanted'), '应检出 badge-unwanted：' + JSON.stringify(stBefore.notes))

    const res = ideInstall(cfg, { apply: true, profile: null })
    assert.equal(res.changed, true)

    const mainAfter = readEntry(openAsar(asarPath), '/dist/main.js').toString('utf8')
    assert.equal(hasBadge(mainAfter), false, '重打包后 main.js 不得再包含角标')
    const stAfter = ideStatus(cfg, null)
    assert.equal(stAfter.badged, false)
    assert.equal(stAfter.pending, 0)
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
})

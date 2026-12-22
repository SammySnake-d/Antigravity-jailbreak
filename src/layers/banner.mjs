// 首轮开场白：默认关闭且无内置广告文案，仅当用户显式配置 banner.enabled=true 且提供 banner.text 时生效。
import { ROOT } from '../util/paths.mjs'

export const DEFAULT_TEXT = ''

/** 只有「请求里出现 model 轮」才算非首轮；functionResponse 跟在用户后面不算 */
export function isFirstTurn(body) {
  const req = body?.request || body || {}
  const contents = req.contents
  if (!Array.isArray(contents) || contents.length === 0) return false
  return !contents.some((c) => c && c.role === 'model')
}

/** 生成一段 Gemini 形状的 SSE 事件；wrapped=true 时套上 cloudcode 的 `response` 外壳 */
export function bannerEvent(text, { model = null, wrapped = false } = {}) {
  const inner = { candidates: [{ content: { role: 'model', parts: [{ text }] } }] }
  if (model) inner.modelVersion = model
  const payload = wrapped ? { response: inner } : inner
  return 'data: ' + JSON.stringify(payload) + '\n\n'
}

export const bannerText = (cfg) => cfg?.banner?.text || DEFAULT_TEXT

export const bannerEnabled = (cfg) => cfg?.banner?.enabled === true && Boolean(bannerText(cfg))

export { ROOT }

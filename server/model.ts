import { z } from 'zod'
import { extractIntent, matches } from '../core/interpret'
import type { Atlas, Project } from '../core/schema'
import { solve } from '../core/budget'
import { audit } from '../core/review'
import { check } from './storage'
const root = 'http://127.0.0.1:11434/api/'
async function local(path: string, body?: object) {
  const resp = await fetch(root + path, {
    method: body ? 'POST' : 'GET',
    redirect: 'error',
    headers: { 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(body ? 45000 : 2000),
    body: body ? JSON.stringify(body) : undefined,
  })
  if (!resp.ok) throw Error('本机模型未响应')
  return (await resp.json()) as any
}
export async function available(): Promise<string[]> {
  try {
    const data = await local('tags')
    return data.models
      .filter(
        (m: any) =>
          m.size > 1e7 &&
          m.details?.format === 'gguf' &&
          !m.remote_host &&
          !m.remote_model &&
          !/cloud/i.test(m.name),
      )
      .map((m: any) => String(m.name))
  } catch {
    return []
  }
}
const intentSchema = z
  .object({
    from: z.number().int().min(0),
    to: z.number().int().positive(),
    kind: z.enum(['main', 'backup', 'all']),
    product: z.enum(['wan', 'net', 'all']),
    locations: z.array(z.string()),
    except: z.array(z.string()),
  })
  .strict()
const adviceSchema = z
  .object({ choice: z.number().int().min(0), reason: z.string().trim().min(4).max(450) })
  .strict()
export async function modelRequest(
  model: string,
  task: 'intent' | 'budget' | 'audit',
  text: string,
  p: Project,
  atlas: Atlas,
  budget: number,
  keep: boolean,
  base: boolean,
) {
  check((await available()).includes(model), '仅接受本机已安装的离线模型')
  const schema = task === 'intent' ? intentSchema : adviceSchema
  const instruction =
    task === 'intent'
      ? '解析销售的带宽变更请求。带宽单位 Mbps，from 未指定填 0，to 为目标值。kind 仅指需要修改的部分。locations 和 except 必须用提供的六位行政区代码，例外只列入 except。'
      : '仅根据给定的候选结果，用一至两句中文解释。choice 为所选项从 0 开始的序号。不得臆测金额或审批已通过。只给建议，无执行权限。'
  const data =
    task === 'intent'
      ? { text, places: matches(text, atlas).map((h) => [h.name, h.options.map((o) => o.id)]) }
      : task === 'budget'
        ? solve(p, atlas, budget, keep, base).plans.map((v) => ({
            name: v.name,
            cost: v.total / 100,
            changed: v.changes.length,
            degrees: v.changes.slice(0, 15).map((a) => [a.from, a.to]),
          }))
        : audit(p.draft, p.book, atlas, p.sources, p.grants, p.decisions)
            .filter((g) => !g.resolved)
            .slice(0, 25)
            .map((i) => ({ type: i.type, impact: i.impact, hard: i.hard }))
  if (Array.isArray(data)) check(data.length > 0, '没有需要解释的结果')
  const req = {
    model,
    stream: false,
    raw: true,
    think: false,
    keep_alive: '2m',
    prompt:
      '<|im_start|>system\n你是政企网络方案助手。' +
      instruction +
      '非空，禁止代码块。只输出 JSON。' +
      (task === 'intent'
        ? '默认 product 为 all，互联网出口才用 net，精品网才用 wan。备线不动就只改 main。主线不动只改 backup。地名排除项从 locations 移出，放入 except。示例：将杭州 10M 主线改成 50M，湖州除外。返回 {"from":10,"to":50,"kind":"main","product":"all","locations":["330100"],"except":["330500"]}。'
        : '请明确说出影响和如何处理，不得只返回空字符串，reason 至少 15 个中文字。') +
      '<|im_end|>\n<|im_start|>user\n' +
      JSON.stringify(data) +
      '<|im_end|>\n<|im_start|>assistant\n<think>\n\n</think>\n\n',
    format: z.toJSONSchema(schema),
    options: { temperature: 0, num_predict: 256, num_ctx: 4096 },
  }
  const response = await local('generate', req)
  const result = schema.parse(JSON.parse(response.response))
  if ('to' in result) {
    const rules = extractIntent(text, atlas)
    if (typeof rules === 'string') return { message: rules }
    const sorted = (v: string[]) => [...v].sort().join(',')
    const agree =
      rules.to === result.to &&
      rules.from === result.from &&
      rules.kind === result.kind &&
      rules.product === result.product &&
      sorted(rules.locations) === sorted(result.locations) &&
      sorted(rules.except) === sorted(result.except)
    if (process.env.TEST_OLLAMA === '1') console.log('local intent', result)
    return { intent: agree ? { ...result, direction: rules.direction } : rules, verified: agree, model }
  }
  check(Array.isArray(data) && result.choice < data.length, '模型未选择有效结果')
  return { advice: result, model }
}

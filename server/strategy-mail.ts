// 策略表现提醒邮件正文：纯函数，只收已筛选的非空事件，不读环境、不读本机数据。
// 同一策略的多个原因归并为一段；账本正式前推不成立 > 触发表现预警 > 已解除。
import type { StrategyEvent } from '../src/features/strategy-health/pushTypes.js'
import { LIMITS } from '../src/features/strategy-health/alertTypes.js'

type Fail = { label: string; asOf: string }
type Group = { id: string; name: string; failed: Fail[]; active: Extract<StrategyEvent, { kind: 'behind' | 'drawdown' }>[]; released: Extract<StrategyEvent, { kind: 'behind' | 'drawdown' }>[] }

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')
const trim = (site: string): string => site.replace(/\/+$/, '')
/** 小数比例 → 带符号百分数；behind 单位为百分点，drawdown 为百分比 */
const num = (v: number): string => {
  const x = Math.abs(v * 100)
  if (x > 0 && x.toFixed(2) === '0.00') return '不足 0.01'
  return `${v < 0 ? '−' : v > 0 ? '+' : ''}${x.toFixed(2)}`
}
const unit = (k: 'behind' | 'drawdown'): string => (k === 'behind' ? '个百分点' : '%')
const kindName = (k: 'behind' | 'drawdown'): string => (k === 'behind' ? '落后基准' : '回撤')
const detailUrl = (site: string, id: string): string => `${trim(site)}/invest/strategy-health?strategy=${encodeURIComponent(id)}#health-${encodeURIComponent(id)}`
const recapUrl = (site: string): string => `${trim(site)}/invest/strategy-health?view=recap#health-report`

function group(events: readonly StrategyEvent[]): Group[] {
  const map = new Map<string, Group>()
  for (const e of events) {
    let g = map.get(e.id)
    if (!g) { g = { id: e.id, name: e.name, failed: [], active: [], released: [] }; map.set(e.id, g) }
    if (e.kind === 'failed') { if (!g.failed.some(f => f.label === e.label && f.asOf === e.asOf)) g.failed.push({ label: e.label, asOf: e.asOf }) }
    else (e.ended === null ? g.active : g.released).push(e)
  }
  return [...map.values()]
}

const LIMIT_TEXT = { behind: `${LIMITS.behind * 100} 个百分点`, drawdown: `${LIMITS.drawdown * 100}%` } as const
/** 首次幅度达线才是幅度触发，否则是持续满 LIMITS.days 自然日触发 */
const trigger = (e: { kind: 'behind' | 'drawdown'; triggerValue: number }): string =>
  e.triggerValue <= -LIMITS[e.kind] + 1e-12 ? `幅度达到 ${LIMIT_TEXT[e.kind]}` : `持续满 ${LIMITS.days} 个自然日，触发时幅度未达 ${LIMIT_TEXT[e.kind]}`
const ref = (e: { kind: 'behind' | 'drawdown'; benchmark: string; anchor: string }): string =>
  e.kind === 'behind' ? `对照${e.benchmark}，起算 ${e.anchor}` : `对照自身前高，起算 ${e.anchor}`
/** 失败原因里已带「前推不成立」时不再重复 */
const failText = (f: Fail): string => {
  const t = f.label.replace(/账本正式前推不成立|前推不成立/g, '').replace(/[：:；;]/g, '，').replace(/^[\s·，。、：:；;（(）)-]+|[\s·，。、：:；;（(）)-]+$/g, '')
  return `【账本正式前推不成立】${t ? `${t}，` : ''}结果日期 ${f.asOf}`
}

/** 每个原因一行（纯文本），正式判定在前；已解除不展示 current（解除时 current 可能为 0，不是实际收益） */
function lines(g: Group): string[] {
  const out: string[] = []
  for (const f of g.failed) out.push(failText(f))
  for (const e of g.active) out.push(`【触发表现预警】${kindName(e.kind)}，${trigger(e)}，${e.triggered} 触发，触发时 ${num(e.triggerValue)}${unit(e.kind)}，最近 ${num(e.current)}${unit(e.kind)}，观测 ${e.asOf}，${ref(e)}。仅提示复核`)
  for (const e of g.released) out.push(`【已解除】${kindName(e.kind)}，${trigger(e)}，${e.triggered} 触发，${e.ended} 解除，触发时 ${num(e.triggerValue)}${unit(e.kind)}，观测 ${e.asOf}，${ref(e)}`)
  return out
}

export function composeStrategyMail(events: readonly StrategyEvent[], site: string, today: string): { subject: string; text: string; html: string } {
  const groups = group(events)
  const failedN = groups.filter(g => g.failed.length).length
  const warnN = groups.filter(g => g.active.length).length
  const relN = groups.filter(g => g.released.length).length
  const parts = [failedN && `前推不成立 ${failedN}`, warnN && `表现预警 ${warnN}`, relN && `已解除 ${relN}`].filter(Boolean)
  const subject = `策略表现提醒 ${today} ${parts.join('、')}（共 ${groups.length} 个策略）`
  const note = '落后单位为百分点，回撤为百分比。预警只提示复核，正式结论看前推账本。请独立核查后再做决策。'

  const text = [
    `策略表现提醒 ${today}`, '',
    ...groups.flatMap(g => [`■ ${g.name}`, ...lines(g).map(l => `  ${l}`), `  详情 ${detailUrl(site, g.id)}`, '']),
    `复盘 ${recapUrl(site)}`, '', note,
  ].join('\n')

  const color = (l: string): string => (l.startsWith('【账本') ? '#b42318' : l.startsWith('【触发') ? '#b54708' : '#475467')
  const html = [
    `<div style="font-family:-apple-system,'PingFang SC',sans-serif;max-width:640px;margin:0 auto;color:#101828">`,
    `<h2 style="margin:0 0 12px">策略表现提醒 ${esc(today)}</h2>`,
    ...groups.map(g => [
      `<div style="border:1px solid #eaecf0;border-radius:8px;padding:10px 14px;margin:0 0 12px">`,
      `<div style="font-weight:600">${esc(g.name)}</div>`,
      ...lines(g).map(l => `<div style="margin-top:6px;color:${color(l)}">${esc(l)}</div>`),
      `<div style="margin-top:8px"><a href="${esc(detailUrl(site, g.id))}">查看详情</a></div>`,
      `</div>`,
    ].join('')),
    `<p><a href="${esc(recapUrl(site))}">查看复盘</a></p>`,
    `<p style="color:#667085;font-size:12px">${esc(note)}</p>`,
    `</div>`,
  ].join('')
  return { subject, text, html }
}

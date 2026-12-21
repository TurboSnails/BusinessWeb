import React from 'react'
import type { StrategySummary } from './types'

/** 排名卡自己的文字（研究版本、结果数字、出处），受限汇总块用 */
export interface RankCardText { name: string; ledger: string; numbers: string; source: string }

export const RESTRICTED_PREFIX = '受限数据只给汇总'
export const isRestricted = (pending: string | undefined): boolean => !!pending && pending.startsWith(RESTRICTED_PREFIX)

const pct = (v: number | null | undefined): string => (v == null ? '—' : `${(v * 100).toFixed(1)}%`)
/** 外部授权限制（如 AQR 管理期货收益只许发汇总）与研究缺口（还没有能画图的净值轨迹）分开写，别让人以为有数据却不让看 */
const isLicence = (reason: string): boolean => /AQR|授权|限制发布|限制逐月/.test(reason)

/** 受限数据的卡片：不给「买卖与仓位图」按钮、不发请求，只写为什么没有逐月图，并给一句结果摘要（详细数字在上方卡片） */
export function RestrictedSummary({ rankId, pending, card, summary }: { rankId: string; pending: string; card?: RankCardText; summary?: StrategySummary }): JSX.Element {
  const reason = pending.replace(/^受限数据只给汇总[：:]?/, '').trim()
  const licence = isLicence(reason)
  const rows: Array<[string, string]> = []
  if (card) rows.push(['研究版本', `${card.name}（${card.ledger}）`])
  if (summary) rows.push(['窗口', summary.windowLabel], ['年化 / 回撤', `${pct(summary.strategy.cagr)} / ${pct(summary.strategy.mdd)}；${summary.benchmark.label} ${pct(summary.benchmark.cagr)} / ${pct(summary.benchmark.mdd)}`])
  else if (card) rows.push([/年化/.test(card.numbers) ? '窗口与年化 / 回撤' : '结果摘要', card.numbers])
  rows.push([licence ? '为什么不画逐月图' : '为什么还没有逐月图', licence ? `${reason}。只发布汇总，不提供逐月持仓、买卖点和净值曲线。` : `${reason}。不是授权限制，是这条研究目前没有可画图的逐期轨迹，补齐后会加上。`])
  return (
    <section className="skl-restricted" aria-label={licence ? '受限数据汇总' : '暂无逐期轨迹'} data-testid={`kline-restricted-${rankId}`}>
      <h4 className="skl-restricted__title">{licence ? '只给汇总，不画逐月图' : '暂无逐期轨迹，先看文字数字'}</h4>
      <dl className="skl-quick">{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
    </section>
  )
}

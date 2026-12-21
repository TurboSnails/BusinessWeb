import React, { Suspense, useEffect, useRef, useState } from 'react'
import { loadKlineIndex } from './indexLoader'
import { RestrictedSummary, isRestricted, type RankCardText } from './RestrictedSummary'
import type { KlineIndex } from './types'
import './kline-entry.css'

const KlinePanel = React.lazy(() => import('./KlinePanel'))
const pct = (v: number | null): string => (v == null ? '—' : `${(v * 100).toFixed(1)}%`)
type RankData = KlineIndex['ranks'][string]

/** 读 index.json（只此一次请求）；没生成或读失败返回 null，页面照旧不显示入口 */
export function useKlineIndex(): KlineIndex | null {
  const [index, setIndex] = useState<KlineIndex | null>(null)
  useEffect(() => {
    const ctl = new AbortController()
    loadKlineIndex(ctl.signal).then(setIndex).catch(() => undefined)
    return () => ctl.abort()
  }, [])
  return index
}

const CHART_PARAM = 'chart'
export const chartFromUrl = (): string | null => (typeof window === 'undefined' ? null : new URLSearchParams(window.location.search).get(CHART_PARAM))
/** 把展开的卡写进 ?chart=<rankId>，保留其他参数；不新增历史条目 */
export function writeChartParam(rankId: string | null): void {
  if (typeof window === 'undefined') return
  const url = new URL(window.location.href)
  if (rankId) url.searchParams.set(CHART_PARAM, rankId); else url.searchParams.delete(CHART_PARAM)
  window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`)
}

/** 排名卡里的「四问速览 + 买卖与仓位图」入口；折叠时不挂载图表 chunk、不拉数据 */
export function KlineEntry({ rankId, data, open, onToggle, card }: { rankId: string; data: RankData | undefined; open: boolean; onToggle: () => void; card?: RankCardText }): JSX.Element | null {
  const [entryId, setEntryId] = useState<string | null>(null)
  const btn = useRef<HTMLButtonElement>(null)
  const was = useRef(open)
  // 收起后焦点回到按钮（面板卸载会带走焦点）
  useEffect(() => { if (was.current && !open) btn.current?.focus(); was.current = open }, [open])
  if (!data || (!data.entries.length && !data.pending)) return null
  // 受限数据：只给汇总说明块，没有按钮、不拉任何文件
  if (data.pending && isRestricted(data.pending)) return <RestrictedSummary rankId={rankId} pending={data.pending} card={card} summary={data.entries[0]?.summary} />
  const first = data.entries[0], s = first?.summary
  const panelId = `kline-panel-${rankId}`
  const none = s && s.strategy.cagr == null && s.benchmark.cagr == null
  const rows: Array<[string, string]> = s ? [
    ['规则', s.ruleText],
    ['结果（本图口径）', `${s.windowLabel}：${none ? '前推只有读数，尚无收益' : `年化 ${pct(s.strategy.cagr)} / 回撤 ${pct(s.strategy.mdd)}`}${s.tradeCount != null ? ` · 共 ${s.tradeCount} 笔` : ''}`],
    ['对照', `${s.benchmark.label}：年化 ${pct(s.benchmark.cagr)} / 回撤 ${pct(s.benchmark.mdd)}`],
    ['现在', `${s.current ?? '没有前推记录'}${s.currentAsOf ? `（截至 ${s.currentAsOf} 快照）` : ''}`],
  ] : []
  return (
    <section className="skl-entry" aria-label="买卖与仓位图" data-testid={`kline-entry-${rankId}`}>
      {s ? <dl className="skl-quick" data-testid={`kline-quick-${rankId}`}>{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl> : null}
      {data.pending ? <p className="skl-entry__pending" data-testid={`kline-pending-${rankId}`}>{first ? '其余部分' : '这张图'}暂时只给文字：{data.pending}</p> : null}
      {first ? <button ref={btn} type="button" className="skl-entry__btn" aria-expanded={open} aria-controls={panelId} onClick={onToggle} data-testid={`kline-toggle-${rankId}`}>{open ? '收起' : ''}买卖与仓位图</button> : null}
      {open && first ? (
        <div id={panelId} className="skl-entry__slot" data-testid={`kline-slot-${rankId}`}>
          <Suspense fallback={<div className="skl-skeleton" role="status" aria-label="正在加载图表" data-testid="kline-skeleton" />}>
            <KlinePanel rankId={rankId} entries={data.entries} entryId={entryId ?? first.entryId} picked={entryId != null} onEntry={setEntryId} />
          </Suspense>
        </div>
      ) : null}
    </section>
  )
}

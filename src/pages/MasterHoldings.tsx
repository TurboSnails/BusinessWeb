import React, { useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Callout, LoadError, Page, PageDataFreshness, loadErrorDetail, plainLoadReason } from '../components/ui'
import { companyDatasetMeta, loadCompanies, type Company } from '../data/companies'
import { hasCandidate } from '../features/candidates/store'
import { useCandidates } from '../features/candidates/useCandidates'
import CrossSummary from '../features/master-holdings/CrossSummary'
import { freshnessOf } from '../features/master-holdings/freshness'
import { useMasterHoldings } from '../features/master-holdings/load'
import MasterCards, { FRESHNESS_LABEL, GroupDates, fmtShares, todayLocal } from '../features/master-holdings/MasterCards'
import PicksTable from '../features/master-holdings/PicksTable'
import { buildPicks } from '../features/master-holdings/picks'
import type { MasterEntry, MasterHoldingsPayload } from '../features/master-holdings/types'
import { datasetFreshness, type DatasetMeta } from '../utils/datasetEnvelope'
import '../styles/master-holdings.css'

export const MASTER_HOLDINGS_NOTE =
  '13F 是季度快照：持仓只代表报告期末那一天，之后可能已经买卖；只含美股多头与上市期权，看不到期货、外汇、债券和空头。不是当前仓位，不构成买卖建议。'

type CompaniesState =
  | { state: 'loading' }
  | { state: 'error'; message: string }
  | { state: 'ok'; list: Company[]; priceDates: string[] }

const PICK_MARKETS = ['us', 'ndx', 'adr'] as const

function useUsCompanies(): CompaniesState {
  const [state, setState] = useState<CompaniesState>({ state: 'loading' })
  useEffect(() => {
    let alive = true
    Promise.all(PICK_MARKETS.map(market => loadCompanies(market))).then(
      lists => {
        if (!alive) return
        const priceDates = [...new Set(PICK_MARKETS.map(m => companyDatasetMeta(m)?.asOf).filter((d): d is string => !!d))].sort()
        setState({ state: 'ok', list: lists.flat(), priceDates })
      },
      (error: unknown) => { if (alive) setState({ state: 'error', message: error instanceof Error ? error.message : String(error) }) },
    )
    return () => { alive = false }
  }, [])
  return state
}

/** 只给选股排序看股票行：纯期权发行人（股数为 0）不进排序 */
function withStockRowsOnly(masters: MasterEntry[]): MasterEntry[] {
  return masters.map(m => ({ ...m, holdings: m.holdings.filter(row => row.shares > 0) }))
}

function latestOf(values: Array<string | null>): string | undefined {
  const sorted = values.filter((v): v is string => !!v).sort()
  return sorted[sorted.length - 1]
}

function earliestOf(values: Array<string | null>): string | undefined {
  return values.filter((v): v is string => !!v).sort()[0]
}

function ExampleLine({ data }: { data: MasterHoldingsPayload }): JSX.Element | null {
  const master = data.masters.find(m => m.slug === 'druckenmiller' && m.status !== 'no-filing')
    ?? data.masters.find(m => m.status !== 'no-filing' && m.holdings.length > 0)
  const top = master?.holdings.find(row => row.shares > 0 && row.ticker)
  if (!master || !top || !master.period) return null
  return (
    <p className="mh-head__example">
      例：{master.name}在 {master.period} 持有 {top.ticker} 约 {fmtShares(top.shares)}；之后有没有卖出，要等新一期 13F（{master.nextDeadline ?? '下一个截止日'} 前申报）才知道。
    </p>
  )
}

function FreshnessOverview({ data, today }: { data: MasterHoldingsPayload; today: string }): JSX.Element {
  const levels = data.masters.map(m => ({ m, level: freshnessOf(m, data.checkedAt, today).level }))
  const count = (level: keyof typeof FRESHNESS_LABEL): number => levels.filter(x => x.level === level).length
  const behind = levels.filter(x => x.level !== 'latest')
  return (
    <p className={`mh-overview${count('stale') ? ' mh-overview--stale' : ''}`}>
      <strong>新鲜度</strong> {FRESHNESS_LABEL.latest} {count('latest')} 位 · {FRESHNESS_LABEL.awaiting} {count('awaiting')} 位 · {FRESHNESS_LABEL.stale} {count('stale')} 位
      {behind.length > 0 && `（${behind.map(x => `${x.m.name}停在 ${x.m.period ?? '无申报'}，${FRESHNESS_LABEL[x.level]}`).join('；')}）`}
    </p>
  )
}

function Deceased({ data }: { data: MasterHoldingsPayload }): JSX.Element | null {
  if (!data.deceased.length) return null
  const byReason = new Map<string, string[]>()
  for (const d of data.deceased) byReason.set(d.reason, [...byReason.get(d.reason) ?? [], d.name])
  return (
    <p className="mh-deceased">
      {[...byReason.entries()].map(([reason, names]) => `${names.join('、')}：${reason}，所以不在表里。`).join(' ')}
    </p>
  )
}

function Loaded({ data, meta }: { data: MasterHoldingsPayload; meta: DatasetMeta }): JSX.Element {
  const today = todayLocal()
  const [params, setParams] = useSearchParams()
  const selected = params.get('master')
  const companies = useUsCompanies()
  const candidates = useCandidates(true)
  const scrolled = useRef(false)

  const valueMasters = useMemo(() => data.masters.filter(m => m.group === 'value' && m.status !== 'no-filing'), [data])
  const companyList = companies.state === 'ok' ? companies.list : null
  const picks = useMemo(() => {
    const list = companyList ?? []
    const lists = {
      us: new Set(list.filter(c => c.market === 'us').map(c => c.code)),
      ndx: new Set(list.filter(c => c.market === 'ndx').map(c => c.code)),
    }
    return buildPicks(withStockRowsOnly(data.masters), list, lists)
  }, [data, companyList])

  useEffect(() => {
    if (!selected || scrolled.current) return
    scrolled.current = true
    document.getElementById(`mh-master-${selected}`)?.scrollIntoView?.({ block: 'start' })
  }, [selected])

  const selectMaster = (slug: string): void => {
    const next = new URLSearchParams(params)
    next.set('master', slug)
    setParams(next, { replace: true })
  }

  const filed = data.masters.filter(m => m.status !== 'no-filing')
  const latestPeriod = latestOf(filed.map(m => m.period))
  const earliestPeriod = earliestOf(filed.map(m => m.period))
  const latestFiled = latestOf(filed.map(m => m.filedAt))
  const earliestNames = filed.filter(m => m.period === earliestPeriod).map(m => m.name).join('、')
  const nextPeriod = latestOf(filed.map(m => m.nextPeriod))
  const nextDeadline = latestOf(filed.map(m => m.nextDeadline))
  const priceNote = companies.state === 'ok'
    ? `站内评级与门槛价随公司库实时对接（行情日 ${companies.priceDates.join('、') || '未标注'}），和持仓真实日不是同一天。`
    : companies.state === 'error'
      ? `公司库暂时读不到（${companies.message}），站内评级与门槛价先不显示，全部按未研究排。`
      : '公司库加载中，站内评级与门槛价稍后补上。'

  return (
    <>
      <header className="page-head mh-head">
        <h1>大师持仓 · 13F 季度快照</h1>
        <p className="mh-head__sub">
          持仓真实日 {latestPeriod ?? '—'}{earliestPeriod && earliestPeriod !== latestPeriod ? `（最早一位停在 ${earliestPeriod}）` : ''}，最晚申报 {latestFiled ?? '—'}
        </p>
        <p className="mh-head__next">下一期：报告期末 {nextPeriod ?? '—'}，申报截止 {nextDeadline ?? '—'}（遇周末或联邦假日顺延）</p>
        <Callout tone="warn" className="mh-head__note">{MASTER_HOLDINGS_NOTE}</Callout>
        <ExampleLine data={data} />
      </header>

      <PageDataFreshness
        checkedAt={data.checkedAt}
        datasets={[{ label: earliestNames ? `最早一位（${earliestNames}）的持仓真实日` : '持仓真实日', freshness: datasetFreshness(meta) }]}
        note={companies.state === 'ok' && companies.priceDates.length ? `公司库行情日 ${companies.priceDates.join('、')}` : undefined}
      />
      <FreshnessOverview data={data} today={today} />
      <Deceased data={data} />

      <nav className="mh-nav" aria-label="页内目录">
        <a href="#mh-picks">① 优中选优</a>
        <a href="#mh-cross">② 跨大师汇总</a>
        <a href="#mh-masters">③ 每人持仓</a>
      </nav>

      <section className="mh-section" aria-labelledby="mh-picks">
        <h2 id="mh-picks">① 优中选优（价值组）</h2>
        <GroupDates masters={valueMasters} checkedAt={data.checkedAt} today={today} />
        <p className="mh-lead">{priceNote}</p>
        <PicksTable
          picks={picks}
          isCandidate={(market, code) => hasCandidate(candidates.items, market, code)}
          onToggle={candidates.toggle}
        />
        {candidates.message && <p className="mh-lead" role="status">{candidates.message}</p>}
      </section>

      <section className="mh-section" aria-labelledby="mh-cross">
        <h2 id="mh-cross">② 跨大师汇总</h2>
        <CrossSummary masters={data.masters} checkedAt={data.checkedAt} today={today} />
      </section>

      <section className="mh-section" aria-labelledby="mh-masters">
        <h2 id="mh-masters">③ 每人持仓</h2>
        <p className="mh-lead">各人申报日不同，每张卡片写的是各自那一期的日期。点一位查看完整持仓、本季新进与清仓。</p>
        <MasterCards masters={data.masters} checkedAt={data.checkedAt} today={today} selected={selected} onSelect={selectMaster} />
      </section>
    </>
  )
}

/** 宏观大师页第三个页签「大师持仓」（/invest/macro-masters?view=holdings） */
export default function MasterHoldings({ tabs }: { tabs: React.ReactNode }): JSX.Element {
  const holdings = useMasterHoldings()
  return (
    <Page className="mh-page">
      {tabs}
      {holdings.state === 'loading' && <p className="mh-lead" role="status">大师持仓加载中……</p>}
      {holdings.state === 'error' && (
        <LoadError
          reason={plainLoadReason(holdings.message)}
          detail={loadErrorDetail(holdings.message)}
          onRetry={() => window.location.reload()}
        />
      )}
      {holdings.state === 'ok' && <Loaded data={holdings.data} meta={holdings.meta} />}
      <footer className="mh-footer" role="note">
        <p>数据来自 SEC EDGAR 的 13F-HR 申报，代码经 OpenFIGI 映射；映射不到的显示发行人名并标「代码待核」。</p>
      </footer>
    </Page>
  )
}

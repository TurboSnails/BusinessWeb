import React, { useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import PlainCard from '../components/PlainCard'
import PlainFold, { openFold } from '../components/PlainFold'
import { z } from 'zod'
import { Callout, LoadError, Page, PageDataFreshness, plainLoadReason } from '../components/ui'
import { companyDatasetMeta, loadCompanyListResult } from '../data/companies'
import type { ListCompany as Company } from '../data/companyList'
import { NDX_CODES } from '../data/ndx100'
import { hasCandidate } from '../features/candidates/store'
import { useCandidates } from '../features/candidates/useCandidates'
import CrossSummary from '../features/master-holdings/CrossSummary'
import { freshnessOf } from '../features/master-holdings/freshness'
import { useMasterHoldings } from '../features/master-holdings/load'
import MasterAllocation, { useSectorIndex } from '../features/master-holdings/MasterAllocation'
import MasterHero from '../features/master-holdings/MasterHero'
import MasterSwitcher from '../features/master-holdings/MasterSwitcher'
import MasterCards, { CHECK_FAILED_HINT, FRESHNESS_LABEL, GroupDates, MasterHeader, fmtShares, todayLocal } from '../features/master-holdings/MasterCards'
import PicksTable from '../features/master-holdings/PicksTable'
import { buildPicks } from '../features/master-holdings/picks'
import { crossPlain, holdingsCard, mastersPlain, picksPlain, type PriceState } from '../features/master-holdings/plain'
import type { MasterEntry, MasterHoldingsPayload } from '../features/master-holdings/types'
import { loadDataset } from '../utils/dataJson'
import type { DatasetMeta } from '../utils/datasetEnvelope'
import '../styles/master-holdings.css'

export const MASTER_HOLDINGS_NOTE =
  '13F 是季度快照：持仓只代表报告期末那一天，之后可能已经买卖；只含美股多头与上市期权，看不到期货、外汇、债券和空头。不是当前仓位，不构成买卖建议。'

type CompaniesState =
  | { state: 'loading' }
  | { state: 'error' }
  | { state: 'ok'; list: Company[]; dataDates: string[]; partial: boolean }

const PICK_MARKETS = ['us', 'ndx', 'adr'] as const

/** 读者只看白话；底层原因（文件路径、字段名）只进开发日志 */
function logDev(label: string, error: unknown): void {
  if (import.meta.env.DEV) console.warn(`[大师持仓] ${label}`, error)
}

function useUsCompanies(): CompaniesState {
  const [state, setState] = useState<CompaniesState>({ state: 'loading' })
  useEffect(() => {
    let alive = true
    // 公司库精简列表（data/list/{market}.json）：优中选优只读评级、情景价与行情锚点；列表不可用时自动回退全量
    Promise.all(PICK_MARKETS.map(market => loadCompanyListResult(market))).then(
      results => {
        if (!alive) return
        const dataDates = [...new Set(PICK_MARKETS.map(m => companyDatasetMeta(m)?.asOf).filter((d): d is string => !!d))].sort()
        results.filter(r => r.partial).forEach(r => logDev('公司库部分失败', r.error))
        setState({ state: 'ok', list: results.flatMap(r => r.list), dataDates, partial: results.some(r => r.partial) })
      },
      (error: unknown) => {
        logDev('公司库读取失败', error)
        if (alive) setState({ state: 'error' })
      },
    )
    return () => { alive = false }
  }, [])
  return state
}

const sp500Schema = z.object({ symbols: z.array(z.string()) })

/** 候选市场归属用独立的指数名单：标普 500 成分快照、纳指 100 名单；null 表示标普名单没读到 */
function useSp500(): Set<string> | null | 'loading' {
  const [state, setState] = useState<Set<string> | null | 'loading'>('loading')
  useEffect(() => {
    let alive = true
    loadDataset('sp500-members.json', sp500Schema).then(
      ({ data }) => { if (alive) setState(new Set(data.symbols)) },
      (error: unknown) => {
        logDev('标普名单读取失败', error)
        if (alive) setState(null)
      },
    )
    return () => { alive = false }
  }, [])
  return state
}

const NDX_SET = new Set(NDX_CODES)

function latestOf(values: Array<string | null>): string | undefined {
  const sorted = values.filter((v): v is string => !!v).sort()
  return sorted[sorted.length - 1]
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

/** 页首日期：同一报告期时一句话说清；混合季度只写最新一期与落后的人，各一次 */
function HeadDates({ data, today }: { data: MasterHoldingsPayload; today: string }): JSX.Element {
  const filed = data.masters.filter(m => m.status !== 'no-filing' && m.period)
  const missing = data.masters.filter(m => m.status === 'no-filing' || !m.period)
  const rows = filed.map(m => ({ m, f: freshnessOf(m, data.checkedAt, today) }))
  const periods = [...new Set(filed.map(m => m.period as string))].sort()
  const latest = periods[periods.length - 1]
  const atLatest = rows.filter(r => r.m.period === latest)
  const days = atLatest[0]?.f.daysSincePeriod
  const behind = rows.filter(r => r.m.period !== latest)
  const notLatestLevel = atLatest.filter(r => r.f.level !== 'latest')
  const filedDates = [...new Set(filed.map(m => m.filedAt).filter((d): d is string => !!d))].sort()
  const nextPeriod = latestOf(filed.map(m => m.nextPeriod))
  const nextDeadline = latestOf(filed.map(m => m.nextDeadline))

  let summary: string
  if (!latest) summary = '暂无可用的 13F 持仓'
  else if (!behind.length && !notLatestLevel.length) summary = `持仓真实日 ${latest}（距今 ${days} 天） · ${atLatest.length} 位均为最新一期`
  else if (!behind.length) summary = `持仓真实日 ${latest}（距今 ${days} 天） · ${atLatest.length - notLatestLevel.length} 位最新，${notLatestLevel.length} 位${FRESHNESS_LABEL[notLatestLevel[0].f.level]}（${notLatestLevel.map(r => r.m.name).join('、')}）`
  else {
    summary = `持仓真实日 ${latest}（距今 ${days} 天，${atLatest.length} 位） · 较早一期：`
      + behind.map(r => `${r.m.name} ${r.m.period}（${FRESHNESS_LABEL[r.f.level]}）`).join('、')
  }

  return (
    <>
      <p className="mh-head__sub">{summary}{missing.length ? `；${missing.map(m => m.name).join('、')}暂无 13F 申报` : ''}</p>
      <p className="mh-head__sub">
        申报日 {filedDates.length > 1 ? `${filedDates[0]} 至 ${filedDates[filedDates.length - 1]}` : filedDates[0] ?? '—'} · 核验 {data.checkedAt.slice(0, 10)}
      </p>
      <p className="mh-head__next">下一期：报告期末 {nextPeriod ?? '—'}，申报截止 {nextDeadline ?? '—'}（遇周末或联邦假日顺延）</p>
    </>
  )
}

/** 核验异常不收起来，一打开就能看到 */
function HeadWarnings({ data, meta }: { data: MasterHoldingsPayload; meta: DatasetMeta }): JSX.Element {
  const failed = data.masters.filter(m => m.checkStatus === 'failed' || m.status === 'error')
  return (
    <>
      {failed.length > 0 && <p className="mh-warn" role="note">{CHECK_FAILED_HINT}：{failed.map(m => m.name).join('、')}</p>}
      {!failed.length && meta.status === 'partial' && <p className="mh-warn" role="note">部分机构本次{CHECK_FAILED_HINT}</p>}
    </>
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

/** 一位大师的独立视图（?view=holdings&master=<slug>）：人物卡、这一季在做什么、仓位地图与持仓；可切换到其他大师，可返回总览 */
function MasterView({ data, master, today, onSelect, onBack }: {
  data: MasterHoldingsPayload
  master: MasterEntry
  today: string
  onSelect(slug: string): void
  onBack(): void
}): JSX.Element {
  const sectors = useSectorIndex()
  const freshness = freshnessOf(master, data.checkedAt, today)
  return (
    <>
      <MasterSwitcher masters={data.masters} current={master.slug} onSelect={onSelect} onBack={onBack} />
      <article
        id={`mh-master-${master.slug}`}
        className={`mh-view${freshness.level === 'stale' ? ' mh-detail--stale' : ''}`}
        aria-labelledby={`mh-master-title-${master.slug}`}
      >
        <MasterHero master={master} sectors={sectors} titleId={`mh-master-title-${master.slug}`} />
        <div className="mh-view__meta">
          <MasterHeader master={master} freshness={freshness} />
        </div>
        <Callout tone="info" icon={<InfoIcon />} className="mh-head__note mh-note13f">{MASTER_HOLDINGS_NOTE}</Callout>
        <MasterAllocation master={master} sectors={sectors} />
      </article>
    </>
  )
}

function InfoIcon(): JSX.Element {
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" className="mh-info-icon" aria-hidden="true">
      <circle cx="8" cy="8" r="6.5" />
      <path d="M8 7.2v4" />
      <circle cx="8" cy="4.9" r="0.6" className="mh-info-icon__dot" />
    </svg>
  )
}

function Loaded({ data, meta }: { data: MasterHoldingsPayload; meta: DatasetMeta }): JSX.Element {
  const today = todayLocal()
  const [params, setParams] = useSearchParams()
  const selected = data.masters.find(m => m.slug === params.get('master')) ?? null

  // 切换大师或从总览点开时回到页顶；直接打开深链接时不动
  const lastSlug = useRef(selected?.slug ?? null)
  useEffect(() => {
    const slug = selected?.slug ?? null
    if (slug === lastSlug.current) return
    lastSlug.current = slug
    if (slug && typeof window.scrollTo === 'function' && !/jsdom/i.test(navigator.userAgent)) window.scrollTo({ top: 0 })
  }, [selected])

  const setMaster = (slug: string | null): void => {
    const next = new URLSearchParams(params)
    if (slug) next.set('master', slug)
    else next.delete('master')
    setParams(next)
  }

  if (selected) {
    return <MasterView data={data} master={selected} today={today} onSelect={setMaster} onBack={() => setMaster(null)} />
  }
  const hrefFor = (slug: string): string => {
    const next = new URLSearchParams(params)
    next.set('master', slug)
    return `?${next.toString()}`
  }
  return <Overview data={data} meta={meta} today={today} hrefFor={hrefFor} />
}

function Overview({ data, meta, today, hrefFor }: { data: MasterHoldingsPayload; meta: DatasetMeta; today: string; hrefFor(slug: string): string }): JSX.Element {
  const companies = useUsCompanies()
  const candidates = useCandidates(true)

  const valueMasters = useMemo(() => data.masters.filter(m => m.group === 'value' && m.status !== 'no-filing'), [data])
  const companyList = companies.state === 'ok' ? companies.list : null
  const sp500 = useSp500()
  const sp500Set = sp500 instanceof Set ? sp500 : null
  const picks = useMemo(
    () => buildPicks(data.masters, companyList ?? [], { us: sp500Set ?? new Set(), ndx: NDX_SET }),
    [data, companyList, sp500Set],
  )
  const marketsReady = companies.state === 'ok' && !companies.partial && sp500Set != null

  const priceState: PriceState = companies.state !== 'ok' ? companies.state : companies.partial ? 'partial' : 'ok'
  const periods = data.masters.filter(m => m.status !== 'no-filing' && m.period)
  const latest = periods.map(m => m.period as string).sort().at(-1)
  const behind = periods.filter(m => m.period !== latest || freshnessOf(m, data.checkedAt, today).level !== 'latest').length
  const card = holdingsCard(data.masters, picks, priceState, behind)
  const dataDateText = companies.state === 'ok' && companies.dataDates.length ? companies.dataDates.join('、') : null
  const priceNote = companies.state === 'ok'
    ? `站内评级与门槛价随公司库实时对接（公司库数据日期 ${dataDateText ?? '未标注'}；每行现价下方标出各自的行情日），和持仓真实日不是同一天。`
      + (companies.partial ? '公司库这次没有完整读到，部分已研究的公司可能暂时显示为未研究，未研究公司暂不能加入候选；刷新页面可重试。' : '')
      + (sp500 === null ? '标普 500 名单没读到，未研究公司暂不能加入候选；刷新页面可重试。' : '')
    : companies.state === 'error'
      ? '公司库暂时读不到，站内评级与门槛价先不显示，全部按未研究排；刷新页面可重试。'
      : '公司库加载中，站内评级与门槛价稍后补上。'

  return (
    <>
      <header className="page-head mh-head">
        <h1>大师持仓 · 13F 季度快照</h1>
      </header>
      <PlainCard testId="mh-plain" title={card.title} rows={card.rows}
        action="不用照着买。想研究哪家公司，点开下面第一块看价格。" />
      <HeadWarnings data={data} meta={meta} />

      <PageDataFreshness
        checkedAt={data.checkedAt}
        note={dataDateText ? `公司库数据日期 ${dataDateText}` : undefined}
      />
      <nav className="mh-nav" aria-label="页内目录">
        {[['mh-about', '日期和说明'], ['mh-picks', '① 优中选优'], ['mh-cross', '② 跨大师汇总'], ['mh-masters', '③ 每人持仓']].map(([id, label]) => (
          <a key={id} href={`#${id}`} onClick={() => openFold(id)}>{label}</a>
        ))}
      </nav>

      <PlainFold id="mh-about" title="日期和要注意的" plain="大师每三个月才公开一次持仓，公开时已经晚了一个多月。">
        <HeadDates data={data} today={today} />
        <Callout tone="warn" className="mh-head__note">{MASTER_HOLDINGS_NOTE}</Callout>
        <ExampleLine data={data} />
      </PlainFold>

      <PlainFold id="mh-picks" title="① 优中选优（价值组）" plain={picksPlain(picks, priceState)}>
        <GroupDates masters={valueMasters} checkedAt={data.checkedAt} today={today} />
        <p className="mh-lead">{priceNote}</p>
        <PicksTable
          picks={picks}
          isCandidate={(market, code) => hasCandidate(candidates.items, market, code)}
          onToggle={candidates.toggle}
          marketsReady={marketsReady}
        />
        {candidates.message && <p className="mh-lead" role="status">{candidates.message}</p>}
      </PlainFold>

      <PlainFold id="mh-cross" title="② 跨大师汇总" plain={crossPlain(data.masters)}>
        <CrossSummary masters={data.masters} checkedAt={data.checkedAt} today={today} />
      </PlainFold>

      <PlainFold id="mh-masters" title="③ 每人持仓" plain={mastersPlain(data.masters)}>
        <p className="mh-lead">各人申报日不同，每张卡片写的是各自那一期的日期。点开一位，看这位这一季在做什么、仓位地图与全部持仓。条形颜色表示本季动作：★新进、▲加仓、▼减仓、=持平，灰色为其余合并。</p>
        <MasterCards masters={data.masters} checkedAt={data.checkedAt} today={today} hrefFor={hrefFor} footer={<Deceased data={data} />} />
      </PlainFold>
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
          detail={/HTTP\s*\d{3}/i.exec(holdings.message)?.[0] ?? null}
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

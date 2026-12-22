import React, { useId, useState } from 'react'
import { Badge, Callout, Card, LoadError, TableWrap } from '../ui'
import { isStale, lagDays, parseRatings, useDailySnapshot, type RatingRow, type RatingsData } from '../../features/us-data-center/daily'
import { formatNyTime } from '../../features/us-data-center/format'
import './CompanyRatings.css'

const FILE = 'us-analyst-ratings.json'
const COLLAPSED_ROWS = 5
const SUPPORTED = new Set(['us', 'ndx', 'adr'])

/**
 * 币种只认快照顶层的 currency 字段；缺失或不是 USD 时不加货币符号、也不换算。
 * requestedSymbols 是新快照才有的「本次实际请求的代码」，parseRatings 不读它，这里按原始结构补读；旧快照没有则为 null。
 */
type Snapshot = RatingsData & { currency: string | null; requested: ReadonlySet<string> | null }
export function parseCompanyRatings(value: unknown): Snapshot {
  const raw = value as { currency?: unknown; universe?: { requestedSymbols?: unknown } } | null
  const requested = raw?.universe?.requestedSymbols
  return {
    ...parseRatings(value),
    currency: typeof raw?.currency === 'string' && raw.currency.trim() ? raw.currency.trim().toUpperCase() : null,
    requested: Array.isArray(requested) ? new Set(requested.filter((item): item is string => typeof item === 'string')) : null,
  }
}

/**
 * rows：窗口内有评级行；fetch-failed：本次抓取失败；window-empty：本次已请求、窗口内没有收录；
 * not-requested：新快照明确没请求它；unknown：旧快照没列出请求代码，只能说窗口内未收录、无法判定是否采集过。
 * 注意 symbols 表只写有评级行的代码，不能用它推断覆盖。
 */
export type RatingCoverage = 'rows' | 'window-empty' | 'fetch-failed' | 'not-requested' | 'unknown'

/** 按完整 ticker 精确匹配（BF.B 不会误配 BF）；不做大小写或前缀猜测。 */
export function matchCompanyRatings(data: RatingsData & { requested?: ReadonlySet<string> | null }, code: string): { coverage: RatingCoverage; rows: RatingRow[] } {
  const rows = data.rows.filter(row => row.symbol === code)
    .map((row, index) => ({ row, index }))
    .sort((a, b) => (a.row.date < b.row.date ? 1 : a.row.date > b.row.date ? -1 : a.index - b.index))
    .map(item => item.row)
  if (rows.length) return { coverage: 'rows', rows }
  if (data.universe.failedSymbols.includes(code)) return { coverage: 'fetch-failed', rows }
  if (!data.requested) return { coverage: 'unknown', rows }
  return { coverage: data.requested.has(code) ? 'window-empty' : 'not-requested', rows }
}

const sameGrade = (a: string | null, b: string | null): boolean => a !== null && b !== null && a.trim().toLowerCase() === b.trim().toLowerCase()
/** 前后评级文字都有且不一样：不能再说「档位没变」，哪怕来源把动作标成维持。 */
export const gradeTextChanged = (row: RatingRow): boolean => row.fromGrade !== null && row.toGrade !== null && !sameGrade(row.fromGrade, row.toGrade)

/**
 * 维持评级但目标价有改动：评级文字没变（或来源标为维持/重申且至少一侧缺评级文字），
 * 且前后目标价都有值且不相等。评级文字变了、或任一侧目标价缺失，都不算。
 */
export function maintainedWithTargetChange(row: RatingRow): 'up' | 'down' | null {
  if (row.action === 'up' || row.action === 'down' || row.action === 'init') return null
  if (gradeTextChanged(row)) return null
  const unchanged = sameGrade(row.fromGrade, row.toGrade) || ((row.action === 'main' || row.action === 'reit') && (row.fromGrade === null || row.toGrade === null))
  if (!unchanged || row.priorTarget === null || row.target === null || row.priorTarget === row.target) return null
  return row.target > row.priorTarget ? 'up' : 'down'
}

function note(row: RatingRow): JSX.Element {
  const targetMove = maintainedWithTargetChange(row)
  if (targetMove) return <Badge tone="accent" title="评级档位没变，只调整了目标价">维持评级 · 目标价{targetMove === 'up' ? '上调' : '下调'}</Badge>
  if (row.action === 'up') return <Badge tone="up">评级上调</Badge>
  if (row.action === 'down') return <Badge tone="down">评级下调</Badge>
  if (row.action === 'init') return <Badge tone="neutral">首次覆盖</Badge>
  if (gradeTextChanged(row)) return <Badge tone="warm" title="来源把这条标为维持，但前后评级文字不同，以原文为准">评级文字有变（来源标{row.action === 'reit' ? '重申' : row.action === 'main' ? '维持' : '其他'}）</Badge>
  if (row.action === 'main' || row.action === 'reit') return <Badge tone="muted">{row.action === 'main' ? '维持' : '重申'}</Badge>
  return <Badge tone="muted">其他</Badge>
}

const money = (value: number | null, currency: string | null): string => {
  if (value === null) return '—'
  const text = value.toFixed(2)
  return currency === 'USD' ? `$${text}` : text
}

function RatingsBody({ code }: { code: string }): JSX.Element {
  const { state, retry } = useDailySnapshot(FILE, parseCompanyRatings)
  const [all, setAll] = useState(false)
  if (state.status === 'loading') return <p className="cr-state" role="status">正在读取评级快照…</p>
  if (state.status === 'error') {
    return <LoadError reason={state.missing ? '评级快照文件还没有生成或正在部署，请稍后再来。' : undefined} detail={state.error} onRetry={retry} />
  }
  const data = state.data
  const { coverage, rows } = matchCompanyRatings(data, code)
  const stale = isStale(data.asOf, undefined, undefined, 'UTC')
  const shown = all ? rows : rows.slice(0, COLLAPSED_ROWS)
  const currencyKnown = data.currency === 'USD'
  return <>
    <p className="cr-meta">
      快照采集于 {formatNyTime(data.fetchedAt)}（纽约时间）
      <span>全库最新评级日 {data.asOf ?? '待核对'}（UTC，不是这家公司的最新评级日）· 收录近 {data.windowDays} 天的变动 · 不是实时数据</span>
    </p>
    {stale && <Callout tone="warn" className="cr-callout">
      {data.asOf ? `全库最新评级日停在 ${data.asOf}，已过去 ${lagDays(data.asOf, undefined, 'UTC')} 天，` : '快照缺少日期，'}自动更新可能失败了，下面仍是旧数据，请勿当作最新情况。
    </Callout>}
    {coverage === 'not-requested' && <p className="cr-empty">本次采集没有请求 {code}（范围：{data.universe.label}，共 {data.universe.count} 只），所以这里没有数据；这不代表没有机构评级。</p>}
    {coverage === 'unknown' && <p className="cr-empty">这份快照近 {data.windowDays} 天没有列出 {code} 的评级变动（档位和目标价都没变的不收录）。旧版快照没有记录请求过哪些代码，无法判定 {code} 是否被采集过，不能当作「没有机构评级」。</p>}
    {coverage === 'fetch-failed' && <Callout tone="warn" className="cr-callout">本次采集 {code} 失败，评级是否有变动仍待核实，不能当作「没有变动」。</Callout>}
    {coverage === 'window-empty' && <p className="cr-empty">本次已请求 {code}，但近 {data.windowDays} 天窗口内没有收录到评级变动（档位和目标价都没变的不收录）。更早的评级不在这份快照里。</p>}
    {coverage === 'rows' && <>
      <TableWrap label={`${code} 近期机构评级变动，按日期从新到旧`}>
        <table className="ui-table cr-table">
          <thead><tr>
            <th scope="col">事件日期</th><th scope="col">机构</th>
            <th scope="col">原评级</th><th scope="col">新评级</th>
            <th scope="col" className="cr-num">原目标价</th><th scope="col" className="cr-num">新目标价</th>
            <th scope="col">类型</th>
          </tr></thead>
          <tbody>{shown.map((row, index) => (
            <tr key={`${row.date}-${row.firm}-${index}`}>
              <td className="cr-nowrap">{row.date}</td>
              <td>{row.firm || '—'}</td>
              <td>{row.fromGrade ?? '—'}</td>
              <td>{row.toGrade ?? '—'}</td>
              <td className="cr-num">{money(row.priorTarget, data.currency)}</td>
              <td className="cr-num">{money(row.target, data.currency)}</td>
              <td>{note(row)}</td>
            </tr>
          ))}</tbody>
        </table>
      </TableWrap>
      {rows.length > COLLAPSED_ROWS && (
        <button type="button" className="tool-btn cr-more" aria-expanded={all} onClick={() => setAll(value => !value)}>
          {all ? '只看最新 5 条' : `显示全部 ${rows.length} 条`}
        </button>
      )}
      <p className="cr-foot">
        {currencyKnown ? '目标价币种：美元（快照标注 USD），券商目标价的期限以原报告为准。' : `快照没有可靠地标明币种${data.currency ? `（标注为 ${data.currency}）` : ''}，目标价只显示数值，不加货币符号。`}
        「—」表示来源没给这一项，不是 0。
      </p>
    </>}
    <p className="cr-foot">
      来源：<a href={data.sourceUrl} target="_blank" rel="noreferrer">Yahoo Finance</a> 分析师评级变动，评级名称保留券商原文，仅作外部参考。
    </p>
  </>
}

/** 公司页「近期机构评级」：折叠时不下载数据，展开后才读 us-analyst-ratings.json。市场不是美股库时不渲染。 */
function CompanyRatingsInner({ code, expanded }: { code: string; expanded?: boolean }): JSX.Element {
  const [own, setOpen] = useState(false)
  const open = expanded ?? own
  const bodyId = useId()
  return (
    <Card
      as="section"
      id="cd-analyst-ratings"
      className="cr-card"
      title="近期机构评级"
      description="外部券商的评级和目标价，是别人的观点；与本站研究结论、情景价和信号分开，不参与本站任何模型或信号的计算。"
      actions={expanded === undefined && (
        <button type="button" className="tool-btn" aria-expanded={open} aria-controls={bodyId} onClick={() => setOpen(value => !value)}>
          {open ? '收起' : '展开查看'}
        </button>
      )}
    >
      <div id={bodyId} hidden={!open}>{open && <RatingsBody code={code} />}</div>
    </Card>
  )
}

export const hasCompanyRatings = (market: string): boolean => SUPPORTED.has(market)

/** expanded：外层已有折叠行时由它控制，本卡不再放自己的展开按钮 */
export default function CompanyRatings({ market, code, expanded }: { market: string; code: string; expanded?: boolean }): JSX.Element | null {
  if (!SUPPORTED.has(market) || !code) return null
  // 换公司就重置展开状态和读取状态，避免上一家的数据留在这一家
  return <CompanyRatingsInner key={`${market}:${code}`} code={code} expanded={expanded} />
}

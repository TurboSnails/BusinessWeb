// 作者公开组合：深色重点块和资金分配固定在上面，下面四个标签真正切换内容（收益与持仓 / 风险检查 / 持仓依据 / 规则复盘）。
// 当前标签由地址里的锚点决定，所以旧锚点、站内链接、前进后退都能用；标签第一次打开时才挂载，之后保留状态。
// 2026-12-06 起不再用 25% 回撤线：压力测试不标超线，组合层不另设上限，改为按新目标报告（OwnerObjectiveCard）。
// 对所有访客一样显示，不读本机计划；风险标签里点主题，会切回持仓标签只看这个主题。
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useNavigationType } from 'react-router-dom'
import { savedScroll } from '../../../components/ScrollManager'
import { holdingLink, useCompanyRefIndex } from '../../master-holdings/links'
import { CHINA_RESERVE, OWNER_LINES, ownerPlanDocument, ownerTiers } from '../ownerPortfolio'
import { useOwnerMarks } from './useOwnerMarks'
import PlainCard from '../../../components/PlainCard'
import PlainFold from '../../../components/PlainFold'
import { sumProfit, type ProfitRow } from '../ownerProfit'
import { DailyDrivers, FundAllocation, ObservationRoom, OwnerKellyDetails, OwnerSeats } from './OwnerSeats'
import { ModelTrackingView } from './ModelTrackingView'
import { OwnerBooksSection } from './OwnerBooksSection'
import { ListChecks } from 'lucide-react'
import { OwnerFold } from './OwnerFold'
import { OwnerObjectiveCard } from './OwnerObjectiveCard'
import { OwnerValuationSection } from './OwnerValuationSection'
import { PositionSizingSection, type SizingLine } from './PositionSizingSection'
import { StressSection } from './StressSection'
import { ThemeRiskView } from './ThemeRiskView'
import '../../../styles/refine.css'
import '../../../styles/invest-holdings-refine.css'

/** 每个标签：自己的锚点（也是面板 id）与归它管的旧锚点 */
const TABS = [
  { id: 'ip-group-holdings', label: '收益与持仓', anchors: ['ip-holdings-title', 'ip-holdings-filter'] },
  { id: 'ip-group-risk', label: '风险检查', anchors: ['ip-themes-title', 'ip-owner-stress-title', 'ip-sizing-title'] },
  { id: 'ip-group-basis', label: '持仓依据', anchors: ['ip-owner-valuation-title', 'ip-owner-books-title', 'ip-kelly', 'ip-kelly-title'] },
  { id: 'ip-group-review', label: '规则复盘', anchors: ['ip-owner-objective-title', 'ip-owner-rules-title', 'ip-watch', 'ip-watch-title'] },
] as const
type TabId = (typeof TABS)[number]['id']

const anchorOf = (hash: string): string => {
  try {
    return decodeURIComponent(hash.slice(1))
  } catch {
    return hash.slice(1)
  }
}
const tabOf = (anchor: string): TabId | null =>
  TABS.find(t => t.id === anchor || (t.anchors as readonly string[]).includes(anchor))?.id ?? null

const USER_EVENTS = ['wheel', 'touchstart', 'keydown', 'pointerdown'] as const
/** 上方内容（估值表、压力测试等）异步填入会把目标挤走，这段时间内保持对齐 */
const SETTLE_MS = 3000

/** 进入带锚点的地址：展开目标所在的折叠并滚到位。用户一操作就停手；返回时以恢复的滚动位置为准。 */
function useAnchorReveal(): void {
  const { hash, key, pathname, search, state } = useLocation()
  const navigation = useNavigationType()
  useEffect(() => {
    const anchor = anchorOf(hash)
    // 点标签本身只切换内容，不滚动
    if (!tabOf(anchor) || (navigation === 'PUSH' && state?.keepReadingPosition)) return
    const target = document.getElementById(anchor)
    if (!target) return
    const fold = target.closest('details')
    if (fold) fold.open = true
    if (navigation === 'POP' && savedScroll(key, pathname + search) !== null) return
    if (target.tabIndex === -1 && target.hasAttribute('tabindex')) target.focus({ preventScroll: true })
    const align = (): void => target.scrollIntoView?.({ block: 'start', behavior: 'instant' })
    align()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(align)
    const stop = (): void => {
      observer.disconnect()
      window.clearTimeout(timer)
      for (const event of USER_EVENTS) window.removeEventListener(event, stop)
    }
    const timer = window.setTimeout(stop, SETTLE_MS)
    for (const event of USER_EVENTS) window.addEventListener(event, stop, { passive: true })
    observer.observe(document.body)
    return stop
    // 每次导航响应一次；同一锚点再点一次 key 也会变
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, hash])
}

/** 收起时的一句话：当天哪只赚得最多、哪只亏得最多（金额） */
function driversPlain(rows: ProfitRow[]): string {
  const known = rows.flatMap(r => !r.cash && r.daily ? [{ name: r.name, amount: r.daily.amount }] : []).sort((a, b) => b.amount - a.amount)
  if (!known.length) return '当天的涨跌还没有算出来。点开看钱分在哪。'
  const up = known[0], down = known[known.length - 1]
  // 英文名两边和中文之间留空格
  const said = (name: string) => `${/^[A-Za-z0-9]/.test(name) ? ' ' : ''}${name}${/[A-Za-z0-9]$/.test(name) ? ' ' : ''}`
  return [up.amount > 0 && `当天帮忙最多的是${said(up.name)}`.trim(), down.amount < 0 && `拖累最多的是${said(down.name)}`.trim()].filter(Boolean).join('，') + (up.amount > 0 || down.amount < 0 ? '。' : '当天没有涨跌。')
}

export function OwnerPortfolioView(): JSX.Element {
  const marks = useOwnerMarks()
  const doc = useMemo(() => ownerPlanDocument(), [])
  const tiers = useMemo(() => ownerTiers(), [])
  const [theme, setTheme] = useState<string | null>(null)
  const { hash, search } = useLocation()
  const navigate = useNavigate()
  const active = tabOf(anchorOf(hash)) ?? TABS[0].id
  const [opened, setOpened] = useState<readonly TabId[]>([active])
  if (!opened.includes(active)) setOpened([...opened, active])
  const tabRow = useRef<HTMLDivElement>(null)
  useAnchorReveal()

  // 公司名 → 站内公司页（公司库有的去研究页，没有的美股代码去个股分析）
  const companyIndex = useCompanyRefIndex()
  const linkFor = useCallback((code: string) => {
    if (code === 'SLV') return null
    return holdingLink({ ticker: code }, companyIndex)
  }, [companyIndex])
  const sizingLines = useMemo<SizingLine[]>(
    () => OWNER_LINES.map(l => ({ code: l.code, name: l.name, theme: l.theme, label: `${l.code} ${l.name}`, target: l.target, ...(l.kind ? { kind: l.kind } : {}) })),
    [],
  )
  const pickTheme = useCallback((t: string | null) => {
    setTheme(t)
    if (t !== null) navigate({ search, hash: '#ip-holdings-filter' })
  }, [navigate, search])

  const show = (id: TabId): void => {
    if (id !== active) navigate({ search, hash: '#' + id }, { state: { keepReadingPosition: true } })
  }
  const onKeyDown = (event: React.KeyboardEvent): void => {
    const now = TABS.findIndex(t => t.id === active)
    const next = event.key === 'ArrowRight' ? (now + 1) % TABS.length
      : event.key === 'ArrowLeft' ? (now + TABS.length - 1) % TABS.length
        : event.key === 'Home' ? 0 : event.key === 'End' ? TABS.length - 1 : null
    if (next === null) return
    event.preventDefault()
    show(TABS[next].id)
    tabRow.current?.querySelectorAll<HTMLButtonElement>('[role=tab]')[next]?.focus()
  }

  const panels: Record<TabId, () => React.ReactNode> = {
    'ip-group-holdings': () => null,
    'ip-group-risk': () => <>
      <ThemeRiskView marks={marks} doc={doc} allowThemeCaps={false} currency="USD" activeTheme={theme} onThemePick={pickTheme} />
      <StressSection doc={doc} fold={{ id: 'ip-owner-stress-title', title: '压力测试' }}
        title={<h3 className="ip-h3">如果历史重演：这些持仓放回过去的危机</h3>} />
      <PositionSizingSection marks={marks} doc={doc} lines={sizingLines} />
    </>,
    'ip-group-basis': () => <>
      <OwnerValuationSection marks={marks} linkFor={linkFor} />
      <OwnerBooksSection linkFor={linkFor} />
      <OwnerKellyDetails />
    </>,
    'ip-group-review': () => <>
      <OwnerObjectiveCard />
      <OwnerFold id="ip-owner-rules-title" icon={ListChecks} title="我的策略" className="ip-owner-rules" note="这个月要做什么，以及每条规则的读数和代价">
        <p>美股放多少、可转债买哪些、大跌时补不补仓、A 股基金买还是卖：四条规则这个月怎么说，放在单独一页。<Link to="/invest/my-rules">打开「我的策略」</Link></p>
      </OwnerFold>
      <ObservationRoom linkFor={linkFor} />
    </>,
  }

  return (
    <div className="hf">
      <ModelTrackingView marks={marks} doc={doc} themeFilter={theme} onThemeFilter={setTheme} tiers={tiers} pendingSlot={CHINA_RESERVE} linkFor={linkFor}
        aboveHero={(summary, rows) => {
          const total = sumProfit(rows, 'cumulative')
          const loading = marks?.historyPending || marks?.label.startsWith('正在读取')
          if (!loading && (!marks?.hasMark || !summary || total?.rate == null)) return null
          // 核对中沿用同款卡片的断行、内外边距。数字只用于不可见的排版。
          const gap = summary ? (summary.portfolio.totalReturn - summary.bench.QQQ.totalReturn) * 100 : 0
          const rate = total?.rate ?? 0
          return <div className={loading ? 'hf-verdict-pending' : undefined} aria-hidden={loading || undefined}>
            <PlainCard testId={loading ? undefined : 'mp-plain'} tone="mid" rows={[]}
              title={`模拟组合到现在${(total?.amount ?? 0) < 0 ? '亏了' : '赚了'} ${Math.abs(rate * 100).toFixed(2)}%，比只买纳指基金（QQQ）${gap < 0 ? '少' : '多'} ${Math.abs(gap).toFixed(2)} 个百分点`}
              action="不用做任何事。这是作者的模拟记录，不是叫你照着买。" />
          </div>
        }}
        belowHero={rows => <div><PlainFold id="ip-holdings-summary" title="钱分在哪、当天谁在拉动" plain={driversPlain(rows)}>
          <div className="rf-grid2 hf-summary"><FundAllocation holdings={rows} /><DailyDrivers holdings={rows} marks={marks} /></div>
        </PlainFold></div>}
        frame={body => <>
          <div className="rf-tabs" role="tablist" aria-label="组合复盘" ref={tabRow} onKeyDown={onKeyDown}>
            {TABS.map(t => (
              <button key={t.id} type="button" role="tab" id={t.id + '-tab'} className="rf-tab"
                aria-selected={t.id === active} aria-controls={t.id} tabIndex={t.id === active ? 0 : -1} onClick={() => show(t.id)}>{t.label}</button>
            ))}
          </div>
          {TABS.map(t => (
            <div key={t.id} id={t.id} role="tabpanel" aria-labelledby={t.id + '-tab'} className="hf-tabpanel" hidden={t.id !== active}>
              {opened.includes(t.id) && (t.id === 'ip-group-holdings' ? body : panels[t.id]())}
            </div>
          ))}
        </>}>
        {(rows, tools) => <OwnerSeats marks={marks} holdings={rows} linkFor={linkFor} tools={tools} />}
      </ModelTrackingView>
    </div>
  )
}

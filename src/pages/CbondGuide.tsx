import { monthDay } from '../utils/monthDay'
import PlainCard from '../components/PlainCard'
import { hold } from '../utils/hold'
import PlainFold from '../components/PlainFold'
import { Page } from '../components/ui'
import { calendarEvents, downloadCalendar } from '../features/cbond-guide/ics'
import { alertCoverage, beijingDate, guideState, holdingsBefore, modelHoldings, rankingBonds, urgentAlerts } from '../features/cbond-guide/model'
import { Closing, Faq, Intro, MonthProgress, Principle, Rules, YearlyChart } from '../features/cbond-guide/explain'
import { BeginnerNotes, dateLabel, noticeSummary, ResearchNotes, RiskAlert, timeLabel, TodayAction } from '../features/cbond-guide/parts'
import { MarketPosition, valuation } from '../features/cbond-guide/market'
import { PositionPlanner, usePlannerSettings } from '../features/cbond-guide/planner'
import { resultText, useGuideData } from '../features/cbond-guide/useGuideData'
import '../features/cbond-guide/cbond-guide.css'

/** 大白话结论：每种状态一句话，细节由 TodayAction 说 */
const STATE_TITLE: Record<ReturnType<typeof guideState>['key'], string> = {
  'before-close': '今天收盘后出新名单',
  'waiting-list': '还在等新名单',
  'list-ready': '要换仓了',
  'rebalance-today': '今天要换仓',
  'switching': '没换完的接着换',
  'missed': '这个月不换',
  'late': '这个月先不换',
  'holding': '现在不用换仓',
  'unconfirmed': '日期没确认，先别动',
}

export default function CbondGuide(): JSX.Element {
  const { forward, alerts, backtest, market, now, checked, refresh } = useGuideData()
  const data = forward.kind === 'ready' ? forward.data : null
  const marketData = market.kind === 'ready' ? market.data : null
  const risks = alerts.kind === 'ready' ? alerts.data : null
  const state = guideState(data, now)
  const switching = state.key === 'switching'
  const holdings = switching && state.schedule ? holdingsBefore(data, state.schedule.rankDate) : modelHoldings(data)
  const pending = rankingBonds(state.pending)
  const relevant = [...holdings.bonds, ...pending]
  const coverage = alertCoverage(risks, relevant, now)
  const urgent = urgentAlerts(risks, relevant)
  const notice = urgent.length ? noticeSummary(urgent[0][1], now, relevant.find(b => b.code === urgent[0][0])) : null
  const calendar = calendarEvents(now)
  const startingSwitch = state.key === 'list-ready' || state.key === 'rebalance-today'
  const inWindow = startingSwitch || switching
  const latestRankDate = data?.rankings.reduce((latest, ranking) => ranking.rankDate > latest ? ranking.rankDate : latest, '')
  const mayJoin = !!holdings.rankDate && holdings.bonds.length > 0 && !!latestRankDate && latestRankDate <= holdings.rankDate
  const latestRanking = data?.rankings.reduce<typeof data.rankings[number] | null>((latest, r) => !latest || r.rankDate > latest.rankDate ? r : latest, null) ?? null
  const [settings, setSettings] = usePlannerSettings()
  // 名单和公告都到齐前先占住一屏，免得下面的内容被顶来顶去，也不先闪一下「核查不完整」
  const loading = forward.kind === 'loading' || alerts.kind === 'loading'

  const alertWord = alerts.kind === 'loading' ? '读取中'
    : urgent.length > 0 ? `${urgent.length} 只发了公告`
      : alerts.kind !== 'ready' ? '暂时读不到'
        : coverage.globallyBlocked || coverage.unknown.size > 0 ? '还没查全' : '没有'
  const marketWord = marketData ? valuation(marketData.latest.pctDoubleLow).label : market.kind === 'loading' ? '读取中' : '暂时看不到'
  const keyDate = switching ? state.end : state.schedule?.execDate

  return (
    <Page className="cg-page" title="可转债双低 · 操作指南">
      <section className="cg-today" aria-labelledby="cg-today">
        <div className="cg-heading">
          <h2 id="cg-today">今天要做什么</h2>
          <button type="button" onClick={refresh}>刷新</button>
        </div>
        <div aria-live="polite" className={loading ? 'hold-screen' : undefined}>
          {forward.kind === 'ready' && alerts.kind === 'loading' ? <p className="cg-decision hold-height" style={hold(428, 234)}>正在核对公告。</p>
            : forward.kind === 'ready' ? <PlainCard testId="cg-plain"
            title={notice?.title ?? STATE_TITLE[state.key]}
            tone={startingSwitch ? 'bad' : state.key === 'holding' && urgent.length === 0 ? 'good' : 'mid'}
            action={<>{notice && <>{notice.detail}<a href="#cg-urgent">看公告提醒</a>。 </>}<TodayAction state={state} /></>}
            rows={[
              { id: 'exec', label: switching ? '最晚换完' : '换仓日', word: keyDate ? monthDay(keyDate).replace(/\s/g, '') : '待确认', tone: 'mid' },
              { id: 'alert', label: '公告提醒', word: alertWord, tone: urgent.length > 0 ? 'bad' : 'mid' },
              { id: 'market', label: '转债贵不贵', word: marketWord, tone: 'mid' },
            ]} />
            : <p className={forward.kind === 'loading' ? 'cg-decision hold-height' : 'cg-decision'} style={hold(428, 234)}>名单{resultText(forward)}，先别操作，等名单核实后再看。</p>}
          <MonthProgress state={state} ready={forward.kind === 'ready'} today={beijingDate(now)} />
          <p className="cg-meta">
            北京时间。上次检查 {timeLabel(checked)}。
            {state.pending && `新名单 ${timeLabel(new Date(state.pending.recordedAt))} 生成。`}
            {data?.asOf && `名单数据截至 ${dateLabel(data.asOf)}。`}
            {risks && `强赎公告上次查于 ${timeLabel(new Date(risks.checkedAt))}。`}
          </p>
        </div>
      </section>
      {urgent.length > 0 && <section aria-labelledby="cg-urgent" className="cg-alerts">
        <h2 id="cg-urgent">先看这里：有转债发了公告</h2>
        {urgent.map(([code, alert]) => <RiskAlert key={code} code={code} alert={alert} now={now} />)}
      </section>}
      {alerts.kind !== 'loading' && (coverage.globallyBlocked || coverage.unknown.size > 0) && <p className="cg-warning" role="status">
        <strong>核查不完整。</strong>{alerts.kind === 'ready'
          ? coverage.globallyBlocked ? '强赎公告的检查不是最新的，可能漏掉刚发的公告。' : '部分转债的强赎公告还没核实。'
          : `赎回核查${resultText(alerts)}。`}买入数量已停用{coverage.globallyBlocked ? '' : '（待核实的转债）'}，先去券商核对。
      </p>}
      <PositionPlanner settings={settings} onSettings={setSettings} holdings={holdings.bonds} pending={pending}
        holdingRank={holdings.rankDate} inWindow={inWindow} holding={state.key === 'holding'} mayJoin={mayJoin}
        nextExecution={state.schedule?.execDate ?? null} alerts={risks} now={now} {...coverage} />
      <MarketPosition market={marketData} loading={market.kind === 'loading'} />
      <PlainFold id="cg-calendar" half title="加到日历" plain={calendar.length ? `可以把 ${calendar.length} 期换仓提醒存进手机日历。` : '接下来的换仓日期还没确认。'}>
        <div className="cg-stack">
          <p><button type="button" onClick={() => downloadCalendar(now)} disabled={!calendar.length}>下载日历</button></p>
          <p>{calendar.length ? `导出已确认日期的 ${calendar.length} 期。排序日 17:00 提醒查名单，换仓第一天 09:30 提醒开始换。` : '接下来的调仓日期待确认。'}</p>
          <p>网页只在打开时提醒，强赎请同时开券商 App 的转债提醒。</p>
        </div>
      </PlainFold>
      <Intro />
      <BeginnerNotes />
      <Principle example={latestRanking} />
      <Rules />
      <Faq market={marketData} />
      <ResearchNotes summary={data?.summary ?? null} backtest={backtest.kind === 'ready' ? backtest.data : null} chart={<YearlyChart />} />
      <Closing />
    </Page>
  )
}

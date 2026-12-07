import { Page } from '../components/ui'
import { calendarEvents, downloadCalendar } from '../features/cbond-guide/ics'
import { alertCoverage, guideState, modelHoldings, rankingBonds, urgentAlerts } from '../features/cbond-guide/model'
import { BeginnerNotes, dateLabel, ResearchNotes, RiskAlert, timeLabel, TodayAction } from '../features/cbond-guide/parts'
import { PositionPlanner, usePlannerSettings } from '../features/cbond-guide/planner'
import { resultText, useGuideData } from '../features/cbond-guide/useGuideData'
import '../features/cbond-guide/cbond-guide.css'

export default function CbondGuide(): JSX.Element {
  const { forward, alerts, backtest, now, checked, refresh } = useGuideData()
  const data = forward.kind === 'ready' ? forward.data : null
  const risks = alerts.kind === 'ready' ? alerts.data : null
  const state = guideState(data, now)
  const holdings = modelHoldings(data)
  const pending = rankingBonds(state.pending)
  const relevant = [...holdings.bonds, ...pending]
  const coverage = alertCoverage(risks, relevant, now)
  const urgent = urgentAlerts(risks, relevant)
  const calendar = calendarEvents(now)
  const inWindow = state.key === 'list-ready' || state.key === 'rebalance-today'
  const latestRankDate = data?.rankings.reduce((latest, ranking) => ranking.rankDate > latest ? ranking.rankDate : latest, '')
  const mayJoin = !!holdings.rankDate && holdings.bonds.length > 0 && !!latestRankDate && latestRankDate <= holdings.rankDate
  const [settings, setSettings] = usePlannerSettings()

  return (
    <Page className="cg-page" title="可转债双低 · 操作指南">
      {urgent.length > 0 && <section aria-labelledby="cg-urgent" className="cg-alerts">
        <h2 id="cg-urgent">紧急提醒</h2>
        {urgent.map(([code, alert]) => <RiskAlert key={code} code={code} alert={alert} now={now} />)}
      </section>}
      <section className="cg-today" aria-labelledby="cg-today">
        <div className="cg-heading">
          <h2 id="cg-today">今天要做什么</h2>
          <button type="button" onClick={refresh}>刷新</button>
        </div>
        <div aria-live="polite">
          {forward.kind === 'ready' ? <TodayAction state={state} />
            : <p className="cg-decision">前推记录{resultText(forward)}，请等名单核实后再操作。</p>}
          <p className="cg-meta">
            北京时间。上次检查 {timeLabel(checked)}。
            {state.pending && `名单已生成（${timeLabel(new Date(state.pending.recordedAt))} 写入）。`}
            {data?.asOf && `前推记录截至 ${dateLabel(data.asOf)}。`}
            {risks && `赎回风险检查于 ${timeLabel(new Date(risks.checkedAt))}。`}
          </p>
        </div>
      </section>
      {(coverage.globallyBlocked || coverage.unknown.size > 0) && <p className="cg-warning" role="status">
        <strong>核查不完整。</strong>{alerts.kind === 'ready'
          ? coverage.globallyBlocked ? '强赎公告的检查不是最新的，可能漏掉刚发的公告。' : '部分转债的强赎公告还没核实。'
          : `赎回核查${resultText(alerts)}。`}买入数量已停用{coverage.globallyBlocked ? '' : '（待核实的转债）'}，先去券商核对。
      </p>}
      <PositionPlanner settings={settings} onSettings={setSettings} holdings={holdings.bonds} pending={pending}
        holdingRank={holdings.rankDate} inWindow={inWindow} holding={state.key === 'holding'} mayJoin={mayJoin}
        nextExecution={state.schedule?.execDate ?? null} alerts={risks} {...coverage} />
      <section className="cg-panel" aria-labelledby="cg-calendar">
        <div className="cg-heading">
          <h2 id="cg-calendar">加到日历</h2>
          <button type="button" onClick={() => downloadCalendar(now)} disabled={!calendar.length}>下载日历</button>
        </div>
        <p>{calendar.length ? `导出已确认日期的 ${calendar.length} 期。排序日 17:00 提醒查名单，成交日 09:30 提醒在 15:00 前完成。` : '接下来的调仓日期待确认。'}</p>
        <p>网页只在打开时提醒，强赎请同时开券商 App 的转债提醒。</p>
      </section>
      <BeginnerNotes key={settings.mode} initial={settings.mode === 'first'} />
      <ResearchNotes summary={data?.summary ?? null} backtest={backtest.kind === 'ready' ? backtest.data : null} />
    </Page>
  )
}

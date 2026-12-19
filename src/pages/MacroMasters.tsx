import { MASTER_VIEWS, type MastersView } from './MacroMasters.data'
import React, { Suspense, lazy, useMemo } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Page, PageTabs } from '../components/ui'
import { buildChanges, useMastersHistory } from '../features/macro-masters/changes'
import { buildCycleView } from '../features/macro-masters/cycleView'
import { buildCrossAsset, buildRecession, buildRegime, buildScenarios } from '../features/macro-masters/macroContext'
import OverviewChanges from '../features/macro-masters/OverviewChanges'
import { OverviewCrossAsset, OverviewRegime, OverviewScenarios } from '../features/macro-masters/OverviewContext'
import OverviewCompare from '../features/macro-masters/OverviewCompare'
import OverviewDimensions from '../features/macro-masters/OverviewDimensions'
import { OverviewJumpProvider } from '../features/macro-masters/OverviewJump'
import OverviewMasters from '../features/macro-masters/OverviewMasters'
import OverviewNav from '../features/macro-masters/OverviewNav'
import OverviewNow from '../features/macro-masters/OverviewNow'
import SummaryCard from '../features/macro-posture/composite/SummaryCard'
import { useReadings } from '../features/macro-masters/readings'
import TopMasters from './TopMasters'

const MasterHoldings = lazy(() => import('./MasterHoldings'))
import '../styles/macro-masters.css'

export const MACRO_MASTERS_FOOTER =
  '整理自公开访谈、演讲与书信，原话注明出处；各人观点会变，读数只是本站数据的映射，不代表他们本人的判断，也不构成买卖建议。'

export const MACRO_MASTERS_LEAD =
  '上方是本站综合攻守结论（规则公开、1973 年以来回测），仓位只看它；下方的当前位置、宏观背景、跨资产与九位宏观投资人的读数都是诊断描述，未经回测证实，不构成买卖建议。'


/** 九位全览 / 六位精简版（原顶级投资人页，7.1 并入）/ 大师持仓；视图写进网址 ?view=top、?view=holdings */
function MastersViewTabs({ value, onChange }: { value: MastersView; onChange(v: MastersView): void }): JSX.Element {
  return (
    <PageTabs<MastersView>
      label="宏观大师视图"
      value={value}
      onChange={onChange}
      items={MASTER_VIEWS}
    />
  )
}

export default function MacroMasters(): JSX.Element {
  const [params, setParams] = useSearchParams()
  const raw = params.get('view')
  const view: MastersView = raw === 'top' || raw === 'holdings' ? raw : 'all'
  const setView = (v: MastersView): void => {
    const next = new URLSearchParams(params)
    if (v === 'all') next.delete('view')
    else next.set('view', v)
    if (v !== 'holdings') next.delete('master')
    setParams(next)
  }
  const tabs = <MastersViewTabs value={view} onChange={setView} />
  if (view === 'top') return <TopMasters tabs={tabs} />
  if (view === 'holdings') {
    return (
      <Suspense fallback={<Page className="mh-page">{tabs}<p role="status">大师持仓加载中……</p></Page>}>
        <MasterHoldings tabs={tabs} />
      </Suspense>
    )
  }
  return <NineMasters tabs={tabs} />
}

function NineMasters({ tabs }: { tabs: React.ReactNode }): JSX.Element {
  const readings = useReadings()
  const loading = readings.state === 'loading'
  const errored = readings.state === 'error'
  const map = readings.state === 'ok' ? readings.readings : {}
  const failedSources = readings.state === 'ok' && Array.isArray(readings.failedSources)
    ? readings.failedSources
    : []
  const view = readings.state === 'ok' ? buildCycleView(map) : null
  const series = useMemo(() => (readings.state === 'ok' ? readings.series ?? {} : {}), [readings])
  const history = useMastersHistory()
  const context = useMemo(() => {
    if (readings.state !== 'ok') return null
    const regime = buildRegime(readings.readings, series)
    const recession = buildRecession(readings.readings, series)
    const cross = buildCrossAsset(series)
    return { regime, recession, cross, scenarios: buildScenarios(readings.readings, regime, recession, cross) }
  }, [readings, series])
  const changes = readings.state === 'ok' && history.status !== 'loading'
    ? buildChanges(readings.readings, series, readings.asOf, history.status === 'ok' ? history.file : undefined)
    : null

  return (
    <Page className="mm-overview">
      {tabs}
      <header className="page-head mm-overview__head">
        <h1>宏观大师怎么看周期</h1>
        <p>{MACRO_MASTERS_LEAD}</p>
        <p><Link to="/invest/macro-posture">查看本站综合攻守结论与回测</Link></p>
      </header>

      <SummaryCard />

      <OverviewJumpProvider>
        <OverviewNav />

        {loading && (
          <p className="mm-overview__status" role="status">读数加载中，当前位置稍后给出。</p>
        )}
        {errored && (
          <p className="mm-overview__error" role="alert">
            读数加载失败（{readings.message}）。本站暂不出当前位置结论，下方仍可看各位的方法与可靠性。
          </p>
        )}
        {view && <OverviewNow view={view} />}
        {view && failedSources.length > 0 && (
          <p className="mm-overview__partial" role="status">
            部分数据来源暂时不可用（{failedSources.join('、')}），相关维度按缺数据处理。
          </p>
        )}
        {changes && <OverviewChanges view={changes} />}
        {context && <OverviewRegime regime={context.regime} recession={context.recession} />}
        {context && <OverviewCrossAsset cross={context.cross} />}
        {context && <OverviewScenarios scenarios={context.scenarios} />}
        {view && <OverviewDimensions dimensions={view.dimensions} />}

        <OverviewMasters takes={view?.masters} staticOnly={!view} />

        <OverviewCompare
          cccHistory={readings.state === 'ok' ? readings.cccHistory : undefined}
          map={map}
          loading={loading}
          failedSources={failedSources}
          dimensions={view?.dimensions}
        />
      </OverviewJumpProvider>

      <footer className="mm-overview__footer" role="note">
        <p>{MACRO_MASTERS_FOOTER}</p>
      </footer>
    </Page>
  )
}

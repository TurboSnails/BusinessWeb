import { MASTER_VIEWS, type MastersView } from './MacroMasters.data'
import React, { Suspense, lazy, useMemo } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import PlainCard from '../components/PlainCard'
import PlainFold from '../components/PlainFold'
import { tierDef, useCompositePosture } from '../features/macro-posture/composite/load'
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
import { mastersPlain } from '../features/macro-masters/plain'
import SummaryCard from '../features/macro-posture/composite/SummaryCard'
import { useReadings } from '../features/macro-masters/readings'
import TopMasters from './TopMasters'

const MasterHoldings = lazy(() => import('./MasterHoldings'))
import { hold } from '../utils/hold'
import '../styles/macro-masters.css'

export const MACRO_MASTERS_FOOTER =
  '整理自公开访谈、演讲与书信，原话注明出处；各人观点会变，读数只是本站数据的映射，不代表他们本人的判断，也不构成买卖建议。'

export const MACRO_MASTERS_LEAD =
  '九位有名的投资人，各有一套看市场的方法。这里照他们的方法，把现在的数据对一遍。只供参考，没有验证过照着做能赚钱。'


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
  const composite = useCompositePosture()
  let compositePlain = composite.status === 'error' ? '这份结论暂时读不到。' : '正在读取…'
  if (composite.status === 'ready') {
    const { final } = composite.data.current
    const tier = tierDef(composite.data, final.tier)
    compositePlain = tier && final.equityShare != null && Number.isFinite(final.equityShare)
      ? `本站另算的结果是「${tier.label}」：股票放到你自己上限的 ${Number((final.equityShare * 100).toFixed(1))}%。`
      : '证据不够，暂时不给股票该放多少。'
  }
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

      {loading && <div className="plain-card hold-height" style={hold(523, 365)}><p className="plain-card__do" role="status">正在读大师们看的数据…</p></div>}
      {view && <PlainCard testId="mm-plain" {...mastersPlain(view)}
        action={<>不用动。股票放多少，只看<Link to="/invest/my-rules">「我的策略」</Link>。</>}
        note={`数据到 ${view.asOf}。是本站照他们公开讲过的方法对出来的，不是他们本人现在的看法。`} />}

      <PlainFold id="mm-composite" title="本站自己的攻守结论" plain={compositePlain}>
        <SummaryCard />
      </PlainFold>

      <OverviewJumpProvider>
        <OverviewNav ready={Boolean(changes)} />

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

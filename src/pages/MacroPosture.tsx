import React, { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { LeadText, Page, Segmented } from '../components/ui'
import TrioNav from '../features/combined-strategy/TrioNav'
import VerdictBar from '../features/combined-strategy/VerdictBar'
import LegacyMarketView from '../features/macro-posture/composite/LegacyMarketView'
import ThreeMarketVotesSection from '../features/macro-posture/ThreeMarketVotesCard'
import UsCompositeView from '../features/macro-posture/composite/UsCompositeView'
import { invalidateCompositeCache, useCompositePosture } from '../features/macro-posture/composite/load'
import { useMacroPostureData } from '../features/macro-posture/data'
import { buildMacroView, POSTURE_RULE_VERSION } from '../features/macro-posture/model'
import type { Market } from '../features/macro-posture/types'
import '../styles/macro-posture.css'

export const MACRO_POSTURE_LEAD =
  '看美国经济好不好、钱松不松，每月底定一次股票放多少。中间的变化只看不动。方法参考九位宏观投资人公开讲过的做法。'

/** A股 / 港股：宏观指标仍是观察版；顶部另有 L-117 研究规则的仓位读数 */
export const MACRO_POSTURE_LEAD_LEGACY =
  'L-117 为研究规则，不纳入综合策略。下方宏观指标仅供观察，未经回测。'

export const MACRO_POSTURE_FOOTER =
  '参考九位宏观投资人的公开方法，提炼成可回测的规则；九位中只有一位给过可机械执行的规则，其余为本站按其方法选取的指标。综合指标规则公开、可回测；A 股与港股的宏观指标仍为观察版，另附研究规则 L-117 的四票仓位读数（历史未证伪，不进综合策略）。读数来自公开数据源。不构成买卖建议。'

const MARKETS: Array<{ id: Market; label: string }> = [
  { id: 'us', label: '美国' },
  { id: 'cn', label: 'A股' },
  { id: 'hk', label: '港股' },
]

function parseMarket(raw: string | null): Market {
  return raw === 'cn' || raw === 'hk' || raw === 'us' ? raw : 'us'
}

export default function MacroPosture(): JSX.Element {
  const [params, setParams] = useSearchParams()
  const market = parseMarket(params.get('market'))
  const [compositeAttempt, setCompositeAttempt] = useState(0)
  const composite = useCompositePosture(undefined, compositeAttempt)
  const { retry: retryLegacy, ...legacy } = useMacroPostureData()
  const retryComposite = (): void => {
    invalidateCompositeCache()
    setCompositeAttempt(n => n + 1)
  }

  const setMarket = (next: Market): void => {
    setParams(prev => {
      const copy = new URLSearchParams(prev)
      copy.set('market', next)
      return copy
    }, { replace: true })
  }

  const legacyView = market !== 'us' && legacy.status === 'ready'
    ? buildMacroView(market, legacy.data[market])
    : null
  const asOf = market === 'us'
    ? (composite.status === 'ready' ? composite.data.current.asOf : null)
    : (legacyView?.asOf ?? (legacy.status === 'ready' ? legacy.data[market].asOf : null))

  return (
    <Page className="mp-page">
      <header className="page-head mp-head">
        <h1>宏观攻守</h1>
        <LeadText className="mp-head__lead" data-testid="mp-head-lead">
          {market === 'us' ? MACRO_POSTURE_LEAD : MACRO_POSTURE_LEAD_LEGACY}
        </LeadText>
        <p className="mp-head__secondary">
          <Link to="/monitor">宏观温度</Link>
          {' · '}
          <Link to="/invest/macro-masters">宏观大师</Link>
          {market !== 'us' ? (
            <>
              {' · '}
              <a href="#macro-posture-candidates">回测备选</a>
            </>
          ) : null}
        </p>
      </header>

      {market === 'us' && composite.status === 'error' ? <VerdictBar /> : null}

      <div className="mp-toolbar">
        <Segmented
          label="市场"
          items={MARKETS}
          value={market}
          onChange={setMarket}
        />
        {asOf ? <p className="mp-asof">宏观截至 {asOf}</p> : null}
      </div>

      {market === 'us' ? (
        <UsCompositeView state={composite} onRetry={retryComposite} />
      ) : (
        <>
          <ThreeMarketVotesSection key={market} market={market} />
          <LegacyMarketView
            market={market}
            view={legacyView}
            status={legacy.status === 'ready' ? 'ready' : legacy.status}
            onRetry={retryLegacy}
          />
        </>
      )}

      <TrioNav />
      <footer className="mp-footer" role="note">
        <p>{market === 'us' && composite.status === 'ready'
          ? `规则版本 ${composite.data.ruleVersion}`
          : POSTURE_RULE_VERSION}
        </p>
        <p>{MACRO_POSTURE_FOOTER}</p>
      </footer>
    </Page>
  )
}

import React from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { LeadText, Page, Segmented } from '../components/ui'
import TrioNav from '../features/combined-strategy/TrioNav'
import VerdictBar from '../features/combined-strategy/VerdictBar'
import { RULE_VERSION as CYCLE_RULE_VERSION } from '../features/market-cycle/engine'
import AhRadarView from '../features/market-radar/ah/AhRadarView'
import { useMarketRadar } from '../features/market-radar/load'
import RadarView from '../features/market-radar/RadarView'
import '../styles/market-radar.css'

export const MARKET_RADAR_LEAD =
  '看看股票贵不贵。再看大家已经把多少钱放在股票里。只供参考，不改变仓位。'

/** A股 / 港股页签的导语 */
export const MARKET_RADAR_LEAD_AH =
  '这页用牛熊周期页的数据看股市冷热。还没验证这些数能不能预测涨跌。只作参考，不用调整股票比例。'

export const MARKET_RADAR_FOOTER =
  '美股雷达的规则先验设定并公开历史检验；验证期只作报告、不参与挑选。A股、港股读数借自牛熊周期面板，未经检验。读数来自公开数据源。只描述股市冷热与各维度现状，不改变仓位，不构成买卖建议。'

export type RadarMarket = 'us' | 'cn' | 'hk'

const MARKETS: Array<{ id: RadarMarket; label: string }> = [
  { id: 'us', label: '美股' },
  { id: 'cn', label: 'A股' },
  { id: 'hk', label: '港股' },
]

export function parseRadarMarket(raw: string | null): RadarMarket {
  return raw === 'cn' || raw === 'hk' || raw === 'us' ? raw : 'us'
}

export default function MarketRadar(): JSX.Element {
  const { retry, ...radar } = useMarketRadar()
  const [params, setParams] = useSearchParams()
  const market = parseRadarMarket(params.get('market'))

  const setMarket = (next: RadarMarket): void => {
    setParams(prev => {
      const copy = new URLSearchParams(prev)
      copy.set('market', next)
      copy.delete('index')
      return copy
    }, { replace: true })
  }

  return (
    <Page className="mr-page">
      <header className="page-head mr-head">
        <h1>市场雷达</h1>
        <Link to={`/invest/macro-posture?market=${market}`}>宏观攻守 →</Link>
        <LeadText className="mr-head__lead" data-testid="mr-head-lead">
          {market === 'us' ? MARKET_RADAR_LEAD : MARKET_RADAR_LEAD_AH}
        </LeadText>
      </header>

      <div className="mr-toolbar">
        <Segmented label="市场" items={MARKETS} value={market} onChange={setMarket} />
      </div>

      {market === 'us'
        ? <RadarView state={radar} onRetry={retry} />
        : <AhRadarView key={market} market={market} radar={radar} />}

      {market === 'us' && <VerdictBar />}
      <TrioNav />
      <footer className="mr-footer" role="note">
        <p>
          {market !== 'us'
            ? `六维规则 ${CYCLE_RULE_VERSION}`
            : radar.status === 'ready' ? `规则版本 ${radar.data.ruleVersion}` : '规则版本 radar-v1'}
        </p>
        <p>{MARKET_RADAR_FOOTER}</p>
      </footer>
    </Page>
  )
}

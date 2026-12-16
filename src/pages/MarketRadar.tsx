import React from 'react'
import { useSearchParams } from 'react-router-dom'
import { LeadText, Page, Segmented } from '../components/ui'
import TrioNav from '../features/combined-strategy/TrioNav'
import VerdictBar from '../features/combined-strategy/VerdictBar'
import { RULE_VERSION as CYCLE_RULE_VERSION } from '../features/market-cycle/engine'
import AhRadarView from '../features/market-radar/ah/AhRadarView'
import { useMarketRadar } from '../features/market-radar/load'
import RadarView from '../features/market-radar/RadarView'
import '../styles/market-radar.css'

export const MARKET_RADAR_LEAD =
  '这是我自建的指标体系：从流动性、估值、仓位与拥挤度、交易结构、盈利五个维度看美股冷热，每项给出读数与历史位置。与大师方案（宏观攻守）完全独立，不影响其结论，也不进入其打分、置信度与前推记录。'

/** A股 / 港股页签的导语 */
export const MARKET_RADAR_LEAD_AH =
  'A股、港股没有自建雷达，这里借用牛熊周期面板的六个维度（估值、资金、宽度、宏观、技术、海外），列出每一维的读数、日期和数据从哪天开始有。只展示、未经检验，不改变仓位。'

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
        <h1 className="visually-hidden">市场雷达</h1>
        <LeadText className="mr-head__lead" data-testid="mr-head-lead">
          {market === 'us' ? MARKET_RADAR_LEAD : MARKET_RADAR_LEAD_AH}
        </LeadText>
        <TrioNav />
      </header>

      {market === 'us' ? <VerdictBar /> : null}

      <div className="mr-toolbar">
        <Segmented label="市场" items={MARKETS} value={market} onChange={setMarket} />
      </div>

      {market === 'us'
        ? <RadarView state={radar} onRetry={retry} />
        : <AhRadarView market={market} radar={radar} />}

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

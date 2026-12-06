import React from 'react'
import CapComparisonTable from '../macro-posture/composite/CapComparisonTable'
import { CAGR_GUARD_PP, CAP_ROWS, SPX_HOLD, WORST_DRAWDOWN, pct1, worstDrawdownText } from '../macro-posture/composite/capComparison'
import CaliberTable from './CaliberTable'
import { BEAR_RECORD, SINCE_2015_GAP_PP, V22_RELIABILITY } from './decision'
import type { CombinedStrategyFile } from './types'

/**
 * 证据有多硬：现行规则（上限 100%）对一直持有标普的按日回测、四种上限对照、最坏的一次、可信度与局限。
 * 数字读 capComparison（cap-table.json / month-end-close results.json）与 L-128 可靠度复核 results.json。
 */
export default function EvidencePanel({ data }: { data: CombinedStrategyFile }): JSX.Element {
  const full = CAP_ROWS.find(r => r.cap === 100)
  const worstIn2008 = /^200[89]/.test(WORST_DRAWDOWN.trough)
  const dsr = V22_RELIABILITY.dsr

  return (
    <section className="cs-evidence" id="cs-evidence" aria-labelledby="cs-evidence-title" data-testid="cs-evidence">
      <h2 id="cs-evidence-title">证据有多硬</h2>
      <p className="cs-lead" data-testid="cs-evidence-summary">
        回测里它确实少跌很多：最深一次 {pct1(WORST_DRAWDOWN.maxDd)}，一直持有标普是 {pct1(SPX_HOLD.maxDd)}。
        代价是每年少赚一点。但这些都是看过的历史，复核给的可信度是「{V22_RELIABILITY.rating}」。
      </p>

      {full ? (
        <ul className="cs-evidence__facts" data-testid="cs-evidence-facts">
          <li data-testid="cs-evidence-backtest">
            <strong>回测：</strong>1973–2026 年，按日净值，年化 {pct1(full.cagr)}、最大回撤 {pct1(full.maxDd)}；
            一直持有标普 {pct1(SPX_HOLD.cagr)} / {pct1(SPX_HOLD.maxDd)}。
            年化少 {Math.abs(full.dCagrPp).toFixed(1)} 个百分点，回撤浅 {Math.abs(full.dDdPp).toFixed(1)} 个百分点。
          </li>
          <li data-testid="cs-evidence-worst">
            <strong>最坏的一次：</strong>{worstDrawdownText()}。
            {worstIn2008 ? '' : '2008 年那一轮比这浅。'}
            把历史重新抽样，较差 5% 的情形约 {pct1(WORST_DRAWDOWN.worse5)}。资金要能放 5 年以上，中途不卖。
          </li>
          <li data-testid="cs-evidence-reliability">
            <strong>可信度：{V22_RELIABILITY.rating}。</strong>
            {dsr != null ? `扣掉试过很多写法的运气后（DSR）只剩 ${dsr.toFixed(2)}。` : ''}
            历史 {BEAR_RECORD.events} 次熊市里有效 {BEAR_RECORD.effective} 次。
            <span className="cs-small">（L-128 可靠度复核）</span>
          </li>
          <li data-testid="cs-evidence-limit">
            <strong>局限：</strong>优势一部分来自 2000、2008 两次大熊市。2015 年以后，它每年比标普少赚约 {SINCE_2015_GAP_PP} 个百分点（按月口径）。
          </li>
        </ul>
      ) : null}

      <h3 className="cs-subhead">上限设多少：100 / 80 / 70 / 60 对照</h3>
      <p className="cs-muted" data-testid="cs-evidence-caps">
        守住「年化最多少 {CAGR_GUARD_PP} 个百分点」的只有 {CAP_ROWS.filter(r => r.guardOk).map(r => `${r.cap}%`).join('、')}。压得越低，回撤越浅，少赚越多。
      </p>
      <CapComparisonTable highlight={100} />

      <details className="cs-evidence__more" data-testid="cs-evidence-caliber">
        <summary>回撤按哪个口径算（按日、按月、按周、月均价对照）</summary>
        <CaliberTable data={data} />
      </details>
    </section>
  )
}

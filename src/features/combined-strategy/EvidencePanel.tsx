import { SINGLE_RULE_NOTE } from './labels'
import { Details } from '../../components/ui/Details'
import React, { useState } from 'react'
import PlainFold from '../../components/PlainFold'
import CapComparisonTable from '../macro-posture/composite/CapComparisonTable'
import { CAGR_GUARD_PP, CAP_ROWS, SPX_HOLD, WORST_DRAWDOWN, pct1, worstDrawdownText } from '../macro-posture/composite/capComparison'
import CaliberTable from './CaliberTable'
import { BEAR_RECORD, SINCE_2015_GAP_PP, V22_RELIABILITY } from './decision'
import type { CombinedStrategyFile } from './types'

/** 只切换历史回测样本，不写入个人仓位上限。 */
function CapPreview(): JSX.Element {
  const [sample, setSample] = useState(CAP_ROWS[0])
  return (
    <div className="cs-preview">
      <div className="cs-preview__head">
        <h3>如果限制股票最多放多少</h3>
        <div role="group" aria-label="选择回测上限">
          {CAP_ROWS.map(row => <button key={row.cap} type="button" aria-pressed={sample.cap === row.cap}
            onClick={() => setSample(row)}>{row.cap}%</button>)}
        </div>
      </div>
      <p className="cs-small">点上面的数字，看 1973–2026 年照这个上限做的结果。只是看看，不会改你的设置。</p>
      <dl className="cs-preview__figures" aria-live="polite">
        <div>
          <dt>平均每年赚</dt>
          <dd>{pct1(sample.cagr)}</dd>
          <dd>标普 {pct1(SPX_HOLD.cagr)}</dd>
        </div>
        <div>
          <dt>最惨时跌</dt>
          <dd>{pct1(sample.maxDd)}</dd>
          <dd>标普 {pct1(SPX_HOLD.maxDd)}</dd>
        </div>
        <div data-pass={sample.guardOk}>
          <dt>和标普比</dt>
          <dd>{sample.guardOk ? '及格' : '不及格'}</dd>
          <dd>每年{sample.dCagrPp < 0 ? '少' : '多'}赚 {Math.abs(sample.dCagrPp).toFixed(1)} 个百分点</dd>
        </div>
      </dl>
      <Details foldId="evidence" className="cs-research-fold">
        <summary>全部上限与标普的对照表</summary>
        <CapComparisonTable highlight={sample.cap} />
      </Details>
    </div>
  )
}

/**
 * 证据有多硬：现行规则（上限 100%）对一直持有标普的按日回测、四种上限对照、最坏的一次、可信度与局限。
 * 数字读 capComparison（cap-table.json / month-end-close results.json）与 L-128 可靠度复核 results.json。
 */
export default function EvidencePanel({ data }: { data: CombinedStrategyFile }): JSX.Element {
  const full = CAP_ROWS.find(r => r.cap === 100)
  const worstIn2008 = /^200[89]/.test(WORST_DRAWDOWN.trough)
  const dsr = V22_RELIABILITY.dsr

  return (
    <PlainFold id="cs-evidence" className="cs-evidence" testId="cs-evidence" title="靠不靠得住"
      plain={`过去五十多年里，最惨时跌 ${pct1(Math.abs(WORST_DRAWDOWN.maxDd))}，一直拿着标普要跌 ${pct1(Math.abs(SPX_HOLD.maxDd))}；代价是每年少赚一点。`}>
      <p className="cs-lead" data-testid="cs-evidence-summary">
        拿 1973 年以来的历史算：照这条规则做，最惨时跌 {pct1(Math.abs(WORST_DRAWDOWN.maxDd))}；一直拿着标普，最惨时跌 {pct1(Math.abs(SPX_HOLD.maxDd))}。
        每年赚得比标普少一点。这个结论的可信度：{V22_RELIABILITY.rating}。
        <strong>{SINGLE_RULE_NOTE}</strong>
      </p>

      {full ? (
        <Details foldId="history" className="cs-research-fold cs-history">
          <summary>最惨的几次、可信度和缺点</summary>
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
        </Details>
      ) : null}

      <CapPreview />
      <p className="cs-muted" data-testid="cs-evidence-caps">
        及格线是每年最多少赚 {CAGR_GUARD_PP} 个百分点，只有 {CAP_ROWS.filter(r => r.guardOk).map(r => `${r.cap}%`).join('、')} 及格。限制得越低，跌得越少，也少赚得越多。
      </p>

      <Details foldId="caliber" className="cs-evidence__more" data-testid="cs-evidence-caliber">
        <summary>跌多深有几种算法（按天、按周、按月）</summary>
        <CaliberTable data={data} />
      </Details>
    </PlainFold>
  )
}

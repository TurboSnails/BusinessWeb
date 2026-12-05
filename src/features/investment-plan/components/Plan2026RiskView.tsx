import React from 'react'
import { RISK_SAMPLE, calculateRiskContribution } from '../../plan/riskContribution'
import { fmtPct, num } from '../planFormat'
import { Note } from './planUi'
import { type Holding } from '../plan2026Data'

export const RiskView: React.FC<{ rows: Holding[]; useAmount: boolean }> = ({ rows, useAmount }) => {
  const result = calculateRiskContribution(
    rows.map(r => ({ name: r.name, weight: useAmount ? num(r.amount) || 0 : num(r.target) || 0 }))
  )
  if (result.portfolioVol == null) {
    return <Note tone="gray">填入资产名称（如标普500、红利低波、纯债、黄金、恒生科技、A股宽基）和金额或目标占比后，这里会显示各项承担的风险比例。</Note>
  }
  const bar = (pct: number, color: string) => (
    <div className="plan-bar">
      <div className="plan-bar__track">
        <div className="plan-bar__fill" style={{ width: `${Math.max(0, Math.min(100, pct))}%`, background: color }} />
      </div>
      <span className="plan-bar__pct">{fmtPct(pct, 0)}</span>
    </div>
  )
  // 债券本来就几乎不贡献波动，所以"某一项风险畸高"只在风险资产内部比较
  const risky = result.items.filter(i => i.weight != null && i.assetId !== 'bond')
  const riskyWeight = risky.reduce((a, i) => a + (i.weight ?? 0), 0)
  const riskyRisk = risky.reduce((a, i) => a + (i.contribution ?? 0), 0)
  const top = risky.reduce<(typeof risky)[number] | null>((a, b) => (a == null || (b.contribution ?? 0) > (a.contribution ?? 0) ? b : a), null)
  const topWeight = top ? (top.weight ?? 0) * 100 : 0
  const topInRisky = top && riskyWeight > 0 ? ((top.weight ?? 0) / riskyWeight) * 100 : 0
  const topRisk = top ? (top.contribution ?? 0) * 100 : 0
  const showTop = top != null && topRisk >= 40 && topRisk > topInRisky * 1.5
  return (
    <div>
      <div className="plan-subhead">权重 vs 风险贡献（{useAmount ? '按当前金额' : '按目标占比'}）</div>
      <div className="ui-table-wrap plan-table-wrap">
        <table className="ui-table plan-table">
          <thead>
            <tr>
              {['资产', '钱的占比', '风险占比', '风险 ÷ 钱'].map(h => (
                <th key={h}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {result.items.map((it, i) => (
              <tr key={`${it.name}-${i}`}>
                <td>{it.name}</td>
                {it.weight == null || it.contribution == null ? (
                  <td className="plan-muted" colSpan={3}>
                    {it.assetId == null ? '未识别，未纳入风险测算' : '—'}
                  </td>
                ) : (
                  <>
                    <td className="plan-minw-140">{bar(it.weight * 100, 'var(--system-blue)')}</td>
                    <td className="plan-minw-140">{bar(it.contribution * 100, 'var(--system-red)')}</td>
                    <td>{(it.multiple ?? 0).toFixed(2)}×</td>
                  </>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="ui-stack ui-stack--sm plan-mt">
        {showTop && top && (
          <Note tone="yellow">
            「{top.name}」只占钱的 {fmtPct(topWeight, 0)}（占风险资产的 {fmtPct(topInRisky, 0)}），却承担约 {fmtPct(topRisk, 0)} 的组合波动。要降低组合风险，调这一项或权益总占比，比调其他项有效得多。
          </Note>
        )}
        {risky.length > 0 && risky.length < result.items.filter(i => i.weight != null).length && (
          <Note tone="gray">
            股票、黄金等风险资产合计占钱的 {fmtPct(riskyWeight * 100, 0)}，承担约 {fmtPct(riskyRisk * 100, 0)} 的组合波动：风险几乎全来自这一块，债券的作用是缓冲，不是提供波动。{result.items.some(i => (i.contribution ?? 0) < 0) && '合计超过 100% 是因为债券与权益在这段历史里略呈负相关，风险贡献为负，起到了对冲作用。'}
          </Note>
        )}
        {result.unmatched.length > 0 && (
          <Note tone="gray">
            未识别并排除：{result.unmatched.join('、')}（识别范围：标普500、红利、债券、黄金、恒生科技、A股宽基；风险测算只覆盖已识别的 {fmtPct(result.coverage * 100, 0)}）。
          </Note>
        )}
        <Note tone="gray">
          组合年化波动约 {fmtPct(result.portfolioVol * 100)}。波动率与相关系数取自书第9章9.7同一段历史（{RISK_SAMPLE}，未计汇率，恒生科技为价格指数），反映的是结构，不是对未来波动的预测；极端行情里相关性通常会上升，这里没有测。
        </Note>
      </div>
    </div>
  )
}

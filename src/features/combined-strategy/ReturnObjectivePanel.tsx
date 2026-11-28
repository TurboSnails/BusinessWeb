import React from 'react'
import { Link } from 'react-router-dom'
import { TableWrap } from '../../components/ui'
import { formatNum2, formatPct1, visibleText } from './labels'
import { holdTier } from './ReturnObjectiveNow'
import {
  RETURN_OBJECTIVE,
  RETURN_OBJECTIVE_TITLE,
  returnObjectiveLimits,
  shareText,
  type ReturnObjectiveData,
} from './returnObjective'
import type { CombinedStrategyFile } from './types'

/**
 * 按收益目标的配置：映射表、回测对照（M13 / 现行 v2.2 / 持有标普）与限制。
 * 数字来自 src/data/return-objective.json（研究结果导出），不在前端重算。
 */
export default function ReturnObjectivePanel({
  data,
  source = RETURN_OBJECTIVE,
}: {
  data: CombinedStrategyFile
  source?: ReturnObjectiveData
}): JSX.Element {
  const { tier } = holdTier(data.current)
  const { range } = source
  const limits = returnObjectiveLimits(source)

  return (
    <section className="cs-return" id="cs-return" aria-labelledby="cs-return-title">
      <h2 id="cs-return-title">{RETURN_OBJECTIVE_TITLE}</h2>
      <p className="cs-lead" data-testid="cs-return-lead">
        目标改为「年化高于一直持有标普、同时最大回撤更浅」后，美股的推荐配置是：宏观攻守 v2.2 每一档的仓位都乘以 1.3，最多 130%，超过 100% 的部分借钱买。档位怎么定完全不变；现行 v2.2 保留作对照。其他市场不加杠杆。
      </p>

      <TableWrap label="两套配置的五档仓位" className="cs-rules__scroll cs-return__map-wrap">
        <table className="cs-table cs-return__map" data-testid="cs-return-map">
          <thead>
            <tr>
              <th scope="col">档位</th>
              <th scope="col">按收益目标</th>
              <th scope="col">现行 v2.2</th>
            </tr>
          </thead>
          <tbody>
            {source.mapping.map(row => (
              <tr
                key={row.tier}
                className={row.tier === tier ? 'is-highlight' : undefined}
                data-tier={row.tier}
                data-testid={row.tier === tier ? 'cs-return-map-current' : undefined}
              >
                <th scope="row">{row.label}{row.tier === tier ? '（本月）' : ''}</th>
                <td className="num">
                  {shareText(row.m13)}
                  {row.m13 > 1 ? <span className="cs-muted">（融资 {shareText(row.m13 - 1)}）</span> : null}
                </td>
                <td className="num">{shareText(row.v22)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>

      <h3 className="cs-subhead">回测对照（{range.from} 至 {range.to}，{range.months} 个月）</h3>
      <TableWrap label="按收益目标回测对照" className="cs-fusion__scroll" stickyFirst>
        <table className="cs-table cs-return__table" data-testid="cs-return-table">
          <thead>
            <tr>
              <th scope="col">配置</th>
              <th scope="col">全期年化</th>
              <th scope="col">全期最大回撤</th>
              <th scope="col">全期夏普</th>
              <th scope="col">平均仓位</th>
              <th scope="col">1973–1999 年化</th>
              <th scope="col">1973–1999 回撤</th>
              <th scope="col">2000–2026 年化</th>
              <th scope="col">2000–2026 回撤</th>
            </tr>
          </thead>
          <tbody>
            {source.rows.map(row => (
              <tr key={row.id} data-row={row.id} className={row.id === 'M13' ? 'is-highlight' : undefined}>
                <th scope="row">{row.label}</th>
                <td className="num">{formatPct1(row.full.cagr)}</td>
                <td className="num">{formatPct1(row.full.maxDd)}</td>
                <td className="num">{visibleText(formatNum2(row.full.sharpe))}</td>
                <td className="num">{formatPct1(row.full.avgExposure)}</td>
                <td className="num">{formatPct1(row.early.cagr)}</td>
                <td className="num">{formatPct1(row.early.maxDd)}</td>
                <td className="num">{formatPct1(row.late.cagr)}</td>
                <td className="num">{formatPct1(row.late.maxDd)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <p className="cs-muted" data-testid="cs-return-basis">
        口径与宏观攻守页的回测相同：按月调仓、标普月均价含股息、现金按 3 个月国库券计息、不计交易成本；借款利率按无风险利率 + {(source.spreadMain * 100).toFixed(1)}%。月均价会让回撤看起来比按每天收盘浅。
      </p>

      <h3 className="cs-subhead">必须先知道的限制</h3>
      <ul className="cs-disclosures cs-return__limits" data-testid="cs-return-limits">
        {limits.map(item => <li key={item}>{visibleText(item)}</li>)}
      </ul>
      <p className="cs-muted">
        完整说明见<Link to="/invest/strategy/spec">策略说明书</Link>「按收益目标的配置」一章。不构成买卖建议。
      </p>
    </section>
  )
}

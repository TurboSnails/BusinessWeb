import React from 'react'
import { Link } from 'react-router-dom'
import { TableWrap } from '../../components/ui'
import { formatNum2, formatPct1, visibleText } from './labels'
import {
  NO_LEVERAGE_DECISION,
  holdTier,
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
        <strong>{NO_LEVERAGE_DECISION}</strong>
      </p>
      <p className="cs-muted" data-testid="cs-return-what">
        这一节保留的是另一套配置作对照：宏观攻守 v2.2 每一档的仓位都乘以 1.3，最多 130%，超过 100% 的部分借钱买。按 2026-11-28 那版目标（年化高于一直持有标普、同时最大回撤更浅），历史上只有它字面满足，但优势很薄、主要来自 2000 年以后，而且要融资。按 2026-12-06 改定的目标（年化最多少 1 个百分点、少跌的比少赚的多），现行 v2.2 本身就过线，用不着借钱；所以现行仓位仍按 v2.2，不加杠杆。
      </p>

      <TableWrap label="两套配置的五档仓位" className="cs-rules__scroll cs-return__map-wrap">
        <table className="cs-table cs-return__map" data-testid="cs-return-map">
          <thead>
            <tr>
              <th scope="col">档位</th>
              <th scope="col">× 1.3 对照</th>
              <th scope="col">现行 v2.2（采用）</th>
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
        口径与宏观攻守页的回测相同：按月调仓、标普月均价含股息、现金按 3 个月国库券计息、不计交易成本；借款利率按无风险利率 + {(source.spreadMain * 100).toFixed(1)}%。月均价会让回撤看起来比按每天收盘浅，这里的回撤是对照口径，不是主口径（次月第 3 个交易日成交、按日净值，见「为什么这么做」）。
      </p>

      <h3 className="cs-subhead">必须先知道的限制</h3>
      <ul className="cs-disclosures cs-return__limits" data-testid="cs-return-limits">
        {limits.map(item => <li key={item}>{visibleText(item)}</li>)}
      </ul>
      {source.cn && source.cn.rows.length ? (
        <>
          <h3 className="cs-subhead">A 股：现有规则按 2026-11-28 那版目标对照（不加杠杆）</h3>
          <p className="cs-muted" data-testid="cs-return-cn-lead">
            只摘录已经做过的研究在已看过窗口上的数字，按当时「年化高于沪深 300 且回撤更浅」字面对照，不重算、不改原结论。字面满足的红利低波，少亏几乎全部来自 2021–2023 年一段，按原门槛已判不通过；所以按那版目标 A 股没有可以采用的方案。按 2026-12-06 的目标，A 股各项的读数和档位见<Link to="/invest/strategy-lab?tab=all#lab-ranking">综合排名</Link>（例如五月卖出半仓过线、证据弱，在 B 档）。
          </p>
          <TableWrap label="A 股现有规则按新目标对照" className="cs-fusion__scroll" stickyFirst>
            <table className="cs-table cs-return__table" data-testid="cs-return-cn">
              <thead>
                <tr>
                  <th scope="col">规则</th>
                  <th scope="col">窗口</th>
                  <th scope="col">年化</th>
                  <th scope="col">最大回撤</th>
                  <th scope="col">沪深 300 年化</th>
                  <th scope="col">沪深 300 回撤</th>
                  <th scope="col">字面满足那版目标</th>
                  <th scope="col">原结论</th>
                </tr>
              </thead>
              <tbody>
                {source.cn.rows.map(row => (
                  <tr key={row.id} data-row={row.id}>
                    <th scope="row">{row.rule}<span className="cs-muted">（{row.study}）</span></th>
                    <td>{row.window}</td>
                    <td className="num">{formatPct1(row.ann)}</td>
                    <td className="num">{formatPct1(row.maxDd)}</td>
                    <td className="num">{formatPct1(row.benchAnn)}</td>
                    <td className="num">{formatPct1(row.benchMaxDd)}</td>
                    <td>{row.meets ? '是' : '否（年化更低）'}</td>
                    <td>{row.verdict}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
          <p className="cs-muted">
            同样的择时规则放到 15 个中证指数上：L-056 在 2005–2010 年只有 {source.cn.indexCounts.l056.meets} / {source.cn.indexCounts.l056.n} 个指数年化不低于各自持有；
            L-004 影子规则 2011 年以来是 {source.cn.indexCounts.l004.meets} / {source.cn.indexCounts.l004.n} 个。回撤普遍更浅，靠的是平均仓位低。L-053 的对照按全收益指数扣费与红利税，L-056 / L-004 的「持有」是指数收盘、现金记 0，两套口径不能直接横比。
          </p>
        </>
      ) : null}

      <p className="cs-muted">
        完整说明见<Link to="/invest/strategy/spec">策略说明书</Link>「按收益目标的配置」一章。不构成买卖建议。
      </p>
    </section>
  )
}

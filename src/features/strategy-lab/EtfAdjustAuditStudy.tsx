import React from 'react'
import { TableWrap } from '../../components/ui'
import data from './data/etf-adjust-audit.json'

/** L-095 ETF 复权口径审计（描述性，0 次试验）。数字来自 docs/research/etf-adjust-audit-2026-11-30/results.json（export_ui.py 导出，第二实现一致） */

type T1Row = { label: string; n: number; ruleQ: number; ruleP: number; holdQ: number; holdP: number; higherQ: number; higherP: number; ruleDdP: number; holdDdP: number; shallowerQ: number; shallowerP: number }
type T3Row = { window: string; plan: string; n: number; annH: number; annP: number; holdH: number; holdP: number; bothH: number; bothP: number; ddP: number; holdDdP: number }
type T2Row = { split: string; macdSelB: number; macdSelBeatB: string; hsAllB: number; hsAllBeatB: number; cybAllB: number; hsSelB: number; hsSelNB: string; ddB: number; holdDdB: number; macdSelGapD: number }

const T1 = data.t1 as T1Row[]
const T3 = data.t3 as T3Row[]
const T2 = data.t2 as T2Row[]
const PUB = data.t2published as Record<string, { macdSel: number[]; hsAll: number[]; hsSel: number[]; cybAll: number[] }>
const pct = (v: number, d = 1): string => `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(d)}%`
const pts = (v: number, d = 1): string => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(d)}`
const md = (s: string): string => s.slice(5)
const five = T1[0]
const t3hs = T3.find(r => r.window === '2021 年起' && r.plan === '沪深 300 择时')!
const shift = data.t3PerEtfShift
const beta = data.beta510300
const b = (y: string) => beta.find(x => x.year === y)!

export default function EtfAdjustAuditStudy(): JSX.Element {
  return (
    <article className="ss-section lab-study" id="lab-etf-adjust-audit" aria-labelledby="lab-etf-adjust-audit-title" data-testid="lab-etf-adjust-audit">
      <p className="lab-status">
        {data.date} · {data.study} · 预注册 {data.prereg} · 数据质量审计，描述性、计 {data.trials} 次试验 · 不改任何原结论
      </p>
      <h3 id="lab-etf-adjust-audit-title">ETF 复权口径审计：前复权算错的收益要不要紧？</h3>

      <div className="ss-cover lab-answer" data-testid="lab-etf-adjust-audit-answer">
        <p className="ss-cover__summary">
          <strong>没有任何一条已公布的结论翻转；三项研究的数字需要更正，影子运行今天的读数完全不受影响。</strong>
          东财、腾讯的「前复权」是把早年价格减去之后的分红，红利 ETF 早年被压到接近 0 甚至负数（510880 最低 {data.negativeQ[0].minQ} 元），涨跌幅被放大；「后复权」是加上之前的分红，近年涨跌被压小。
          按分红比例重算后：朋友择时分时段回测的规则年化中位从 {pct(five.ruleQ)} 降到 {pct(five.ruleP)}（持有不变，回撤更浅仍是 {five.shallowerP} / {five.n}）；
          Train 长历史 2021 年起的沪深 300 择时从 {pct(t3hs.annH)} 升到 {pct(t3hs.annP)}；朋友策略样本外的四条结论都不变。
        </p>
      </div>

      <p className="ss-p">
        <strong>做法</strong>：全仓找出用东财 / 腾讯复权 ETF 日线的研究、脚本和页面；对 {data.events.etfs} 只 ETF 用「东财不复权价格 + 天天基金分红送配表」自己按比例复权（分红按占前一日价格的比例并入收益，拆分按份额比例调整，最新价与实际价格相同）。
        分红表与东财前复权、后复权推出的分红 {data.events.divMatched} / {data.events.divs} 笔逐笔一致；再用同一份规则代码，把输入换成按比例复权的价格重算已公布的数字。
        第二套独立实现核对了 {data.replication.compared} 项（除一处浮点并列外最大差 {data.replication.maxAbsDiff.toExponential(1)}）。
      </p>

      <h4 className="ss-h3">各项结论</h4>
      <TableWrap label="各项核对结论">
        <table className="cs-table" data-testid="lab-etf-adjust-audit-verdicts">
          <thead>
            <tr><th scope="col">对象</th><th scope="col">结论</th><th scope="col">要点</th></tr>
          </thead>
          <tbody>
            {data.verdicts.map(v => (
              <tr key={v.study}><th scope="row" className="lab-sticky">{v.study}</th><td><strong>{v.verdict}</strong></td><td>{v.line}</td></tr>
            ))}
          </tbody>
        </table>
      </TableWrap>

      <h4 className="ss-h3">失真有多大：沪深 300 ETF（510300）对沪深 300 全收益指数的 β</h4>
      <p className="ss-p">
        正常的 ETF 跟指数应当 1 比 1。前复权在 2012–2014 年约 {b('2013').Q.toFixed(2)}–{b('2014').Q.toFixed(2)}（涨跌被放大一半），后复权到 2025 年只有 {b('2025').H.toFixed(2)}；按比例复权在 {Math.min(...beta.map(x => x.P)).toFixed(2)}–{Math.max(...beta.map(x => x.P)).toFixed(2)} 之间。
        分红最多的酒 ETF（512690）前复权算出上市以来年化 {pct(data.worstEtf.cagrQ)}，实际只有 {pct(data.worstEtf.cagrP)}。单日涨跌超过 ±15% 的日子，前复权有 {data.extremeDays.Q} 天，按比例复权只有 {data.extremeDays.P} 天（都是真实的涨跌停行情）。
      </p>
      <TableWrap label="510300 逐年 β">
        <table className="cs-table" data-testid="lab-etf-adjust-audit-beta">
          <thead>
            <tr><th scope="col">年份</th><th scope="col" className="num">按比例复权</th><th scope="col" className="num">前复权</th><th scope="col" className="num">后复权</th></tr>
          </thead>
          <tbody>
            {beta.filter(x => ['2012', '2014', '2017', '2019', '2022', '2025'].includes(x.year)).map(x => (
              <tr key={x.year}><th scope="row">{x.year}</th><td className="num">{x.P.toFixed(2)}</td><td className="num">{x.Q.toFixed(2)}</td><td className="num">{x.H.toFixed(2)}</td></tr>
            ))}
          </tbody>
        </table>
      </TableWrap>

      <h4 className="ss-h3">朋友择时分时段回测（L-063）：规则年化约低 1 个百分点</h4>
      <TableWrap label="L-063 重算">
        <table className="cs-table" data-testid="lab-etf-adjust-audit-t1">
          <thead>
            <tr>
              <th scope="col">分组 / 时段</th><th scope="col" className="num">只数</th>
              <th scope="col" className="num">规则年化中位（原 → 重算）</th><th scope="col" className="num">持有年化中位（原 → 重算）</th>
              <th scope="col" className="num">规则更高（原 → 重算）</th><th scope="col" className="num">回撤 规则 / 持有（重算）</th>
            </tr>
          </thead>
          <tbody>
            {T1.map(r => (
              <tr key={r.label}>
                <th scope="row" className="lab-sticky">{r.label}</th><td className="num">{r.n}</td>
                <td className="num">{pct(r.ruleQ)} → <strong>{pct(r.ruleP)}</strong></td><td className="num">{pct(r.holdQ)} → {pct(r.holdP)}</td>
                <td className="num">{r.higherQ} → {r.higherP}</td><td className="num">{pct(r.ruleDdP)} / {pct(r.holdDdP)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <p className="lab-legend">「急跌」段不足一年，报区间总收益。持有几乎不变（多数 ETF 不分红），规则变低主要因为择时比值 510300 ÷ 510880：红利 ETF 被前复权压低后，比值对它的涨跌过度敏感。</p>

      <h4 className="ss-h3">朋友策略样本外（L-003）：四条结论都不变</h4>
      <TableWrap label="L-003 重算">
        <table className="cs-table" data-testid="lab-etf-adjust-audit-t2">
          <thead>
            <tr>
              <th scope="col">样本外起点</th><th scope="col" className="num">MACD 名单超额（原 → 重算）</th>
              <th scope="col" className="num">沪深 300 择时全部（原 → 重算）</th><th scope="col" className="num">创业板择时全部（原 → 重算）</th>
              <th scope="col" className="num">择时入选组（原 → 重算）</th><th scope="col" className="num">平均回撤 择时 / 持有（重算）</th>
            </tr>
          </thead>
          <tbody>
            {T2.map(r => {
              const p = PUB[r.split]
              return (
                <tr key={r.split}>
                  <th scope="row">{r.split.slice(0, 7)}</th>
                  <td className="num">{pts(p.macdSel[0])} → <strong>{pts(r.macdSelB)}</strong>（{r.macdSelBeatB}）</td>
                  <td className="num">{pts(p.hsAll[0])} → <strong>{pts(r.hsAllB)}</strong>（{r.hsAllBeatB}/76）</td>
                  <td className="num">{pts(p.cybAll[0])} → {pts(r.cybAllB)}</td>
                  <td className="num">{pts(p.hsSel[0])} → {pts(r.hsSelB)}（{r.hsSelNB}）</td>
                  <td className="num">{pct(r.ddB)} / {pct(r.holdDdB)}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </TableWrap>
      <p className="lab-legend">
        超额 = 策略年化 − 一直持有年化（个百分点），各 ETF 等权平均。原文的数据还混有新浪不含分红的 34 只和腾讯取数缺口（每 3 年缺 1–5 月，2023-01 起点正落在缺口里，单看这个缺口就能把 2023 年的 MACD 名单超额推到 {pts(T2[0].macdSelGapD)}），所以「原」与「重算」不能逐只比；用完整、按比例复权的数据，MACD 名单仍然没有预测力，择时仍把回撤减半。
      </p>

      <h4 className="ss-h3">Train 长历史回测：汇总方向不变，单只 ETF 普遍要重算</h4>
      <TableWrap label="Train 长历史重算">
        <table className="cs-table" data-testid="lab-etf-adjust-audit-t3">
          <thead>
            <tr>
              <th scope="col">窗口</th><th scope="col">方案</th><th scope="col" className="num">只数</th>
              <th scope="col" className="num">策略年化中位（原 → 重算）</th><th scope="col" className="num">持有年化中位（原 → 重算）</th>
              <th scope="col" className="num">年化更高且回撤更浅（原 → 重算）</th>
            </tr>
          </thead>
          <tbody>
            {T3.filter(r => r.window === '2021 年起' || r.plan === '沪深 300 择时').map(r => (
              <tr key={`${r.window}-${r.plan}`}>
                <th scope="row">{r.window}</th><td>{r.plan}</td><td className="num">{r.n}</td>
                <td className="num">{pct(r.annH)} → <strong>{pct(r.annP)}</strong></td><td className="num">{pct(r.holdH)} → {pct(r.holdP)}</td>
                <td className="num">{r.bothH} → {r.bothP}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <p className="lab-legend">
        除「全部历史」外只计完整覆盖窗口的 ETF。原页面用东财后复权（加分红），把红利 ETF 近年的涨跌压小，择时比值「沪深 300 ÷ 510880」2023–2025 年每年有 7–11% 的交易日牛熊判断相反。
        {shift.n} 只里沪深 300 择时全历史年化变动超过 1 个百分点的有 {shift.over1} 只、超过 3 个百分点 {shift.over3} 只（如 {data.t3Biggest[0].name} {pct(data.t3Biggest[0].hsH)} → {pct(data.t3Biggest[0].hsP)}）。
      </p>

      <h4 className="ss-h3">影子运行：今天的读数不受影响</h4>
      <p className="ss-p" data-testid="lab-etf-adjust-audit-t4">
        {data.t4.snapshots} 份影子快照（到 {data.t4.latest}）、共 {data.t4.compared} 个持有 / 待买卖 / 最近信号状态，用前复权和按比例复权重算，与存档 <strong>{data.t4.pVsSnap} 处不同</strong>；
        {data.t4.latest} 两条择时都是{data.t4.latestTiming.hs300Bull ? '牛市' : '熊市'}，三种算法一致。原因是最近一次除息远在 20 个交易日以前，此后前复权就是实际价格，MACD 金叉死叉也不受整体平移影响。
        但用前复权回放 2021 年以前的历史不可信：2012 年有 {pct(data.t4.historyHs['2012'] * 100, 0)}、2016 年有 {pct(data.t4.historyHs['2016'] * 100, 0)} 的交易日牛熊判断与按比例复权相反（2021 年起不到 4%）。
      </p>

      <h4 className="ss-h3">顺带发现的两个线上问题（只记录，没有改）</h4>
      <ul className="ss-list" data-testid="lab-etf-adjust-audit-findings">
        <li>
          <strong>腾讯后复权也是「加分红」</strong>，不能当按比例复权用。用它算择时比值的页面（ETF 信号方案实验页、Train 网格详情、Train 择时提醒）2026 年里沪深 300 择时有 {data.hfqPages.hs.length} 天（{data.hfqPages.hs.map(md).join('、')}）、创业板择时有 {data.hfqPages.cyb.length} 天与按比例复权牛熊相反。
        </li>
        <li>
          <strong>腾讯日线每次最多回 640 根</strong>，影子运行按 3 年一段请求，{data.tencentGaps.map(g => g[1].slice(0, 4)).join('、')} 年的 1 月初至 5 月中旬整段缺失。今天的读数不受影响，历史回放受影响。
        </li>
      </ul>

      <h4 className="ss-h3">保留</h4>
      <ul className="ss-list">
        <li>分红表与东财前 / 后复权同出东方财富，不是完全独立；独立证据是与中证全收益指数的 β、与 Yahoo 调整后价格逐年差不超过 0.1 个百分点（Yahoo 分红记录完整的年份）。</li>
        <li>朋友策略样本外的原始数据没有存档，只能说明「换复权口径」的影响，不能逐只复现原文。</li>
        <li>Train 优选名单由朋友的网页引擎算出，本项只用同类条件做了代理筛选：换成按比例复权后每组有 3–5 只进出，不能据此说原名单哪一只「不该入选」。</li>
        <li>第一次核对运行比预注册提交早了几分钟（核对口径的文字没有改过），已在 CLARIFY-1 照实记录。</li>
      </ul>
    </article>
  )
}

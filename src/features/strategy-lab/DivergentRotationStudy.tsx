import React from 'react'
import { Link } from 'react-router-dom'
import { TableWrap } from '../../components/ui'
import { fmtNum, fmtPct } from './LabTable'
import data from './data/divergent-rotation.json'

type MainId = keyof typeof data.main
type GateId = keyof typeof data.gates.C1

/** 小数差 → 「+1.23」个百分点 */
function pp(value: number | null): string {
  if (value == null) return '—'
  const body = Math.abs(value * 100).toFixed(2)
  return value < 0 ? `−${body}` : `+${body}`
}

/** 小数 → 不带符号的百分点数字 */
const ppAbs = (value: number): string => Math.abs(value * 100).toFixed(2)

function signed(value: number, digits = 3): string {
  const body = Math.abs(value).toFixed(digits)
  return value < 0 ? `−${body}` : `+${body}`
}

const MAIN_ROWS: { id: MainId; name: string; rule: string }[] = [
  { id: 'MKT', name: '大盘', rule: '全市场市值加权（含息）' },
  { id: 'EW', name: '11 板块等权', rule: '每月再平衡' },
  { id: 'S1', name: '原写法 S1（L-037）', rule: '12−1 月动量最强的 3 个板块，每月换' },
  { id: 'C1', name: 'C1 动量崩溃开关', rule: '过去 24 个月大盘为负时改持大盘，其余同 S1' },
  { id: 'C2', name: 'C2 弱势才轮动', rule: '大盘跌破十个月均线才按 S1 轮动，其余时间持大盘' },
]

const GATES: { id: GateId; name: string }[] = [
  { id: 'G1', name: '年化高于大盘且回撤更浅' },
  { id: 'G2', name: '夏普胜过原写法与等权' },
  { id: 'G3', name: '晚一个月执行仍成立' },
  { id: 'G4', name: '时点安慰剂（Holm p ≤ 0.10）' },
  { id: 'G5', name: '去掉最好一年仍成立' },
  { id: 'G6', name: 'ETF 胜过 SPY，且 2011 年后胜过 S1' },
]

export default function DivergentRotationStudy(): JSX.Element {
  const { main, etf } = data
  const bear = data.states.bear24
  const ma = data.states.ma10
  const dual = data.explore.find(r => r.id === 'X8_dual')!
  const bearCash = data.explore.find(r => r.id === 'X1_bearCash')!
  return (
    <article className="ss-section lab-study" id="lab-divergent-rotation" aria-labelledby="lab-divergent-rotation-title" data-testid="lab-divergent-rotation">
      <p className="lab-status">2026-11-30 · L-073 · 发散再研究 · 两个确认候选都证伪 · 仓位不变</p>
      <h2 id="lab-divergent-rotation-title">轮动族发散再研究：按擅长点择时，能不能比纯动量更好？</h2>

      <div className="ss-cover lab-answer" data-testid="lab-divergent-rotation-answer">
        <p className="ss-cover__kicker">一句话</p>
        <p className="ss-cover__summary">
          没有找到更好的。「熊市后暂停动量」（C1）年化 {fmtPct(main.C1.cagr, 2)}，比原写法 {fmtPct(main.S1.cagr, 2)} 还低，
          最大回撤 {fmtPct(main.C1.maxDd)} 比大盘更深；「大盘走弱才轮动」（C2）年化 {fmtPct(main.C2.cagr, 2)}、回撤 {fmtPct(main.C2.maxDd)}，
          字面上胜过大盘，但夏普 {fmtNum(main.C2.sharpe)} 远低于原写法的 {fmtNum(main.S1.sharpe)}。两者都判「{data.verdict.C1}」。
        </p>
        <p className="ss-p">
          原写法{' '}
          <Link to="/invest/strategy-lab?tab=rotate#lab-sector-rotation">L-037 纯动量</Link>
          {' '}在 1927–2023 年本来就年化 {fmtPct(main.S1.cagr, 2)} 对大盘 {fmtPct(main.MKT.cagr, 2)}、回撤 {fmtPct(main.S1.maxDd)} 对 {fmtPct(main.MKT.maxDd)}，
          仍是这一族里最好的写法。所有数据都看过，本研究最多只能「历史未证伪」。
        </p>
      </div>

      <TableWrap label="确认候选与对照（KF 11 板块，1927-07 至 2023-10）" className="lab-wrap">
        <table className="cs-table lab-table" data-testid="lab-divergent-rotation-table">
          <thead>
            <tr>
              <th scope="col" className="lab-sticky">写法<span className="lab-th-sub">1927–2023，扣成本</span></th>
              <th scope="col" className="num">年化</th>
              <th scope="col" className="num">最大回撤</th>
              <th scope="col" className="num">夏普</th>
              <th scope="col" className="num">2011–2023 年化</th>
              <th scope="col" className="num">ETF 年化 / 回撤<span className="lab-th-sub">2000–2026</span></th>
            </tr>
          </thead>
          <tbody>
            {MAIN_ROWS.map(({ id, name, rule }) => {
              const r = main[id]
              const e = etf[id === 'MKT' ? 'SPY' : id]
              return (
                <tr key={id}>
                  <th scope="row" className="lab-sticky">{name}<span className="lab-rule">{rule}</span></th>
                  <td className="num">{fmtPct(r.cagr, 2)}</td>
                  <td className="num">{fmtPct(r.maxDd)}</td>
                  <td className="num">{fmtNum(r.sharpe)}</td>
                  <td className="num">{fmtPct(r.post2011, 2)}</td>
                  <td className="num">{fmtPct(e.cagr, 2)} / {fmtPct(e.maxDd)}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </TableWrap>
      <p className="ss-p lab-note">ETF 列用 9 只板块 SPDR，「大盘」一行为 SPY。KF 数据截到 2023-10，之后属于因子锁箱，没有读。</p>

      <h3 className="ss-h3">六道门槛</h3>
      <TableWrap label="门槛判定" className="lab-wrap">
        <table className="cs-table lab-table" data-testid="lab-divergent-rotation-gates">
          <thead>
            <tr>
              <th scope="col" className="lab-sticky">门槛</th>
              <th scope="col">C1 动量崩溃开关</th>
              <th scope="col">C2 弱势才轮动</th>
            </tr>
          </thead>
          <tbody>
            {GATES.map(({ id, name }) => (
              <tr key={id}>
                <th scope="row" className="lab-sticky">{id} {name}</th>
                <td>{data.gates.C1[id] ? '✓' : '✗'}</td>
                <td>{data.gates.C2[id] ? '✓' : '✗'}</td>
              </tr>
            ))}
            <tr>
              <th scope="row" className="lab-sticky">结论</th>
              <td>{data.verdict.C1}（{data.failed.C1.join('、')}）</td>
              <td>{data.verdict.C2}（{data.failed.C2.join('、')}）</td>
            </tr>
          </tbody>
        </table>
      </TableWrap>

      <h3 className="ss-h3">为什么失败</h3>
      <ul className="ss-list" data-testid="lab-divergent-rotation-why">
        <li>
          <strong>C1</strong>：过去两年大盘为负的 {bear[0].months} 个月里，纯动量相对大盘每年少 {ppAbs(bear[0].annualized)} 个百分点，方向和 Daniel–Moskowitz 一致。
          但开关触发时下跌往往还没走完：1930 年底换成大盘，正好吃满 1931–32 年最猛的一段，1929–32 年合计跌 {fmtPct(main.C1.maxDd)}，比纯动量和大盘都深；2008 年秋也一样。
        </li>
        <li>
          <strong>C2</strong>：纯动量的超额在大盘跌破均线的 {ma[0].months} 个月里每年只有 {ppAbs(ma[0].annualized)} 个百分点，
          均线之上反而有 {ppAbs(ma[1].annualized)}。「长熊多赚」推广到所有弱势月份并不成立；C2 七成时间持有大盘，把超额最多的月份扔掉了。
          去掉 {data.g5.C2.year} 年后年化 {fmtPct(data.g5.C2.cagrC, 2)}，已经不如大盘的 {fmtPct(data.g5.C2.cagrMkt, 2)}。
        </li>
      </ul>

      <h3 className="ss-h3">探索网格（只报告，不能当结论）</h3>
      <TableWrap label="探索写法" className="lab-wrap">
        <table className="cs-table lab-table" data-testid="lab-divergent-rotation-explore">
          <thead>
            <tr>
              <th scope="col" className="lab-sticky">写法</th>
              <th scope="col" className="num">年化 / 回撤<span className="lab-th-sub">1927–2023</span></th>
              <th scope="col" className="num">对 S1 夏普</th>
              <th scope="col" className="num">对大盘年化差</th>
              <th scope="col" className="num">ETF 对 SPY<span className="lab-th-sub">全段 / 2011 后，百分点</span></th>
            </tr>
          </thead>
          <tbody>
            {data.explore.map(r => (
              <tr key={r.id}>
                <th scope="row" className="lab-sticky">{r.group} {r.label}</th>
                <td className="num">{fmtPct(r.cagr, 2)} / {fmtPct(r.maxDd)}</td>
                <td className="num">{signed(r.dSharpeS1)}</td>
                <td className="num">{pp(r.dCagrMkt)}</td>
                <td className="num">{r.etfDCagrSpy == null ? '—' : `${pp(r.etfDCagrSpy)} / ${pp(r.etfPost2011DCagrSpy)}`}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <ul className="ss-list" data-testid="lab-divergent-rotation-findings">
        <li>
          纯动量相对大盘的超额几乎在所有状态下都为正：离散度高或低、宏观偏防守与否、均线上下都是正的，只有「过去两年大盘为负」时为负。
          所以「有时改持大盘」的写法都只是在扔掉超额。
        </li>
        <li>
          真正压低回撤的是「该躲时放现金」，不是换成大盘：双动量回撤 {fmtPct(dual.maxDd)}、夏普比 S1 高 {signed(dual.dSharpeS1)}；
          熊市改持国库券回撤 {fmtPct(bearCash.maxDd)}。但两者 2011 年后在 ETF 上都跑输 SPY（{pp(dual.etfPost2011DCagrSpy)} / {pp(bearCash.etfPost2011DCagrSpy)} 个百分点），
          而且和 L-037 已看过的「跌破均线放现金」是近亲，只能算探索发现。
        </li>
        <li>
          美元趋势明确才在美国 / 海外之间切换（1978–2023）年化 {fmtPct(data.dollar.dollar.cagr, 2)}，只持美国 {fmtPct(data.dollar.us.cagr, 2)}；
          2014 年后 {fmtPct(data.dollar.dollar.post2014, 2)} 对 {fmtPct(data.dollar.us.post2014, 2)}，是所有国家写法里最差的。
        </li>
      </ul>
      <p className="ss-p lab-note">
        预注册 {data.prereg} 在计算前提交；独立第二实现只读预注册写成，44 个确认数字一致（最大差 2.2e-16）。不进「通过检验」页，不建前推记录；纯动量影子记录照常，仓位规则不变。
      </p>
    </article>
  )
}

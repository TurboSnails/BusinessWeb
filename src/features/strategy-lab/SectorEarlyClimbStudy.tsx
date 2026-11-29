import React from 'react'
import { Link } from 'react-router-dom'
import { TableWrap } from '../../components/ui'
import { fmtNum } from './LabTable'
import { pct } from './LateCycleStudy'
import data from './data/sector-early-climb.json'

const KF_NAMES: Record<string, string> = {
  BusEq: '科技设备与软件', Chems: '化工', Durbl: '耐用品', Enrgy: '能源', Hlth: '医疗', Manuf: '制造',
  Money: '金融', NoDur: '日常消费', Shops: '零售与服务', Telcm: '通信', Utils: '公用事业',
}
const ETF_NAMES: Record<string, string> = {
  XLB: '原材料', XLE: '能源', XLF: '金融', XLI: '工业', XLK: '科技', XLP: '日常消费', XLU: '公用事业', XLV: '医疗', XLY: '可选消费',
}

function signed(value: number, digits = 3): string {
  const body = Math.abs(value).toFixed(digits)
  return value < 0 ? `−${body}` : `+${body}`
}

const ROWS: { id: keyof typeof data.main; name: string; rule: string }[] = [
  { id: 'E1', name: 'E1 排名爬升', rule: '12−1 月排名不在前 3，按 3 月排名爬升取前 3，须站上 10 月均线且 3 月涨幅为正' },
  { id: 'E2', name: 'E2 新鲜相对强度', rule: '12 月涨幅低于截面中位，按 3 月相对大盘超额取前 3，须站上 10 月均线' },
]

export default function SectorEarlyClimbStudy(): JSX.Element {
  const e1 = data.main.E1
  const e2 = data.main.E2
  return (
    <article className="ss-section lab-study" id="lab-sector-early-climb" aria-labelledby="lab-sector-early-climb-title" data-testid="lab-sector-early-climb">
      <p className="lab-status">2026-11-29 · 探索 · L-065 · 不判定 · 仓位不变</p>
      <h2 id="lab-sector-early-climb-title">启动型板块：从后面往上爬（位置不高 + 趋势刚转强）</h2>
      <div className="ss-cover lab-answer" data-testid="lab-sector-early-climb-answer">
        <p className="ss-cover__kicker">一句话</p>
        <p className="ss-cover__summary">
          相对「只买最强」的纯动量，故意避开已经最强的板块、改选刚转强的，全样本跑不赢等权，更跑不赢{' '}
          <Link to="/invest/strategy-lab?tab=rotate#lab-sector-rotation">L-037 纯动量</Link>
          （对等权 ΔS {signed(e1.dS.full)} / {signed(e2.dS.full)}，对纯动量约 −0.11）。题材/逻辑层无法进历史回测；这是已看过数据上的探索，不能据此采用。
        </p>
        <p className="ss-p">
          E2 在 2000 年后、尤其 2011 年后对等权为正（{signed(e2.dS.post2000)} / {signed(e2.dS.post2011)}），2011 年后甚至略好于纯动量（{signed(e2.dS.vsS1Post2011)}），但合格池月均只有约 {fmtNum(e2.avgEligible, 1)} 个、大量时间稀释成准等权，ETF 确认也不过。
        </p>
      </div>

      <TableWrap label="两个写法相对等权、大盘与纯动量" className="lab-wrap">
        <table className="cs-table lab-table" data-testid="lab-sector-early-climb-table">
          <thead>
            <tr>
              <th scope="col" className="lab-sticky">写法<span className="lab-th-sub">1927–2026，扣成本</span></th>
              <th scope="col" className="num">夏普<span className="lab-th-sub">候选 / 等权 / 纯动量</span></th>
              <th scope="col" className="num">对等权<span className="lab-th-sub">全样本 / 2000 后</span></th>
              <th scope="col" className="num">对纯动量<span className="lab-th-sub">全样本 / 2011 后</span></th>
              <th scope="col" className="num">年换手<span className="lab-th-sub">合格池均宽</span></th>
              <th scope="col" className="num">ETF 对 SPY<span className="lab-th-sub">2000–2026</span></th>
            </tr>
          </thead>
          <tbody>
            {ROWS.map(({ id, name, rule }) => {
              const r = data.main[id]
              return (
                <tr key={id}>
                  <th scope="row" className="lab-sticky">{name}<span className="lab-rule">{rule}</span></th>
                  <td className="num">{fmtNum(r.cand.sharpe)} / {fmtNum(r.ew.sharpe)} / {fmtNum(r.s1.sharpe)}</td>
                  <td className="num">{signed(r.dS.full)} / {signed(r.dS.post2000)}</td>
                  <td className="num">{signed(r.dS.vsS1Full)} / {signed(r.dS.vsS1Post2011)}</td>
                  <td className="num">{fmtNum(r.turnover, 1)}× / {fmtNum(r.avgEligible, 1)}</td>
                  <td className="num">{signed(r.dS.etfSpy)}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </TableWrap>

      <h3 className="ss-h3">和纯动量对照</h3>
      <p className="ss-p" data-testid="lab-sector-early-climb-s1">
        同成本下 L-037 S1 对等权 ΔS {signed(data.S1ref.dS.full)}（2000 后 {signed(data.S1ref.dS.post2000)}，2011 后 {signed(data.S1ref.dS.post2011)}），年换手约 {fmtNum(data.S1ref.turnover, 1)} 倍。
        「从后面爬」等于主动扔掉中期最强腿，长历史上就是在扔掉动量溢价。
      </p>

      <h3 className="ss-h3">探索变体（对等权全样本 ΔS）</h3>
      <TableWrap label="敏感性" className="lab-wrap">
        <table className="cs-table lab-table" data-testid="lab-sector-early-climb-explore">
          <thead>
            <tr>
              <th scope="col" className="lab-sticky">变体</th>
              <th scope="col" className="num">ΔS</th>
            </tr>
          </thead>
          <tbody>
            <tr><th scope="row" className="lab-sticky">E1 去掉 10 月均线</th><td className="num">{signed(data.explore.E1_noMA)}</td></tr>
            <tr><th scope="row" className="lab-sticky">E1 用 mom3−mom12</th><td className="num">{signed(data.explore.E1_deltaMom)}</td></tr>
            <tr><th scope="row" className="lab-sticky">E2 用 12 月排名 ≥ 4</th><td className="num">{signed(data.explore.E2_rank12ge4)}</td></tr>
            <tr><th scope="row" className="lab-sticky">E1 只持前 2</th><td className="num">{signed(data.explore.E1_top2)}</td></tr>
            <tr><th scope="row" className="lab-sticky">成本 0（E1 / E2）</th><td className="num">{signed(data.explore.cost0.E1)} / {signed(data.explore.cost0.E2)}</td></tr>
            <tr><th scope="row" className="lab-sticky">成本 0.3%（E1 / E2）</th><td className="num">{signed(data.explore.cost03.E1)} / {signed(data.explore.cost03.E2)}</td></tr>
          </tbody>
        </table>
      </TableWrap>

      <ul className="ss-list">
        <li>门槛字面满足数：E1 {e1.gatesPassCount}/6（仅对大盘全样本为正），E2 {e2.gatesPassCount}/6；G1 时机、两半、晚一个月、ETF 都不过。</li>
        <li>当前 KF 入选（2026-09）：E1 {e1.current.length ? e1.current.map(c => KF_NAMES[c] ?? c).join('、') : '合格池空，退回等权填充'}；E2 {e2.current.length ? e2.current.map(c => KF_NAMES[c] ?? c).join('、') : '合格池空'}。</li>
        <li>当前 ETF（2026-10）：E1 {e1.currentEtf.length ? e1.currentEtf.map(c => `${ETF_NAMES[c] ?? c}（${c}）`).join('、') : '无'}；E2 {e2.currentEtf.length ? e2.currentEtf.map(c => `${ETF_NAMES[c] ?? c}（${c}）`).join('、') : '无'}。</li>
        <li>年化：E1 {pct(e1.cand.cagr)}、E2 {pct(e2.cand.cagr)}，等权 {pct(e1.ew.cagr)}；最大回撤分别 {pct(e1.cand.maxDd)} / {pct(e2.cand.maxDd)}。</li>
      </ul>
      <p className="ss-p lab-note">数据与 L-037 相同（非独立）。「逻辑/题材」未进信号。不改仓位，不新开页签。</p>
    </article>
  )
}

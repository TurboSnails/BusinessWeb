import React from 'react'
import { Link } from 'react-router-dom'
import { TableWrap } from '../../components/ui'
import data from './data/profit-cycle-cn.json'

/** L-150 A 股「盈利下行」择时（PPI 方向 × 沪深 300 盈利同比）。数字来自 docs/research/profit-cycle-cn-2026-12-16/results.json（export_ui.py 导出） */

export const PC = data
export const pct = (v: number): string => `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}%`
const sc = (v: number): string => `${v < 0 ? '−' : '+'}${Math.abs(v).toFixed(2)}`

export default function ProfitCycleCnStudy(): JSX.Element {
  const id = 'lab-profit-cycle-cn'
  const { main: m } = data
  const ep08 = data.episodes[0]
  return (
    <article className="ss-section lab-study" id={id} aria-labelledby={`${id}-title`} data-testid={id}>
      <p className="lab-status">{data.asOf} · {data.ledger} · {data.verdict} · 超预算 · 用户要求 · 不改仓位规则</p>
      <h3 id={`${id}-title`}>按 PPI 和企业盈利判断「盈利下行」就减仓：信号来得太晚，躲不开大跌</h3>

      <div className="ss-cover lab-answer" data-testid={`${id}-answer`}>
        <p className="ss-cover__summary">
          <strong>不通过。</strong>
          规则是「PPI 同比比 6 个月前低、而且沪深 300 每股盈利比一年前少，就半仓」。{data.window[0].slice(0, 4)}–{data.window[1].slice(0, 4)} 年化 {pct(m.C.cagr)}，一直持有沪深 300 全收益 {pct(m.H.cagr)}，最大回撤同为 {pct(m.C.mdd)}。
          2008 年大跌（{pct(ep08.H)}）全程满仓：PPI 到 2008 年 8 月还在升，盈利同比要到 2009 年才转负。按你的目标打分 {sc(m.score)}，连同平均仓位一直持有（{sc(m.scoreB)}）都不如；同样的仓位随机挪动时间，大多比它好（p {data.gates.find(g => g.id === 'R3')!.value.replace('p ', '')}）。
        </p>
      </div>

      <p className="ss-p">
        <strong>为什么这样测</strong>：你给的指标里，只有 PPI（2006 年起每月公布）和指数每股盈利（用沪深 300 点位 ÷ 滚动市盈率反推，2005 年起）够长、能按公布时间对齐；
        产能利用率 2013 年起才有、只有季度数，ROIC、ROIC − WACC、自由现金流没有可靠的汇总数据，都没放进回测。规则在算收益前写定并提交（预注册），盈利数据再晚一个月使用，防止提前看到。
        文献的预期就是偏弱：股价领先企业利润（Carpenter-Lu-Whitelaw 2021），整体盈利和同期股价甚至反向（Kothari-Lewellen-Warner 2006）。
      </p>

      <h4 className="ss-h3">主结果（{data.window[0]} 至 {data.window[1]}）</h4>
      <TableWrap label="主结果">
        <table className="cs-table" data-testid={`${id}-main`}>
          <thead>
            <tr><th scope="col">写法</th><th scope="col" className="num">年化</th><th scope="col" className="num">最大回撤</th><th scope="col" className="num">目标分</th></tr>
          </thead>
          <tbody>
            <tr><th scope="row">一直持有沪深 300 全收益</th><td className="num">{pct(m.H.cagr)}</td><td className="num">{pct(m.H.mdd)}</td><td className="num">—</td></tr>
            <tr><th scope="row">盈利下行就半仓<span className="lab-th-sub">{m.months} 个月里半仓 {m.halfMonths} 个月</span></th><td className="num">{pct(m.C.cagr)}</td><td className="num">{pct(m.C.mdd)}</td><td className="num">{sc(m.score)}</td></tr>
            <tr><th scope="row">同平均仓位一直持有<span className="lab-th-sub">一直拿 {(m.avgPos * 100).toFixed(1)}% 股票</span></th><td className="num">{pct(m.B.cagr)}</td><td className="num">{pct(m.B.mdd)}</td><td className="num">{sc(m.scoreB)}</td></tr>
          </tbody>
        </table>
      </TableWrap>
      <p className="ss-p">目标分 = 年化差 + 回撤差（个百分点，回撤更浅为正）；你的目标「年化多出的要大于回撤加深的」就是目标分大于 0。</p>

      <h4 className="ss-h3">门槛</h4>
      <TableWrap label="门槛">
        <table className="cs-table" data-testid={`${id}-gates`}>
          <thead><tr><th scope="col">检验</th><th scope="col" className="num">读数</th><th scope="col">结果</th></tr></thead>
          <tbody>
            {data.gates.map(g => <tr key={g.id}><th scope="row">{g.id} {g.label}</th><td className="num">{g.value}</td><td>{g.pass ? '过' : '不过'}</td></tr>)}
          </tbody>
        </table>
      </TableWrap>

      <h4 className="ss-h3">三次大跌里（累计收益）</h4>
      <TableWrap label="危机段">
        <table className="cs-table" data-testid={`${id}-episodes`}>
          <thead><tr><th scope="col">段</th><th scope="col" className="num">持有</th><th scope="col" className="num">盈利下行半仓</th><th scope="col" className="num">只看 PPI</th><th scope="col" className="num">只看盈利</th></tr></thead>
          <tbody>
            {data.episodes.map(e => <tr key={e.peak}><th scope="row">{e.peak} 至 {e.trough}</th><td className="num">{pct(e.H)}</td><td className="num">{pct(e.C)}</td><td className="num">{pct(e.E1)}</td><td className="num">{pct(e.E2)}</td></tr>)}
          </tbody>
        </table>
      </TableWrap>
      <p className="ss-p">
        半仓的月份：{data.halfRuns.map(([a, b]) => (a === b ? a : `${a}～${b}`)).join('、')}。没有一次落在 2007-10 至 2008-10 的下跌里，2009 年那三个月正好在反弹初段。
        2015 年股灾是杠杆推动的，盈利没转负；只看 PPI 那次少亏一半，但它 {data.explore[0].halfMonths} 个月都在半仓，牛市少赚更多。
      </p>

      <h4 className="ss-h3">其他写法（探索，不能采用）</h4>
      <TableWrap label="探索">
        <table className="cs-table" data-testid={`${id}-explore`}>
          <thead><tr><th scope="col">写法</th><th scope="col" className="num">年化</th><th scope="col" className="num">最大回撤</th><th scope="col" className="num">目标分</th><th scope="col" className="num">同平均仓位目标分</th></tr></thead>
          <tbody>
            {data.explore.map(e => <tr key={e.name}><th scope="row">{e.name}</th><td className="num">{pct(e.cagr)}</td><td className="num">{pct(e.mdd)}</td><td className="num">{sc(e.score)}</td><td className="num">{sc(e.scoreB)}</td></tr>)}
          </tbody>
        </table>
      </TableWrap>
      <p className="ss-p">没有一种写法胜过「同平均仓位一直持有」。换成中证官网的市盈率反推盈利（2012 年起），结论相同（目标分 {sc(data.report.V1_csindex_pe.score)}）。2023-11 以后只报告：{pct(data.report.C1_report.cagr)} 对持有 {pct(data.report.C1_report.hCagr)}。</p>

      <p className="ss-p" data-testid={`${id}-now`}>
        <strong>现在</strong>：{data.current.ppiMonth} PPI 同比 {data.current.ppi.toFixed(1)}%，比 6 个月前{data.current.dPPI6 >= 0 ? '高' : '低'} {Math.abs(data.current.dPPI6).toFixed(1)} 个百分点；沪深 300 每股盈利同比 {pct(data.current.g)}。价格回升、盈利还在降，属「修复早期」，规则不触发。
        这些指标作为描述放在 <Link to="/monitor?tab=cn-market">中国市场</Link>页的「盈利周期」卡片里，不当买卖信号。
      </p>
    </article>
  )
}

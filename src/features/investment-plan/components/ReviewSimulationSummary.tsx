import type { ReviewSimulation } from '../reviewSimulation'

const percent = (bps: number) => (bps / 100).toFixed(2) + '%'

export function ReviewSimulationSummary({ simulation: s }: { simulation: ReviewSimulation }) {
  return <div className="ip-note">
    <p>本机研究持仓 · 估值日 {s.asOf} · {s.disclosure === 'full' ? '全持仓穿透' : '最新摘要'}</p>
    <p>当前 → 模拟后：未穿透 {percent(s.beforeCoverage.unknownBps)} → {percent(s.afterCoverage.unknownBps)}，
      行业未分类 {percent(s.beforeCoverage.unclassifiedBps)} → {percent(s.afterCoverage.unclassifiedBps)}。
      {s.partialData && '部分数据源缺失。'}</p>
    <p>公司上限 {s.limits.company === null ? '未设置' : percent(s.limits.company)} · 行业上限 {s.limits.sector === null ? '未设置' : percent(s.limits.sector)}</p>
    {s.triggers.length ? <ul>{s.triggers.map((t, i) => <li key={i}>{t.kind} {t.name} · {t.status}（{percent(t.weightBps)} / {percent(t.capBps)}）</li>)}</ul> :
      <p>已知部分没有触及已设上限的项目。</p>}
    <p>拟议变化（占研究持仓与现金合计）</p>
    <ul>{s.changes.map(c => <li key={c.currency + c.symbol}>{c.symbol}（{c.currency}） {percent(c.beforeBps)} → {percent(c.targetBps)}</li>)}</ul>
    <small>模拟假设：固定汇率，未计税费和交易单位。实际选择在检查记录中单独填写。</small>
  </div>
}

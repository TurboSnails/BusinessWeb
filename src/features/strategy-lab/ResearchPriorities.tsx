import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import power from '../../../docs/research/factorlab-us-2027Q1/D4-COUNTS.json'
import simulation from '../../../docs/research/factorlab-us-2027Q1/D11-SIZE.json'
import stress from '../../../docs/research/factorlab-us-2027Q1/D11-STRESS.json'
import { marketDate } from '../../../scripts/lib/trading-calendar.mjs'
import { useMinuteClock } from '../../utils/useMinuteClock'
import { useRegistryList } from '../research-registry/useRegistry'
import { MARKETS, registryProblem } from '../research-registry/model'
import { historicalLinks, priorityChecks, registryLink, reviewGroups, triage } from './researchTriage'

const researchDocs = 'https://github.com/TurboSnails/BusinessWeb/blob/main/docs/research/'
const shortWindow = power.counts['35']
const falseAlarms = simulation.null_any_holm['35']
const powerCheck = stress.counts.iid['35']
const simulatedRate = (count: number) => (100 * count / stress.validation_trials).toFixed(2) + '%'

function RecordLink({ id }: { id: string }) {
  return <Link to={registryLink(id)}>{id}</Link>
}

/** 选题卡来自 2027-01-01 复核。登记状态与处理建议始终用当前索引。 */
export default function ResearchPriorities(): JSX.Element {
  const registry = useRegistryList()
  const [group, setGroup] = useState('全部')
  const [market, setMarket] = useState('')
  const [query, setQuery] = useState('')
  const [limit, setLimit] = useState(5)
  const rows = registry.data?.rows
  const today = marketDate('cn', useMinuteClock())
  const checks = useMemo(() => priorityChecks(rows ?? [], today), [rows, today])
  const queue = useMemo(() => rows && !checks.dateProblem ? triage(rows, today, checks) : [], [rows, today, checks])
  if (registry.loading) return <p role="status">正在核对研究登记…</p>
  if (registry.error || (registry.data && registryProblem(registry.data))) return (
    <p role="alert">暂时无法核对最新登记，已暂停显示选题建议。 <button type="button" onClick={registry.retry}>重新读取</button></p>
  )
  if (!rows) return <p role="status">正在核对研究登记…</p>
  if (checks.dateProblem) return <p role="alert">{checks.dateProblem}</p>
  const history = historicalLinks(rows)
  const { rebalancing, factorFollowup, prepare, draft } = checks
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const matches = queue.filter(({ row }) => {
    if (market && row.market !== market) return false
    const text = [row.key, row.method, row.title].join(' ').toLowerCase()
    return words.every(word => /^=?l-\d+(?:#\d+)?$/.test(word)
      ? row.key.toLowerCase() === word.replace(/^=/, '') : text.includes(word))
  })
  const visible = matches.filter(entry => group === '全部' || group === entry.group)
  const structured = rows.filter(row => row.structured).length
  return (
    <section className="lab-overview rm-priority" aria-labelledby="rm-priority-title">
      <h2 id="rm-priority-title" className="lab-overview__title">下一步研究什么</h2>
      <p className="lab-overview__hint">按组合缺口和证据完整性安排研究。<a href={researchDocs + 'RESEARCH-PRIORITIES-2027-01-01.md'}>2027-01-01 选题复核</a></p>
      <ol className="rm-priority__choices">
        <li>
          <strong>{prepare ? '优先补数据' : '先核对已有登记'}</strong>
          <h3>趋势转弱时，延后年度再平衡的买单有用吗？</h3>
          {rebalancing ? <p>发现相近研究 <RecordLink id={rebalancing.key} />，先查原规则和已有判定，暂停重复立项。</p> : prepare ? <>
            <p>只延后原定补买的标普份额。与按期再平衡、持股比例相同和随机延后相同时长的组合比较，分清择时与少持股票的影响。</p>
            <p>已核对美股和 A 股各自的交易日历。补齐的汇率在样本结束后才公布，只能用于事后估值。先恢复谷底回补组合 R2 的原版每日记录，再考虑登记为跨市场探索。</p>
            <p>2020 年起的原审计以合成净值承载两部分 A 股持仓，仍需逐腿核对可成交日、结算及跨市场资金到账时间。R2 的管理期货直到 2020 年 12 月仍用 AQR 模拟，2021 年起才用 DBMF 和 KMLM 的实盘行情。</p>
            <p>覆盖 2008 年的替代组合缺少转债，红利低波早期数据含发布前回填，只用来检查压力情景。</p>
            <details>
              <summary>哪些记录不能直接用来模拟成交？</summary>
              <p>R2 原档位表首个数据列是失业指标 sahm。恢复时须读取 tier 列并按原规则换算仓位，还要核对每期发布时间。</p>
              <p>SPY 有一笔派付日期冲突，IEF 有一笔在美股休市日派付。除息和基金派付均不能证明券商可用余额。见 <RecordLink id="L-180" />、<RecordLink id="L-279" />、<RecordLink id="L-396" /> 的数据记录。</p>
              <p>512890、512100 和 159915 的三处缺价均有停牌公告，分别涉及拆分、合并和持有人大会计票。合成组合可沿用估值，停牌基金当天无法成交。见 <RecordLink id="L-095" /> 和<a href={researchDocs + 'E2-ETF-NOTICES-2027-01-01.md'}>停复牌与份额核查</a>。</p>
            </details>
            <p>相近研究 <RecordLink id="L-105" />、<RecordLink id="L-155" />、<RecordLink id="L-156" />、<RecordLink id="L-249" />，组合重测 <RecordLink id="L-157" /></p>
          </> : <p>相关登记有变化、缺失或冲突，核对原文后再安排研究。</p>}
        </li>
        <li>
          <strong>{draft ? '核对确认条件' : '核对最新状态'}</strong>
          <h3>美国四因子还有独立检验样本吗？</h3>
          {factorFollowup ? <p>发现相关登记 <RecordLink id={factorFollowup.key} />，先核对已有进展，再安排下一步。</p> : draft ? <>
            <p>旧脚本曾读取整表。2027-01-01 审计在能核对的源码、提交和登记中未发现四个确切候选被单独检验过锁箱表现。等权组合与高盈利收益率仍标为部分泄露，低波动基金的表现也已知。</p>
            <p>现有清单覆盖 35 个月。短样本检验在连续月份相关性较强时仍会误报，暂缓确认。先核对检验方法的适用范围和候选名额，完成预注册与冻结前不解封。</p>
            <details>
              <summary>短样本的误报和漏检风险有多大？</summary>
              <p>用锁箱前的月度数据构造 {shortWindow.windows} 个重叠窗口。假设四项效应都为零，有 {shortWindow.null.any_both} 个窗口至少一项同时通过幅度和 Holm 统计门槛。假设四项都达到预期效应，有 {shortWindow.effect.any_both} 个窗口至少一项通过，{shortWindow.effect.all_both} 个窗口四项全过。窗口比例不能当作未来概率。</p>
              <p>另做 {simulation.trials.toLocaleString('zh-CN')} 次纯噪声模拟，只看统计门槛。按草稿的正态近似，整批至少一次误报占 {(100 * falseAlarms.hac_normal / simulation.trials).toFixed(2)}%，只改用 t 分布仍有 {(100 * falseAlarms.hac_t / simulation.trials).toFixed(2)}%。两者都高于预设的 5%，实际市场的误报率仍未知。</p>
              <p>进一步用五种噪声情景校准，取最保守的尾概率。独立验证时，五种情景中最差一组误报率为 {simulatedRate(stress.worst.inside.envelope.count)}。换到未参与校准、月份间相关性更强的情景，最差一组升到 {simulatedRate(stress.worst.outside.envelope.count)}，仍超过 5%。</p>
              <p>更保守的检验也容易漏掉信号。在 35 个月的独立正态噪声中给四项都加上固定信号，至少检出一项的比例从草稿的 {simulatedRate(powerCheck.hac_normal.signal_any)} 降至 {simulatedRate(powerCheck.envelope.signal_any)}。这些信号是人为设定的。<a href={researchDocs + 'L044-STRESS-2027-01-01.md'}>查看小样本压力测试</a></p>
            </details>
            <p><a href={researchDocs + 'L044-POWER-2027-01-01.md'}>检验功效估算与限制</a>只用于安排研究，不能据此推荐或淘汰候选。</p>
            <p>交叉核对 <RecordLink id="L-042" />、<RecordLink id="L-132" />、<RecordLink id="L-157" />。<a href={researchDocs + 'L044-INDEPENDENCE-2027-01-01.md'}>锁箱独立性审计</a></p>
          </> : <p>原排期需要重新核对。按最新登记决定下一步，暂停沿用旧草案。</p>}
        </li>
      </ol>
      <div className="rm-priority__tools">
        <h3 aria-live="polite">研究进度筛选 · {visible.length} / {rows.length} 条登记</h3>
        <label>研究进度 <select value={group} onChange={e => { setGroup(e.target.value); setLimit(5) }}>
          <option>全部</option>
          {reviewGroups.map(name => <option key={name} value={name}>{name}（{matches.filter(r => r.group === name).length}）</option>)}
        </select></label>
        <label>研究市场 <select value={market} onChange={e => { setMarket(e.target.value); setLimit(5) }}>
          <option value="">全部市场</option>
          {MARKETS.map(name => <option key={name}>{name}</option>)}
        </select></label>
        <input type="search" aria-label="按登记编号、方法或标题筛选" placeholder="登记编号、方法或标题"
          value={query} onChange={e => { setQuery(e.target.value); setLimit(5) }} />
      </div>
      <p className="rm-note">机读登记 {structured} 条，历史登记 {rows.length - structured} 条。按登记时间从新到旧排列。保留原判，研究进度仅提示下一步核对事项。冷却日期只按完整机读登记计算，今天是北京时间 {today}。正式查重与名额以登记命令为准。</p>
      <ul className="rm-priority__rows" aria-label="登记结论和下一步">
        {visible.slice(0, limit).map(({ row, group: status, action, basis, related }) => (
          <li key={row.key}>
            <span><RecordLink id={row.key} /> · {row.market} · {row.verdict}<br />{row.date || '未注明日期'} · {basis}</span>
            <div><strong>{row.title}</strong><p>{action}</p>
              {related && <p>关联登记{related.map(id => <span key={id}> <RecordLink id={id} /></span>)}</p>}
            </div>
            <span className="rm-pill" data-s={status === '冷却中' || status === '已否决' ? 'fail' : 'note'}>{status}</span>
          </li>
        ))}
      </ul>
      {!visible.length && <p role="status">当前没有符合条件的登记。<button type="button"
        onClick={() => { setQuery(''); setMarket(''); setGroup('全部'); setLimit(5) }}>清空筛选</button></p>}
      {visible.length > limit && <button type="button" onClick={() => setLimit(n => n + 20)}>
        再显示 {Math.min(visible.length - limit, 20)} 条
      </button>}
      {limit > 5 && visible.length > 5 && <button type="button" onClick={() => setLimit(5)}>收起</button>}
      <Link className="rm-priority__more" to="/invest/strategy-lab?tab=search">查阅全部 {rows.length} 条登记 →</Link>
      {history.map(({ key, label }) => <Link className="rm-priority__more" key={key} to={registryLink(key)}>{label} →</Link>)}
      <Link className="rm-priority__more" to="/invest/strategies?status=有候选明细">按策略查看候选明细 →</Link>
      {rows.some(r => r.verdict === '未能归类') && <Link className="rm-priority__more"
        to="/invest/strategy-lab?tab=search&verdict=未能归类&nature=待复核">核对尚未明确的历史登记 →</Link>}
    </section>
  )
}

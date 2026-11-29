import React from 'react'
import { TableWrap } from '../../components/ui'
import { fmtNum, fmtPct } from './LabTable'
import data from './data/divergent-trend.json'

type RuleId = keyof typeof data.rules
type ExploreId = keyof typeof data.explore
type OptionId = keyof typeof data.options.rules
type GateId = keyof typeof data.gates.C1
type Metric = { cagr: number; maxDd: number }

const RULE_ROWS: { id: RuleId; name: string; rule: string }[] = [
  { id: 'hold', name: '持有标普', rule: '全程 100%' },
  { id: 'v22', name: '现行 v2.2', rule: '宏观攻守五档，不加杠杆' },
  { id: 'M13', name: '现行 M13', rule: 'v2.2 每档 × 1.3，上限 1.3 倍' },
  { id: 'C1', name: 'C1 趋势管杠杆', rule: '站上十个月均线 1.3 倍，跌破 0.5 倍；只看价格' },
  { id: 'C2', name: 'C2 M13 + 快速回场', rule: 'M13 的趋势层只在「跌破均线且 3 个月动量不为正」时才算破位' },
]

const DIAGNOSIS = [
  { study: '十个月均线 14 国（L-031）与 1872–1934（L-027）', good: '跌得久的慢熊；时机信息是真的（14 国 p = 0.005）', fail: '作用小；约一半熊市全周期不赚；晚一个月执行就亏；叠加到 v2.2 上不加分', why: '对称的慢信号：出场慢无妨，回场同样慢；在均线附近横盘时来回切换' },
  { study: '牛市加码叠加（trend-overlay）', good: '牛市参与度更高', fail: '夏普不提高，回撤加深（1987）', why: '动量、趋势、宽度和「宏观已在进攻」高度重合，没有新信息' },
  { study: '期权保护（L-029）', good: '一两个月内的暴跌（1987、2008 秋、2020）', fail: '每年少赚约 1.1 个百分点；阴跌里更差；与直接降到 46% 仓位代价相同', why: '看跌期权长期负收益；阴跌里行权价跟着下移，保护落空' },
  { study: '防守部分放趋势债券（L-030）', good: '14 国都比放现金好', fail: '利率上行月每年仍少 1.4 个百分点', why: '债券均线同样慢；但它减少的是防守部分的现金拖累' },
  { study: '多资产趋势 + 动量（L-036）', good: '慢熊里赚钱', fail: '3 个月动量晚一个月就输；只看趋势 2010 年后落后', why: '快信号怕晚执行，慢信号长牛里现金拖累大' },
  { study: '月中刹车 / 按日执行 / 每周定档（L-016 / L-017 / L-050）', good: '2020 年这类月内急跌', fail: '训练期全部更差；反复换档', why: '对称的快进快出把噪声也一起交易了；2020 年 3 月宏观档位反而升到进攻' },
]

type IdeaRow = {
  idea: string
  name: string
  from: string
  code: string
  role: '确认' | '探索' | '不测'
  metric: Metric | null
  base: 'main' | 'options'
  objective: boolean | null
  beatsM13: boolean | null
}

const ex = (id: ExploreId): Metric => data.explore[id]
const opt = (id: OptionId): Metric => data.options.rules[id]
const optHold = data.options.rules.hold
const meetsOptions = (m: Metric): boolean => m.cagr > optHold.cagr && m.maxDd > optHold.maxDd
const exRow = (idea: string, name: string, from: string, id: ExploreId): IdeaRow => ({
  idea, name, from, code: id, role: '探索', metric: ex(id), base: 'main',
  objective: data.explore[id].meetsObjective, beatsM13: data.explore[id].beatsM13,
})
const optRow = (idea: string, name: string, from: string, id: OptionId): IdeaRow => ({
  idea, name, from, code: id, role: '探索', metric: opt(id), base: 'options', objective: meetsOptions(opt(id)), beatsM13: null,
})
const ruleMeets = (id: 'C1' | 'C2'): boolean => data.gates[id].G1 && data.gates[id].G2
const ruleBeats = (id: 'C1' | 'C2'): boolean =>
  data.rules[id].cagr > data.rules.M13.cagr && data.rules[id].maxDd >= data.rules.M13.maxDd - 0.01

const IDEAS: IdeaRow[] = [
  { idea: 'I1', name: '趋势管杠杆：站上均线借钱，跌破连杠杆一起撤', from: '代价付在平静上涨期', code: 'C1', role: '确认', metric: data.rules.C1, base: 'main', objective: ruleMeets('C1'), beatsM13: ruleBeats('C1') },
  { idea: 'I2', name: '出场慢、回场快：3 个月动量转正就解除破位（用在 M13 上）', from: '回场慢', code: 'C2', role: '确认', metric: data.rules.C2, base: 'main', objective: ruleMeets('C2'), beatsM13: ruleBeats('C2') },
  exRow('I2', '同上，单独价格版', '回场慢', 'E2'),
  exRow('I3', '只在估值偏高时让均线生效', '假破位多', 'E5a'),
  exRow('I3', '只在信用利差走阔时生效', '假破位多', 'E5b'),
  exRow('I3', '只在宏观中性或更防守时生效', '假破位多', 'E5c'),
  exRow('I4', '破位且较 12 个月高点跌 ≥ 10% 才降仓', '浅破位多是假的', 'E3'),
  exRow('I5', '四个弱信号投票、分档持仓', '二元信号来回翻', 'E4'),
  exRow('I6', '反弹 10% 就回场', '回场慢', 'E6a'),
  exRow('I6', '49 个行业 ≥ 75% 转涨就回场', '回场慢', 'E6b'),
  optRow('I7', 'VIX < 20 才买看跌保护', '期权太贵', 'E9b'),
  optRow('I7', 'VIX 低于过去一年中位才买', '期权太贵', 'E9c'),
  optRow('I8', '慢熊靠趋势、急跌靠便宜期权', '两类工具各管一种下跌', 'E9d'),
  exRow('I9', 'C1 + 防守部分放趋势国债', '防守部分的现金拖累', 'E8a'),
  exRow('I9', 'M13 + 防守部分放趋势国债', '防守部分的现金拖累', 'E8b'),
  exRow('I10', 'M13 只在趋势向上时借钱', '杠杆在破位时也借', 'E7'),
  exRow('I11', 'M13 去掉趋势层', '趋势与宏观重复', 'E10a'),
  exRow('I11', 'M13 趋势层改为回撤双确认', '趋势与宏观重复', 'E10b'),
  exRow('I11', 'M13 趋势层改为四票 ≥ 3', '趋势与宏观重复', 'E10c'),
  { idea: 'I12', name: '月线为主、按日只做极端刹车', from: '2020 年月度来不及', code: '—', role: '不测', metric: null, base: 'main', objective: null, beatsM13: null },
]

const GATES: { id: GateId; name: string }[] = [
  { id: 'G1', name: '年化 > 持有' },
  { id: 'G2', name: '回撤浅于持有' },
  { id: 'G3', name: '晚一个月仍达标' },
  { id: 'G4', name: '时点安慰剂 Holm p ≤ 0.10' },
  { id: 'G5', name: '去掉最好一年仍 > 持有' },
  { id: 'G6', name: '两个半段各自达标' },
  { id: 'G7', name: '借款 RF + 3%、成本 0.2%' },
]

function Mark({ ok }: { ok: boolean | null }): JSX.Element {
  if (ok == null) return <span>—</span>
  return <span className={`lab-tag ${ok ? 'lab-tag--pass' : 'lab-tag--fail'}`}>{ok ? '过' : '不过'}</span>
}

function gateDetail(id: 'C1' | 'C2', gate: GateId): string {
  const r = data.rules[id]
  switch (gate) {
    case 'G1': return `${fmtPct(r.cagr, 2)} 对 ${fmtPct(data.rules.hold.cagr, 2)}`
    case 'G2': return `${fmtPct(r.maxDd)} 对 ${fmtPct(data.rules.hold.maxDd)}`
    case 'G3': return `${fmtPct(r.lateCagr, 2)} / ${fmtPct(r.lateMaxDd)}`
    case 'G4': return `p ${fmtNum(data.placebo[id].p, 3)} → ${fmtNum(data.placebo[id].pHolm, 3)}`
    case 'G5': return `去掉 ${r.dropYear}：${fmtPct(r.dropCagr, 2)} 对 ${fmtPct(r.dropHoldCagr, 2)}`
    case 'G6': return `前半 ${fmtPct(r.firstCagr, 2)}（持有 ${fmtPct(data.rules.hold.firstCagr, 2)}）`
    case 'G7': return `${fmtPct(r.stressCagr, 2)} 对 ${fmtPct(data.rules.hold.stressCagr, 2)}`
  }
}

export default function DivergentTrendStudy(): JSX.Element {
  const { hold, M13, C1, C2 } = data.rules
  const e5c = data.explore.E5c
  const unlevered = data.explore['E1_1.0_0.5']
  return (
    <article className="ss-section lab-study" id="lab-divergent-trend" aria-labelledby="lab-divergent-trend-title" data-testid="lab-divergent-trend">
      <p className="lab-status">2026-11-30 · L-071 · 发散再研究 A 组 · C1「{data.verdicts.C1}」、C2「{data.verdicts.C2}」 · 不改仓位规则</p>
      <h2 id="lab-divergent-trend-title">美股趋势 / 防下跌族重新研究：把均线改成「管杠杆」最接近，但没找到比现行更好的</h2>
      <div className="ss-cover lab-answer" data-testid="lab-divergent-trend-answer">
        <p className="ss-cover__kicker">一句话</p>
        <p className="ss-cover__summary">
          {data.foundBetter ? '发散后找到了历史上更好的写法（未证伪，待前推）。' : '按预注册，发散后没有找到比现行规则更好的写法。'}
          最接近的是「趋势管杠杆」：站上十个月均线 1.3 倍、跌破 0.5 倍。1973–2026 年它年化 {fmtPct(C1.cagr, 2)}，持有标普 {fmtPct(hold.cagr, 2)}，现行 M13 {fmtPct(M13.cagr, 2)}；
          最大回撤 {fmtPct(C1.maxDd)}，持有 {fmtPct(hold.maxDd)}，M13 {fmtPct(M13.maxDd)}。7 道门槛过了 6 道，只差时点安慰剂（p {fmtNum(data.placebo.C1.p, 3)}，校正后 {fmtNum(data.placebo.C1.pHolm, 3)}），记为「{data.verdicts.C1}」。
          「M13 + 快速回场」反而比 M13 差（{fmtPct(C2.cagr, 2)}，回撤 {fmtPct(C2.maxDd)}）。
        </p>
        <p className="ss-p">
          美国 1973–2026 年数据已被反复使用，这里最高也只能写「历史未证伪」，本轮连这一级也没到。月度主口径，借款按无风险利率 + 1.5%，所有规则都扣 0.1% 成本。
        </p>
      </div>

      <h3 className="ss-h3">诊断：这一族擅长什么、在哪里失败</h3>
      <TableWrap label="趋势与防下跌各研究的擅长行情、失败场景与机制" className="lab-wrap">
        <table className="cs-table lab-table" data-testid="lab-divergent-trend-diagnosis">
          <thead>
            <tr>
              <th scope="col" className="lab-sticky">原研究</th>
              <th scope="col">擅长</th>
              <th scope="col">失败在哪里</th>
              <th scope="col">机制</th>
            </tr>
          </thead>
          <tbody>
            {DIAGNOSIS.map(d => (
              <tr key={d.study}>
                <th scope="row" className="lab-sticky">{d.study}</th>
                <td>{d.good}</td>
                <td>{d.fail}</td>
                <td>{d.why}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <ul className="ss-list">
        <li>趋势信号的时机信息是真的，但它慢而对称：出场慢问题不大，回场同样慢被认为是全周期打平、晚一个月就亏的主因。</li>
        <li>防下跌的代价几乎都付在平静上涨期（现金拖累或保险费）。按用户的目标（年化要高于持有），这正是卡住所有防下跌规则的那一条。</li>
        <li>1973 年以后，衰退型熊市已被宏观降仓覆盖，趋势层在这些月份里重复下注。</li>
      </ul>

      <h3 className="ss-h3">两个确认候选与对照（{data.window[0]} 至 {data.window[1]}）</h3>
      <TableWrap label="确认候选与持有、v2.2、M13 的主结果" className="lab-wrap">
        <table className="cs-table lab-table" data-testid="lab-divergent-trend-main">
          <thead>
            <tr>
              <th scope="col" className="lab-sticky">规则</th>
              <th scope="col" className="num">年化</th>
              <th scope="col" className="num">最大回撤<span className="lab-th-sub">月度</span></th>
              <th scope="col" className="num">按日回撤<span className="lab-th-sub">次月第 3 日成交</span></th>
              <th scope="col" className="num">晚一个月<span className="lab-th-sub">年化</span></th>
              <th scope="col" className="num">前半 / 后半<span className="lab-th-sub">年化</span></th>
              <th scope="col" className="num">平均暴露</th>
            </tr>
          </thead>
          <tbody>
            {RULE_ROWS.map(({ id, name, rule }) => {
              const r = data.rules[id]
              return (
                <tr key={id}>
                  <th scope="row" className="lab-sticky">{name}<span className="lab-rule">{rule}</span></th>
                  <td className="num">{fmtPct(r.cagr, 2)}</td>
                  <td className="num">{fmtPct(r.maxDd)}</td>
                  <td className="num">{fmtPct(r.dailyMaxDd)}</td>
                  <td className="num">{fmtPct(r.lateCagr, 2)}</td>
                  <td className="num">{fmtPct(r.firstCagr, 2)} / {fmtPct(r.secondCagr, 2)}</td>
                  <td className="num">{fmtNum(r.avgExposure, 2)}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </TableWrap>

      <h3 className="ss-h3">逐条门槛</h3>
      <TableWrap label="两个确认候选的七道门槛" className="lab-wrap">
        <table className="cs-table lab-table" data-testid="lab-divergent-trend-gates">
          <thead>
            <tr>
              <th scope="col" className="lab-sticky">门槛</th>
              <th scope="col">C1 趋势管杠杆</th>
              <th scope="col">C2 M13 + 快速回场</th>
            </tr>
          </thead>
          <tbody>
            {GATES.map(g => (
              <tr key={g.id}>
                <th scope="row" className="lab-sticky">{g.id} {g.name}</th>
                {(['C1', 'C2'] as const).map(id => (
                  <td key={id}><Mark ok={data.gates[id][g.id]} /><span className="lab-th-sub">{gateDetail(id, g.id)}</span></td>
                ))}
              </tr>
            ))}
            <tr>
              <th scope="row" className="lab-sticky">结论</th>
              <td><strong>{data.verdicts.C1}</strong></td>
              <td><strong>{data.verdicts.C2}</strong></td>
            </tr>
          </tbody>
        </table>
      </TableWrap>
      <ul className="ss-list">
        <li>C1 比同平均暴露的恒定 {fmtNum(data.constExposure.C1.exposure, 2)} 倍持有年化高 {fmtNum((C1.cagr - data.constExposure.C1.cagr) * 100, 2)} 个百分点，回撤浅约 {fmtNum((C1.maxDd - data.constExposure.C1.maxDd) * 100, 0)} 个百分点；代价是 1987、2020 这类急跌时正好满杠杆，月度回撤比 M13 深约 {fmtNum((M13.maxDd - C1.maxDd) * 100, 1)} 个百分点。</li>
        <li>现行 M13 自己也过不了「去掉最好一年」和「两个半段」：去掉 {M13.dropYear} 年后 {fmtPct(M13.dropCagr, 2)} 对持有 {fmtPct(M13.dropHoldCagr, 2)}。C1 这两条都过了。</li>
        <li>C2 只改了 {data.c2.changedMonths} 个月的档位：{data.c2.belowMonths} 个破位月里有 {data.c2.overrides} 个月 3 个月动量为正，多是 2001–02、2008、2022 年熊市中途的反弹。随机解除同样多的破位月，{fmtNum((1 - data.placebo.C2.p) * 100, 0)}% 的抽法都比它好，所以「回场太慢」在美国 1973 年以后不成立。</li>
      </ul>

      <h3 className="ss-h3">点子与结果（确认 2 个、探索 {data.trials - 2} 个）</h3>
      <p className="lab-legend">「达标」= 年化高于持有且最大回撤更浅；期权三行（1990–2026，月末口径）对照的是同期持有 {fmtPct(optHold.cagr, 2)} / {fmtPct(optHold.maxDd)}。探索结果只能参考，不能据此采用。</p>
      <TableWrap label="每个新点子的来源与回测结果" className="lab-wrap">
        <table className="cs-table lab-table" data-testid="lab-divergent-trend-ideas">
          <thead>
            <tr>
              <th scope="col" className="lab-sticky">点子</th>
              <th scope="col">来自哪条诊断</th>
              <th scope="col">代号</th>
              <th scope="col" className="num">年化</th>
              <th scope="col" className="num">最大回撤</th>
              <th scope="col">达标</th>
              <th scope="col">胜 M13</th>
            </tr>
          </thead>
          <tbody>
            {IDEAS.map(row => (
              <tr key={`${row.idea}-${row.code}`}>
                <th scope="row" className="lab-sticky">{row.idea} {row.name}</th>
                <td>{row.from}</td>
                <td>{row.code} · {row.role}</td>
                <td className="num">{row.metric ? fmtPct(row.metric.cagr, 2) : 'L-017 冷却期内不测'}</td>
                <td className="num">{row.metric ? fmtPct(row.metric.maxDd) : '—'}</td>
                <td><Mark ok={row.objective} /></td>
                <td><Mark ok={row.beatsM13} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>

      <h3 className="ss-h3">最有意思的探索发现（只能探索）</h3>
      <ul className="ss-list" data-testid="lab-divergent-trend-findings">
        <li><strong>不加杠杆的趋势跑不赢持有</strong>：站上均线满仓、跌破半仓，年化 {fmtPct(unlevered.cagr, 2)} 对持有 {fmtPct(hold.cagr, 2)}。趋势能让年化高于持有，靠的是用它决定借不借钱，而不是拿不拿股票。</li>
        <li><strong>只在宏观已偏防守时才听均线</strong>（E5c）最好看：年化 {fmtPct(e5c.cagr, 2)}，回撤 {fmtPct(e5c.maxDd)}。方向和 L-027 的猜想相反：宏观偏进攻时的破位多是假破位。但它是三种环境过滤里事后最好看的一种，不能当结论，要在新数据上单独检验。</li>
        <li><strong>便宜才买保险没用</strong>：VIX &lt; 20 才买看跌，年化 {fmtPct(data.options.rules.E9b.cagr, 2)}，回撤 {fmtPct(data.options.rules.E9b.maxDd)}。2008 年整年 VIX 都在 20 以上，没有保护。</li>
        <li><strong>M13 里的趋势层主要作用在回撤</strong>：去掉后月度回撤从 {fmtPct(M13.maxDd)} 加深到 {fmtPct(data.explore.E10a.maxDd)}，年化几乎不变。</li>
      </ul>

      <h3 className="ss-h3">局限与处理</h3>
      <ul className="ss-list">
        <li>月均价口径把急跌抹平；按日补充口径下 C1 回撤 {fmtPct(C1.dailyMaxDd)}、M13 {fmtPct(M13.dailyMaxDd)}、持有 {fmtPct(hold.dailyMaxDd)}，都出在 2020 或 2008 年。</li>
        <li>1935–1972 年旁证（只报告）：C1 年化 {fmtPct(data.early.C1.cagr, 2)} 对持有 {fmtPct(data.early.hold.cagr, 2)}，但晚一个月执行就变成 {fmtPct(data.early.C1.lateCagr, 2)} 对 {fmtPct(data.early.hold.lateCagr, 2)}，回撤也更深。</li>
        <li>C1 的写法与 2016 年公开的「用均线控制杠杆」研究相同，并不新；借款按无风险利率 + 1.5%，零售账户通常更贵；没有计税。</li>
        <li>两个候选都「不稳定」，<strong>不改综合策略、说明书或 M13</strong>。C1 建议只作影子记录，2026-12 起每月记一行，与 M13 并列前推。按日极端刹车在 L-017 冷却期内（至 2027-02-23），本轮不测。</li>
        <li>预注册冻结提交 {data.prereg}；脚本与全部数字见 docs/research/divergent-trend-2026-11-30/。历史统计，不构成买卖建议。</li>
      </ul>
    </article>
  )
}

import React from 'react'
import { TableWrap } from '../../components/ui'
import data from './data/offense-defense-rerank.json'

/** L-084 攻守二选一口径下重排已算过的策略（描述性，不判定，0 次新试验）。数字来自 docs/research/offense-defense-rerank-2026-11-30/results.json（export_ui.py 导出） */

// 大 JSON 里空数组会让 TS 把 flags / clusters 推成 never[]，这里显式写成 string[]
type Row = Omit<(typeof data.rows)[number], 'flags' | 'clusters'> & { flags: string[]; clusters: string[] }
const ROWS = data.rows as unknown as Row[]

const QUALIFIED = ['进攻型够格', '防守型够格', '攻守都够格']
const pts = (v: number | null, n = 2): string => {
  if (v === null) return '无'
  const s = Math.abs(v).toFixed(n)
  return Number(s) === 0 ? s : `${v > 0 ? '+' : '−'}${s}` // 四舍五入后为 0 不带正负号
}
const pct = (v: number | null): string => (v === null ? '无' : `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}%`)
const sharpe = (v: number | null): string => (v === null ? '无' : v.toFixed(2))
const clsText = (r: Row): string => (r.lev ? `${r.cls}（借钱，不适用）` : r.cls)
const leads = ROWS.filter(r => QUALIFIED.includes(r.cls) && !r.lev)
const count = (cls: string, scope?: string): number => leads.filter(r => r.cls === cls && (!scope || r.scope === scope)).length
const byId = (id: string): Row => ROWS.find(r => r.id === id)!
const usOffense = leads.filter(r => r.scope === 'us' && r.cls === '进攻型够格')
const usOffenseMf = usOffense.filter(r => r.clusters.includes('管理期货补位'))
const levCount = ROWS.filter(r => r.lev).length
const unknownCount = ROWS.filter(r => r.cls === '无法判断').length

const FLAG_TEXT: Record<string, string> = {
  事后: '看过结果后换门槛',
  窗口: '好处只在部分时段或窗口短',
  样本小: '起作用的事件只有几次',
  回填: '有事后编制的指数段',
  同模块: '与其他行共用同一模块，不是独立证据',
  非确认候选: '原研究里是探索 / 参照，不是确认候选',
}

function DiffCells({ r }: { r: Row }): JSX.Element {
  return (
    <>
      <td className="num">{pts(r.dAnn)}</td>
      <td className="num">{pts(r.dMdd)}</td>
      <td className="num">{pts(r.dSharpe, 3)}</td>
    </>
  )
}

export default function OffenseDefenseRerankStudy(): JSX.Element {
  const e1 = byId('L-078-E1')
  const ld = byId('L-075-R1')
  const lv = byId('L-053-C1')
  return (
    <article className="ss-section lab-study" id="lab-offense-defense-rerank" aria-labelledby="lab-offense-defense-rerank-title" data-testid="lab-offense-defense-rerank">
      <p className="lab-status">
        {data.date} · {data.study} · 描述性，不判定 · 0 次新试验 · 不改任何原判定
      </p>
      <h3 id="lab-offense-defense-rerank-title">按「攻守二选一」重新排一遍已经算过的策略</h3>

      <div className="ss-cover lab-answer" data-testid="lab-offense-defense-rerank-answer">
        <p className="ss-cover__summary">
          <strong>这是看过结果后换门槛的描述，不是检验，也不改任何原判定。</strong>
          按「进攻或防守有一边明显占优、另一边差不多」的新口径，把站内 {data.rows.length} 行已经算过的数字重新比了一遍（不重算任何收益）：
          不借钱的写法里，进攻型够格 {count('进攻型够格')} 行、防守型够格 {count('防守型够格')} 行、两边都够格 {count('攻守都够格')} 行；
          借钱的 {levCount} 行只列数字、不算数；{unknownCount} 行缺年化或回撤，无法判断。
          美股 {usOffense.length} 行进攻型够格里有 {usOffenseMf.length} 行用到同一个模块——现金部分放管理期货——所以它们不是 {usOffense.length} 条独立证据。
          这张表只用来挑「值得建前推记录」的线索，最值得的 3 条见下。
        </p>
      </div>

      <h4 className="ss-h3">新口径的门槛</h4>
      <TableWrap label="攻守二选一门槛">
        <table className="cs-table" data-testid="lab-offense-defense-rerank-thresholds">
          <thead>
            <tr>
              <th scope="col">条件</th>
              <th scope="col">美股综合策略（对照现行 v2.2，不借钱）</th>
              <th scope="col">单一市场 / 单一组合（对照一直持有）</th>
            </tr>
          </thead>
          <tbody>
            {(['O1', 'O2', 'O3', 'D1', 'D2', 'D3'] as const).map(k => (
              <tr key={k}>
                <th scope="row">{k.startsWith('O') ? '进攻' : '防守'} {k}</th>
                <td>{data.thresholds.us[k]}</td>
                <td>{data.thresholds.single[k]}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <p className="ss-p">
        进攻型要 O1–O3 都满足，防守型要 D1–D3 都满足；夏普缺失时 O3 记「无法核对」，多数研究没有「同平均仓位恒定持有」对照，D3 记「无数据」。
        原规则里的稳健性 R1–R5（两半、晚一期、安慰剂、去掉最好一段、成本翻倍）这里<strong>没有</strong>逐条重做，能从原研究读到的写在「主要保留」里。
        多个指数的行用逐个指数差的中位数。
      </p>

      <h4 className="ss-h3">最值得建前推记录的 3 条</h4>
      <ol className="ss-list" data-testid="lab-offense-defense-rerank-picks">
        {data.picks.map(p => (
          <li key={p.rank}>
            <strong>{p.title}</strong>（{p.type}；{p.ids.join('、')}）。{p.why}
            <br />
            <span className="lab-th-sub">主要保留：{p.caveats}</span>
          </li>
        ))}
      </ol>
      <p className="ss-p" data-testid="lab-offense-defense-rerank-pick-numbers">
        关键数字：管理期货补位年化 {pct(e1.cand.ann)} 对现行 {pct(e1.ctrl.ann)}、回撤 {pct(e1.cand.mdd)} 对 {pct(e1.ctrl.mdd)}；
        跌停潮半仓 {pct(ld.cand.ann)} / {pct(ld.cand.mdd)}，持有沪深 300 {pct(ld.ctrl.ann)} / {pct(ld.ctrl.mdd)}；
        红利低波替代 {pct(lv.cand.ann)} / {pct(lv.cand.mdd)}，持有沪深 300 {pct(lv.ctrl.ann)} / {pct(lv.ctrl.mdd)}。
        没有入选的：{data.runnersUp.map(u => `${u.ids.join('、')}——${u.why}`).join('；')}。
      </p>

      <h4 className="ss-h3">按新口径够格的 {leads.length} 行（不含借钱）</h4>
      <TableWrap label="按新口径够格的写法" stickyFirst maxHeight={640}>
        <table className="cs-table lab-table" data-testid="lab-offense-defense-rerank-leads">
          <thead>
            <tr>
              <th scope="col" className="lab-sticky">研究 · 写法</th>
              <th scope="col">窗口 · 对照</th>
              <th scope="col" className="num">年化差</th>
              <th scope="col" className="num">回撤差</th>
              <th scope="col" className="num">夏普差</th>
              <th scope="col">本口径</th>
              <th scope="col">原判定</th>
              <th scope="col">主要保留</th>
            </tr>
          </thead>
          <tbody>
            {leads.map(r => (
              <tr key={r.id}>
                <th scope="row" className="lab-sticky">{r.study} {r.name}{r.kind !== '确认候选' ? `（${r.kind}）` : ''}</th>
                <td>{r.window} · {r.ctrlName}</td>
                <DiffCells r={r} />
                <td>{r.cls}{r.clsNote ? `（${r.clsNote}）` : ''}</td>
                <td>{r.orig}</td>
                <td>{r.flags.join('、')}：{r.caveat}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <p className="ss-p">
        读法：年化差、回撤差单位是百分点，回撤差为正表示比对照浅；夏普差是候选减对照。保留标签：
        {Object.entries(FLAG_TEXT).map(([k, v]) => `「${k}」${v}`).join('，')}。
      </p>

      <details className="lab-crypto-appendix" data-testid="lab-offense-defense-rerank-all">
        <summary>全部 {data.rows.length} 行（含都不够、借钱与无法判断），附原门槛</summary>
        <TableWrap label="全部重排结果" stickyFirst maxHeight={720} className="lab-wrap">
          <table className="cs-table lab-table" data-testid="lab-offense-defense-rerank-all-rows">
            <thead>
              <tr>
                <th scope="col" className="lab-sticky">研究 · 写法</th>
                <th scope="col">窗口 · 对照</th>
                <th scope="col" className="num">年化 候选 / 对照</th>
                <th scope="col" className="num">最大回撤 候选 / 对照</th>
                <th scope="col" className="num">夏普 候选 / 对照</th>
                <th scope="col" className="num">年化差</th>
                <th scope="col" className="num">回撤差</th>
                <th scope="col" className="num">夏普差</th>
                <th scope="col">本口径</th>
                <th scope="col">原判定 · 原门槛</th>
              </tr>
            </thead>
            <tbody>
              {ROWS.map(r => (
                <tr key={r.id}>
                  <th scope="row" className="lab-sticky">{r.study} {r.name}{r.kind !== '确认候选' ? `（${r.kind}）` : ''}</th>
                  <td>{r.window} · {r.ctrlName}</td>
                  <td className="num">{pct(r.cand.ann)} / {pct(r.ctrl.ann)}</td>
                  <td className="num">{pct(r.cand.mdd)} / {pct(r.ctrl.mdd)}</td>
                  <td className="num">{sharpe(r.cand.sharpe)} / {sharpe(r.ctrl.sharpe)}</td>
                  <DiffCells r={r} />
                  <td>{clsText(r)}{r.clsNote ? `（${r.clsNote}）` : ''}</td>
                  <td>{r.orig} · {r.origGate}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
        <p className="ss-p">多个指数的行，「候选 / 对照」两列是各自的中位数，差值列是逐个指数差的中位数，两者不一定相等。</p>
      </details>

      <h4 className="ss-h3">没有列入的研究</h4>
      <ul className="ss-list" data-testid="lab-offense-defense-rerank-excluded">
        {data.notIncluded.map(n => <li key={n.study}><strong>{n.study}</strong>：{n.why}</li>)}
      </ul>

      <h4 className="ss-h3">局限</h4>
      <ul className="ss-list">
        <li><strong>不是检验</strong>：门槛是在看过这些结果之后才换的，任何一行「够格」都不能当作通过，原判定一律不变。</li>
        <li><strong>口径不统一</strong>：每行用的是原研究自己的窗口、成本和回撤口径（月末或按日），只在同一行里比较候选和对照，不同行之间不能横比。</li>
        <li><strong>放宽的是回撤容差</strong>：L-077 的 K1、K2 原来不通过，是因为回撤比现行深 {pts(-byId('L-077-K1').dMdd!)}、{pts(-byId('L-077-K2').dMdd!)} 个百分点（原容差 1）；新口径容差放到 3，它们就变成「进攻型够格」。规则变松，不等于证据变强。</li>
        <li><strong>数据都看过</strong>：美国 1973–2026、15 个中证指数等都已被反复使用；唯一干净的证据是 2026-12 起的前推记录。</li>
      </ul>
      <p className="ss-p">
        明细与来源路径见 docs/research/offense-defense-rerank-2026-11-30/（build.py、results.json、RESULTS.md、INTEGRATION.md）；门槛见 {data.rule}。
      </p>
    </article>
  )
}

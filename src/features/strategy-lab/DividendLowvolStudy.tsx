import React from 'react'
import { TableWrap } from '../../components/ui'
import data from './data/dividend-lowvol.json'

/** L-149 红利低波单独持有（描述，不判定）。数字来自 docs/research/dividend-lowvol-standalone-2026-12-16/results.json（export_ui.py 导出） */

export const LV = data
export const pct = (v: number): string => `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}%`
const pp = (v: number): string => `${v < 0 ? '−' : '+'}${Math.abs(v).toFixed(2)}`
const p1 = (v: number): string => `${v < 0 ? '−' : '+'}${Math.abs(v).toFixed(1)}%`
const win = (name: string) => data.windows.find(w => w.name === name)!

export default function DividendLowvolStudy(): JSX.Element {
  const id = 'lab-dividend-lowvol'
  const post = win('指数发布后')
  const back = win('回填段（指数发布前）')
  const conc = data.concentration['指数发布后']
  const slow = data.segments.find(s => s.name.startsWith('2021'))!
  const y2008 = data.segments.find(s => s.name === '2008')!
  const r14 = data.rolling.post2014
  return (
    <article className="ss-section lab-study" id={id} aria-labelledby={`${id}-title`} data-testid={id}>
      <p className="lab-status">{data.asOf} · {data.ledger} · 描述，不判定 · 不改仓位规则</p>
      <h3 id={`${id}-title`}>红利低波单独拿着：按你的目标每段都过线，但好处几乎全靠一次红利行情</h3>

      <div className="ss-cover lab-answer" data-testid={`${id}-answer`}>
        <p className="ss-cover__summary">
          <strong>按你的目标，一直持有红利低波每一段都对沪深 300 过线；但这不是可靠证据。</strong>
          指数发布后（2014 年起）年化 {pct(post.LV.cagr)}、最大回撤 {pct(post.LV.mdd)}，沪深 300 {pct(post.H.cagr)} / {pct(post.H.mdd)}。
          可是把 {slow.from} 至 {slow.to} 这一段（红利低波 {p1(slow.LV)}、沪深 300 {p1(slow.H)}）换成沪深 300 的同期收益，年化只剩 {pct(conc.lvSwapped)}，反而不如沪深 300。
          2014 年以前年化 {pct(back.LV.cagr)} 是指数发布前按规则回填的，不能当真；2008 年它也跌了 {p1(y2008.LV)}，系统性大跌里几乎不防守。
        </p>
      </div>

      <p className="ss-p">
        <strong>怎么算的</strong>：红利低波全收益指数（H20269）、沪深 300 全收益、中证红利全收益，日收盘，一直持有不调仓，指数不扣费；另用真实 ETF 512890 的复权价看能拿到多少。
        数据都是仓库里已冻结的快照，{data.end} 以前的部分在 L-053、L-110、L-145、L-147 里都看过，所以这里只描述、不判定，也不占试验名额。
      </p>

      <h4 className="ss-h3">各区间（年化 / 最大回撤）</h4>
      <TableWrap label="各区间">
        <table className="cs-table" data-testid={`${id}-windows`}>
          <thead>
            <tr>
              <th scope="col">区间</th>
              <th scope="col" className="num">红利低波</th>
              <th scope="col" className="num">沪深 300</th>
              <th scope="col" className="num">中证红利</th>
              <th scope="col" className="num">对沪深 300 Δ年化 / Δ回撤</th>
            </tr>
          </thead>
          <tbody>
            {data.windows.map(w => (
              <tr key={w.name}>
                <th scope="row">{w.name}<span className="lab-th-sub">{w.from} 至 {w.to}</span></th>
                <td className="num">{pct(w.LV.cagr)} / {pct(w.LV.mdd)}</td>
                <td className="num">{pct(w.H.cagr)} / {pct(w.H.mdd)}</td>
                <td className="num">{pct(w.DIV.cagr)} / {pct(w.DIV.mdd)}</td>
                <td className="num">{pp(w.dCagr)} / {pp(w.dMdd)}{w.pass ? ' 过线' : ' 不过'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>

      <h4 className="ss-h3">好处有多集中</h4>
      <TableWrap label="集中度">
        <table className="cs-table" data-testid={`${id}-concentration`}>
          <thead>
            <tr>
              <th scope="col">区间</th>
              <th scope="col" className="num">红利低波</th>
              <th scope="col" className="num">2021-02 至 2024-02 换成沪深 300 后</th>
              <th scope="col" className="num">沪深 300</th>
            </tr>
          </thead>
          <tbody>
            {Object.entries(data.concentration).map(([k, v]) => (
              <tr key={k}>
                <th scope="row">{k}</th>
                <td className="num">{pct(v.lv)}</td>
                <td className="num">{pct(v.lvSwapped)}</td>
                <td className="num">{pct(v.h)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <p className="ss-p" data-testid={`${id}-rolling`}>
        滚动 3 年看，2014 年起 {r14.n} 个窗口里红利低波年化更高的占 {r14.beatCagr}%，回撤更浅的占 {r14.shallowerMdd}%；最差的 3 年从 {r14.worst.from} 起，年化 {pct(r14.worst.lv)}，同期沪深 300 {pct(r14.worst.h)}。
        回撤浅于沪深 300 是常态，收益更高则要看有没有赶上红利行情。
      </p>

      <h4 className="ss-h3">危机段与牛段（累计收益）</h4>
      <TableWrap label="危机段与牛段">
        <table className="cs-table" data-testid={`${id}-segments`}>
          <thead>
            <tr>
              <th scope="col">段</th>
              <th scope="col" className="num">红利低波</th>
              <th scope="col" className="num">沪深 300</th>
              <th scope="col" className="num">中证红利</th>
            </tr>
          </thead>
          <tbody>
            {data.segments.map(s => (
              <tr key={s.name}>
                <th scope="row">{s.name}<span className="lab-th-sub">{s.from} 至 {s.to}</span></th>
                <td className="num">{p1(s.LV)}</td>
                <td className="num">{p1(s.H)}</td>
                <td className="num">{p1(s.DIV)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>

      <h4 className="ss-h3">红利低波自身最深的 5 次回撤</h4>
      <TableWrap label="最深回撤">
        <table className="cs-table" data-testid={`${id}-episodes`}>
          <thead>
            <tr>
              <th scope="col">高点</th>
              <th scope="col">低点</th>
              <th scope="col">回到高点</th>
              <th scope="col" className="num">回撤</th>
            </tr>
          </thead>
          <tbody>
            {data.episodes.map(e => (
              <tr key={e.peak}>
                <th scope="row">{e.peak}</th>
                <td>{e.trough}</td>
                <td>{e.recover ?? '未恢复'}</td>
                <td className="num">{pct(e.dd)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>

      <h4 className="ss-h3">逐年收益</h4>
      <TableWrap label="逐年收益">
        <table className="cs-table" data-testid={`${id}-yearly`}>
          <thead>
            <tr>
              <th scope="col">年</th>
              <th scope="col" className="num">红利低波</th>
              <th scope="col" className="num">沪深 300</th>
              <th scope="col" className="num">中证红利</th>
            </tr>
          </thead>
          <tbody>
            {data.yearly.map(y => (
              <tr key={y.year}>
                <th scope="row">{y.year}{y.partial ? '（至 11-30）' : ''}</th>
                <td className="num">{p1(y.LV)}</td>
                <td className="num">{p1(y.H)}</td>
                <td className="num">{p1(y.DIV)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>

      <h4 className="ss-h3">真实 ETF：512890 能拿到多少</h4>
      <p className="ss-p" data-testid={`${id}-etf`}>
        {data.etf.from} 至 {data.etf.to}：512890 年化 {pct(data.etf.ETF.cagr)} / {pct(data.etf.ETF.mdd)}，同期指数 {pct(data.etf.LV.cagr)} / {pct(data.etf.LV.mdd)}，沪深 300 {pct(data.etf.H.cagr)} / {pct(data.etf.H.mdd)}。
        ETF 全段每年反而多 {pp(data.etf.gap)} 个百分点，但全部来自 2019–2021 年；2022 年起每年少 {Math.abs(data.etf.gap2022).toFixed(2)}，是正常的费用和跟踪损耗。
        早年多出来的最可能是基金规模小时的打新收益（推测，数据本身不能证实），以后不会再有，按每年少约 {Math.abs(data.etf.gap2022).toFixed(1)} 个百分点估计更稳妥。
      </p>
      <TableWrap label="512890 对指数逐年">
        <table className="cs-table" data-testid={`${id}-etf-yearly`}>
          <thead>
            <tr>
              <th scope="col">年</th>
              <th scope="col" className="num">512890</th>
              <th scope="col" className="num">指数</th>
              <th scope="col" className="num">差（百分点）</th>
            </tr>
          </thead>
          <tbody>
            {data.etf.yearly.map(y => (
              <tr key={y.year}>
                <th scope="row">{y.year}</th>
                <td className="num">{p1(y.ETF)}</td>
                <td className="num">{p1(y.LV)}</td>
                <td className="num">{pp(y.diff)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>

      <p className="ss-p">
        <strong>怎么用</strong>：不改「我的策略」，不建前推。红利低波押的是和港股高股息同一种风格（综合排名「同一赌注」：合计建议不超过 15%–20%）；
        规则 ④ 的择时信号是「沪深 300 强于红利」才买，不要拿它来管红利低波（L-147）。完整结果见 <code>docs/research/dividend-lowvol-standalone-2026-12-16/RESULTS.md</code>。
      </p>
    </article>
  )
}

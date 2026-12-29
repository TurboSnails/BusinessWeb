import { monthDay } from '../../utils/monthDay'
import React, { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronRight, RefreshCw } from 'lucide-react'
import { Link } from 'react-router-dom'
import FpeChart from './FpeChart'
import UsValuationHeatmap from './UsValuationHeatmap'
import LongHistoryChart from './LongHistoryChart'
import { ToneBadge } from './MacroViews'
import { estimateFpe, mergeLive, pctTone, statsOf, type IndexData, type IndexSnapshot, type Member } from './valuation'
import './macro.css'
import IndexExplorer from '../index-catalog/IndexExplorer'
import IndexQuality from '../index-catalog/IndexQuality'
import IndexEtfLinks from '../index-catalog/IndexEtfLinks'
import PlainFold from '../../components/PlainFold'
import { TableWrap } from '../../components/ui'
import { asJixingTable, type ValuationRow } from '../jixing-table/model'
import { loadDataJson } from '../../utils/dataJson'

const GROUPS = ['美股', '港股', 'A 股', 'A 股行业']
const num = (v: number, d = 0) => v.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d })
const pe = (v: number | null | undefined) => (v === null || v === undefined ? '—' : `${v.toFixed(1)}x`)
const signed = (v: number | undefined, d = 1) => (v === undefined ? '—' : `${v > 0 ? '+' : ''}${v.toFixed(d)}%`)

/** 成分股表：按市值排序，相对指数 Forward PE 高低一眼可见 */
function Members({ members, indexFwd }: { members: Member[]; indexFwd: number }): JSX.Element {
  const total = members.reduce((a, m) => a + m.mcap, 0)
  return (
    <TableWrap label="成分股估值" stickyFirst className="macro-table-wrap">
      <table className="macro-table macro-val">
        <thead><tr><th>成分股</th><th>市值（十亿美元）</th><th>占比</th><th>Forward PE</th><th>相对指数</th><th>滚动 PE</th></tr></thead>
        <tbody>
          {members.map(m => {
            const rel = m.fwd && m.fwd > 0 ? m.fwd / indexFwd - 1 : undefined
            return (
              <tr key={m.code}>
                <td><b>{m.code}</b> <span className="macro-muted">{m.name}</span></td>
                <td className="macro-val__n">{num(m.mcap, 0)}</td>
                <td className="macro-val__n">{((m.mcap / total) * 100).toFixed(1)}%</td>
                <td className="macro-val__n">{m.fwd && m.fwd > 0 ? pe(m.fwd) : '亏损/无预期'}</td>
                <td className="macro-val__n">{rel === undefined ? '—' : signed(rel * 100, 0)}</td>
                <td className="macro-val__n">{m.ttm && m.ttm > 0 ? pe(m.ttm) : '亏损'}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </TableWrap>
  )
}

/** 指数自己没有 PE 历史时，用估值表里中证官网的滚动市盈率（近 10 年分位、30% / 70% 分位对应的市盈率） */
type OfficialPe = Pick<ValuationRow, 'pe' | 'pePct' | 'peRefs' | 'date' | 'basis'>
const codeOf = (ix: IndexData): string => ix.symbol.split('.')[0]

function Row({ id, ix, open, onToggle, official, showAgg = true }: { id: string; ix: IndexData; open: boolean; onToggle: () => void; official?: OfficialPe; showAgg?: boolean }): JSX.Element {
  const est = useMemo(() => (ix.ref && !ix.ref.proxy && ix.ref.points.length <= 24 ? estimateFpe(ix.daily ?? ix.monthly, ix.ref.points) : undefined), [ix])
  const s = statsOf(ix, est)
  const detail = useRef<HTMLTableRowElement>(null)
  // 展开后把内容滚到可视区：点最下面的行时，展开的图表不会掉在屏幕外
  useEffect(() => { if (open) detail.current?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' }) }, [open])
  const f = s.fpe
  const o = !f && official?.pe != null ? official : undefined
  const oPct = o?.pePct == null ? undefined : Math.round(o.pePct * 1000) / 10
  return (
    <>
      <tr className={`macro-val__row${open ? ' is-open' : ''}`} onClick={onToggle} style={{ cursor: 'pointer' }}>
        <td>
          <button type="button" className="macro-val__name" aria-expanded={open} aria-controls={`val-${id}`} onClick={e => { e.stopPropagation(); onToggle() }}><ChevronRight size={16} className={`macro-val__chev${open ? ' is-open' : ''}`} aria-hidden="true" />{ix.name}</button>
          <div className="macro-muted">{ix.symbol}</div>
        </td>
        <td className="macro-val__n">{num(ix.latest.value, ix.latest.value < 1000 ? 2 : 0)}</td>
        <td className="macro-val__n">{signed(s.drawdown)}</td>
        <td className="macro-val__n">{signed(s.ret1y)}</td>
        <td className="macro-val__n">{s.pricePct === undefined ? '—' : <ToneBadge tone="gray" label={`${s.pricePct}%`} />}</td>
        <td className="macro-val__n">{f ? f.value.toFixed(1) : o?.pe != null ? o.pe.toFixed(1) : '—'}{f && <div className="macro-muted">{f.kind === 'trailing' ? 'TTM' : 'Forward'} · {f.date}</div>}{o && <div className="macro-muted">官网滚动 · {o.date.slice(5)}</div>}</td>
        {showAgg && <td className="macro-val__n">{ix.agg ? pe(ix.agg.ttm) : '—'}</td>}
        <td className="macro-val__n">{oPct !== undefined ? <ToneBadge tone={pctTone(oPct)} label={`${oPct}%`} /> : f ? (f.pct === undefined ? <span className="macro-muted">覆盖不足 · {f.count} 个观测</span> : <ToneBadge tone={pctTone(f.pct)} label={`${f.pct}%`} />) : '—'}</td>
        <td className="macro-val__n">{f ? `${f.min.toFixed(1)} – ${f.max.toFixed(1)}` : o?.peRefs[0] != null && o.peRefs[1] != null ? `${o.peRefs[0].toFixed(1)} – ${o.peRefs[1].toFixed(1)}` : '—'}{f && <div className="macro-muted">中位 {f.median.toFixed(1)}</div>}{o?.peRefs[0] != null && <div className="macro-muted">平时多在这中间</div>}</td>
      </tr>
      {open && (
        <tr id={`val-${id}`} ref={detail}>
          <td colSpan={showAgg ? 9 : 8} className="macro-val__detail">
            {o ? <p className="macro-muted">市盈率用中证指数官网公布的滚动市盈率（总市值 ÷ 最近一年利润），和<Link to={`/jixing/table?code=${codeOf(ix)}`}>估值表</Link>是同一份数据。「近 10 年区间」给的是 30% 到 70% 分位对应的市盈率。{o.basis === 'pb' && '银行、券商的利润随行情大起大落，光看市盈率容易误判，要连市净率一起看。'}</p>
              : ix.note && <p className="macro-muted">{ix.note}</p>}
            {ix.links && ix.links.length > 0 && <p className="macro-muted">外部查看：{ix.links.map((l, i) => <React.Fragment key={l.url}>{i > 0 && ' · '}<a href={l.url} target="_blank" rel="noreferrer noopener">{l.label}</a></React.Fragment>)}</p>}
            {(ix.ref || ix.refOwn || ix.fpe.length > 0) && <h4>{ix.ref?.kind === 'trailing' ? '滚动 PE（TTM）走势' : 'Forward PE 走势'}</h4>}
            {(ix.ref || ix.refOwn || ix.fpe.length > 0) && <FpeChart own={ix.fpe} refPoints={ix.ref?.points ?? ix.refOwn?.points} est={est} refSource={ix.ref?.source ?? ix.refOwn?.source} label={`${ix.name} ${ix.ref?.kind === 'trailing' ? '滚动 PE' : 'Forward PE'}`} />}
            {ix.refOwn && !ix.ref && (
              <p className="macro-muted" role="note">
                终端授权 Forward PE 历史不再再分发；图上自 {ix.refOwn.from ?? '2026-08-05'} 起为 History of Market 自算 FY1/FY2 混合序列（CC BY 4.0），与旧终端序列不拼接、不可直接对比。
              </p>
            )}
            {ix.agg && ix.members && (
              <>
                <h4>成分股 PE</h4>
                {ix.agg.membership && <p className="macro-muted">
                  按最近一年盈利计算为 {pe(ix.agg.ttm)}。名单截至 {ix.agg.membership.asOf}，共 {ix.agg.total} 只，有报价的 {ix.agg.quoted} 只。
                  {ix.agg.quoteNote} <a href={ix.agg.membership.source}>查看名单来源</a>
                </p>}
                <p className="macro-muted">
                  指数 Forward PE {ix.agg.fwd.toFixed(1)}x 是 {ix.agg.fwdCount} 只成分股按市值加权的调和平均（相当于总市值 ÷ 总预期盈利，覆盖市值 {(ix.agg.fwdCovered * 100).toFixed(0)}%）；
                  {ix.agg.fwdLosers != null && <>预期亏损的 {ix.agg.fwdLosers} 只按负盈利计入、同一公司的多类股只计一次；</>}
                  成分股中位数 {pe(ix.agg.medianFwd)}。
                  {ix.agg.medianFwd != null && ix.agg.medianFwd > ix.agg.fwd * 1.15 && '中位数明显高于加权值，说明估值被少数大市值低 PE 公司拉低，多数公司并不便宜。'}
                </p>
                <Members members={ix.members} indexFwd={ix.agg.fwd} />
              </>
            )}
            <h4>价格走势（月收盘）</h4>
            <LongHistoryChart points={ix.monthly} digits={0} label={`${ix.name}价格`} />
            <p className="macro-muted">{s.peak ? `历史最高月收盘 ${num(s.peak.value)}（${s.peak.date.slice(0, 7)}）。` : '暂无可用历史月收盘。'}</p>
            <IndexQuality ix={ix} />
            <IndexEtfLinks indexKey={id} />
          </td>
        </tr>
      )}
    </>
  )
}

// 本地开发由 Vite 中间件在本机拉取；Vercel 走同源函数；GitHub Pages 通过 VITE_API_BASE 调 Vercel
const apiBase = (import.meta.env.VITE_API_BASE || '').replace(/\/$/, '')
const timeText = (iso: string) => new Date(iso).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })

export function ValuationView({ data: initial, onData, initialIndex }: { initialIndex?: string | null; data: IndexSnapshot; onData?: (d: IndexSnapshot) => void }): JSX.Element {
  const [open, setOpen] = useState<string | null>(() => initialIndex && Object.hasOwn(initial.indexes, initialIndex) ? initialIndex : null)
  const [data, setData] = useState(initial)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const refresh = async (): Promise<void> => {
    setBusy(true); setNotice('')
    try {
      const res = await fetch(`${apiBase}/api/indexes`, { cache: 'no-store' })
      const body = await res.json().catch(() => null)
      if (!res.ok || !body?.indexes) throw new Error(body?.error || '数据源暂时不可用')
      const merged = mergeLive(data, body as IndexSnapshot)
      setData(merged); onData?.(merged)
      const miss = (body.warnings as string[] | undefined)?.length ?? 0
      setNotice(`已刷新：实时数据拉取于 ${timeText(body.fetchedAt)}${miss ? `；${miss} 项没拉到，沿用旧数据` : ''}`)
    } catch (e) {
      setNotice(`刷新失败：${e instanceof Error ? e.message : '数据源暂时不可用'}，仍显示快照数据`)
    } finally { setBusy(false) }
  }
  const [official, setOfficial] = useState<Map<string, OfficialPe>>(() => new Map())
  // 行业指数自己没有 PE 历史，借估值表的官网读数；取不到就照旧显示「—」
  useEffect(() => {
    const c = new AbortController()
    loadDataJson<unknown>('jixing-table.json', { signal: c.signal })
      .then(body => { const t = asJixingTable(body); if (t && !c.signal.aborted) setOfficial(new Map(t.rows.map(row => [row.code, row]))) })
      .catch(() => {})
    return () => c.abort()
  }, [])
  const entries = Object.entries(data.indexes)
  const pendingIndustry = ['csiMedicine', 'csiBank', 'csiBroker', 'csiConsumption'].filter(key => !data.indexes[key])
  return (
    <div className="macro-stack">
      <div className="page-toolbar">
        <span className="page-toolbar__note" role="status">{notice || `这份汇总生成于 ${monthDay(data.generatedAt)}。可刷新价格和各家公司股价相当于每股利润的倍数。`}</span>
        <button type="button" className="tool-btn tool-btn--primary" onClick={() => void refresh()} disabled={busy}>
          <RefreshCw size={15} className={busy ? 'animate-spin' : ''} aria-hidden="true" />{busy ? '正在拉取…' : '刷新最新数据'}
        </button>
      </div>
      <div>
      <PlainFold id="iv-table" title="每个指数现在贵不贵" plain="价格、市盈率，和自己过去十年比。" defaultOpen={Boolean(open)}>
      <p className="macro-muted">「分位」就是比过去百分之多少的时候高，数字越大越贵。点指数名看长期走势图。</p>
      {GROUPS.map(g => {
        const rows = entries.filter(([, ix]) => ix.group === g)
        if (!rows.length) return null
        const showAgg = rows.some(([, ix]) => ix.agg)
        return (
          <section key={g} aria-label={`${g}指数`}>
            <h3 className="macro-h3">{g}</h3>
            <TableWrap label={`${g}指数估值`} stickyFirst className="macro-table-wrap">
              <table className="macro-table macro-val">
                <thead><tr><th>指数</th><th>现价</th><th>距历史高点</th><th>近 1 年</th><th>价格 10 年分位</th><th>参考 PE（标明口径）</th>{showAgg && <th>成分汇总滚动 PE</th>}<th>PE 近 10 年分位</th><th>PE 近 10 年区间</th></tr></thead>
                <tbody>{rows.map(([id, ix]) => <Row key={id} id={id} ix={ix} open={open === id} onToggle={() => setOpen(open === id ? null : id)} official={official.get(codeOf(ix))} showAgg={showAgg} />)}</tbody>
              </table>
            </TableWrap>
          </section>
        )
      })}
      {pendingIndustry.length > 0 && <p className="macro-muted" role="note">行业指数扩展：医药、银行、证券、主要消费由同一指数采集管线更新；尚有 {pendingIndustry.length} 项未取得有效历史，取得前不显示替代数据。可点击刷新尝试获取。</p>}
      </PlainFold>
      <PlainFold id="iv-heatmap" title="哪些公司贵、哪些便宜" plain="一张图：方块越大公司越大，绿的便宜，红的贵。">
        <UsValuationHeatmap data={data} />
      </PlainFold>
      <PlainFold id="iv-compare" title="几个指数比涨跌" plain="挑 2 到 4 个，看谁涨得多。">
        <IndexExplorer indexes={data.indexes} />
      </PlainFold>
      <PlainFold id="iv-notes" note title="数据从哪来" plain="各个数字的来源，和不能直接比的地方。">
        <ul>
          <li>价格：{data.sourceNote.split('；')[0]}，月收盘；A股注册指数使用腾讯指数月线，具体观测日期见各指数展开说明。GitHub Action 每周六随宏观数据更新，抓取时间不代表每个字段的实际观测日期。</li>
          <li>NDX、SOX 的 PE：没有免费的指数 PE 接口，所以逐只取成分股的 Forward PE（未来 12 个月预期）和市值，按市值加权汇总。成分股名单是近似的，未与官方名单核对，权重也不是指数的实际权重，读数与官方或 FactSet 口径会有出入，适合和自己的历史比。历史从第一次更新起每月记一个点，满 24 个月才显示分位。</li>
          <li>标普 500、NDX、SOX 的外部历史线：只发布 <a href="https://historyofmarket.com/" target="_blank" rel="noreferrer">History of Market</a> 自算的 FY1/FY2 混合 Forward PE（日频按周取末值，CC BY 4.0，自 2026-08-05）。接口里的终端授权 `forward` 序列声明为 display only、禁止再分发，本站已撤下；此前依赖该序列的更早历史标为不可用，两段不拼接。</li>
          {['hsi', 'sse'].map(key => {
            const ix = data.indexes[key]
            const ref = ix?.ref
            if (!ref?.points.length || ref.manual || !ref.source.includes('Siblis')) return null
            return <li key={key}>Siblis 的{ix.name}有 {ref.points.length} 次公开读数，截至 {ref.points.at(-1)?.[0]}。{ref.points.length >= 2 && ref.points.length <= 24 && '两次之间按收盘价估算。'}</li>
          })}
          <li>其他指数没有成分股名单，Forward PE 可手动录入：<code>npm run index:fpe -- spx 22.5 2026-09</code>（指数代号：{Object.keys(data.indexes).join('、')}），来源自己定，同一指数固定一个来源。</li>
          <li>批量补录历史：准备 CSV（表头 <code>month,ndx,sox</code>，每行一个月，如 <code>2024-06,26.1,24.3</code>），运行 <code>npm run index:fpe-import -- 文件.csv</code>。</li>
          <li>局限：指数月线不含分红；分位只和自己的历史比，样本里的利率环境各不相同；不同来源的 Forward PE 口径（盈利预期的算法）不能混用。</li>
        </ul>
      </PlainFold>
      </div>
    </div>
  )
}

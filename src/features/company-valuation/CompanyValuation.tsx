import { Link } from 'react-router-dom'
import { researchHref } from '../research/archive.ts'
import { gapText, gateText, type ReviewedGate } from '../research/reviewedGates'
import type { Company } from '../../data/companies'
import type { NoteOverride } from '../../data/noteOverrides'
import { Card, TableWrap } from '../../components/ui'
import { scrubMissing } from '../../utils/scrubMissing'
import { compareValuation, STATUS_LABEL, valuationReliability, visibleValuationFilters, type ValuationCore, type ValuationFilter, type ValuationQuote } from './model'
import { getValuationPresentation } from './presentation'
import './company-valuation.css'
const fmt = (v: number) => v.toLocaleString('zh-CN', { maximumFractionDigits: 2 })
const pct = (v: number | null) => v === null ? '—' : `${v >= 0 ? '+' : ''}${(v * 100).toFixed(1)}%`
/** 列表格子：只读估值核心字段与行情锚点，公司库精简载荷与完整 Company 都可传入。
 * 按最新财报重看过的公司给了便宜价（cheap），就直接说还要再跌多少；其余照旧 */
export function CompanyValuationCell({ company, cheap }: { cheap?: ReviewedGate; company: Pick<Company, 'market' | 'code'> & { valuation?: ValuationCore; marketRefresh?: ValuationQuote } }) {
  const r = company.valuation
  const to = `/research-notes/${company.market}/${encodeURIComponent(company.code)}#company-valuation`
  const cheapWord = cheap && gapText(cheap)
  if (cheap && cheapWord) return (
    <Link to={to} className={`rn-valuation ${cheap.gap! <= 0 ? 'is-under is-strong' : cheap.gap! <= 0.1 ? 'is-fair is-near' : 'is-fair is-muted'}`} aria-label={`估值 ${company.code} ${cheapWord}`}
      title="便宜价：到了这个价，往上涨的空间是往下跌的两倍。点开看怎么算的">
      <span className="rn-valuation__headline"><strong className="rn-valuation__judgment">{cheapWord}</strong></span>
      <small>便宜价 {gateText(cheap)} · 现价 {fmt(cheap.price!)}</small>
      <small>股价截至 {cheap.priceDate || '日期待核'}</small>
    </Link>
  )
  if (!r) return <Link to={to} className="rn-valuation" aria-label={`估值 ${company.code} 等待数据`}>等待估值数据</Link>
  const quote = company.marketRefresh?.tradability === 'unverified' ? undefined : company.marketRefresh
  const p = getValuationPresentation(r, company.marketRefresh)
  const reliability = valuationReliability(r, quote)
  if (!reliability.ok && r.value) {
    const reasonShort = reliability.reasons.map(x => x.short).join('；')
    const reasonText = reliability.reasons.map(x => x.text).join('；')
    const fullTitle = [
      reasonText,
      `${r.value.primaryMethod}；基准 ${fmt(r.value.base)} ${r.currency}；区间 ${fmt(r.value.low)}–${fmt(r.value.high)} ${r.currency}`,
      p.timingLabel,
      STATUS_LABEL[r.status],
      '未定期限与未来情景不作现值判断；情景参考不认证为今日内在价值。点击查看推导。',
    ].filter(Boolean).join('；')
    return (
      <Link
        to={to}
        className="rn-valuation is-waiting is-muted"
        aria-label={`估值 ${company.code} 估值待核`}
        title={fullTitle}
      >
        <span className="rn-valuation__headline">
          <strong className="rn-valuation__judgment">估值待核</strong>
        </span>
        <small>基准 {fmt(r.value.base)}（待核）· 现价 {p.current === null ? '—' : fmt(p.current)} {r.currency}</small>
        <small><span className="rn-valuation__evidence">{reasonShort}</span> · 报价 {p.priceDate ?? '日期待核'}</small>
      </Link>
    )
  }
  const fullLabel = p.positionLabel ? `${p.headline} · ${p.positionLabel}` : p.headline
  const fullTitle = [
    r.value ? `${r.value.primaryMethod}；基准 ${fmt(r.value.base)} ${r.currency}；区间 ${fmt(r.value.low)}–${fmt(r.value.high)} ${r.currency}` : '暂无数值估值',
    p.timingLabel,
    STATUS_LABEL[r.status],
    r.missing.length > 0 ? `待补证据：${r.missing.join('；')}` : null,
    r.value?.kind === 'present' ? '情景参考不认证为今日内在价值。点击查看推导。' : '未定期限与未来情景不作现值判断；情景参考不认证为今日内在价值。点击查看推导。',
  ].filter(Boolean).join('；')

  return (
    <Link
      to={to}
      className={`rn-valuation is-${p.tone} is-${p.emphasis}`}
      aria-label={`估值 ${company.code} ${fullLabel}`}
      title={fullTitle}
    >
      <span className="rn-valuation__headline">
        <strong className="rn-valuation__judgment">{fullLabel}</strong>
      </span>
      {r.value ? (
        <>
          <small>基准 {fmt(r.value.base)} · 现价 {p.current === null ? '—' : fmt(p.current)} {r.currency}</small>
          <small>{r.value.primaryMethod} · 报价 {p.priceDate ?? '日期待核'}{p.evidenceNote && <> · <span className="rn-valuation__evidence">{p.evidenceNote}</span></>}</small>
        </>
      ) : (
        p.current !== null && <small>现价 {fmt(p.current)} {r.currency} · 报价 {p.priceDate ?? '日期待核'}</small>
      )}
      {!r.value && p.evidenceNote && <small className="rn-valuation__evidence">{p.evidenceNote}</small>}
    </Link>
  )
}
export function CompanyValuationFilterChips({ value, onChange, hasPresent = true }: { value: ValuationFilter; onChange(value: ValuationFilter): void; hasPresent?: boolean }) {
  const filters = visibleValuationFilters(hasPresent, value)
  return <span className="ui-cluster" role="group" aria-label="综合估值筛选">{filters.map(f => <button key={f.id} type="button" aria-pressed={value === f.id} className={value === f.id ? 'tool-btn tool-btn--primary' : 'tool-btn'} onClick={() => onChange(f.id)}>{f.label}</button>)}</span>
}
function sourceHref(url: string) {
  if (/^https?:\/\//i.test(url)) return url
  if (url.startsWith('research/') || url.startsWith('data/') || url.startsWith('public/')) return researchHref(url, import.meta.env.BASE_URL)
  return null
}
export function CompanyValuationDetail({ company, note, oneSet }: { company: Company; note?: NoteOverride; oneSet?: boolean }) {
  const r = company.valuation
  const quote = company.marketRefresh?.tradability === 'unverified' ? undefined : company.marketRefresh
  const c = r ? compareValuation(r, quote) : null
  const reliability = r ? valuationReliability(r, quote) : null
  return scrubMissing(<section id="company-valuation" className="company-valuation-detail" aria-label="综合估值分析">
    <Card title={`综合估值 · ${r ? STATUS_LABEL[r.status] : '等待数据'}`}>
      {!r ? <p>尚未加载该公司的综合估值记录；不以旧 DCF 或旧情景价格冒充本轮估值。</p> : <>
        <p className="rn-text">估值日期 {r.asOf} · {r.currency} · {r.review.mode === 'programmatic' ? '批量条件分析，未经逐项独立核验' : r.review.note}。{oneSet ? '这里的低 / 基准 / 高就是页首和三情景表那一套，本节列推导；估值与价格关系不自动改变评级。' : '研究评级仍沿用原研究；下列估值与价格关系不自动改变评级。'}</p>
        {note?.rating && (
          <p className="rn-warn-text" role="note" data-note-override="">
            本页评级{note.scenarios ? '与顶部情景价' : ''}按专题笔记 {note.noteDate}（评级 {note.rating}{note.bar ? `，2:1 研究门槛 ${note.bar}` : ''}）；下列综合估值是程序化结果，只作披露，不用于顶部情景卡。
          </p>
        )}
        {reliability && !reliability.ok && (
          <div className="company-valuation-reliability-warn" role="status">
            <strong>该估值区间不宜作为偏低 / 偏高依据</strong>
            <ul>{reliability.reasons.map(reason => <li key={reason.code}>{reason.text}</li>)}</ul>
          </div>
        )}
        {r.value && c ? <div className="company-valuation-summary">
          <p><strong>{r.value.primaryMethod} · {c.label}：{fmt(r.value.low)}–{fmt(r.value.high)} {r.currency}</strong><br />基准 {fmt(r.value.base)}；价值时点 {r.value.date ?? '未定义，不能计算年化'}</p>
          <p>对比现价 {c.current === null ? '缺失' : fmt(c.current)} {r.currency}（{c.priceDate ?? '缺价格日期'}）<br />低 / 基准 / 高相对现价：{pct(c.lowGap)} / {pct(c.baseGap)} / {pct(c.highGap)}</p>
        </div> : <p className="rn-warn-text">关键证据不足，暂不发布数值估值。</p>}
        <p>{r.pricing}</p>
        <TableWrap label="综合估值方法与精简推导"><table className="ui-table rn-table company-valuation-table"><thead><tr><th>方法</th><th>适用性与依据</th><th>推导与输入</th><th>低 / 基准 / 高</th></tr></thead><tbody>{r.methods.map(m => <tr key={m.name}><th scope="row">{m.name}</th><td>{m.applicable ? '适用 / 条件适用：' : '不适用 / 待证据：'}{m.reason}</td><td>{m.formula || '—'}<details><summary>查看输入与来源编号</summary><pre>{JSON.stringify(m.inputs, null, 2)}</pre><small>{m.sourceIds.join('；') || '无数值来源'}</small></details></td><td>{m.values ? m.values.map(fmt).join(' / ') : '—'}</td></tr>)}</tbody></table></TableWrap>
        <dl className="company-valuation-evidence"><dt>资产质量</dt><dd>{r.quality}</dd><dt>预期差与验证</dt><dd>{r.expectations}</dd><dt>压力风险</dt><dd>{r.risk}</dd></dl>
        <h3>研究假设与方法分歧</h3><ul>{r.assumptions.map((s, i) => <li key={i}>{s}</li>)}</ul>
        {r.missing.length > 0 && <><h3>待补证据</h3><ul>{r.missing.map((s, i) => <li key={i}>{s}</li>)}</ul></>}
        <details><summary>数据来源与复核范围</summary><p>{r.review.by} · {r.review.note}</p><ul>{r.sources.map(s => <li key={s.id}>{sourceHref(s.url) ? <a href={sourceHref(s.url)!} target="_blank" rel="noreferrer">{s.title}</a> : <span>{s.title}（{s.url}）</span>} · {s.asOf} · {s.id}</li>)}</ul></details>
        <p className="rn-footnote">列表现值高低估分母为基准价（现价 / 基准价 − 1），详情相对现价空间分母为现价（估值 / 现价 − 1），两者分母不同。低于/高于区间筛选仅适用于基准日现值；未定期限与未来情景不作现值判断，只展示金额或目标空间，不认证为今日内在价值。现值区间内弱色、区间外强色；具体待核事项见缺项与推导。</p>
      </>}
      <p><Link to="/invest/comprehensive-valuation">按综合估值方法继续研究 →</Link></p>
    </Card>
  </section>) as JSX.Element
}

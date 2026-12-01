import React, { useMemo, useState } from 'react'

/** 一行读数：日期、上升分项占比（0–1）、MSCI ACWI 收盘、当时是否「触发中」 */
export interface StressRow {
  d: string
  s: number | null
  a: number | null
  on: boolean
}

const VW = 1000
const VH = 100

const pct = (v: number | null): string => (v === null ? '—' : `${Math.round(v * 100)}%`)
const fmtAcwi = (v: number | null): string => (v === null ? '—' : new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 0 }).format(v))

/**
 * 压力信号走势：占比折线（左侧刻度）、40% 触发线、触发区间色带，叠一条弱化的 MSCI ACWI（对数刻度，只看形状）。
 * SVG 只画线（拉伸填满），文字刻度用 HTML 定位，窄屏不会被缩小到看不清。
 */
export default function StressChart({ rows, episodes, threshold, rangeLabel }: {
  rows: StressRow[]
  /** 触发区间 [开始日, 结束日 | null（仍在进行）] */
  episodes: [string, string | null][]
  threshold: number
  rangeLabel: string
}): JSX.Element | null {
  const [hover, setHover] = useState<number | null>(null)
  const geo = useMemo(() => {
    if (rows.length < 2) return null
    const t0 = Date.parse(rows[0]!.d)
    const t1 = Date.parse(rows.at(-1)!.d)
    const span = Math.max(t1 - t0, 1)
    const xOf = (d: string) => ((Date.parse(d) - t0) / span) * VW
    const shares = rows.map(r => r.s).filter((v): v is number => v !== null)
    const sMax = Math.max(0.6, Math.ceil(Math.max(...shares, threshold) * 10) / 10)
    const yS = (v: number) => VH - (v / sMax) * VH
    const logs = rows.map(r => (r.a !== null && r.a > 0 ? Math.log(r.a) : null)).filter((v): v is number => v !== null)
    const lo = Math.min(...logs)
    const hi = Math.max(...logs)
    const pad = (hi - lo) * 0.08 || 0.05
    const yA = (v: number) => 6 + (1 - (Math.log(v) - lo + pad) / (hi - lo + 2 * pad)) * (VH - 12)
    const pathOf = (pick: (r: StressRow) => number | null, y: (v: number) => number) => {
      let out = ''
      let pen = false
      for (const r of rows) {
        const v = pick(r)
        if (v === null) { pen = false; continue }
        out += `${pen ? 'L' : 'M'}${xOf(r.d).toFixed(1)},${y(v).toFixed(2)}`
        pen = true
      }
      return out
    }
    const first = rows[0]!.d
    const last = rows.at(-1)!.d
    const bands = episodes
      .filter(([s, e]) => (e ?? last) >= first && s <= last)
      .map(([s, e]) => {
        const x0 = xOf(s < first ? first : s)
        const x1 = xOf(!e || e > last ? last : e)
        return { s, e, x: x0, w: Math.max(x1 - x0, 2.5) }
      })
    const years = span / (365.25 * 864e5)
    const ticks: { f: number; text: string }[] = []
    if (years >= 2) {
      // 整年刻度：按跨度挑 1 / 2 / 5 年步长，落在每年 1 月 1 日
      const step = [1, 2, 5, 10].find(k => years / k <= 6) ?? 10
      const y0 = new Date(t0).getUTCFullYear() + 1
      for (let y = Math.ceil(y0 / step) * step; ; y += step) {
        const t = Date.UTC(y, 0, 1)
        if (t > t1) break
        ticks.push({ f: (t - t0) / span, text: String(y) })
      }
    } else {
      // 一年以内：每两个月一个刻度
      const start = new Date(t0)
      for (let m = start.getUTCMonth() + 1; ; m += 2) {
        const t = Date.UTC(start.getUTCFullYear(), m, 1)
        if (t > t1) break
        const d = new Date(t)
        ticks.push({ f: (t - t0) / span, text: d.getUTCMonth() === 0 ? String(d.getUTCFullYear()) : `${d.getUTCMonth() + 1} 月` })
      }
    }
    let peak = -1
    for (let i = 0; i < rows.length; i += 1) if (rows[i]!.s !== null && (peak < 0 || rows[i]!.s! > rows[peak]!.s!)) peak = i
    return {
      xOf, yS, yA, sMax, bands, ticks, peak,
      share: pathOf(r => r.s, yS),
      acwi: logs.length > 1 ? pathOf(r => (r.a !== null && r.a > 0 ? r.a : null), yA) : '',
    }
  }, [rows, episodes, threshold])

  if (!geo) return null
  const shown = hover ?? rows.length - 1
  const cur = rows[shown]!
  const onMove = (event: React.PointerEvent<HTMLDivElement>): void => {
    const box = event.currentTarget.getBoundingClientRect()
    const rel = Math.max(0, Math.min(1, (event.clientX - box.left) / box.width)) * VW
    let best = 0
    let bestDist = Infinity
    for (let i = 0; i < rows.length; i += 1) {
      const dist = Math.abs(geo.xOf(rows[i]!.d) - rel)
      if (dist < bestDist) { best = i; bestDist = dist }
    }
    setHover(best)
  }
  const peak = geo.peak >= 0 ? rows[geo.peak]! : null
  const label = `上升分项占比${rangeLabel}走势：${rows[0]!.d} 至 ${rows.at(-1)!.d}`
    + (peak ? `，最高 ${pct(peak.s)}（${peak.d}）` : '')
    + `，触发线 ${pct(threshold)}，区间内触发 ${geo.bands.length} 次；灰线为 MSCI ACWI 全球股市`
  const pos = (x: number) => `${(x / VW) * 100}%`
  return (
    <figure className="us-stress__chart">
      <div className="us-stress__plot" onPointerMove={onMove} onPointerLeave={() => setHover(null)}>
        <svg viewBox={`0 0 ${VW} ${VH}`} preserveAspectRatio="none" role="img" aria-label={label}>
          {geo.bands.map(b => <rect key={b.s} className="us-stress__band" x={b.x} y={0} width={b.w} height={VH} />)}
          <line className="us-stress__grid" x1={0} x2={VW} y1={geo.yS(geo.sMax / 2)} y2={geo.yS(geo.sMax / 2)} />
          {geo.acwi && <path className="us-stress__acwi" d={geo.acwi} />}
          <line className="us-stress__threshold" x1={0} x2={VW} y1={geo.yS(threshold)} y2={geo.yS(threshold)} />
          <path className="us-stress__line" d={geo.share} />
        </svg>
        <span className="us-stress__ylabel" style={{ top: 0 }}>{pct(geo.sMax)}</span>
        <span className="us-stress__ylabel us-stress__ylabel--threshold" style={{ top: `${(geo.yS(threshold) / VH) * 100}%` }}><span className="us-stress__ylabel-word">触发线 </span>{pct(threshold)}</span>
        <span className="us-stress__ylabel" style={{ top: '100%' }}>0%</span>
        <span className="us-stress__cursor" style={{ left: pos(geo.xOf(cur.d)) }} aria-hidden="true" />
        {cur.s !== null && <span className="us-stress__dot" data-on={cur.on ? 'true' : 'false'} style={{ left: pos(geo.xOf(cur.d)), top: `${(geo.yS(cur.s) / VH) * 100}%` }} aria-hidden="true" />}
      </div>
      <div className="us-stress__xaxis" aria-hidden="true">
        {geo.ticks.map(t => <span key={t.f} style={{ left: `${t.f * 100}%` }}>{t.text}</span>)}
      </div>
      <figcaption className="us-stress__caption">
        <span>
          <time dateTime={cur.d}>{cur.d}</time> 上升占比 <strong>{pct(cur.s)}</strong>
          {cur.a !== null && <> · 全球股市 <strong>{fmtAcwi(cur.a)}</strong></>}
          {cur.on && <span className="us-stress__caption-on"> · 处在触发期（触发后 10 个交易日内）</span>}
        </span>
        <span className="us-stress__legends">
          <span className="us-stress__legend"><i className="us-stress__swatch" aria-hidden />上升分项占比</span>
          <span className="us-stress__legend"><i className="us-stress__swatch us-stress__swatch--threshold" aria-hidden />触发线</span>
          <span className="us-stress__legend"><i className="us-stress__swatch us-stress__swatch--band" aria-hidden />触发期</span>
          <span className="us-stress__legend"><i className="us-stress__swatch us-stress__swatch--acwi" aria-hidden />MSCI ACWI（对数刻度）</span>
        </span>
      </figcaption>
    </figure>
  )
}

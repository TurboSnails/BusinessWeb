// lightweight-charts 自定义图元：信号空心圆、成交实心三角、选中高亮环、分段竖线。
// 库自带 marker 只有实心形状，所以「空心 = 信号可知、实心 = 模拟成交」用图元画。
import type { IChartApiBase, ISeriesApi, ISeriesPrimitive, IPrimitivePaneRenderer, IPrimitivePaneView, SeriesAttachedParameter, SeriesType, Time } from 'lightweight-charts'
import type { MarkerSpec, SegmentLine } from './model'

type Target = Parameters<IPrimitivePaneRenderer['draw']>[0]

export interface MarkerColors { buy: string; sell: string; neutral: string; ink: string; line: string }

export class MarkerPrimitive implements ISeriesPrimitive<Time> {
  private chart: IChartApiBase<Time> | null = null
  private series: ISeriesApi<SeriesType, Time> | null = null
  private requestUpdate: (() => void) | null = null
  private selected = new Set<number>()
  constructor(readonly markers: MarkerSpec[], readonly lines: SegmentLine[], private colors: MarkerColors) {}

  attached(param: SeriesAttachedParameter<Time>): void {
    this.chart = param.chart
    this.series = param.series
    this.requestUpdate = param.requestUpdate
  }
  detached(): void { this.chart = null; this.series = null; this.requestUpdate = null }
  setSelected(tradeIndexes: number[]): void { this.selected = new Set(tradeIndexes); this.requestUpdate?.() }
  /** 换昼夜时换色，不重新挂载 */
  setColors(colors: MarkerColors): void { this.colors = colors; this.requestUpdate?.() }
  updateAllViews(): void { /* 绘制时现取坐标 */ }

  paneViews(): readonly IPrimitivePaneView[] {
    const draw = (target: Target): void => this.draw(target)
    return [{ zOrder: () => 'top', renderer: () => ({ draw }) }]
  }

  private colorOf(side: MarkerSpec['side']): string {
    return side === 'buy' ? this.colors.buy : side === 'sell' ? this.colors.sell : this.colors.neutral
  }

  private draw(target: Target): void {
    const chart = this.chart, series = this.series
    if (!chart || !series) return
    const ts = chart.timeScale()
    target.useMediaCoordinateSpace(({ context: ctx, mediaSize }) => {
      ctx.save()
      ctx.setLineDash([4, 4]); ctx.lineWidth = 1; ctx.strokeStyle = this.colors.line; ctx.fillStyle = this.colors.ink; ctx.font = '11px sans-serif'
      for (const l of this.lines) {
        const x = ts.timeToCoordinate(l.day as Time)
        if (x == null) continue
        ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, mediaSize.height); ctx.stroke()
        ctx.fillText(l.label, x + 4, 12)
      }
      ctx.setLineDash([])
      for (const m of this.markers) {
        if (m.anchor == null) continue
        const x = ts.timeToCoordinate(m.day as Time), y0 = series.priceToCoordinate(m.anchor)
        if (x == null || y0 == null) continue
        // 买在 K 线下方、卖在上方；信号圈贴近 K 线，成交三角再远一层
        const dir = m.below ? 1 : -1
        const y = y0 + dir * (m.kind === 'signal' ? 10 : 26)
        const color = this.colorOf(m.side), picked = this.selected.has(m.tradeIndex)
        if (picked) { ctx.strokeStyle = this.colors.ink; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x, y, 12, 0, Math.PI * 2); ctx.stroke() }
        ctx.lineWidth = 2; ctx.strokeStyle = color; ctx.fillStyle = color
        ctx.beginPath()
        if (m.kind === 'signal') {
          ctx.arc(x, y, 6, 0, Math.PI * 2); ctx.stroke()
        } else {
          // 买：尖朝上；卖：尖朝下
          ctx.moveTo(x, y - dir * 7); ctx.lineTo(x - 6, y + dir * 5); ctx.lineTo(x + 6, y + dir * 5); ctx.closePath()
          // 调仓（底仓比例变化）画空心三角：与买卖的实心三角区分；尖朝上 = 加仓，朝下 = 减仓
          if (m.side === 'adjust') ctx.stroke(); else ctx.fill()
        }
      }
      ctx.restore()
    })
  }
}

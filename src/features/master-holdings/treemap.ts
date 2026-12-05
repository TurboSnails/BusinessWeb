// 仓位地图：squarified treemap（Bruls、Huizing、van Wijk 2000）。纯函数，单位随调用方（像素或任意比例）。
// 做法：按面积从大到小，一行一行沿短边铺；新加一块会让这一行最差长宽比变坏时，就把这一行定下来，换到剩余矩形里继续。

export type Rect = { x: number; y: number; w: number; h: number }
export type Tile<T> = Rect & { item: T }

/** 一行里最差的长宽比（≥1）：side 为这一行贴着的那条边长 */
function worst(areas: number[], side: number): number {
  const sum = areas.reduce((s, a) => s + a, 0)
  if (sum <= 0 || side <= 0) return Infinity
  const max = Math.max(...areas)
  const min = Math.min(...areas)
  const side2 = side * side
  const sum2 = sum * sum
  return Math.max((side2 * max) / sum2, sum2 / (side2 * min))
}

/** 把一行面积铺进剩余矩形的短边一侧，返回各块位置与新的剩余矩形 */
function placeRow(areas: number[], rect: Rect): { rects: Rect[]; rest: Rect } {
  const sum = areas.reduce((s, a) => s + a, 0)
  const rects: Rect[] = []
  if (rect.w >= rect.h) {
    // 竖着放一列在左边
    const colW = rect.h > 0 ? sum / rect.h : 0
    let y = rect.y
    for (const a of areas) {
      const h = colW > 0 ? a / colW : 0
      rects.push({ x: rect.x, y, w: colW, h })
      y += h
    }
    return { rects, rest: { x: rect.x + colW, y: rect.y, w: Math.max(0, rect.w - colW), h: rect.h } }
  }
  // 横着放一行在上边
  const rowH = rect.w > 0 ? sum / rect.w : 0
  let x = rect.x
  for (const a of areas) {
    const w = rowH > 0 ? a / rowH : 0
    rects.push({ x, y: rect.y, w, h: rowH })
    x += w
  }
  return { rects, rest: { x: rect.x, y: rect.y + rowH, w: rect.w, h: Math.max(0, rect.h - rowH) } }
}

/**
 * 按 value 把 items 铺满 rect。返回顺序与输入一致；value ≤ 0 或非有限数的块面积为 0（落在右下角，不参与布局）。
 * 输入不必预先排序：内部按 value 降序布局（同值保持原顺序）。
 */
export function squarify<T>(items: readonly T[], valueOf: (item: T) => number, rect: Rect): Tile<T>[] {
  const out: Tile<T>[] = items.map(item => ({ item, x: rect.x + rect.w, y: rect.y + rect.h, w: 0, h: 0 }))
  const order = items
    .map((item, index) => ({ index, value: valueOf(item) }))
    .filter(entry => Number.isFinite(entry.value) && entry.value > 0)
    .sort((a, b) => b.value - a.value || a.index - b.index)
  const total = order.reduce((s, e) => s + e.value, 0)
  if (!order.length || total <= 0 || rect.w <= 0 || rect.h <= 0) return out
  const scale = (rect.w * rect.h) / total
  const areas = order.map(e => e.value * scale)

  let rest = rect
  let row: number[] = []
  let rowStart = 0
  const flush = (): void => {
    const placed = placeRow(row, rest)
    placed.rects.forEach((r, k) => { Object.assign(out[order[rowStart + k].index], r) })
    rest = placed.rest
    rowStart += row.length
    row = []
  }
  for (let i = 0; i < areas.length; i++) {
    const side = Math.min(rest.w, rest.h)
    if (row.length === 0 || worst([...row, areas[i]], side) <= worst(row, side)) {
      row.push(areas[i])
    } else {
      flush()
      row.push(areas[i])
    }
  }
  if (row.length) flush()
  return out
}

export type MapEntry<T> =
  | { kind: 'row'; row: T; value: number }
  | { kind: 'other'; rows: T[]; value: number }

/** 前 limit 大单独成块，其余合并成「其他 N 家」（只剩 1 家时不合并） */
export function mapEntries<T>(rows: readonly T[], valueOf: (row: T) => number, limit = 25): MapEntry<T>[] {
  const sorted = rows.filter(r => valueOf(r) > 0).sort((a, b) => valueOf(b) - valueOf(a))
  if (sorted.length <= limit + 1) return sorted.map(row => ({ kind: 'row', row, value: valueOf(row) }))
  const head = sorted.slice(0, limit).map(row => ({ kind: 'row' as const, row, value: valueOf(row) }))
  const tail = sorted.slice(limit)
  return [...head, { kind: 'other', rows: tail, value: tail.reduce((s, r) => s + valueOf(r), 0) }]
}

/** 地图高度随宽度：手机竖长一些，桌面扁一些 */
export function mapHeight(width: number): number {
  if (width <= 0) return 320
  if (width <= 640) return Math.round(Math.min(560, Math.max(300, width * 1.1)))
  return Math.round(Math.min(440, Math.max(300, width * 0.44)))
}

/** 块内能放多少字：两行（代码 + 占比）、一行（只代码）或不放 */
export function labelFit(rect: Pick<Rect, 'w' | 'h'>, code: string): 'full' | 'code' | 'none' {
  const codeW = Math.max(3, code.length) * 9.5 + 12
  if (rect.w >= Math.max(54, codeW) && rect.h >= 38) return 'full'
  if (rect.w >= codeW && rect.h >= 18) return 'code'
  return 'none'
}

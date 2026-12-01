import React, { useId, useMemo, useState } from 'react'
import { ArrowDown, ArrowUp, ArrowUpDown, Search } from 'lucide-react'
import { TableWrap } from '../../components/ui'

export type SortDir = 'asc' | 'desc'
export type SortValue = number | string | null | undefined

/** 一列：head 是表头文字；hint 是白话解释（表头悬停提示 + 表格上方「表头是什么意思」）；sortValue 有值才可排序 */
export interface Col<T> {
  id: string
  head: string
  hint?: string
  /** 数字列：右对齐、等宽数字 */
  num?: boolean
  sortValue?: (row: T) => SortValue
  /** 第一次点击的方向：数字列默认从高到低，文字列默认 A→Z */
  firstDir?: SortDir
  render: (row: T) => React.ReactNode
  /** 单元格附加属性，如 data-change（涨跌色）、className */
  cellProps?: (row: T) => React.TdHTMLAttributes<HTMLTableCellElement> & Record<`data-${string}`, string | undefined>
  className?: string
}

export interface TableSearch<T> {
  placeholder: string
  match: (row: T, query: string) => boolean
}

export type SortState = { id: string; dir: SortDir } | null

/** 排序：缺值（null / undefined / NaN）不论升降都排在最后；同值保持原顺序 */
export function sortRows<T>(rows: T[], value: (row: T) => SortValue, dir: SortDir): T[] {
  const missing = (v: SortValue): boolean => v === null || v === undefined || (typeof v === 'number' && !Number.isFinite(v))
  return rows.map((row, index) => ({ row, index, v: value(row) })).sort((a, b) => {
    const am = missing(a.v), bm = missing(b.v)
    if (am || bm) return am === bm ? a.index - b.index : am ? 1 : -1
    const cmp = typeof a.v === 'number' && typeof b.v === 'number' ? a.v - b.v : String(a.v).localeCompare(String(b.v), 'zh-CN')
    return (dir === 'asc' ? cmp : -cmp) || a.index - b.index
  }).map(item => item.row)
}

/** 点击同一列：第一次按 firstDir，第二次反向，第三次恢复默认顺序 */
export function nextSort(current: SortState, id: string, firstDir: SortDir): SortState {
  if (current?.id !== id) return { id, dir: firstDir }
  if (current.dir === firstDir) return { id, dir: firstDir === 'desc' ? 'asc' : 'desc' }
  return null
}

/** 代码 / 搜索框通用匹配：代码前缀或名称包含，大小写不敏感，BRK-B / BRK.B / BRK/B 视为同一写法 */
export function matchSymbol(symbol: string, name: string | null | undefined, query: string): boolean {
  const q = query.trim().toUpperCase()
  if (!q) return true
  const norm = (value: string): string => value.toUpperCase().replace(/[/.-]/g, '.')
  // 名称包含：单个英文字母几乎匹配所有公司名，至少 2 个字符才比名称；中文单字照常比
  const nameOk = q.length >= 2 || /[^\x00-\x7f]/.test(q)
  return norm(symbol).startsWith(norm(q)) || (nameOk && (name ?? '').toUpperCase().includes(q))
}

const dirText = (dir: SortDir, num: boolean): string => (num ? (dir === 'desc' ? '从高到低' : '从低到高') : (dir === 'asc' ? '升序' : '降序'))

/**
 * 美股数据中心通用表格：
 * - 表头按钮排序（aria-sort，键盘可用），缺值排最后；第三次点击恢复默认顺序。
 * - 首列（代码）作为行标题并在横向滚动时吸附；行多时容器内纵向滚动、表头吸顶。
 * - 可选按代码 / 名称筛选；行多时先显示 pageSize 行，下方「再显示」。
 */
export function DataTable<T>({
  rows, cols, rowKey, caption, defaultOrder, pageSize = 20, search, rowClassName, pinned = [], className, emptyText = '没有符合筛选条件的行',
}: {
  rows: T[]
  cols: Col<T>[]
  rowKey: (row: T, index: number) => string
  /** 读屏用表名 */
  caption: string
  /** 默认顺序的说明，如「按量比从高到低」；没有用户排序时显示 */
  defaultOrder: string
  /** 一次显示的行数；0 = 全部显示 */
  pageSize?: number
  search?: TableSearch<T>
  rowClassName?: (row: T) => string | undefined
  /** 固定在最上方、不参与排序与筛选的行（如对照基准 SPY） */
  pinned?: T[]
  className?: string
  emptyText?: string
}): JSX.Element {
  const inputId = useId()
  const [sort, setSort] = useState<SortState>(null)
  const [query, setQuery] = useState('')
  const [limit, setLimit] = useState(pageSize || Infinity)

  const filtered = useMemo(() => (search && query.trim() ? rows.filter(row => search.match(row, query)) : rows), [rows, search, query])
  const sorted = useMemo(() => {
    const col = sort && cols.find(item => item.id === sort.id)
    return col?.sortValue ? sortRows(filtered, col.sortValue, sort!.dir) : filtered
  }, [filtered, sort, cols])
  const visible = sorted.slice(0, limit)
  const activeCol = sort ? cols.find(item => item.id === sort.id) : undefined
  const hinted = cols.filter(col => col.hint)
  const total = rows.length
  const scroll = visible.length + pinned.length > 12

  const choose = (col: Col<T>): void => {
    setSort(current => nextSort(current, col.id, col.firstDir ?? (col.num ? 'desc' : 'asc')))
  }

  return <div className={['usdc-dt', className].filter(Boolean).join(' ')}>
    <div className="usdc-dt__bar">
      {search && <div className="usdc-dt__search">
        <label htmlFor={inputId}><Search size={14} aria-hidden="true" /><span className="visually-hidden">筛选：</span></label>
        <input id={inputId} type="search" autoComplete="off" spellCheck={false} placeholder={search.placeholder} value={query}
          onChange={event => { setQuery(event.target.value); setLimit(pageSize || Infinity) }} />
      </div>}
      <p className="usdc-dt__status" aria-live="polite">
        {query.trim() ? `筛出 ${filtered.length} / ${total} 行` : `共 ${total} 行`}
        <span>{activeCol && sort ? `当前按「${activeCol.head}」${dirText(sort.dir, !!activeCol.num)}` : `默认${defaultOrder}`}</span>
        {sort && <button type="button" className="usdc-dt__reset" onClick={() => setSort(null)}>恢复默认顺序</button>}
      </p>
    </div>
    {hinted.length > 0 && <details className="usdc-dt__terms">
      <summary>表头是什么意思？</summary>
      <dl>{hinted.map(col => <div key={col.id}><dt>{col.head}</dt><dd>{col.hint}</dd></div>)}</dl>
    </details>}
    {sorted.length === 0 && pinned.length === 0
      ? <p className="usdc-empty-line">{emptyText}{query.trim() && <>（<button type="button" className="usdc-dt__reset" onClick={() => setQuery('')}>清空筛选</button>）</>}</p>
      : <TableWrap label={caption} maxHeight={scroll ? 'calc(100dvh - 9rem)' : undefined} className="usdc-dt__wrap">
        <table className="usdc-table usdc-dt__table">
          <caption className="visually-hidden">{caption}</caption>
          <thead><tr>{cols.map(col => {
            const active = sort?.id === col.id ? sort.dir : null
            const cls = [col.num ? 'is-num' : undefined, col.className].filter(Boolean).join(' ') || undefined
            if (!col.sortValue) return <th key={col.id} scope="col" className={cls} title={col.hint}><span className={col.hint ? 'usdc-dt__hinted' : undefined}>{col.head}</span></th>
            return <th key={col.id} scope="col" className={cls} title={col.hint} aria-sort={active === 'desc' ? 'descending' : active === 'asc' ? 'ascending' : 'none'}>
              <button type="button" className="usdc-dt__sort" onClick={() => choose(col)}>
                <span className={col.hint ? 'usdc-dt__hinted' : undefined}>{col.head}</span>
                {active === 'desc' ? <ArrowDown size={13} aria-hidden="true" /> : active === 'asc' ? <ArrowUp size={13} aria-hidden="true" /> : <ArrowUpDown size={12} aria-hidden="true" className="usdc-dt__idle" />}
                <span className="visually-hidden">{active ? `，当前${dirText(active, !!col.num)}` : '，点击排序'}</span>
              </button>
            </th>
          })}</tr></thead>
          <tbody>{[...pinned, ...visible].map((row, index) => <tr key={rowKey(row, index)} className={rowClassName?.(row)}>
            {cols.map((col, colIndex) => {
              const extra = col.cellProps?.(row) ?? {}
              const cls = [col.num ? 'is-num' : undefined, col.className, extra.className].filter(Boolean).join(' ') || undefined
              return colIndex === 0
                ? <th key={col.id} scope="row" {...(extra as React.ThHTMLAttributes<HTMLTableCellElement>)} className={cls}>{col.render(row)}</th>
                : <td key={col.id} {...extra} className={cls}>{col.render(row)}</td>
            })}
          </tr>)}</tbody>
        </table>
      </TableWrap>}
    {sorted.length > visible.length && <div className="usdc-dt__more">
      <button type="button" className="tool-btn" onClick={() => setLimit(value => value + (pageSize || Infinity))}>再显示 {Math.min(pageSize, sorted.length - visible.length)} 行</button>
      <button type="button" className="usdc-dt__reset" onClick={() => setLimit(Infinity)}>全部显示（共 {sorted.length} 行）</button>
    </div>}
  </div>
}

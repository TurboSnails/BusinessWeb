// 开盘啦几个数据页的大白话小件：日期说法、没数据时的卡片、长列表先露几条、口径收起。只换说法，不参与计算。
import React, { useState } from 'react'
import PlainCard from '../../components/PlainCard'
import { usePreview } from '../../hooks/usePreview'
import '../../styles/kpl-board-plain.css'

export { monthDay as dayLabel } from '../../utils/monthDay'

/** 数据文件还没生成时的卡片；加载中和读取失败时不放，免得闪出错误结论 */
export function NoDataCard(): JSX.Element {
  return <PlainCard testId="kpl-plain" title="还没有今天的数据" action="现在不用做什么。收盘后更新好了再来看。" rows={[]} />
}

/** 长列表：手机上先露 size 条，电脑上 30 条以内全部显示；reset() 在切换榜单时收回去 */
export function useMore<T>(rows: T[], size: number): { shown: T[]; button: JSX.Element | null; reset: () => void } {
  const [all, setAll] = useState(false)
  const first = usePreview(rows.length, size)
  return {
    shown: all ? rows : rows.slice(0, first),
    button: rows.length > first ? <button type="button" className="kb-more" aria-expanded={all} onClick={() => setAll(v => !v)}>{all ? '收起' : `再看 ${rows.length - first} 条`}</button> : null,
    reset: () => setAll(false),
  }
}

/** 默认打开的块里，长长的口径说明再收一层 */
export function Method({ children }: { children: React.ReactNode }): JSX.Element {
  return <details className="kb-method"><summary>这些数怎么算的</summary>{children}</details>
}

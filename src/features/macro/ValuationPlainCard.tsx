import React from 'react'
import { Link } from 'react-router-dom'
import PlainCard from '../../components/PlainCard'
import useFetch from '../../hooks/useFetch'
import { loadDataJson } from '../../utils/dataJson'
import { hold } from '../../utils/hold'
import { valuationPlain } from './valuationPlain'

/** 两份数据各自读，缺一份就只空那几行 */
const fetchBoth = async (): Promise<[unknown, unknown]> => {
  const [table, global] = await Promise.allSettled([loadDataJson<unknown>('jixing-table.json'), loadDataJson<unknown>('jixing-global.json')])
  return [table.status === 'fulfilled' ? table.value : null, global.status === 'fulfilled' ? global.value : null]
}

export default function ValuationPlainCard(): JSX.Element {
  const { data } = useFetch(fetchBoth)
  if (!data) return <p className="hold-height macro-muted" style={hold(506, 285)} role="status">正在读各指数贵不贵…</p>
  const { title, rows, note } = valuationPlain(data[0], data[1])
  return (
    <PlainCard className="iv-plain" testId="iv-plain" title={title} rows={rows}
      action="什么都不用做。便宜不等于马上会涨，贵也不等于马上会跌，它不决定买卖。"
      note={<>{note}红利低波那一行是跟自己过去比；拆到每家公司再算贵不贵，看<Link to="/invest/index-valuation?tab=lookthrough">红利低波穿透</Link>。更多指数看<Link to="/jixing/table">估值表</Link>。</>} />
  )
}

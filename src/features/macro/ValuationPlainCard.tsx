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
  const { title, rows, asOf } = valuationPlain(data[0], data[1])
  return (
    <PlainCard testId="iv-plain" title={title} rows={rows}
      action="什么都不用做。便宜不等于马上会涨，贵也不等于马上会跌，它不决定买卖。"
      note={<>{asOf && `数据到 ${asOf.slice(0, 10)}。`}和自己过去比：标普按十年平均利润算，其余按最近一年利润算；恒生只有 5 年数据。更多指数看<Link to="/jixing/table">估值表</Link>。</>} />
  )
}

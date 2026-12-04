import React from 'react'
import { Segmented, type TabItem } from '../../../components/ui'
import { useUrlTab } from '../../../hooks/useUrlTab'
import { MIDDLE_SEGS, type MiddleSeg } from '../tabIds'
import InferenceTab from './InferenceTab'
import DataPlatformTab from './DataPlatformTab'

const SEG_ITEMS: TabItem<MiddleSeg>[] = [
  { id: 'inference', label: '推理平台 · Fireworks / Baseten' },
  { id: 'data', label: '数据平台 · Databricks / Snowflake' },
]

/** 中间层：推理平台与数据平台。两者都在模型与云之间，收入在加速、毛利被过手成本摊薄 */
export default function MiddleTab(): JSX.Element {
  const [seg, setSeg] = useUrlTab<MiddleSeg>('seg', MIDDLE_SEGS, 'inference', { replace: true })
  return (
    <>
      <section className="ate-section" aria-labelledby="ate-middle">
        <h2 id="ate-middle">中间层：夹在模型与云之间的平台</h2>
        <p>推理平台把开源模型跑在租来的 GPU 上按 Token 收费，数据平台在企业数据旁边替客户调用模型。两类公司收入都在加速，共同的问题是毛利：Token 和 GPU 成本很大一部分要转付给上游。</p>
        <Segmented label="中间层分类" value={seg} onChange={setSeg} items={SEG_ITEMS} />
      </section>
      {seg === 'inference' ? <InferenceTab /> : <DataPlatformTab />}
    </>
  )
}

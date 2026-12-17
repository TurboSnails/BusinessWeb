import { ATE_TABS, MIDDLE_SEGS, type AteTab, type MiddleSeg } from './tabIds'

/** 页签与子选项的名字（页面、站点索引与面包屑共用；无运行时依赖） */
const LABELS: Record<AteTab, readonly [label: string, shortLabel?: string]> = {
  overview: ['总览'],
  usage: ['Token 用量'],
  openrouter: ['OpenRouter 开发者渠道', 'OpenRouter'],
  rivals: ['Claude 与 OpenAI 对比', 'Claude vs OpenAI'],
  price: ['价格与成本'],
  middle: ['推理与数据平台'],
  cloud: ['AI 云与资本开支', 'AI 云'],
  gpu: ['GPU 租价'],
  memory: ['内存价格'],
  labs: ['前沿实验室'],
  invest: ['投资建议'],
}
export const ATE_TAB_META: readonly { id: AteTab; label: string; shortLabel?: string }[] =
  ATE_TABS.map(id => ({ id, label: LABELS[id][0], shortLabel: LABELS[id][1] }))

const SEG_LABELS: Record<MiddleSeg, string> = { inference: '推理平台', data: '数据平台' }
export const MIDDLE_SEG_META: readonly { id: MiddleSeg; label: string }[] =
  MIDDLE_SEGS.map(id => ({ id, label: SEG_LABELS[id] }))

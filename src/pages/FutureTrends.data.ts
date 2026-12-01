import { TRENDS } from '../data/futureTrends'

export const CORE_ID = 'core'
export const SOLID_ID = 'solid-state'

export const TREND_TABS = [
  { id: CORE_ID, label: '核心' },
  { id: SOLID_ID, label: '固态电池' },
  ...TRENDS.map(trend => ({
    id: trend.id,
    label: trend.name.replace(/（.*?）/, '').replace(/，.*/, ''),
    hint: trend.oneLine,
  })),
]

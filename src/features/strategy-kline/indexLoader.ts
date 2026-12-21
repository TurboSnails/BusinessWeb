// 排名卡折叠态只读这一个文件（index.json）；缺失、HTML 回退、结构不符一律当没有，由调用方不显示入口。
import { loadDataset } from '../../utils/dataJson'
import type { KlineIndex } from './types'

export const loadKlineIndex = async (signal?: AbortSignal): Promise<KlineIndex> => {
  const { data } = await loadDataset<KlineIndex>('strategy-kline/index.json', null, { signal })
  if (typeof data !== 'object' || data === null || typeof data.ranks !== 'object' || data.ranks === null) throw new Error('index 结构不符')
  return data
}

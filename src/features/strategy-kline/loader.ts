// 策略 K 线数据加载：index.json、<entryId>.json、bars/<seriesId>.json。
// 统一数据外壳由 loadDataset 拆；缺文件（404 或站点回退的 HTML 200）统一成 KlineMissingError「数据尚未生成」。
import { DatasetLoadError, loadDataset } from '../../utils/dataJson'

export const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
export const KLINE_DIR = 'strategy-kline'

/** 数据尚未生成（文件缺失或回退成 HTML） */
export class KlineMissingError extends Error {
  constructor(message = '数据尚未生成') {
    super(message)
    this.name = 'KlineMissingError'
  }
}

export async function loadKline<T>(name: string, ok: (data: unknown) => data is T, signal?: AbortSignal): Promise<T> {
  let data: unknown
  try {
    data = (await loadDataset(name, null, { signal })).data
  } catch (error) {
    if (error instanceof DatasetLoadError && error.kind === 'missing') throw new KlineMissingError()
    throw error
  }
  // 站点对缺失文件可能返回 HTML 200；解析成空壳或字符串也按未生成处理
  if (data == null || typeof data === 'string') throw new KlineMissingError()
  if (!ok(data)) throw new DatasetLoadError(`data/${name} 结构不符`, 'invalid', name)
  return data
}

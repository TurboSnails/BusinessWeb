// 策略 K 线：展开后才用到的两类文件（策略轨迹、行情分片）。与 loader.ts 分开，免得进排名页的主 chunk。
import { DatasetLoadError } from '../../utils/dataJson'
import { KLINE_DIR, KlineMissingError, isObj, loadKline } from './loader'
import type { BarSeries, StrategyTrack } from './types'

const ID = /^[A-Za-z0-9_.-]+$/

export function klineErrorText(error: unknown): string {
  if (error instanceof KlineMissingError) return '数据尚未生成'
  if (error instanceof DatasetLoadError) return error.kind === 'invalid' ? '数据文件结构异常' : '数据读取失败'
  return '数据读取失败'
}

export function loadKlineTrack(entryId: string, signal?: AbortSignal): Promise<StrategyTrack> {
  if (!ID.test(entryId)) return Promise.reject(new KlineMissingError())
  return loadKline(`${KLINE_DIR}/${entryId}.json`, (d): d is StrategyTrack => isObj(d) && typeof d.view === 'string' && isObj(d.reconcile) && Array.isArray(d.series), signal)
}

export function loadKlineBars(seriesId: string, signal?: AbortSignal): Promise<BarSeries> {
  if (!ID.test(seriesId)) return Promise.reject(new KlineMissingError())
  return loadKline(`${KLINE_DIR}/bars/${seriesId}.json`, (d): d is BarSeries => isObj(d) && Array.isArray(d.bars) && (d.shape === 'ohlc' || d.shape === 'close'), signal)
}

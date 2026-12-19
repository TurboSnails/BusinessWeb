/** 均线 / MACD / 金叉死叉 / 成交量突增：公式已搬进统一指标库 src/features/chart-kernel，这里只重新导出，现有调用点不改 */

export {
  sma, ema, macd, detectMaCrosses, commonMaCrosses, volumeSpikes,
  type MacdPoint, type CrossKind, type MaCross,
} from '../../chart-kernel'

/** 旧版设置（v1 字段 ma）允许的均线周期；v2 的均线组可用其他周期，同步回旧字段时只写这几个 */
export const MA_OPTIONS = [5, 10, 20, 60, 120, 250] as const
export type MaPeriod = (typeof MA_OPTIONS)[number]

import type { RiskView } from '../invest-desk/riskModel'

/** 自由之路路线上的本金目标（元）。站上公开写的是 400 万，只读本机账本算进度，不上传 */
export const FREEDOM_TARGET_YUAN = 4_000_000

export type FreedomProgress =
  | { status: 'none'; text: string }
  | { status: 'ok'; ratio: number; reached: boolean; asOf: string; stale: boolean; text: string }

/**
 * 只给百分比和估值日，不显示金额：页面可能被截图分享，金额只在收益账本里看。
 * 口径＝收益账本期末总值（证券市值＋现金，已折人民币）；账外存款、应急金、负债都不在内，页面上写明。
 */
export function freedomProgress(risk: RiskView, targetYuan = FREEDOM_TARGET_YUAN): FreedomProgress {
  if (risk.status === 'empty') return { status: 'none', text: '这个浏览器里还没有收益账本，录入持仓后可以看进度' }
  if (risk.status === 'broken') return { status: 'none', text: '收益账本读取失败，到账本页检查或恢复备份' }
  if (risk.status !== 'ok') return { status: 'none', text: '收益账本估值不完整（缺价格或汇率），补齐后再显示进度' }
  const targetFen = BigInt(Math.round(targetYuan * 100))
  const ratio = Number(risk.total * 10000n / targetFen) / 10000
  const reached = risk.total >= targetFen
  const pct = (Math.floor(Math.min(ratio, 1) * 1000) / 10).toFixed(1)
  const text = (reached ? '账本里的资产已到目标' : `账本里的资产已到 ${pct}%`) + ` · 估值日 ${risk.asOf}` + (risk.stale ? '，待核对' : '')
  return { status: 'ok', ratio, reached, asOf: risk.asOf, stale: risk.stale, text }
}

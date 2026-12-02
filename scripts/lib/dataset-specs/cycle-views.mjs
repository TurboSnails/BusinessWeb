// 周期位置页（/monitor?tab=cycles）自己的数据文件外壳规则（见 index.mjs）。
// - cycle-hk-south.json：南向资金月度汇总（scripts/cycle-hk-south.mjs，每月 3 日跑）。数据日 = 最新一个完整月的最后交易日；
//   下一次运行在次月 3 日，间隔最多约 34 天，另留几天排程迟到的余量，允许 45 天。
import { isoDay, src } from './common.mjs'

const hkSouthSpec = {
  shape: 'inline', schemaVersion: 1, frequency: 'monthly', calendar: 'days', expectedLagDays: 45, currency: 'HKD', indent: 0,
  units: {
    'months[].turnover': '亿港元（当月成交额合计，买入 + 卖出）', 'months[].net': '亿港元（当月净买入合计）',
    'months[].avgDaily': '亿港元（当月日均成交额）', 'months[].days': '交易日',
  },
  derive: body => {
    const months = Array.isArray(body?.months) ? body.months : []
    return {
      asOf: isoDay(months.at(-1)?.lastDate),
      source: [src('eastmoney-mutual-deal-history', typeof body?.sourceUrl === 'string' ? body.sourceUrl : null, isoDay(body?.fetchedAt) ? body.fetchedAt : null)],
      status: months.some(m => m?.net === null || m?.avgDaily === null) ? 'partial' : 'complete',
    }
  },
}

export const exact = {
  'cycle-hk-south.json': hkSouthSpec,
}

export const patterns = []

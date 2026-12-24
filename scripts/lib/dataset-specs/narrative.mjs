// 市场叙事引擎（scripts/narrative-engine.mjs → public/data/narrative-engine.json）
import { src } from './common.mjs'

const days = (a, b) => (Date.parse(a) - Date.parse(b)) / 86400_000
/** 真的缺了一块才算「部分未更新」：跨资产日频没有日期，或比本周落后超过 10 天。这周还没走完不算，页面上另有说明。 */
function radarBehind(body) {
  const radar = body.sources?.find(s => s.id === 'market-radar')?.asOf
  return !radar || days(body.week, radar) > 10
}

export const exact = {
  'narrative-engine.json': {
    shape: 'inline', schemaVersion: 1, frequency: 'daily', calendar: 'cn', expectedLagDays: 10, currency: 'CNY', indent: 0,
    units: {
      'themes[].ex4|ex13|ex26|ex52|dd': 'ratio（对数超额 / 回撤，相对中证全指）',
      'themes[].scores.*': '0–100 分（gap 为 −100–100）',
      'themes[].vr': '倍（近 4 周均量 ÷ 52 周均量）',
      'worries[].intensity': '百分位 0–100（过去 260 周）',
      'forecasts[].confidence': 'ratio（此前已到期同类预测的收缩命中率）',
      'backtest.*': 'ratio',
    },
    derive: body => ({
      asOf: body.week,
      source: [src('ths-concepts', 'http://q.10jqka.com.cn/gn/'), src('tencent-kline', 'https://web.ifzq.gtimg.cn/appstock/app/fqkline/get'), src('market-radar', 'data-raw/market-radar')],
      status: radarBehind(body) ? 'partial' : 'complete',
    }),
  },
}

export const patterns = []

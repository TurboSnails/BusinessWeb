// 市场叙事引擎（scripts/narrative-engine.mjs → public/data/narrative-engine.json）
import { src } from './common.mjs'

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
      status: body.weekComplete ? 'complete' : 'partial',
    }),
  },
}

export const patterns = []

import type { Dimension, Market } from './types'

export const benchmarks = { us: 'spx', qqq: 'ndx', cn: 'csi300', hk: 'hsi' } as const
export const deskUrl = (market: Market | 'global') =>
  market === 'qqq' ? '?market=us&etf=qqq' : '?market=' + market

type Topic = { title: string; question: string; to: string }
function topic(title: string, question: string, to: string): Topic {
  return { title, question, to }
}

// 专题入口与摘要分离，即使某项指标暂缺，仍可前往对应的研究页。
export function topics(m: Market): Record<Dimension, Topic> {
  const index = benchmarks[m]
  const cycle = '/monitor?tab=market-cycle&market=' + index
  const us = m === 'us' || m === 'qqq'
  return {
    valuation: topic('指数估值', m === 'qqq' ? '按过去和预期盈利计算，市盈率相差多少？' :
      '当前市盈率在近十年处于什么位置？', '/invest/index-valuation?index=' + index),
    macro: topic('宏观攻守', us ? '就业市场是否出现衰退预警？' : m === 'cn' ?
      '制造业在扩张还是收缩，货币环境有何变化？' : '美元利率环境对港股融资有何影响？',
      '/invest/macro-posture?market=' + (us ? 'us' : m)),
    liquidity: m === 'hk' ? topic('南向资金 · 近 20 日', '上月的南向买盘，近 20 个交易日还在延续吗？', '/monitor?tab=hk')
      : m === 'cn' ? topic('杠杆资金与两融', '融资余额占流通市值的比例在上升吗？', '/monitor?tab=cn-market&view=participants')
      : topic('投资者仓位与资金', m === 'qqq' ? '纳指期货上，杠杆基金和资管机构同向吗？' :
        '融资余额怎样变化，期货仓位是否拥挤？', '/monitor?tab=us-market&view=participants'),
    earnings: m === 'qqq' ? topic('财报日历', '近期有多少家纳指成分公司的盈利超过预期？', '/earnings?venue=us')
      : m === 'us' ? topic('盈利与预期修正', '标普盈利还在增长吗，未来预期如何变化？', '/invest/market-radar?market=us&dim=earnings&view=all')
      : m === 'cn' ? topic('企业盈利周期', '沪深 300 每股盈利和净资产收益率同步改善吗？', '/monitor?tab=cn-market&index=000300')
      : topic('港股财报日历', '哪些港股即将披露业绩，哪些已有结果？', '/earnings?venue=hk'),
    trend: topic(us ? '市场宽度与成交' : '市场周期', '有多少成分股站上了 200 日均线？',
      us ? '/monitor?tab=us-market&index=' + index : cycle),
    themes: m === 'qqq' ? topic('美股科技 ETF 对比', '半导体、软件和互联网，谁跑赢了 QQQ？', '/invest/tech-etf-compare')
      : m === 'us' ? topic('美股板块轮动', '哪些行业站上长期均线的公司最多？', '/monitor?tab=us-market&view=sector')
      : m === 'cn' ? topic('A 股板块轮动', '医药、银行、券商和消费，谁跑赢了沪深 300？', '/sector-rotation')
      : topic('恒生科技周期', '近四周恒生科技跑赢恒指了吗？', '/monitor?tab=market-cycle&market=hstech'),
  }
}

// 每个策略的大白话名字、一句话做法和对照。只管怎么写，不参与任何计算；原名留在 records.ts。
import type { MonitorRecord } from '../strategy-lab/monitor/records'

export type Plain = {
  title: string
  idea: string
  /** 对照怎么叫，写进「它 / 对照 / 差多少」那一行 */
  versus: string
  /** 作者的分钱方案里用着的那几条 */
  used?: true
}

const PLAIN: Record<string, Plain> = {
  'macro-posture': { title: '美股比例，按月调', idea: '每月底看经济和市场打分，决定股票放多少。', versus: '一直拿标普 500', used: true },
  'refill-l086': { title: '美股比例按月调，大跌后补满', idea: '平时空出来的钱放管理期货；大跌后开始好转，就把股票补满。', versus: '只按月调', used: true },
  'cbond-l093': { title: '每月买最便宜的 20 只可转债', idea: '看价格和溢价两样加起来谁最低，每月换一次。', versus: '可转债指数', used: true },
  'vol-target': { title: '涨跌太猛就少拿一点', idea: '市场晃得越厉害，股票放得越少。', versus: '比例不变' },
  'defensive-tilt': { title: '七成标普，三成稳当的股票', idea: '30% 换成波动小的美股，每月恢复一次比例。', versus: '一直拿标普 500' },
  'sector-rotation': { title: '买美股最强的 3 个行业', idea: '看近一年谁涨得好（不算最近一个月），每月换一次。', versus: '9 个行业平均买' },
  'style-rotation': { title: '成长、价值，哪边强买哪边', idea: '看近 12 个月哪种风格强，每月选一次。', versus: '6 种风格平均买' },
  'late-cycle': { title: '牛市后期跌破均线，最多留一半', idea: '看它能不能比现在的规则少亏。', versus: '按月调的规则' },
  'etf-timing': { title: 'A 股 ETF，走强才拿、走弱就卖', idea: '76 只 ETF 各放一份，每只自己看信号。', versus: '76 只一直拿着' },
  'crypto-l039': { title: '比特币，在近 200 天均价上方才拿', idea: '说好满三年再看成绩，中间不公布。', versus: '固定拿一部分' },
  'gsr-silver-l069': { title: '市场很慌、白银又便宜时，买白银拿两个月', idea: '两个条件同时出现才买，很少触发。', versus: '一直拿标普 500' },
  'erp-l057': { title: 'A 股贵了就少拿', idea: '便宜时满仓，贵的时候降到 75% 或一半，每月看一次。', versus: '比例不变' },
  'factorlab-cn': { title: 'A 股选股规则', idea: '按几条规则打分，买分数最高的两成股票。', versus: '所有候选股票' },
  'factorlab-hk': { title: '港股选股规则', idea: '便宜、赚钱多、业绩好、股价强，买分数最高的两成。', versus: '所有候选股票' },
  'factorlab-us': { title: '美股选股规则', idea: '规则还没定，2027 年 1 月再说。', versus: '还没定' },
  'limitdown-l087': { title: 'A 股大面积跌停，先减到一半', idea: '跌停的股票达到 5% 就减半，20 个交易日后恢复。', versus: '沪深 300 一直满仓' },
  'cbond-bsdl-l139': { title: '可转债，多看一个「合理价」', idea: '先算出每只可转债值多少钱，再挑最便宜的 20 只。', versus: '可转债指数' },
  'lv-timing-l110': { title: '一半红利股，一半看沪深 300 走势', idea: '红利股一直拿着，另一半走强才买沪深 300。', versus: '一直拿沪深 300' },
  'turb-mf-l138': { title: '市场乱动时，股票减一半', idea: '在按月调的规则上，乱的时候再减半，钱放管理期货。', versus: '只按月调' },
  'l077k2-l141': { title: '最强的 3 个行业，加管理期货', idea: '股票部分买最强的 3 个行业，空出来的钱放管理期货。', versus: '一直拿标普 500' },
  'erp-rsrs-l140': { title: '沪深 300，便宜或转强时才拿', idea: '两个条件有一个满足就拿着，都不满足就等。', versus: '一直拿沪深 300' },
  'three-market-l117': { title: '美股、A 股、港股，看行情分钱', idea: 'A 股和港股各看四个条件，条件好就多放。', versus: '比例不变' },
  'stress-v3': { title: '全球市场压力大时，减到一半', idea: '压力信号响了就减半，解除后恢复。', versus: '一直拿全球股票' },
}

export const plainOf = (r: Pick<MonitorRecord, 'id' | 'name'>): Plain => PLAIN[r.id] ?? { title: r.name, idea: '', versus: '对照' }

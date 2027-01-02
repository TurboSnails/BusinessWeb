import type { decisionSources } from './evidence'

type DecisionEvidence = {
  reproduction: string
  trading: string
  contribution: string
  nextCheck: string
  reports: { label: string; path: string }[]
}

export const recheckDirectory = 'full-rebacktest-2026-12-22/'

export const decisionEvidence = {
  baseline: {
    reproduction: 'L-157 用美元含息日净值重测。1988 年前用价格和股息估算，早期没有同一条全收益指数可交叉核对。',
    trading: '指数读数尚未反映可买基金的跟踪差、税费、换汇及场内溢价。',
    contribution: '持续持有可作为同窗基准。年度复核或用新增资金补低配的效果尚未单独检验。',
    nextCheck: '将同窗基金净值换算为实际用钱币种，比较扣费后收益与跟踪差。',
    reports: [
      { label: '标普含息口径', path: recheckDirectory + 'us/RESULTS.md#L88-L95' },
      { label: '费用范围', path: recheckDirectory + 'RESULTS.md#L63-L68' },
    ],
  },
  bear: {
    reproduction: 'L-078 的第二套程序重算了回补信号和管理期货，共用原宏观仓位。L-157 从原数据重写，美股组计算前已见过 R2 旧数字。',
    trading: '提高模拟管理期货费率后，全期仍过线。早期缺少可核对的基金，日回撤中的管理期货收益由月收益摊算。',
    contribution: '固定仓位也配置管理期货后，R2 的全期优势缩小。2010 年起，R2 跑输同回撤的恒定仓位。',
    nextCheck: 'L-086 分别比较可交易基金替代现金、加入回补两个变化，管理期货基金之间的再平衡成本仍待核对。',
    reports: [
      { label: 'L-078 复算与审计', path: recheckDirectory + 'us/CROSS-audit.md#L17-L32' },
      { label: '同回撤与费率复核', path: recheckDirectory + 'us/RESULTS.md#L32-L80' },
      { label: 'L-086 前推方案', path: 'refill-shadow-2026-11-30/SPEC.md#L27-L32' },
    ],
  },
  bonds: {
    reproduction: '原研究的第二套程序核对了 46 项，两套程序共用了事后才知道的最后交易日。L-157 按当时已公告的日期更正入选资格，历史公告时点仍有近似。',
    trading: '成本翻倍仍过原检验的成本门槛，但分两三天买入会少赚。容量测算用的是冲击成本模型，真实成交仍待核对。',
    contribution: '名单推迟一个月后，对同一选券池等权持有的优势消失。跨市场组合只测了同时去掉 A 股和转债超额的情形，转债的单项贡献尚待拆分。',
    nextCheck: '用前推期间的公告核对强赎与信用退出，记录分批成交的价格和规模。',
    reports: [
      { label: 'L-093 原检验', path: 'cbond-double-low-2026-11-30/RESULTS.md#L3-L7' },
      { label: '资格更正与成交复核', path: recheckDirectory + 'alt/RESULTS.md#L84-L124' },
      { label: '组合情景比较', path: recheckDirectory + 'RESULTS.md#L39-L48' },
    ],
  },
  hk: {
    reproduction: 'L-098 的第二套程序核对指数与香港上市 ETF。L-111 独立复权并对齐境内 ETF，多个实现使用的是同一批历史行情。',
    trading: '四只境内基金的场内总收益每年比它们跟踪的指数低 2.8–4.5 个百分点，差距大于指数比较时假设的费率。',
    contribution: '现有证据来自港股仓内替换对照。已有 A 股红利仓时，整体收益与行业集中度的变化尚待验证。',
    nextCheck: '用同币种的可买基金做前推对照，纳入跟踪差、溢价及已有红利仓的行业暴露。',
    reports: [
      { label: 'L-098 指数及香港 ETF 原检验', path: 'hk-dividend-2026-11-30/RESULTS.md#L3-L7' },
      { label: 'L-111 境内 ETF 跟踪复核', path: 'hk-dividend-etf-cn-2026-11-30/RESULTS.md#L3-L12' },
      { label: '同币种复核', path: recheckDirectory + 'alt/RESULTS.md#L126-L137' },
    ],
  },
  cn: {
    reproduction: 'L-152 用同一批数据复现原方案。L-157 增加独立记账核对，覆盖的仍是已见行情。',
    trading: '原研究通过成本翻倍筛选，重测未做冲击成本验证。用扣费指数替代红利低波 ETF 后，年化下降。',
    contribution: '主版本对同股票仓位的红利低波加现金近乎打平。对沪深 300 的历史优势不足以单独证明择时增量。',
    nextCheck: '专属前推分别对照规则④、单持红利低波和两类基金各半持有，记录实际现金利息与再平衡成本。',
    reports: [
      { label: 'L-152 成本与前推设计', path: 'lowvol-broad-2026-12-16/RESULTS.md#L86-L109' },
      { label: '同仓位与费用复核', path: recheckDirectory + 'cn/RESULTS.md#L99-L118' },
      { label: '独立记账自查', path: recheckDirectory + 'cn/RESULTS.md#L132-L144' },
    ],
  },
  short: {
    reproduction: '春节期指分时压力有独立程序复算，沿用原有年份。溢价公告规则新增四只基金，日期重合，四只均未达到观察门槛。',
    trading: '两腿错开成交会压低期指净利。分时报价不能确认两边的成交深度，日线也无法确认 ETF 排队成交。',
    contribution: '期指对只做逆回购的增量来自事后模拟。午间逆回购的差额属于同一笔闲钱，取决于实际报价、费用和占款。',
    nextCheck: '记录公告首次可见时间、委托与成交、现金划转时间，再更新各规则的净收益对照。',
    reports: [
      { label: '期指成交压力复核', path: 'short-term-cny-quotes-2026-12-28/RESULTS.md#L39-L57' },
      { label: '期指与现金对照', path: 'short-term-cny-spread-2026-12-26/RESULTS.md#L64-L72' },
      { label: '溢价公告跨基金检验', path: 'short-term-qdii-transfer-2026-12-28/RESULTS.md' },
      { label: '逆回购报价与费用', path: 'short-term-repo-clock-2026-12-26/RESULTS.md#L28-L59' },
    ],
  },
} satisfies Record<keyof typeof decisionSources, DecisionEvidence>

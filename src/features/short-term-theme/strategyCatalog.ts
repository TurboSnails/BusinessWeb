// 每组第一份报告给出展示指标，其余报告列出相关变体和复核。
// 只允许同一持有期的扣费后平均收益进入数值排序，绝对盈亏、年化和相对差额分开显示。
import reports from './reports.json' with { type: 'json' }

export const markets = ['A 股选股', '可转债', '基金与指数', '期货期权', '现金管理', '海外市场'] as const
export const levels = ['观察中', '有收益但未过线', '亏损或落后'] as const
type NumericKey<T> = T extends `${infer N extends number}` ? N : never
export type ReportId = NumericKey<keyof typeof reports>
type Metric = { days: 5 | 10; net: number } | { label: string; value: string }
export type StrategyGroup = {
  title: string
  market: typeof markets[number]
  level: typeof levels[number]
  metric: Metric
  finding: string
  sources: [ReportId, ...ReportId[]]
}

export function report(id: ReportId): { title: string; dir: string; chart?: string } {
  return reports[`${id}` as const]
}

export const catalog: StrategyGroup[] = [
  {
    title: '春节六日做多中证 500、做空沪深 300', market: '期货期权', level: '观察中',
    metric: { label: '每次净均 · 各一手', value: '+28,511 元' },
    finding: '2016–2026 年用三月期指合约，11 次中 9 次盈利。IF 涨 1% 时，配对估算变动为 −7,395 至 +8,765 元。两边同步成交未验证，与春节 ETF 承担相近风险。',
    sources: [267, 271, 268, 287, 290],
  },
  {
    title: '闲置现金午后做一天期逆回购', market: '现金管理', level: '观察中',
    metric: { label: '每 10 万元每年多得', value: '约 150 元' },
    finding: '988 个交易日，沪深 13 点后出借比 15 点后年化多约 15 基点。追高换期限的 80 次都少赚。另查 89 天，14:55 比 15:05 沪深方向相反。仅限当天确定不用的钱。',
    sources: [265, 281, 315],
  },
  {
    title: '正股封板后暂卖低溢价转债', market: '可转债', level: '观察中',
    metric: { label: '原持仓年均增益', value: '+2.08 个百分点' },
    finding: '已有底仓次日开盘卖、收盘买回，原测 280 笔，新规后仅 24 笔。补核公告后，百万账户比持有多赚 11.98 万元，两端各再损失 0.5% 只剩 1.43 万元。71 笔分时复核推迟卖出、提早买回各一小时后转亏。',
    sources: [283, 284, 297],
  },
  {
    title: 'BTC 高资金费时买现货、卖等量永续合约', market: '期货期权', level: '观察中',
    metric: { days: 10, net: 0.265 },
    finding: 'Binance 十日净均，ETH +0.331%、BCH +0.345%、XRP +0.441%。Bybit 复核未过线。2023 年起四币双倍成本均亏。62 笔按逐笔同秒同向限量，扣占款后 BTC、ETH、XRP 均亏，BCH 一笔两小时未平清。未验证实际成交。',
    sources: [300, 301, 319, 322],
  },
  {
    title: 'BTC 季度合约溢价超 36 基点时买现货、卖期货', market: '期货期权', level: '有收益但未过线',
    metric: { days: 10, net: 0.072 },
    finding: '交割前十个自然日入场。BTC 仅 3 次，ETH 仅 4 次，后者净均 +0.078%。两币共涉及 4 个季度，逐秒配对有 3 笔无法限量退出。双倍交易成本或计入年化 4% 持仓资金成本后，两账户均亏。',
    sources: [304],
  },
  {
    title: '欧洲央行公告后欧元利率与欧股同涨，收盘买 SPY', market: '海外市场', level: '有收益但未过线',
    metric: { label: '收盘至次收净均', value: '+6.31 基点' },
    finding: '完整发布窗口后仅 37 笔，入场前 SPY 已平均涨 46.45 基点。去掉收益最高五笔后净均 −15.22 基点，其余 11 条股债规则扣费后都亏损。',
    sources: [302],
  },
  {
    title: '春节前后从大盘 ETF 换到中盘', market: '基金与指数', level: '有收益但未过线',
    metric: { label: '六日净差 · 分钟模拟', value: '+0.494 个百分点' },
    finding: '内地 13 次收盘换仓，净值差贡献 2.375 个百分点，折溢价贡献 0.074。百万元先卖沪深 300、再买中证 500，12 年中 7 年领先。去掉最佳两年落后 0.327 个百分点，且换仓账户回撤更深。越南 ETF 四次仅一次领先，净均落后 2.888 个百分点，2026 年中盘基金溢价收窄抵消净值涨幅。',
    sources: [203, 163, 187, 194, 202, 311, 312],
  },
  {
    title: '中签新转债等到次日开盘卖', market: '可转债', level: '有收益但未过线',
    metric: { label: '比首日开盘多收 · 中签率加权每签', value: '+65.09 元' },
    finding: '371 只中 243 只晚卖多收。按上市日等权每签多收 136.17 元，按每只申购 1,000 个单位折算，每次申购期望多收 2.08 元。2026 年贡献 61%，统计强度未过线。只适用于已获配的券。',
    sources: [314],
  },
  {
    title: '月末五天买当月新转债', market: '可转债', level: '有收益但未过线',
    metric: { days: 5, net: 1.957 },
    finding: '72 个月，模拟账户年化 8.61%，最大回撤 9.64%。限制成交量为市场的 0.1% 并去掉最佳三个月后，比独立老券组合少赚 10,237 元。',
    sources: [207, 208, 252, 256, 262, 273],
  },
  {
    title: '新转债上市第二天收盘买入', market: '可转债', level: '有收益但未过线',
    metric: { days: 10, net: 0.97 },
    finding: '首段 544 个可比上市日，新规后至 2023 年 9 月净均 −0.126%。后续净均 +1.526%，174 只中只模拟买到 123 只。',
    sources: [195, 196, 197, 198, 199, 230, 247],
  },
  {
    title: '公告不提前赎回后买转债', market: '可转债', level: '有收益但未过线',
    metric: { days: 5, net: 1.289 },
    finding: '账户年化 7.57%。去掉盈利最高的 20 个入场日，利润从 91.45 万元降至 5 万元。多重检验后未过线。',
    sources: [209, 220, 253],
  },
  {
    title: '新券、月末与不赎回共用资金', market: '可转债', level: '有收益但未过线',
    metric: { label: '三组共用账户年化', value: '+17.83%' },
    finding: '全期最大收盘回撤 7.26%。分批成交复核中，把参与率从 1% 降到 0.1%，年化从 10.49% 降至 7.11%。这是已有规则的组合模拟。',
    sources: [251, 210, 211, 223, 226, 255],
  },
  {
    title: '成交达到原发行量后暂卖低溢价转债', market: '可转债', level: '有收益但未过线',
    metric: { label: '原持仓年均增益', value: '+2.82 个百分点' },
    finding: '105 个月模拟暂卖 709 笔，统计强度未过线，2020 年占增益 58%。新规后可比的 267 笔，卖晚、买早各半小时多赚 24,459 元，各一小时少赚 6,278 元。',
    sources: [293],
  },
  {
    title: '第二次延期回复年报问询函后买入', market: 'A 股选股', level: '有收益但未过线',
    metric: { days: 10, net: 2.39 },
    finding: '仅 73 个信号日，比同行业毛均低 0.41 个百分点。多次延期后正式回复的十日净均为 +2.21%，两组有 59 对模拟持仓重叠。全部首次回复的十日净均为 −0.63%。',
    sources: [299],
  },
  {
    title: 'A 股净利改善、财报公布后高开走强', market: 'A 股选股', level: '有收益但未过线',
    metric: { days: 10, net: 1.81 },
    finding: '473 个信号日，公告对应交易日的下一次开盘买，晚一天只剩 +0.84%。模拟账户年化 1.92%。控制成交额后，利润门槛组比同日随机少赚 2,775 元。',
    sources: [162, 183, 191, 192, 242, 243, 244, 245, 275],
  },
  {
    title: '首发原股东解禁后买入', market: 'A 股选股', level: '有收益但未过线',
    metric: { days: 10, net: 0.90 },
    finding: '比风格对照多 0.31 个百分点。去掉最好的十天后优势消失，百万账户平均只投入 8.48%。',
    sources: [171],
  },
  {
    title: '全市场急跌后买创业板 ETF', market: '基金与指数', level: '有收益但未过线',
    metric: { days: 5, net: 1.51 },
    finding: '账户年化 16.02%，最大回撤 37.72%。更早的指数样本未能复现，重复触发的窗口也不能当成独立机会。',
    sources: [175, 176, 177, 178, 179],
  },
  {
    title: '港股利润改善且公告后高开', market: '海外市场', level: '有收益但未过线',
    metric: { days: 10, net: 3.03 },
    finding: '112 个可比日相对对照多 1.98 个百分点，去掉最佳十天仅剩 0.011 个百分点。单账户年化 0.86%。178 次中有 33 次在正式业绩前 120 天内查到盈喜，贡献全组净均的 37%。',
    sources: [184],
  },
  {
    title: '美股行业分化时买弱势行业', market: '海外市场', level: '有收益但未过线',
    metric: { days: 5, net: 0.75 },
    finding: '市场没涨且分化明显时买入，361 笔。早期美国样本落后等权，A 股样本的主要收益来自整体反弹。',
    sources: [170, 172],
  },
  {
    title: '转股开始前买折价转债', market: '可转债', level: '有收益但未过线',
    metric: { days: 5, net: 1.758 },
    finding: '75 只中有 72 只在 2022 年以前。折价收窄的 55 笔中仍有 23 笔亏损。',
    sources: [212, 227, 261],
  },
  {
    title: '买入调入中证 500 的股票', market: 'A 股选股', level: '有收益但未过线',
    metric: { days: 5, net: 1.656 },
    finding: '相对相似股票毛收益多 0.225 个百分点。换成调样公告后买宽基 ETF，最近六批两组净均都为负。',
    sources: [221, 222],
  },
  {
    title: '折价买入后申报要约收购', market: 'A 股选股', level: '有收益但未过线',
    metric: { label: '按实际收购比例净均', value: '+0.996%' },
    finding: '25 次机会成交 24 笔。假设全部按报价收购会误算为 +9.282%，按实际比例并去最佳三日后为 −0.017%。',
    sources: [236, 237],
  },
  {
    title: '行业 ETF 轮动与同指数选基', market: '基金与指数', level: '有收益但未过线',
    metric: { label: '强势低申赎年化', value: '+7.24%' },
    finding: '同期等权年化 3.39%，但主池最大回撤 41.92%。交易费用翻倍后，两个股票基金池均亏损。',
    sources: [164, 188],
  },
  {
    title: '港股通暂停期间持有港股', market: '海外市场', level: '有收益但未过线',
    metric: { label: '暂停期间净均', value: '+0.714%' },
    finding: '46 段假期。互联互通开通前已有类似现象，重开首日日内净均 −0.606%。',
    sources: [257, 258, 259, 165],
  },
  {
    title: '月末买美国长期国债 ETF', market: '海外市场', level: '有收益但未过线',
    metric: { label: '末三日净均', value: '+25.15 基点' },
    finding: 'TLT 共 291 个月。2019 年起优势减弱，沪市两只国债 ETF 净均均负。',
    sources: [180, 181, 249, 260],
  },
  {
    title: '台股阴缩阳放后买入', market: '海外市场', level: '有收益但未过线',
    metric: { days: 5, net: 1.148 },
    finding: '2026 年前五个月五日净均 +1.148%，2025 年下半年复核为 −0.211%。两期法人净买比例分别高 6.24 和 3.19 个百分点，无法据此判断持续建仓。',
    sources: [266, 318],
  },
  {
    title: '调查公告后买相对抗跌股', market: 'A 股选股', level: '有收益但未过线',
    metric: { days: 10, net: 1.147 },
    finding: '243 次信号中 45 次符合条件。事后去掉第三方转述和午间、盘后标注的公告，十日净均变为 −1.556%。',
    sources: [218],
  },
  {
    title: '药品通过一致性评价后次日买入', market: 'A 股选股', level: '有收益但未过线',
    metric: { days: 10, net: 0.252 },
    finding: '518 个信号日，落后行业 0.172 个百分点。叠加阴缩阳放后仅 53 天，净均 +3.065%，去最佳五天后为 −0.650%。注册和临床获批全组都亏。',
    sources: [317],
  },
  {
    title: '美联储发布经济预测前一晚买入 SPY', market: '海外市场', level: '有收益但未过线',
    metric: { label: '隔夜净均', value: '+3.18 基点' },
    finding: '54 个预测会议夜，SPY 扣费后落后普通议息夜毛均 10.47 基点。同期美债 ETF 中，IEF 净均 −4.20 基点，TLT +2.93 基点。各去掉最赚的五晚，三只都亏损。',
    sources: [321],
  },
  {
    title: '股权激励授予公告后买入', market: 'A 股选股', level: '有收益但未过线',
    metric: { days: 10, net: 0.084 },
    finding: '表列限制性股票组 985 个信号日的净均，低于行业 0.256 个百分点。百万元账户亏 45,587 元。股票期权、预留授予净均 +0.416%、+0.410%。含阴缩阳放在内九组都未过线。',
    sources: [320],
  },
  {
    title: '股东补充质押公告后买入', market: 'A 股选股', level: '有收益但未过线',
    metric: { days: 10, net: 0.031 },
    finding: '1,012 个匹配日，落后于三类对照。叠加阴缩阳放后净均 −0.962%。此前二十日跌幅至少 10% 的补充质押、再质押两组分别赚 0.565% 和 0.783%，与同样超跌的股票相比，优势仍不稳定。',
    sources: [310],
  },
  {
    title: '原油和成品油同时去库后买能源股', market: '海外市场', level: '有收益但未过线',
    metric: { label: '三日净均 · 双降', value: '+28.62 基点' },
    finding: '美国 EIA 周报后次日买 XLE，174 笔中 101 笔盈利。去掉最佳五笔只剩 5.64 基点，2012–2018 年跑输标普 500。四种库存组合均未过线。',
    sources: [313],
  },
  {
    title: 'ST 摘帽后次日买入', market: 'A 股选股', level: '亏损或落后',
    metric: { days: 10, net: -2.097 },
    finding: '352 个匹配日，摘帽当天平均高开 3.215%，收盘涨幅收窄至 1.390%。次日开盘买入，十日净均比量价相近的股票毛均低 1.715 个百分点。首日上涨和未涨两组都亏损。',
    sources: [309],
  },
  {
    title: '沪深 300 期权合成期货与当月期指做价差', market: '期货期权', level: '亏损或落后',
    metric: { label: '每月净均 · 五日开盘组', value: '−1,068 元' },
    finding: '按昨收价差选方向，82 个月含空月。三种指数、两个窗口共 60 次分腿限价模拟，只有 1 次三腿齐全。29 次即使等到收盘，也有合约从未触及限价。',
    sources: [308],
  },
  {
    title: 'VIX 期货升水时买反向波动率 ETF', market: '海外市场', level: '亏损或落后',
    metric: { days: 5, net: -0.05 },
    finding: '升水买 SVXY 的 1,812 个信号中，56.7% 赚钱，最差一笔亏 34.2%。倒挂买 VIXY 的五日净均为 −1.342%。六组中唯一净均为正的一组，跳过重叠交易后平均亏 1.220%。',
    sources: [307],
  },
  {
    title: '分红期间暂停转股首日买入深市可转债', market: '可转债', level: '亏损或落后',
    metric: { days: 5, net: -0.06 },
    finding: '暂停首日 487 笔，恢复转股首日 674 笔，后者五日净均 −0.094%。暂停时低溢价组净均 +1.442%，但 69 笔中只有 34 笔赚钱。百万模拟账户去掉最赚钱的五笔后亏 1,419 元。',
    sources: [306],
  },
  {
    title: '中标候选公示后次日开盘买入', market: 'A 股选股', level: '亏损或落后',
    metric: { days: 10, net: -0.254 },
    finding: '候选组 1,453 个事件，通知书组十日净均 −1.066%。同日多家披露电网订单的净均为 +1.464%，按账户跳过重复持仓和超限价委托后为 −0.912%。大额组账户盈利集中在风范股份。',
    sources: [305],
  },
  {
    title: '停牌期间同行上涨，买入复牌两日仍落后的股票', market: 'A 股选股', level: '亏损或落后',
    metric: { days: 10, net: -0.75 },
    finding: '859 个匹配事件，第三日开盘买入后落后同行毛均 0.888 个百分点。2019 年起补涨组净均 −0.946%。八组仅标题含终止等词的一组为正，剔除 2015 年后也转亏。',
    sources: [303],
  },
  {
    title: '龙虎榜总榜与机构同时净买后跟单', market: 'A 股选股', level: '亏损或落后',
    metric: { days: 10, net: -0.715 },
    finding: '8,153 次信号，按信号日等权，四组跟买都亏损。另看十日阴缩阳放，匹配相近走势后机构净买率低 0.06 个百分点。跟单回测没有用形态筛选。',
    sources: [289],
  },
  {
    title: '买折价货币 ETF 代替逆回购', market: '现金管理', level: '亏损或落后',
    metric: { label: '11 万元比纯回购少赚', value: '264.93 元' },
    finding: '近九年半，周五以 100 元限价买华宝添益最接近纯逆回购，三种做法都落后。回购倒挂后转买国债的账户也落后。',
    sources: [224, 186, 225],
  },
  {
    title: '控股股东协议转让价高于市价后跟买', market: 'A 股选股', level: '亏损或落后',
    metric: { days: 10, net: -3.746 },
    finding: '协议价比披露日收盘高至少 10%，42 个信号日落后行业 4.963 个百分点。剔除一笔旧交易价错读后净均 −3.619%，39 笔可比退出中只有 1 笔达到协议价。转让提示叠加阴缩阳放净均 +0.005%。',
    sources: [325],
  },
  {
    title: '港股盈喜和盈利预警后买入', market: '海外市场', level: '亏损或落后',
    metric: { days: 10, net: -2.351 },
    finding: '预告后等一个完整交易日再买入。盈喜组 466 天，盈利预警组 354 天，后者十日净均 −1.727%。双方扣费后分别落后对照 1.129 和 1.022 个百分点。按首日涨跌拆分后也没有一组过线。',
    sources: [324],
  },
  {
    title: '收到政府补助后买入', market: 'A 股选股', level: '亏损或落后',
    metric: { days: 10, net: -0.006 },
    finding: '标题写收到且过去一年少见，431 个信号日落后行业 0.458 个百分点。百万元账户亏 22,074 元，其中仁东控股连续跌停一笔亏 10,246 元。叠加阴缩阳放仅 34 天，净均 −2.113%。抽查 30 份写获得的公告，29 份正文也明确收款。',
    sources: [323],
  },
  {
    title: '阴线缩量、阳线放量后买入', market: 'A 股选股', level: '亏损或落后',
    metric: { days: 5, net: -0.604 },
    finding: '十日形态共 557,087 次信号。两日形态净均 −0.692%。北向持股抽样中，十日增持率为 50.05%，对照为 50.95%。不能据此认定建仓。',
    sources: [173, 239, 241, 232, 238, 263],
  },
  {
    title: '缩量二次探底与放量后回踩', market: 'A 股选股', level: '亏损或落后',
    metric: { days: 5, net: -0.811 },
    finding: '二次探底缩量的五日净收益为负。三次探底逐次缩量净均 −0.878%，放量后守住均价且缩量为 −0.589%。',
    sources: [217, 174, 190],
  },
  {
    title: '冰点龙头、首板、做 T 与缠论', market: 'A 股选股', level: '亏损或落后',
    metric: { label: '首两批完整通过', value: '0 / 10' },
    finding: '验证段冰点买上上个龙头 17 笔净均 −0.71%，冰点新题材首板落后对照 1.50 个百分点。情绪分只描述市场热度。',
    sources: [159, 160, 161],
  },
  {
    title: '跟随大宗交易和北向资金', market: 'A 股选股', level: '亏损或落后',
    metric: { days: 5, net: -0.188 },
    finding: '北向大幅减持但强于同行的股票，扣费后仍亏。跟随大宗机构净买十日净均仅 +0.018%，十个账户均亏。',
    sources: [264, 182, 216],
  },
  {
    title: '跟随公司回购和股东增持', market: 'A 股选股', level: '亏损或落后',
    metric: { days: 10, net: -0.419 },
    finding: '首次实际回购公告后买入，十日净收益为负。股东大额增持公告后 550 次机会净均 −0.175%，叠加量价形态后结果依赖少数大涨日。',
    sources: [185, 215, 234, 240],
  },
  {
    title: '减持结束或卖压缓解后买入', market: 'A 股选股', level: '亏损或落后',
    metric: { days: 10, net: -0.414 },
    finding: '提前终止减持共 763 次。员工持股计划卖完后净均 −0.058%，被动减持的三个阶段也都亏损。',
    sources: [228, 233, 235],
  },
  {
    title: '龙头放量后买落后的同行', market: 'A 股选股', level: '亏损或落后',
    metric: { label: '四组五日净均', value: '全部为负' },
    finding: '14,166 个同行信号，五日净均在 −0.323% 至 −0.065% 之间。改用财报高开作触发条件，四个账户也都亏损。',
    sources: [219, 193],
  },
  {
    title: '现金分红除息后次日买入', market: 'A 股选股', level: '亏损或落后',
    metric: { days: 5, net: -0.278 },
    finding: '12,606 笔可比信号，完全填息后追买净均 −0.325%。单次派息率至少 3% 且完全填息的子组净均 +2.260%，仅 27 个信号日，去掉最佳三天后落后三类对照。',
    sources: [294],
  },
  {
    title: '一月业绩预增公告后跟买', market: 'A 股选股', level: '亏损或落后',
    metric: { days: 10, net: -0.102 },
    finding: '一月有 2,153 笔可比信号。按年等权，下半月比上半月多赚 2.31 个百分点。在有相似股的样本中，减去同日相似股净收益后只差 0.01 个百分点。',
    sources: [295],
  },
  {
    title: '正股封板后追买溢价扩大的转债', market: '可转债', level: '亏损或落后',
    metric: { label: '次日日内净均', value: '−2.798%' },
    finding: '595 对匹配中，正股多高开 1.44 个百分点，转债日内却少赚 1.43 个百分点。六种追买方式都未过线。',
    sources: [282],
  },
  {
    title: '回售申报首日买可转债', market: '可转债', level: '亏损或落后',
    metric: { days: 5, net: -0.264 },
    finding: '392 次机会，比同所相似券毛均低 0.626 个百分点。回售结束后买近价券的 47 笔净均 +2.791%，去掉天创转债 2024 年 8 月这一笔后仅 +0.0035%，账户扣占款后亏 1,617 元。',
    sources: [292],
  },
  {
    title: '抢权配售转债', market: '可转债', level: '亏损或落后',
    metric: { label: '每笔扣占款后', value: '−476 元' },
    finding: '760 笔，平均每笔转债赚 1,397 元，正股亏 1,853 元。只看获配收益会漏掉隔夜风险。',
    sources: [189],
  },
  {
    title: '转债减持、评级与付息事件', market: '可转债', level: '亏损或落后',
    metric: { days: 5, net: -0.288 },
    finding: '股东减持转债公告后共 631 次机会。付息登记日和除息后两组也都亏损。',
    sources: [231, 248, 254, 246],
  },
  {
    title: '早盘急跌后买宽基 ETF', market: '基金与指数', level: '亏损或落后',
    metric: { label: '早盘急跌净均', value: '−23.52 基点' },
    finding: '402 次直接买入，加入量价确认后 176 次净均 −39.25 基点。已有底仓做 T 的盈利主要来自延后卖出。',
    sources: [205, 200, 204, 206, 167],
  },
  {
    title: '基金跨息与除息交易', market: '基金与指数', level: '亏损或落后',
    metric: { label: '股票 ETF 跨息净均', value: '−0.035%' },
    finding: '447 次机会。改用开盘价的优势到首小时结束已消失，公募 REITs 的跨息交易也依赖卖出时点。',
    sources: [213, 214, 276, 277],
  },
  {
    title: '周五买黄金或国债 ETF 与续做逆回购', market: '基金与指数', level: '亏损或落后',
    metric: { label: '黄金账户相对回购 · 10 万元起', value: '−1,389 元' },
    finding: '172 个周末，黄金平均领先 0.02 基点，滚动后落后回购。国债账户落后 10,557 元。已有底仓周五暂卖、周一买回也落后持有。',
    sources: [296],
  },
  {
    title: '股票急跌后买黄金或国债避险', market: '基金与指数', level: '亏损或落后',
    metric: { label: '黄金午后一小时净均', value: '−7.03 基点' },
    finding: '股票早盘下跌至少 0.5% 的 186 天，十年国债净均 −6.01 基点。金价偏离和豆粕月报后的开盘追买也未过线。',
    sources: [201, 272, 274],
  },
  {
    title: '股指期货贴水、展期与替换 ETF', market: '期货期权', level: '亏损或落后',
    metric: { label: '固定替换扣费后', value: '4 组均负' },
    finding: '中证 1000 期指贴水至少 30 基点仅 31 笔，后半段净差只剩 +0.31 基点。交割和移仓相关规则均未过线。',
    sources: [278, 169, 229, 269, 270],
  },
  {
    title: '期权到期卖看跌与数据公布前买跨式', market: '期货期权', level: '亏损或落后',
    metric: { label: '中证 1000 五日卖看跌 · 一张累计', value: '−149,095 元' },
    finding: '看跌期权卖方各组胜率在 61.5% 至 70.2% 之间，仍可能大亏。CPI 和 PMI 前买跨式的六组净均都为负。',
    sources: [285, 286, 250],
  },
  {
    title: '亚太休市时买入美国上市的当地 ETF', market: '海外市场', level: '亏损或落后',
    metric: { label: '七地偏弱组隔夜净均', value: '−19.02 基点' },
    finding: '相对标普偏弱时收盘买、次开卖，416 天平均亏损。偏强组有匹配的 431 天净均 −17.96 基点。香港、澳洲偏强组虽有盈利，前者后期落后对照，后者仅 32 次。',
    sources: [298],
  },
  {
    title: 'BTC 跨平台做空高费率永续、做多低费率永续', market: '期货期权', level: '亏损或落后',
    metric: { days: 10, net: -0.051 },
    finding: 'Binance 与 Bybit 日费差超过 2.7 基点后配对，BTC 192 个起点，ETH 162 个起点。十天只收到按当日费差外推的约 18%，未覆盖成本。两所各放 5,000 USDT，BTC 账户亏 269.72，ETH 亏 232.65。',
    sources: [316],
  },
  {
    title: 'VIX 上升、VVIX 下降后买标普 500 ETF', market: '海外市场', level: '亏损或落后',
    metric: { days: 5, net: 0.030 },
    finding: '336 次信号，次日开盘买 SPY。按相同费用，比两项指标一起上升的相似交易日低 22.03 基点。跳过重叠交易后，账户最大回撤 22.95%。两个方向分别买股票和长债均未过线。',
    sources: [291],
  },
  {
    title: '美国就业、通胀和议息公告后追涨', market: '海外市场', level: '亏损或落后',
    metric: { label: '就业与 CPI 日内净均', value: '6 组均负' },
    finding: '279 个就业报告日，标普 500 ETF 平均高开 6.70 基点，开盘后至收盘毛均 −2.94 基点。隔夜涨幅无法在开盘后补买。',
    sources: [288, 166, 168],
  },
  {
    title: '跨月轮动与行业卖压反弹', market: '海外市场', level: '亏损或落后',
    metric: { label: '跨月相对同费对照', value: '−0.07 基点' },
    finding: '美国以外十二地的跨月研究均未过线。美股行业反弹组合去掉相对表现最好的十个月后也落后。',
    sources: [280, 279],
  },
]

export function selectStrategies(market: string, query: string, order: string): StrategyGroup[] {
  const keyword = query.trim().toLowerCase().replace(/\s+/g, '')
  const rows = catalog.filter(row => {
    if (market && row.market !== market) return false
    if (order === '5' || order === '10') {
      if (!('days' in row.metric) || row.metric.days !== Number(order)) return false
    }
    const terms = [row.title, row.market, row.finding, ...row.sources.map(id => `L-${id} L${id} ${report(id).title}`)]
    return !keyword || terms.some(s => s.toLowerCase().replace(/\s+/g, '').includes(keyword))
  })
  return rows.sort((a, b) => {
    if (order === 'recent') return Math.max(...b.sources) - Math.max(...a.sources)
    if (order === 'evidence') return levels.indexOf(a.level) - levels.indexOf(b.level)
    return 'net' in a.metric && 'net' in b.metric ? b.metric.net - a.metric.net : 0
  })
}

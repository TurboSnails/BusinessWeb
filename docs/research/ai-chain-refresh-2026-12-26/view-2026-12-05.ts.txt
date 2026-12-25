// 投资建议页签的数据：AI 全产业链分层观点与公司研究评级。
// 2026-12-05 由 Codex（gpt-6.2-sol）、Kimi（k3.1-pro）、Cursor 三方各自独立研究（共用同一份模块数据、估值底稿与新闻标题，互不可见），
// Claude 汇总并裁决分歧：不按票数，按证据与站内研究方法（stock-analysis）。研究记录见 .dev-team/runs/ai-invest-view/。
// 评级是研究观点，不是交易指令；数字为观点日的读数，之后模块数据更新不会自动改写这里的文字（页面会提示数据已更新）。
import type { AteTab } from './tabIds'
import { OWNER_LINES } from '../investment-plan/ownerPortfolio'

export const INVEST_AS_OF = {
  /** 观点日 */
  date: '2026-12-05',
  /** 价格日（12-04 供应商最后报价，非交易所认证收盘） */
  priceDate: '2026-12-04',
  /** 观点所用的 Ramp Tokenomics 最新一期；页面据此判断数据是否已更新 */
  rampWeek: '2026-11-27',
} as const

export type Rating = '买入' | '持有' | '观察' | '回避' | '等待证据'
export type Stance = '偏多' | '中性' | '偏空'
export const RATINGS: Rating[] = ['买入', '持有', '观察', '等待证据', '回避']
export const REVIEWERS = ['Cursor', 'Codex', 'Kimi'] as const

/** 一条理由：文字 + 出自模块哪个页签 */
export interface Evidence { text: string; tab: AteTab; seg?: string; section?: string }

export type LayerId = 'chip' | 'fab' | 'memory' | 'network' | 'neocloud' | 'cloud' | 'model' | 'data' | 'app'

export interface LayerView {
  id: LayerId
  name: string
  stance: Stance
  /** 三方各自的层级观点（Cursor、Codex、Kimi 顺序） */
  votes: [string, string, string]
  reasons: Evidence[]
  counter: string
  flip: string
}

export interface CompanyView {
  code: string
  name: string
  layer: LayerId
  rating: Rating
  /** 补充说明评级，如「接近买入门槛」 */
  note?: string
  reason: string
  /** 站内个股页所在市场（/research-notes/:market/:code）；公司库没有收录时不填 */
  market?: 'us' | 'adr' | 'ndx'
  /** 观点日价格（INVEST_AS_OF.priceDate）；页面优先用站内每日报价 */
  price?: number
  /** 站内研究库旧模型的基准价、悲观价：页面按最新价实时算盈亏比 */
  base?: number
  bear?: number
  /** 旧模型的比值不能直接用（质量或合规待核）：页面照常显示，但不列入「赔率达到 2:1」 */
  ratioUnreliable?: boolean
  /** 估值模型的来历与质量（锚点日期、是否认证）；具体赔率由页面按最新价计算 */
  valuation: string
  falsify: string
  /** 三方评级（Cursor、Codex、Kimi 顺序）；与裁决不同时页面显示 */
  votes: [Rating, Rating, Rating]
  /** 有分歧时裁决的理由 */
  ruling?: string
}

export const LAYERS: LayerView[] = [
  {
    id: 'chip', name: '芯片设计 / IP', stance: '偏多', votes: ['偏多', '偏多', '偏多'],
    reasons: [
      { text: '四大云三季度资本开支 2087 亿美元、同比 +84%，2026 年指引合计约 7300 亿，2027 年都说继续增加', tab: 'cloud' },
      { text: 'H100 新兴云租价从 2025-12 的 2.00 美元涨到 2026-10 的 2.88 美元，算力仍然稀缺', tab: 'price', section: 'ate-compute' },
      { text: '三大云都说受产能限制，订单可见度在芯片一侧最高', tab: 'cloud' },
    ],
    counter: 'OpenAI 年化收入两个月持平、Ramp 企业花费转负；若终端付费持续放缓，云会推迟扩容，芯片订单最终下修。',
    flip: '2027 年 1 月底微软或 Alphabet 给出 2027 年资本开支「不增长」，或 H100 租价指数回到 2.00 美元以下，降为中性。',
  },
  {
    id: 'fab', name: '代工 / 设备 / EDA', stance: '偏多', votes: ['偏多', '偏多', '偏多'],
    reasons: [
      { text: '资本开支 +84% 与 Google TPU 放量，先进制程、光刻刻蚀检测和设计工具同时受益', tab: 'cloud' },
      { text: 'Baseten 新签高端 GPU 要 3–5 年承诺、预付 20%–30%，供给约束已延伸到长期合同', tab: 'middle', seg: 'inference' },
      { text: '台积电 12-04 亚利桑那动土：「已经没有更多晶圆可以分给你们了」，扩产卡在 ASML、应用材料、泛林的设备交货，AMD、苹果当场要产能', tab: 'cloud', section: 'ate-foundry' },
    ],
    counter: '这一层是周期资产：远期 PE 低可能是景气顶点；模型公司融资收紧会沿资本开支反向传导。',
    flip: 'TSM 或 ASML 下一份季报下调先进制程扩产或 AI 相关收入展望，或两家大云同时削减资本开支指引，降为中性。',
  },
  {
    id: 'memory', name: '存储', stance: '中性', votes: ['中性偏多', '中性', '中性'],
    reasons: [
      { text: 'Amazon 把 2026 年资本开支从约 2000 亿上调到约 2200 亿美元，原因之一是内存涨价', tab: 'cloud' },
      { text: '推理与训练负载都在扩张（Google Cloud +103%、CoreWeave +168%），需求有真实负载支撑', tab: 'cloud' },
    ],
    counter: 'HBM 长约若锁住售价，高景气可能比一般存储周期更持久。',
    flip: '美光连续两季披露 HBM 量价齐升且整体毛利率不降，上调；下一季下调收入或毛利率指引，转偏空。',
  },
  {
    id: 'network', name: '网络 / 服务器', stance: '中性', votes: ['中性', '中性', '中性'],
    reasons: [
      { text: '集群建设拉动交换与整机（资本开支 +84%）', tab: 'cloud' },
      { text: 'Fireworks 在客户环境中管理超过 25,000 块 GPU，Baseten 称集群利用率在 90% 中段，推理侧也在扩容', tab: 'middle', seg: 'inference' },
    ],
    counter: '整机厂现金转换弱：超微全年经营现金大额流出、戴尔净资产为负，客户扩产与回款风险会传给集成商。',
    flip: 'Arista 连续两季营收增速低于 25%，或超微再出现全年大额经营现金流出，转偏空。',
  },
  {
    id: 'neocloud', name: '新兴算力云', stance: '偏空', votes: ['偏空', '偏空', '偏空'],
    reasons: [
      { text: 'CoreWeave 收入 +168%、积压订单 1325 亿美元，但客户高度集中于仍在亏损的模型公司', tab: 'cloud' },
      { text: 'Nebius 2027 年资本开支指引 400–450 亿美元，对比三季度 ARR 64 亿美元，回收靠交付、回款与再融资', tab: 'cloud' },
      { text: 'GPU 租价上涨抬高自身成本；OpenAI 年化收入持平，是这层最大客户的风险', tab: 'labs' },
    ],
    counter: '供给紧缺与长约预付若能覆盖设备与融资成本，高增长可以快于折旧与利息。',
    flip: 'CoreWeave 调整后营业利润持续覆盖净利息，且两家经营现金流覆盖资本开支，升为中性。',
  },
  {
    id: 'cloud', name: '大型云与模型持有方', stance: '中性', votes: ['偏多', '中性', '中性'],
    reasons: [
      { text: 'AWS +39%、Azure +48%、Google Cloud +103%，且 AWS、Google Cloud 营业利润率约 39%、36%：当前利润最可审计的一层', tab: 'cloud' },
      { text: '但资本开支增速（+84%）快于云收入，积压订单高度集中在几家仍在亏损的模型公司；微软、Oracle 的 RPO 近两三季基本走平', tab: 'cloud' },
    ],
    counter: '积压订单仍然庞大（AWS 5780 亿、Google Cloud 5610 亿美元），产能受限意味着近期收入可见度高。',
    flip: 'Oracle 12 月中旬季报 RPO 低于 6640 亿美元且 OCI 增速明显回落，维持谨慎；OpenAI 年化收入重新增长且微软、Google 1 月底云增速与利润率稳定，升偏多。',
  },
  {
    id: 'model', name: '模型公司', stance: '偏空', votes: ['偏空', '偏空', '偏空'],
    reasons: [
      { text: 'Ramp 同口径单价 −17.3%、估算花费 −10.6%；Anthropic 招股书称降价使三季度收入少了约 6 亿美元', tab: 'price' },
      { text: 'Anthropic 季度收入环比从 +145% 降到 +47%，算力与基础设施约占收入 58%；OpenAI 年化约 500 亿美元两个月持平（报道，OpenAI 有异议）', tab: 'labs' },
      { text: 'OpenRouter 上中国开发商份额一年从 15.2% 升到 67.4%，低价模型拿走增量', tab: 'openrouter' },
    ],
    counter: 'Anthropic 年化收入仍有 810 亿美元，年消费超 10 万美元的客户从约 950 家增到 11,900 家，企业需求很强。',
    flip: 'Anthropic 上市后首份季报收入环比 ≥30%、调整后营业利润率回到 19% 以上且算力成本占比低于 58%，升为中性。',
  },
  {
    id: 'data', name: '数据 / 中间层', stance: '中性', votes: ['中性', '中性', '中性'],
    reasons: [
      { text: 'Snowflake 产品收入 +45%、连续四季加速，Databricks 年化收入同比至少 +80%：AI 已传导到数据消费', tab: 'middle', seg: 'data' },
      { text: '但 Snowflake 产品毛利率从 76% 降到 72.6%，全年指引降到 73.5%：收入在涨，过手的模型成本摊薄利润', tab: 'middle', seg: 'data' },
    ],
    counter: 'Snowflake 净收入留存回升到 129%，规模扩大后成本转嫁可能改善。',
    flip: 'Snowflake 下一季产品毛利率回到 74% 以上且收入增速 ≥40%，升偏多；毛利率低于 72.6% 或留存低于 125%，转偏空。',
  },
  {
    id: 'app', name: 'AI 应用', stance: '中性', votes: ['中性偏空', '中性', '中性'],
    reasons: [
      { text: 'Ramp 上为 AI 付费的企业占 56.8%，AI 占非薪酬支出从 0.77% 升到 5.35%，预算在扩大', tab: 'rivals' },
      { text: 'Token 成本下降是应用的毛利顺风，但企业 Token 花费最新一期 −10.6%，短期预算并非只涨不跌', tab: 'price' },
    ],
    counter: '按工作成果收费的应用可以绕开模型价格战；少数公司（如 Palantir 营收 +93%）已能独立兑现，但模块没有连续的应用收入数据。',
    flip: 'Ramp 连续两期花费负增长且用量增速低于 10%，转偏空；花费恢复正增长且采用率继续上升，升偏多。',
  },
]

export const COMPANIES: CompanyView[] = [
  // 芯片设计 / IP
  { code: 'NVDA', name: '英伟达', layer: 'chip', market: 'us', price: 138.81, base: 294, bear: 160, rating: '等待证据', reason: '资本开支 +84% 支撑需求；但 10-Q 推迟、自认内控重大缺陷，财报可信度成了主导变量', valuation: '旧模型锚点 9-29，未按下跌重估', falsify: '补交 10-Q 出现历史报表重述，或出口合规复查影响出货与回款，转回避', votes: ['等待证据', '等待证据', '等待证据'] },
  { code: 'AMD', name: 'AMD', layer: 'chip', market: 'us', price: 451.14, base: 500, bear: 180, rating: '观察', reason: '受益同一资本开支周期，第二供应商机会在扩大；TTM PE 96 倍', valuation: '旧模型锚点 9-29', falsify: '数据中心收入指引下调', votes: ['观察', '观察', '观察'] },
  { code: 'AVGO', name: '博通', layer: 'chip', market: 'us', price: 317.18, base: 400, bear: 228, rating: '持有', reason: '定制 ASIC 与网络直接受益云建设，旧页最新季营收 +85.5%；但赔率不到买入门槛', valuation: '旧模型锚点 9-29', falsify: 'AI 半导体收入指引下调或定制芯片大客户砍单', votes: ['持有', '持有', '观察'], ruling: '经营证据是这层最强之一，已有敞口可持有；R 不到 1，不加仓。' },
  { code: 'MRVL', name: 'Marvell', layer: 'chip', market: 'us', price: 151.91, rating: '观察', reason: '定制 ASIC 与光电互连受益，旧数据营收 +36%；TTM PE 95 倍，距 52 周高点 −54%', valuation: '无站内模型', falsify: '定制芯片量产延期或营收增速掉到 25% 以下', votes: ['观察', '观察', '观察'] },
  { code: 'ARM', name: 'Arm', layer: 'chip', market: 'adr', price: 161.39, base: 153.14, rating: '观察', reason: 'IP 授权受益算力扩张，但 TTM PE 185 倍，现价高于估值初稿的基准价', valuation: '估值初稿（12-04，未认证），只有基准价', falsify: 'GAAP 营业利润继续同比下滑', votes: ['观察', '等待证据', '观察'], ruling: '现价已高于初稿基准价，结论是上行不足，不是缺证据。' },
  { code: 'QCOM', name: '高通', layer: 'chip', market: 'us', price: 161.97, base: 172, bear: 98, rating: '观察', reason: '手机主业收缩（旧季营收 −4%），AI 传导弱于纯算力链', valuation: '旧模型锚点 9-29', falsify: '手机收入止跌且端侧 AI 授权带来可辨识增长（上调条件）', votes: ['观察', '观察', '观察'] },
  { code: 'CBRS', name: 'Cerebras', layer: 'chip', market: 'adr', price: 105.36, base: 124.1, bear: 36.4, rating: '等待证据', reason: '晶圆级推理芯片有差异化，收入 +74%；但营业利润率 −265%、客户集中，12-04 单日 −17.7%', valuation: '估值初稿（12-22，未认证），观点日之后补的', falsify: '下一份财报亏损与客户集中都不改善', votes: ['观察', '等待证据', '回避'], ruling: '观点日还没有估值模型，12-22 已补初稿，但赔率不够，公司也还没有自我造血的证据，仍标等待证据；它是作者持仓里证据最弱、尾部风险最高的一只。' },
  // 代工 / 设备 / EDA
  { code: 'TSM', name: '台积电', layer: 'fab', market: 'adr', price: 358.41, base: 514.48, bear: 286.13, rating: '观察', note: '优先重估', reason: '先进制程与封装是资本开支的必经环节；12-04 称晶圆已无余量、扩产卡在设备交货，客户当场要产能；距 52 周高点 −26%', valuation: '估值初稿（12-04，未认证）', falsify: '先进制程或封装扩产计划下调', votes: ['持有', '等待证据', '观察'], ruling: 'R 超过 2 但来自未认证的初稿，周期股还缺中周期盈利；列为优先重估，不直接升级。' },
  { code: 'ASML', name: 'ASML', layer: 'fab', market: 'adr', price: 1323.35, base: 1883.39, bear: 1067.14, rating: '观察', note: '优先重估', reason: '先进算力扩产受益；12-04 台积电 CEO 当众点名 ASML 等设备商交货不够、限制了它的扩产（中央社、CNBC 报道已核）', valuation: '估值初稿（12-04，未认证，只有一种方法）', falsify: 'EUV 订单或出货指引下调', votes: ['持有', '等待证据', '观察'], ruling: '同台积电：初稿只有一种估值方法，重估确认前不升级。' },
  { code: 'LRCX', name: '泛林', layer: 'fab', market: 'us', price: 196.5, base: 304, bear: 156, rating: '观察', note: '优先重估', reason: '旧页营收 +30%、净利 +32%，存储扩产利好刻蚀；12-04 也被台积电点名交货跟不上；距 52 周高点 −55%', valuation: '旧模型锚点 9-29，用的是周期高位盈利', falsify: '存储设备订单转为同比下降，或下季营收增速低于 20%', votes: ['观察', '等待证据', '买入'], ruling: 'R 最高的一家，但模型是 9-29 的周期高位盈利，股价此后跌了约四成；按中周期盈利重估后若仍 ≥2:1 再给买入。' },
  { code: 'KLAC', name: '科磊', layer: 'fab', market: 'us', price: 145.65, base: 184, bear: 106, rating: '观察', reason: '检测受益制程复杂化，营收 +15.2% 已回升', valuation: '旧模型锚点 9-29', falsify: '过程控制营收转为同比下降', votes: ['观察', '观察', '观察'] },
  { code: 'CDNS', name: '楷登电子', layer: 'fab', market: 'us', price: 292.62, base: 300, bear: 182, rating: '观察', reason: 'EDA 双寡头，营收 +24.2%、毛利率 85%，质量高', valuation: '旧模型锚点 9-29', falsify: '营收增速跌破 15%', votes: ['观察', '观察', '观察'] },
  { code: 'SNPS', name: '新思科技', layer: 'fab', market: 'us', price: 406.45, base: 408, bear: 216, rating: '等待证据', reason: '旧季 GAAP 利润含约 4 亿美元收购及处置相关净收益，并购后主营恢复待验证', valuation: '旧模型锚点 9-29，利润含一次性收益', falsify: '并购后同口径经营利润继续恶化', votes: ['观察', '等待证据', '等待证据'] },
  { code: 'INTC', name: '英特尔', layer: 'fab', market: 'us', price: 58.51, base: 99, bear: 58, rating: '回避', reason: 'Foundry 旧季营业亏损约 20.89 亿美元，代工反转未证实', valuation: '旧模型锚点 9-29', falsify: '外部代工收入增长且 Foundry 营业转正（上调条件）', votes: ['回避', '回避', '回避'] },
  // 存储
  { code: 'MU', name: '美光', layer: 'memory', market: 'us', price: 727.08, base: 720, bear: 240, rating: '观察', reason: '内存涨价与云资本开支共振；远期 PE 3.6 倍是周期高盈利信号，不是安全边际', valuation: '旧模型锚点 9-29，周期高位', falsify: '下一季下调收入或毛利率指引', votes: ['观察', '观察', '观察'] },
  // 网络 / 服务器
  { code: 'ANET', name: 'Arista', layer: 'network', market: 'us', price: 196.05, base: 224, bear: 119, rating: '观察', reason: '营收 +37.7%、净利率 40%，质量高；距 52 周高点只有 −10%', valuation: '旧模型锚点 9-29', falsify: '连续两季营收增速低于 25%', votes: ['观察', '观察', '持有'], ruling: '质量好但 R 只有 0.36，价格几乎没跌，观察。' },
  { code: 'DELL', name: '戴尔', layer: 'network', market: 'us', price: 355.17, base: 460, bear: 208, rating: '观察', reason: '旧季营收 +57.7%、净利 +255%；净资产为负，回款与现金转化要看', valuation: '旧模型锚点 9-29', falsify: 'AI 服务器增收而经营现金流同比转差', votes: ['观察', '观察', '观察'] },
  { code: 'SMCI', name: '超微电脑', layer: 'network', market: 'us', price: 24.53, base: 49.5, bear: 20, ratioUnreliable: true, rating: '观察', reason: '毛利率回到 17.5%，但全年经营现金大额流出', valuation: '旧模型锚点 9-29；质量与合规待核，比值不能直接用', falsify: '回款恶化或毛利率再掉回个位数', votes: ['观察', '等待证据', '观察'] },
  // 新兴算力云
  { code: 'CRWV', name: 'CoreWeave', layer: 'neocloud', market: 'ndx', price: 47.94, base: 96.67, bear: 19.35, rating: '回避', reason: '收入 +168%、积压 1325 亿美元，但旧季净利息 6.4 亿美元高于调整后营业利润 1.28 亿；有「债券按垃圾债交易」的报道（标题）', valuation: '旧模型锚点 10-06（情景价按当时的 +5.4% / −78.9% 换算）', falsify: '调整后营业利润持续覆盖净利息（上调条件）', votes: ['回避', '回避', '回避'] },
  { code: 'NBIS', name: 'Nebius', layer: 'neocloud', market: 'ndx', price: 101.65, base: 196.9, bear: 36.73, rating: '观察', reason: '收入 +571%、ARR 64 亿美元，但 2027 年资本开支 400–450 亿美元，资金来源待核', valuation: '旧模型锚点 10-06（情景价按当时的 −21.2% / −85.3% 换算）', falsify: '投产或收入指引再次下调', votes: ['观察', '等待证据', '观察'] },
  // 大型云与模型持有方
  { code: 'MSFT', name: '微软', layer: 'cloud', market: 'us', price: 450, base: 580, bear: 385, rating: '持有', note: '接近买入门槛', reason: 'Azure +48%、商业 RPO 6770 亿美元、Foundry 收入翻三倍，且称 Token 定价高于预期', valuation: '旧模型锚点 9-29', falsify: '1 月底季报 Azure 增速低于 40% 或 RPO 环比下降', votes: ['持有', '持有', '买入'], ruling: '旧模型下恰好 2:1，业务自 9 月起更强，但 OpenAI 收入持平让积压订单的回款风险上升；1 月底季报 Azure ≥40% 且 RPO 不降，再升买入。' },
  { code: 'GOOGL', name: 'Alphabet', layer: 'cloud', market: 'us', price: 285.39, rating: '持有', reason: 'Google Cloud +103%、营业利润率约 36%，API 每分钟 Token 环比 +45%，自有 TPU：模块里证据最强的平台', valuation: '无站内模型；TTM PE 14.9 低于远期 18.7，含投资收益，需拆', falsify: '云增速跌到 60% 以下或利润率明显回落', votes: ['持有', '观察', '持有'], ruling: '模块的需求证据（Token 量、API、云增速）都指向它，持有；没有模型，不给买入。' },
  { code: 'AMZN', name: '亚马逊', layer: 'cloud', market: 'us', price: 254.52, base: 256.5, bear: 165, rating: '观察', reason: 'AWS +39%、利润率约 39%、积压 5780 亿美元；但年度资本开支约 2200 亿美元，回报要求最高', valuation: '旧模型锚点 9-23（情景价按当时的 +2.9% / −33.8% 换算）', falsify: 'AWS 利润率跌破约 35% 的常态下沿且资本开支不减', votes: ['持有', '观察', '持有'], ruling: '业务在加速，但旧模型在现价几乎没有上行空间，资本开支相对收入最激进，观察。' },
  { code: 'META', name: 'Meta', layer: 'cloud', market: 'us', price: 625.7, rating: '观察', reason: '三季度资本开支 349 亿美元、全年指引约 1400 亿，靠广告效率变现，AI 收入是间接的', valuation: '无站内模型', falsify: '广告增速回落且自由现金流同比下滑', votes: ['观察', '持有', '观察'] },
  { code: 'ORCL', name: '甲骨文', layer: 'cloud', market: 'us', price: 97.52, base: 150, bear: 70, rating: '等待证据', reason: 'OCI +121%、RPO 6640 亿美元，但毛利率降了 7.3 个百分点，OpenAI 收入持平的报道已拖累股价', valuation: '旧模型锚点 9-29；现金流与债务未核', falsify: '12 月中旬季报 RPO 环比下降或自由现金流继续恶化', votes: ['等待证据', '等待证据', '等待证据'] },
  // 模型公司
  { code: 'ANT', name: 'Anthropic', layer: 'model', price: 126, rating: '等待证据', reason: '年化 810 亿美元仍在增长，但环比放慢、算力成本占收入 58%、三季度 GAAP 营业利润 −5.7 亿美元', valuation: '无站内模型（11-19 上市，发行价 83 美元）', falsify: '上市后首份季报环比增速再大幅放缓，或调整后营业利润率低于 15%', votes: ['观察', '等待证据', '等待证据'] },
  { code: 'OpenAI', name: 'OpenAI（未上市）', layer: 'model', rating: '等待证据', reason: '年化约 500 亿美元两个月持平（报道，有异议），三季度营业利润约 −135 亿美元；间接敞口在微软、甲骨文、CoreWeave', valuation: '未上市', falsify: '12 月年化收入仍约 500 亿且现金消耗继续上修', votes: ['回避', '等待证据', '等待证据'] },
  // 数据 / 中间层
  { code: 'SNOW', name: 'Snowflake', layer: 'data', rating: '观察', reason: '产品收入 +45%、净收入留存 129%；产品毛利率被 AI 摊薄到 72.6%', valuation: '无站内模型，底稿缺现价', falsify: '产品毛利率低于 72.6% 或留存低于 125%', votes: ['观察', '等待证据', '观察'] },
  { code: 'MDB', name: 'MongoDB', layer: 'data', rating: '等待证据', reason: '数据层受益有行业证据，但模块没有它自己的 AI 传导数据', valuation: '无站内模型，底稿缺现价', falsify: '财报不能证明 AI 工作负载带动消费', votes: ['观察', '等待证据', '等待证据'] },
  { code: 'DDOG', name: 'Datadog', layer: 'data', market: 'us', price: 186.54, base: 261, bear: 115, rating: '观察', reason: '营收 +35.6%、自由现金流真实；AI 可观测性的利润贡献待验证', valuation: '旧模型锚点 9-29', falsify: '营收增速低于 25% 或自由现金流率下滑', votes: ['观察', '观察', '观察'] },
  // AI 应用
  { code: 'PLTR', name: 'Palantir', layer: 'app', market: 'us', price: 177.92, rating: '观察', reason: '旧数据营收 +93%、毛利率 85%，AIP 是少数能独立兑现的应用；TTM PE 119 倍、远期 70 倍', valuation: '无站内模型；站内旧触发条件是 PE 回到 80 倍以下', falsify: '美国商业收入增速明显回落且营业利润率下降', votes: ['观察', '观察', '观察'] },
  { code: 'NOW', name: 'ServiceNow', layer: 'app', market: 'us', price: 84.46, base: 114, bear: 56, rating: '观察', reason: '营收 +24%，但毛利率四个季度从 77.3% 降到 70.7%、净利 −22.6%', valuation: '旧模型锚点 9-29', falsify: '毛利率继续下降且付费 AI 没有带动续约扩张', votes: ['观察', '观察', '观察'] },
  { code: 'CRM', name: 'Salesforce', layer: 'app', market: 'us', price: 180.23, base: 216, bear: 119, rating: '观察', reason: 'PE 16.5 倍不高，但负债占资产从 37% 升到 65%，最新季利润含一次性', valuation: '旧模型锚点 9-29', falsify: '正常化利润下降且杠杆继续升高', votes: ['观察', '观察', '观察'] },
  { code: 'ADBE', name: 'Adobe', layer: 'app', market: 'us', price: 218.6, base: 273, bear: 175, rating: '观察', reason: 'TTM PE 12 倍最便宜，但营收 +12.9%、净利只有 +3.1%，便宜有原因', valuation: '旧模型锚点 9-29', falsify: '净利增速持续低于收入且净利率再降', votes: ['观察', '观察', '观察'] },
  { code: 'APP', name: 'AppLovin', layer: 'app', market: 'us', price: 387.49, rating: '观察', reason: '广告优化受益 AI 工具链，模块没有它的 AI 财务传导数据', valuation: '无站内模型', falsify: '广告收入与利润率同时走弱', votes: ['观察', '观察', '等待证据'] },
  { code: 'PANW', name: '派拓网络', layer: 'app', market: 'us', price: 466.61, base: 391, bear: 205, rating: '观察', reason: '营收 +34%，但 GAAP 由盈转亏；现价距 52 周高点只有 −2%', valuation: '旧模型锚点 9-29', falsify: 'GAAP 亏损延续且估值不降', votes: ['观察', '观察', '回避'], ruling: '上行不足、不加仓；但没有经营恶化的证据，不到回避。' },
  { code: 'CRWD', name: 'CrowdStrike', layer: 'app', market: 'us', price: 267.31, base: 226, bear: 105, rating: '观察', reason: '营收 +25.8%，GAAP 利润极薄，市销率约 50 倍', valuation: '旧模型锚点 9-29', falsify: '增速降到 20% 以下或再度亏损', votes: ['观察', '观察', '回避'], ruling: '同派拓网络：估值贵但经营没有恶化，观察。' },
]

export type ValKind = 'none' | 'below' | 'near' | 'above' | 'r'
export interface Valuation { kind: ValKind; r?: number }

/**
 * 按某个价格看旧模型：R =（基准 − 现价）÷（现价 − 悲观），只在悲观 < 现价 < 基准时有效；
 * 跌破悲观价 = 旧下行情景失效；现价离悲观价不到 2% 时比值失真；只有基准价时只判断是否上行不足。
 */
export function valuationAt(c: Pick<CompanyView, 'base' | 'bear'>, price: number | undefined): Valuation {
  if (c.base === undefined || price === undefined || !(price > 0)) return { kind: 'none' }
  if (price >= c.base) return { kind: 'above' }
  if (c.bear === undefined) return { kind: 'none' }
  if (price <= c.bear) return { kind: 'below' }
  if ((price - c.bear) / price < 0.02) return { kind: 'near' }
  return { kind: 'r', r: (c.base - price) / (price - c.bear) }
}

/** 估值状态的一句话 */
export function valuationText(c: Pick<CompanyView, 'base' | 'bear'>, v: Valuation): string {
  switch (v.kind) {
    case 'below': return `跌破旧悲观价 ${c.bear}：旧模型失效，需重估`
    case 'near': return `贴近旧悲观价 ${c.bear}：比值失真，需重估`
    case 'above': return `上行不足（旧基准 ${c.base}）`
    case 'r': return `R ${v.r!.toFixed(2)}:1`
    default: return c.base === undefined ? '无站内模型' : '只有基准价，算不出比值'
  }
}

/** 站内个股页地址；公司库没有收录返回 undefined */
export const detailHref = (c: Pick<CompanyView, 'market' | 'code'>): string | undefined => c.market ? `/research-notes/${c.market}/${c.code}` : undefined

/** 同一公司的另一类股：作者持 GOOG（C 类），本页公司库记 GOOGL（A 类），按同一家算 */
const SAME_ISSUER: Record<string, string> = { GOOGL: 'GOOG' }
const ownerLine = (code: string) => OWNER_LINES.find(l => l.code === code || l.code === SAME_ISSUER[code])

/** 作者实盘持有的代码（读 ownerPortfolio，不在这里另写一份；GOOG 持仓也标到 GOOGL 上） */
export const OWNER_CODES: ReadonlySet<string> = new Set([
  ...OWNER_LINES.map(l => l.code),
  ...Object.keys(SAME_ISSUER).filter(c => ownerLine(c)),
])

/** 作者在某只上的目标仓位（%），未持有返回 undefined */
export const ownerTarget = (code: string): number | undefined => ownerLine(code)?.target

/** 三方意见与裁决不同的公司 */
export const disputed = (list = COMPANIES): CompanyView[] => list.filter(c => c.votes.some(v => v !== c.rating))

export interface CalendarItem { when: string; what: string; changes: string }
export const CALENDAR: CalendarItem[] = [
  { when: '约 12-09', what: '英伟达 10-Q 延展期截止（12b-25 规则：原截止日后 5 个日历日）', changes: '按期补交且无重述：英伟达重估、可转观察；逾期或重述：转回避' },
  { when: '12-10', what: '黄仁勋出席众议院情报委员会闭门听证', changes: '闭门，公开信息可能有限；只有带来可核实的新财务事实才改评级' },
  { when: '12 月中旬', what: 'Oracle 季报：RPO 与 OCI 增速', changes: 'RPO 环比下降：大型云与新兴云更谨慎' },
  { when: '12 月', what: 'Ramp 下一期 Tokenomics；OpenAI 12 月年化收入', changes: '花费恢复正增长、OpenAI 重新增长：模型层与应用层上修' },
  { when: '2027-01 底', what: '微软、Alphabet 季报与 2027 年资本开支措辞', changes: 'Azure ≥40% 且 RPO 不降：微软升买入；资本开支「不增长」：芯片层降中性' },
  { when: '待公告', what: 'Anthropic 上市后首份季报', changes: '环比 ≥30%、利润率回升：模型层升中性' },
]

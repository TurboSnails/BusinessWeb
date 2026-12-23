// 选股漏斗：把站内「产业格局 → 主题研究 → 公司研究 → 国家队持仓 → 研究筛出 → 我的候选」串成一条可执行的流程。
// 选股标准：好公司 + 合理价格。不设盈亏比硬门槛；其余数字来自站内已有规则（护城河通过率、主动额度上限）。

import { COOLING_RULE, SINGLE_CAP, TOO_EXPENSIVE, WRONG_EXIT } from './decisionLines'

export interface ScreeningGate {
  id: string
  step: string
  title: string
  /** 主入口（站内路径） */
  to: string
  link: string
  /** 谁定的：林奇（节奏与分类）/ 巴菲特（质地与边界）/ 辅助 */
  lens: '周期' | '巴菲特' | '林奇' | '辅助' | '纪律'
  question: string
  actions: string[]
  pass: string
  out: string
}

export const SCREENING_GATES: ScreeningGate[] = [
  {
    id: 'cycle',
    step: '0',
    title: '周期定位：先看风向，再选类型',
    to: '/monitor',
    link: '宏观温度',
    lens: '周期',
    question: '现在是增长与通胀的哪个象限？债务周期走到哪里？',
    actions: ['看下方自动读数：增长、通胀各自的方向，以及对应象限', '按象限的历史倾向，决定这一轮先找哪几类公司、对哪几类更谨慎', '风险仪表盘阶段在「预警」及以上时，漏斗照常跑，但暂停新增主动持仓'],
    pass: '周期只决定「先找哪一类」和「有多谨慎」，不决定买不买；信号分歧时不做倾斜，按常态走',
    out: '本轮优先类型 + 谨慎类型'
  },
  {
    id: 'industry',
    step: '1',
    title: '产业格局：先划能力圈',
    to: '/industry-landscape',
    link: '产业格局',
    lens: '巴菲特',
    question: '谁在付钱？单位经济账算得过来吗？十年后这个行业还在吗？',
    actions: ['只在能说清赚钱机制的产业里选 2 到 3 个重点看', '看不懂的产业直接跳过，不因为热度补课', '读一页纸主题研究卡，记下产业链里谁掌握定价权'],
    pass: '能用两句话讲清行业怎么赚钱、谁拿走大头',
    out: '2 到 3 个重点产业'
  },
  {
    id: 'theme',
    step: '2',
    title: '主题研究：找主导变量',
    to: '/future-trends',
    link: '主题研究',
    lens: '林奇',
    question: '未来 2 到 4 个季度，什么变量在推动这条产业链？',
    actions: ['在重点产业的主题里，只看「优先候选」和「备选」两档', '写下 2 到 3 个主导变量（渗透率、价格、库存、订单），以及对应的披露日期', '同一条产业链只保留产业链位置最好的 1 到 2 家'],
    pass: '主导变量可以在下一次财报或公告里被验证',
    out: '带验证日期的产业链清单'
  },
  {
    id: 'company',
    step: '3',
    title: '公司研究：分类定位 + 好公司体检',
    to: '/research-notes',
    link: '公司研究（林奇分类）',
    lens: '林奇',
    question: '它是林奇六类里的哪一类？按这一类的标准，它是好公司吗？',
    actions: ['先定类型：周期 / 困境反转 / 资产 / 快速增长 / 稳健 / 缓慢增长（强周期行业先归周期，不看 PEG）', '先过共同底线（下表第一块），再按类型对照「好公司」标准（下表第二块）', '看公司页的核验日期：分类或护城河「核验日期缺失」的，先补核再下结论'],
    pass: '过共同底线，且满足本类型的好公司标准；护城河「证据不足」不等于不是好公司，但要写明用什么证据代替',
    out: '一句话分类结论 + 主导变量'
  },
  {
    id: 'national',
    step: '4',
    title: '国家队持仓：只做确认，不做理由',
    to: '/invest/national-team',
    link: '国家队持仓',
    lens: '辅助',
    question: '汇金、证金、社保的新增或加仓，和你已经选出的公司重合吗？',
    actions: ['只对 A 股使用：在个股页筛「新增」，与第 3 步的公司求交集', '重合的公司在备注里记一笔，作为同分时的排序加分', '没有重合不扣分；有新增但没过第 3 步的，不补进来'],
    pass: '仅作交叉验证。持仓数据按季度披露，有滞后，不能当成买入时点',
    out: '重合标记（加分项）'
  },
  {
    id: 'price',
    step: '5',
    title: '研究筛出：价格闸门',
    to: '/candidates?tab=research',
    link: '候选池 · 研究筛出',
    lens: '巴菲特',
    question: '按它这一类的标准，现在的价格合理吗？',
    actions: ['合理价格有三层：公司页「同类关注度」不是低（按类型比，见下表第三列）；研究筛出标为「满足情景门槛」；再用 DCF 复核——在个股页的「快速 DCF」填七项，或去完整 DCF 页，安全边际 ≥0 才算价格站得住，≥20% 更稳', '「其余入围公司」逐项复核缺失数据、价格与经营假设', '达到情景门槛后仍需检查风险，先看页面上的硬伤提示（现金流弱于利润、指引下调等）'],
    pass: '同类关注度为中或高，在「满足情景门槛」档，DCF 安全边际 ≥0（没算过的先算），没有未解释的硬伤',
    out: '加入「我的候选」'
  },
  {
    id: 'mine',
    step: '6',
    title: '我的候选：写条件，再执行',
    to: '/candidates',
    link: '我的候选',
    lens: '纪律',
    question: '什么价格、什么事件，我会买入或放弃？',
    actions: ['备注必写三项：林奇类型、主导变量、什么事件算逻辑证伪', '点「估值」「DCF」确认什么价格算合理，写下等待的价格；候选池和公司研究的「综合分类」都能按 DCF 安全边际筛选', `买入前走一遍「投资分析流程」里的 13 道门槛；${SINGLE_CAP}；${COOLING_RULE}`],
    pass: '备注三项写全，估值已做，仓位在额度内',
    out: '带条件的待执行清单'
  },
  {
    id: 'hold',
    step: '7',
    title: '持有与复核：兑现、证伪、降级',
    to: '/candidates',
    link: '我的候选',
    lens: '纪律',
    question: '买入时写下的逻辑，这一季还成立吗？',
    actions: ['每个财报季对照主导变量：兑现则继续持有，没兑现则降级回观察', `长线涨到「合理价格」上沿：${TOO_EXPENSIVE}；波段按事先写好的价格兑现`, `备注里的证伪事件一旦出现：${WRONG_EXIT}。周期象限切换时，重看谨慎类型的持仓`],
    pass: '每季度复核一次并写下结论：继续 / 降级 / 退出',
    out: '复核记录（回到年度复盘的材料）'
  }
]

export interface DisciplineRule { title: string; detail: string }

export const SCREENING_DISCIPLINE: DisciplineRule[] = [
  { title: '风险阶段先于选股', detail: '观察盘宏观阶段为「预警」及以上时，暂停新增主动持仓；漏斗照常跑，只是不下单。' },
  { title: '逻辑证伪先减半', detail: `${WRONG_EXIT}。不用「改做长线」来解释亏损。` },
  { title: '每季度复核一次', detail: '财报季对照主导变量：兑现则继续，没兑现则降级回观察。看十年是眼光，不是不复核的理由。' },
  { title: '放弃看不懂的高赔率', detail: '宁可错过百倍股，也不进入需要同时承受很多个归零的赌局。找不到合格机会，主动额度就留空。' },
]

/** 好公司的共同底线：任何类型都要过。来自公司研究页护城河体检的六项财务证据。 */
export const GOOD_COMPANY_BASELINE: string[] = [
  '盈利持续：三个 TTM 窗口利润全为正，未萎缩，回撤不超过 30%',
  '财务稳健：资产负债率与流动比率在可控范围，撑得过一轮寒冬',
  '看得懂：能说清谁在付钱（第 1 关的能力圈）',
  '没有未解释的硬伤：现金流弱于利润、指引连续下调、转让价与现价口径冲突等',
]

export interface TypeStandard { type: string; good: string; price: string }

/** 按林奇类型分别回答「什么算好公司」与「什么算合理价格」。口径与公司研究页「分组规则」一致。 */
export const GOOD_COMPANY_BY_TYPE: TypeStandard[] = [
  { type: '快速增长型', good: '有效增速 ≥20% 且营收增速 ≥10%，增长可复制；资本回报与定价权没有恶化', price: 'PEG：<1 为高，1 到 1.5 为中；增速按 50% 封顶' },
  { type: '稳健型', good: '有效增速 8% 到 20%；ROE 三年持续 ≥15%，毛利稳定；用于底仓则再过核心白马三条', price: 'PE：≤15 为高，≤22 为中' },
  { type: '缓慢增长型', good: '护城河达窄以上，现金流稳定，愿意分红；增长慢本身不是问题；用于底仓则再过核心白马三条', price: '只在低 PE 或高股息时给「中」，其余不算合理' },
  { type: '周期型', good: '行业龙头，财务稳健，撑得过下行；不用护城河衡量', price: '看盈利位置：三年高位一律不合理（低 PE 往往是顶部）；刚从低位回升为中' },
  { type: '困境反转型', good: '现金与杠杆撑得过去，最近季度已改善，拐点有可验证的变量', price: '看杠杆与最近季度是否改善，不看历史 PE' },
  { type: '资产型', good: '资产质量可核实，PB 折价不是因为资产在贬值', price: 'PB 折价（PB <1 的非金融股、REIT）' },
]

export interface CoreCriterion { name: string; rule: string; check: string }

/** 核心白马档（稳健型、缓慢增长型，适合底仓和长期持有）：三条全过，一项不过就放弃。 */
export const CORE_QUALITY: CoreCriterion[] = [
  { name: '资本回报稳定', rule: '过去 10 年 ROE 稳定在 15% 以上', check: '站内目前只有 3 年 ROE，可作初筛；10 年记录需人工核对年报' },
  { name: '管理层长期持股不减持', rule: '管理层长期持股，近年没有持续减持', check: '站内没有该字段，需人工查持股与增减持公告' },
  { name: '难以复制的护城河', rule: '品牌、网络效应、转换成本或规模壁垒，对手花钱也追不上', check: '站内「宽/窄护城河迹象」只检验财务痕迹，作参考；是否真有护城河由你判断' },
]
export interface QuadrantTilt { key: 'upDown' | 'upUp' | 'downDown' | 'downUp'; favor: string; careful: string; action: string }

/** 增长 × 通胀四象限对应的选股倾向。历史上的倾向，不是预测。 */
export const QUADRANT_TILTS: QuadrantTilt[] = [
  { key: 'upDown', favor: '快速增长型、稳健型', careful: '无特别回避；仍看价格', action: '按常态节奏，主动额度按研究进度使用' },
  { key: 'upUp', favor: '周期型、资产型、有定价权的公司', careful: '高估值长久期成长（利率压力）', action: '周期股只看盈利位置，三年高位不追' },
  { key: 'downDown', favor: '稳健型、高股息的缓慢增长型', careful: '周期型（盈利下滑）', action: '收紧「财务稳健」；困境反转型等数据确认拐点后再试仓' },
  { key: 'downUp', favor: '核心白马、有定价权且现金流扎实的公司、资产型', careful: '高杠杆、成本传不出去的公司、周期型', action: '暂停新增主动；现金流弱于利润一票否决' },
]

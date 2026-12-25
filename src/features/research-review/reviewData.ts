// /invest/review「复盘：还要补什么」的内容（2026-12-08 会话里的两轮评估整理成页）。
// 只是建议清单：不改任何规则、持仓或研究结论；做不做、先做哪个由作者定。
// 台账类数字（LEDGER_SNAPSHOT）与下方评估是 2026-12-08 的作者存档（LEDGER.md 登记 143 条）；
// 持仓集中度（ownerExposure）不是存档：它按 ownerPortfolio（ownerAllocation.json）的当前模拟建仓现算，时点见 OWNER_EXPOSURE_AS_OF。
import { OWNER_CAPITAL_USD, OWNER_ENTRY, OWNER_LINES } from '../investment-plan/ownerPortfolio'

export const REVIEW_AS_OF = '2026-12-08'
/** 集中度读数所依据的模拟组合数据时点（ownerAllocation.json 的 asOf 日期），与 REVIEW_AS_OF 不是同一天 */
export const OWNER_EXPOSURE_AS_OF = OWNER_ENTRY.asOf.slice(0, 10)

/** 台账快照（docs/research/LEDGER.md「检验记录」表，2026-12-08） */
export const LEDGER_SNAPSHOT = {
  entries: 143,
  firstDate: '2026-11-15',
  lastDate: '2026-12-08',
  /** 登记日期为 11-30 的条目 */
  onBusiestDay: 47,
  /** B-3 锁箱里列着的前推 / 影子记录（含 v2.2 月度冻结、VT3、A 股 ETF、板块轮动与防守倾斜影子、基本面量化快照） */
  forwardRecords: 19,
  /** 目标改过几次：11-25 降波动 → 11-28 年化优先 → 11-30 回撤 ≤ 25% → 12-06 年化多出 > 回撤多出 */
  objectiveChanges: 4,
} as const

export type Exposure = { aiTagged: number; crypto: number; topTwo: number }

/** 按建仓成本算的集中度（%，占本金）：AI 包含芯片、云和医疗应用 */
export function ownerExposure(lines = OWNER_LINES, capital = OWNER_CAPITAL_USD): Exposure {
  const pct = (xs: readonly { costUsd: string }[]): number => Math.round(xs.reduce((s, l) => s + Number(l.costUsd), 0) / capital * 1000) / 10
  const ai = lines.filter(l => l.theme.startsWith('AI趋势') || l.theme === 'AI 医疗应用')
  const top = [...lines].sort((a, b) => Number(b.costUsd) - Number(a.costUsd)).slice(0, 2)
  return {
    aiTagged: pct(ai),
    crypto: pct(lines.filter(l => l.kind === 'crypto')),
    topTwo: pct(top),
  }
}

export type Finding = {
  id: string
  title: string
  /** 现在的情况（有出处的事实） */
  facts: string[]
  /** 建议怎么做 */
  actions: string[]
  tone: 'danger' | 'warn' | 'info'
}

/** 投资人视角：真钱这一侧缺什么 */
export const INVESTOR_FINDINGS: Finding[] = [
  {
    id: 'tax',
    title: '税、遗产税、汇率：项目里完全没有，金额影响却最大',
    tone: 'danger',
    facts: [
      '非美国人直接持有美国股票 / ETF，美国遗产税免征额只有 6 万美元，超出部分最高 40%。现在约 10 万美元美股已超过；计划买的 DBMF、KMLM 也是美国资产（BTC 不是）。',
      '中国个税：境外股票转让所得、股息按 20% 计；2025 年起多地税务局按 CRS 交换信息通知补税。美股股息另有 10% 预扣（中美税收协定，需交 W-8BEN）。',
      '所有策略门槛（年化多出 > 回撤多出、年化最多少 1 个百分点）都是税前算的。择时、再平衡类规则会频繁实现收益，按 20% 计税后，和买入持有的排名可能倒过来。',
      '开支是人民币，收益目前只有美元口径。',
    ],
    actions: [
      '加一个「税后、人民币口径」视图：每条采用的规则旁标税后年化（按每年实现收益 × 20% 粗算）。',
      '遗产税提示：列出美国资产合计与 6 万美元的差距；可选做法是换成爱尔兰注册的同类 UCITS ETF，或调整持有结构——具体以专业税务意见为准。',
      '需要你提供：券商与开户地、是否已在国内申报境外所得。',
    ],
  },
  {
    id: 'thesis',
    title: '每只持仓缺「为什么买、什么情况卖」',
    tone: 'warn',
    facts: [
      '原组合评估时，站内 2026 计划写着「买入前写好证伪条件」，但 ownerPortfolio.ts 的 13 只只有主题、档位和目标比例，没有买入理由、证伪条件和复查日。',
      'CBRS、RKLB、PLTR、SOFI 这类高波动股跌 40% 时，当时没有事先写好的判断依据。',
      'CBRS 若为近期上市新股，限售股解禁日没有跟踪。',
    ],
    actions: [
      '每只补三栏：买入理由（一句话）、证伪条件（可核对的事实，如连续两季营收增速低于 X）、下次复查日（财报后一周）。由我起草，你改。',
      '把财报日接到持仓表，财报后提示复查。',
    ],
  },
  {
    id: 'theme-cap',
    title: '旧组合复盘中，细分标签掩盖了共同风险',
    tone: 'warn',
    facts: [
      '当时 AVGO、CBRS、META、PANW、PLTR 分属芯片、应用、安全等细分主题，仍可能受同一因素影响。当前模拟组合按仓位独立分配，分类只做汇总。',
      'BTC 在风险偏好下降时通常和纳指一起跌，分散效果有限。',
      '已有目标比例，但没写偏离多少才调：CBRS 一度漂到约 16.3%（目标 14%，见 ownerPortfolio.ts 注释）。',
    ],
    actions: [
      '对照 AI 相关持仓、高波动持仓和加密资产各自的合计占比。',
      '按风险贡献看仓位，而不只看资金占比（项目里已有协方差，可直接复用）。',
      '写再平衡区间：例如偏离目标 1/3 以上，或每季度末，才调。',
    ],
  },
  {
    id: 'ledger',
    title: '缺一张「总账」：四个资金池 + 家庭其他资产',
    tone: 'info',
    facts: [
      '四条规则各管一个池子：美股股票比例（v2.2）、可转债双低 5–10%、管理期货 15%、A 股宽基 ETF。',
      '可转债、管理期货、A 股 ETF 三条都还没建仓，也没有带日期的建仓计划。',
      '家庭现金、房产、负债、未来大额支出不在任何一页上；备用金按项目规则必须填真实开支，不能估。',
    ],
    actions: [
      '一页总账：各池目标与实际金额、币种、合计占家庭资产比例。',
      '给三条未建仓规则各写一行建仓日程（可转债按 2–3 个月分批）。',
    ],
  },
]

/** 研究者视角：方向、深度、广度、执行 */
export const RESEARCH_FINDINGS: Finding[] = [
  {
    id: 'direction',
    title: '方向：研究集中在指数择时，真钱在主题个股',
    tone: 'danger',
    facts: [
      '143 条登记里约八成是指数层面的择时、轮动、防守与多资产配置；自己的结论已说明收益递减：v2.2 相对基准 p 约 0.05（L-010），按 86 次挑选校正后 DSR 0.40（L-028），估值、情绪、日历、期权读数几乎全不通过。',
      '当时的账户约 98% 在 13 只美股和 BTC 上，而「挑主题、挑个股、什么时候卖」几乎没检验过：只有 L-006 五只股票再平衡和一份仓位来源整理（position-sizing-2026-12-02）。',
    ],
    actions: [
      '持仓对照报告（描述性，不占试验预算）：拿下面「文献」里四组证据逐只对照现有持仓。',
      '为个股卖出 / 减仓规则写一份预注册（例如：跌破买入理由、相对行业落后 X、或单只超过上限），用美股研究池检验。',
    ],
  },
  {
    id: 'depth',
    title: '深度：速度太快，已采用的规则缺落地研究',
    tone: 'warn',
    facts: [
      `${LEDGER_SNAPSHOT.entries} 条登记集中在 ${LEDGER_SNAPSHOT.firstDate} 至 ${LEDGER_SNAPSHOT.lastDate} 这 24 天，11-30 一天就有约 ${LEDGER_SNAPSHOT.onBusiestDay} 条；多数研究一天内完成预注册、回测、第二实现，留给机制和失败场景的时间很少。`,
      '管理期货回测用 AQR 指数，实盘是 DBMF、KMLM：跟踪差、费用、近几年回撤没比过。',
      '可转债双低：信用 / 退市风险（如 2024 年转债暴跌）没单独拆开。',
      'v2.2：2020 年那种 V 型反弹里按规则降仓，执行上能不能扛住，没有写过。',
    ],
    actions: [
      '给四条采用的规则各写一页「失效手册」：什么环境会失效、失效时长什么样、出现什么就停用。',
      '落地核对：DBMF / KMLM 对 SG CTA 与 AQR 指数的跟踪；转债按评级 / 剩余规模拆开看历史回撤。',
    ],
  },
  {
    id: 'breadth',
    title: '广度：发散过头，目标一直在变',
    tone: 'warn',
    facts: [
      '涨停、主力痕迹（L-143）、死猫跳、开盘啦情绪这类短线课题与「不盯盘、不预测」冲突，结论也几乎都是不通过。',
      `研究目标两周内改了 ${LEDGER_SNAPSHOT.objectiveChanges} 次（11-25 降波动 → 11-28 年化优先 → 11-30 回撤 ≤ 25% → 12-06 年化多出 > 回撤多出），不少预注册按旧目标写，又要整体重算（L-142）。`,
      '看完结果后要求的变体不少（L-024、L-025、L-120、L-121、L-068→L-069）；台账都标了探索，但又从探索格建了前推记录（L-138、L-139、L-140），等于把未来的干净数据也摊薄了。',
      `前推 / 影子记录约 ${LEDGER_SNAPSHOT.forwardRecords} 条：按 5% 显著性，到 2029 年碰巧通过一两条很正常；自己的检验力分析也写了「36 个月里有没有遇到一次大跌基本决定结论」。`,
    ],
    actions: [
      '写一页研究章程：目标锁 12 个月（只有人生阶段变化才改）；只研究能改变现有资金池决策的题目；看到结果后要求的变体一律不再建前推记录。',
      '前推记录分主次：指定 3 条主记录，判定时按 Holm 校正；其余只描述、不当证据。',
    ],
  },
  {
    id: 'execution',
    title: '执行：研究比执行快得多，复核人都是 AI',
    tone: 'info',
    facts: [
      '12-07 采用的四条里，可转债、管理期货、A 股 ETF 三条还没建仓。',
      '所有独立复核都由 AI 执行器完成，评审人彼此高度相关；TODO 里「请懂量化的人复核 L-038 / L-043 / L-045 与 L-028」一直没做。',
    ],
    actions: [
      '接下来三个月不开新研究，先把采用的规则建仓执行，记录实际成交价和规则价的差。',
      '找一位真人做一次外部复核（优先 v2.2 与已通过的 3–4 条）。',
    ],
  },
]

export type RoadmapItem = {
  rank: number
  title: string
  why: string
  effort: string
  /** 需要作者本人做的事；没有就写「不用」 */
  needsYou: string
}

/** 建议顺序 */
export const ROADMAP: RoadmapItem[] = [
  { rank: 1, title: '研究章程 + 目标锁定 12 个月', why: '后面所有研究都按它判，先定规矩', effort: '半天', needsYou: '确认目标和章程条款' },
  { rank: 2, title: '税后、人民币口径视图 + 遗产税提示', why: '金额影响最大，现在完全空白', effort: '1 天', needsYou: '告诉我券商 / 开户地、是否已申报' },
  { rank: 3, title: '持仓三栏：买入理由、证伪条件、复查日；大类主题汇总、再平衡区间', why: '集中持仓的配套纪律，工作量小', effort: '半天到 1 天', needsYou: '改我起草的理由和证伪条件' },
  { rank: 4, title: '持仓对照报告（主题 / 新股 / 高波动 / 少数股贡献全部收益）', why: '唯一直接对着主要资金的研究空白', effort: '1–2 天', needsYou: '不用' },
  { rank: 5, title: '四条采用规则的失效手册 + 落地核对', why: '用之前知道它什么时候会坏', effort: '1–2 天', needsYou: '不用' },
  { rank: 6, title: '前推记录分主次 + 统一记分板', why: '不让 2029 年的偶然通过被当成证据', effort: '半天', needsYou: '同意主记录名单' },
  { rank: 7, title: '数据源清点：每个数据源服务哪个决策', why: '不改变决策的信息只剩诱惑和维护成本', effort: '半天', needsYou: '决定下线哪些' },
  { rank: 8, title: '一页总账 + 三条未建仓规则的建仓日程', why: '把四个池子和家庭资产放在一起看', effort: '半天', needsYou: '填家庭其他资产和真实开支' },
]

/** 上面 8 件事现在做到哪了：只写站内能核对到的，没做的照实写 */
export const PROGRESS_AS_OF = '2026-12-24'
export type Progress = { what: string; state: 'done' | 'part' | 'todo'; now: string; to?: string; link?: string }
export const PROGRESS: readonly Progress[] = [
  { what: '每只持仓写清为什么买、什么时候卖', state: 'done', now: '10 只都写了，什么情况算看错也写成了数字。', to: '/invest/my-plan#ip-owner-books-title', link: '作者的模拟持仓' },
  { what: '一笔钱怎么分、每一笔买多少', state: 'done', now: '分法 12-22 定好了，填上金额就能算出每一笔。还没开始买。', to: '/invest/my-rules', link: '我的策略' },
  { what: '每个策略什么时候算不灵了', state: 'done', now: '23 个策略都在盯，变差会提醒。', to: '/invest/strategy-health', link: '策略失效监测' },
  { what: '拿真实走势检查现有持仓', state: 'done', now: '12-22 查过：成绩好看，但主要靠股票挑得准，不能当成稳赢。', to: '/invest/strategy', link: '综合策略' },
  { what: '税', state: 'part', now: '在哪里买、税差多少写清了。还没有扣完税的收益数字。', to: '/invest/my-rules#ip-owner-plan-domestic-title', link: '税怎么算' },
  { what: '研究的标准定下来不再改', state: 'part', now: '「多赚的要比多跌的多」从 12-06 用到现在没变，但没有写死用多久。' },
  { what: '还在观察的策略分出主次', state: 'part', now: '每个都写好了哪天下结论，没有分主次。' },
  { what: '清理用不上的数据', state: 'todo', now: '还没做。坏掉、停更的数据会自动报警。' },
]

export type Decision = { q: string; suggestion: string }

/** 需要作者拍板的问题（我的建议写在后面） */
export const DECISIONS: Decision[] = [
  { q: '研究目标是否锁定 12 个月？', suggestion: '锁定现行「年化多出 > 回撤多出，年化最多少 1 个百分点」，到 2027-12 再看。' },
  { q: '短线课题（涨停、主力痕迹、情绪、死猫跳）是否停掉？', suggestion: '停掉新研究；页面先保留，等数据源清点后再定。' },
  { q: '前推主记录选哪 3 条？', suggestion: '跟采用规则直接相关的三条：v2.2 月度冻结、L-086 谷底回补 + 管理期货、L-093 可转债双低。' },
  { q: '持仓的买入理由和证伪条件由谁写？', suggestion: '我起草，你只改不对的地方。' },
  { q: '接下来三个月是否只执行、不开新研究？', suggestion: '是；只做上面清单里的整理和落地核对。' },
]

/** 明确不建议做的 */
export const DONT: string[] = [
  '继续在美国 1973–2026 年数据上加新的择时规则（已比较约 86 个改动）。',
  '在 A 股因子探索区继续大范围撒网（PBO 0.64），除非有新数据确认。',
  '从探索格或看完结果后的变体再建前推记录。',
  '为了「看起来更分散」把持仓拆成更细的主题标签。',
]

export type Source = { cite: string; point: string }

/** 持仓对照报告要用的文献（都是描述性对照，不占试验预算） */
export const LITERATURE: Source[] = [
  { cite: 'Ben-David, Franzoni, Kim & Moussawi (2023), Competition for Attention in the ETF Space, Review of Financial Studies', point: '主题 / 专门化 ETF 发行后平均每年跑输约 6%：热门主题往往在热度高点被打包出售。对应 AI 主题集中。' },
  { cite: 'Ritter (1991), The Long-Run Performance of Initial Public Offerings, Journal of Finance；Loughran & Ritter (1995), The New Issues Puzzle', point: '新股上市后三到五年平均跑输同类。对应 CBRS。' },
  { cite: 'Bali, Cakici & Whitelaw (2011), Maxing Out: Stocks as Lotteries, Journal of Financial Economics', point: '「彩票型」高波动股票后续收益偏低。对应 RKLB、PLTR、SOFI。' },
  { cite: 'Bessembinder (2018), Do Stocks Outperform Treasury Bills?, Journal of Financial Economics', point: '美股长期全部超额财富来自约 4% 的股票，多数个股跑不赢短期国债。集中持仓可能押中，也说明卖出纪律必不可少。' },
]

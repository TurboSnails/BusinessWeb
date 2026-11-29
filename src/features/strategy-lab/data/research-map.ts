// 研究地图（研究中 · 研究地图页签）：低频量化 14 个维度 × 美股 / A 股 / 港股的现状、排队中的研究与还没做的方向。
// 来源：docs/research/QUANT-MAP-2026-11-28.md、RESEARCH-GAPS-2026-11-28.md 与 LEDGER.md（状态更新到 2026-11-29）。
// 只是索引，不是新结论；每格的结论以对应研究页为准。

export type MapStatus = 'pass' | 'partial' | 'fail' | 'doing' | 'note' | 'todo' | 'blocked' | 'warn'

export const MAP_STATUS_LABEL: Record<MapStatus, string> = {
  pass: '已通过',
  partial: '部分成立',
  fail: '不通过',
  doing: '进行中',
  note: '只描述',
  todo: '还没做',
  blocked: '缺数据',
  warn: '有缺陷',
}

export interface MapCell { s: MapStatus; text: string }
export interface MapRow { no: number; name: string; hint: string; us: MapCell[]; cn: MapCell[]; hk: MapCell[] }

export const MAP_AS_OF = '2026-11-29'

export const RESEARCH_MAP: MapRow[] = [
  {
    no: 1, name: '宏观状态识别', hint: '增长、通胀、流动性、股债性价比决定总仓位',
    us: [
      { s: 'pass', text: '宏观攻守 v2.2 定总仓位（L-007；L-028 审计：优势可能部分来自挑选）' },
      { s: 'fail', text: '估值择时（L-001 / 002）、加流动性（L-033）、利差 + VIX（L-022）' },
    ],
    cn: [
      { s: 'fail', text: '股债性价比（ERP）三档仓位（L-057，历史不通过，前推记录中）' },
      { s: 'todo', text: '社融、M1−M2 剪刀差择时' },
    ],
    hk: [{ s: 'todo', text: '没有做过' }],
  },
  {
    no: 2, name: '跨资产动量与趋势', hint: '均线、趋势跟踪、多资产轮动',
    us: [
      { s: 'partial', text: '十个月均线防下跌（L-027 部分成立；L-031 14 国不通过）' },
      { s: 'partial', text: '多资产趋势 + 动量（L-036 不稳定）' },
      { s: 'fail', text: '多资产降波动（L-021）、跨国动量（L-034）' },
      { s: 'doing', text: '管理期货作卫星（L-055，写预注册中）' },
      { s: 'doing', text: '金银比 + VIX 抄底（L-060，调研中）' },
    ],
    cn: [
      { s: 'partial', text: 'ETF 择时 + 只认金叉（L-004 部分通过，影子运行）' },
      { s: 'fail', text: '同规则 2005–2010 确认（L-056）、缩量横盘突破（L-048）' },
    ],
    hk: [{ s: 'todo', text: '没有做过' }],
  },
  {
    no: 3, name: '主线强度与资金集中', hint: '强势行业、资金往哪里集中',
    us: [{ s: 'pass', text: '板块轮动（L-037，通过检验，影子跟踪）' }],
    cn: [{ s: 'fail', text: '主线行业 + 估值过滤（L-052）、行业动量（因子实验室第 11 轮）' }],
    hk: [{ s: 'todo', text: '没有做过' }],
  },
  {
    no: 4, name: '景气度与预期差', hint: '业绩超预期、分析师上调',
    us: [
      { s: 'fail', text: '个股盈余 / 营收惊喜（因子实验室第 5 轮）' },
      { s: 'blocked', text: '分析师一致预期修正（需付费数据）' },
    ],
    cn: [
      { s: 'doing', text: '盈余惊喜、营收惊喜（L-038，12 月锁箱确认）' },
      { s: 'blocked', text: '一致预期（需 Wind / Choice）' },
    ],
    hk: [{ s: 'doing', text: '半年度盈余惊喜（并入港股四合一，L-045）' }],
  },
  {
    no: 5, name: '拥挤度与主线退潮', hint: '过热、踩踏时减仓',
    us: [{ s: 'fail', text: '纳指 / 半导体 / 行业过热读数（L-032 / 035）' }],
    cn: [
      { s: 'partial', text: '跌停潮防守（L-047 部分成立）' },
      { s: 'fail', text: '主线退潮减仓（L-052 C2，事件太少）' },
    ],
    hk: [{ s: 'todo', text: '没有做过' }],
  },
  {
    no: 6, name: '质量与合理价格', hint: '便宜、赚钱、稳健的公司',
    us: [{ s: 'doing', text: '四个经典因子（净回购、低特质波动、高盈利收益率、低应计；L-044，2027 年一季度确认）' }],
    cn: [
      { s: 'doing', text: '四合一组合（L-043，12 月锁箱确认）' },
      { s: 'fail', text: '红利低波替代宽基（L-053）；价值质量增量不足（第 2、6 轮）' },
    ],
    hk: [{ s: 'doing', text: '港股四合一（L-045，12 月锁箱确认）' }],
  },
  {
    no: 7, name: '逆向与困境反转', hint: '暴跌后抄底或回避',
    us: [{ s: 'fail', text: '恐慌 + 价值 + 趋势（事件太少，只描述）' }],
    cn: [{ s: 'fail', text: '价值回归（第 15 轮）、死猫跳回避（L-051）' }],
    hk: [{ s: 'todo', text: '没有做过' }],
  },
  {
    no: 8, name: '动态仓位与风险缩放', hint: '目标波动、杠杆',
    us: [
      { s: 'partial', text: '波动率目标（L-019 / 020，只作影子读数）' },
      { s: 'fail', text: '深度回调后加杠杆（L-049）' },
      { s: 'note', text: '按收益目标 × 1.3 配置（描述性对照，不是检验）' },
    ],
    cn: [{ s: 'todo', text: '没有做过' }],
    hk: [{ s: 'todo', text: '没有做过' }],
  },
  {
    no: 9, name: '调仓节奏', hint: '按月、按周、按日执行',
    us: [
      { s: 'fail', text: '按日执行（L-017）、月中刹车（L-016）' },
      { s: 'note', text: '每周定档（L-050，只出描述性报告，不判定）' },
      { s: 'pass', text: '回测按周记账（已上线，回撤更真实）' },
    ],
    cn: [{ s: 'todo', text: '短线信号作下单时机过滤（第 14 轮建议）' }],
    hk: [{ s: 'todo', text: '没有做过' }],
  },
  {
    no: 10, name: '点时数据与防过拟合', hint: '只用当时能拿到的数据',
    us: [
      { s: 'pass', text: '预注册、锁箱、试验记账、双实现已是标准流程' },
      { s: 'warn', text: '美股个股数据不含退市股' },
    ],
    cn: [
      { s: 'pass', text: '点时财报含退市股' },
      { s: 'warn', text: '申万 2014 年以前的行业归属是回填的' },
    ],
    hk: [{ s: 'warn', text: '不含退市股' }],
  },
  {
    no: 11, name: '市场微观结构与制度', hint: '涨跌停、卖空、资金通道',
    us: [
      { s: 'todo', text: '回购静默期季节性' },
      { s: 'blocked', text: '期权 Gamma / 0DTE（需付费数据）' },
    ],
    cn: [
      { s: 'pass', text: '涨跌停与停牌已纳入执行' },
      { s: 'todo', text: '两融余额' },
      { s: 'blocked', text: '北向逐日数据 2024-08 后停止披露' },
    ],
    hk: [
      { s: 'fail', text: '卖空持仓急升时降仓（L-058）' },
      { s: 'todo', text: '南向持股变化' },
    ],
  },
  {
    no: 12, name: '另类数据与情绪', hint: '公告、资金流、期权情绪',
    us: [{ s: 'todo', text: 'CBOE SKEW 指数；财报电话会文本' }],
    cn: [
      { s: 'doing', text: '高管增持与回购（L-054，补退市股数据中）' },
      { s: 'fail', text: 'ETF 份额净申购（L-059 撤回：数据已在站内展示过）' },
    ],
    hk: [{ s: 'todo', text: '没有做过' }],
  },
  {
    no: 13, name: '组合相关性与压力测试', hint: '几个策略放一起是不是真分散',
    us: [
      { s: 'pass', text: '每项检验都报告危机段合并损失' },
      { s: 'todo', text: '有效独立赌注数与组合压力测试工具' },
    ],
    cn: [{ s: 'todo', text: '同左' }],
    hk: [{ s: 'todo', text: '同左' }],
  },
  {
    no: 14, name: '策略生命周期监控', hint: '上线后怎么判断失效',
    us: [{ s: 'pass', text: '「监控」页签：影子 / 前推记录、复核日与事先写定的门槛' }],
    cn: [{ s: 'partial', text: 'ETF 择时影子运行（2027-05 / 11 复核）' }],
    hk: [{ s: 'partial', text: '港股因子前推记账（2026-12 起）' }],
  },
]

export interface QueueItem { id: string; title: string; state: string; stateKind: MapStatus; detail: string; next: string }

/** 登记了编号、但还没出结论的研究（不含已在「监控」页签里的锁箱候选） */
export const RESEARCH_QUEUE: QueueItem[] = [
  {
    id: 'L-060', title: '金银比 + VIX 抄底：美股深跌时加仓，反转初期白银是否跑赢标普', state: '调研与数事件中', stateKind: 'doing',
    detail: '用户观察到：美股跌到最低点时金银比和 VIX 往往都很高，之后美股反转、白银涨得比标普快。这个想法是看过历史图形后提出的，历史数据只能用来证伪。',
    next: '先数历史上每次深跌底部金银比、VIX 是否真的都在高位，以及高位后没见底的「假信号」有多少；再写预注册、冻结后计算；确认靠前推。',
  },
  {
    id: 'L-055', title: '管理期货（趋势跟踪）作组合卫星', state: '写预注册中', stateKind: 'doing',
    detail: '拿出 10%–20% 买管理期货 ETF，看能不能在不少赚的前提下少亏。AQR 的时间序列动量数据从没用过，但 1987 年以来的美股段已被反复使用；1973 年前只有粗代理。',
    next: '按新目标（年化高于大盘且回撤更浅）写门槛 → 独立审稿 → 冻结后计算；真正的确认靠 2026-12 起的 ETF 前推。',
  },
  {
    id: 'L-054', title: 'A 股高管集体买入与回购完成', state: '补数据中', stateKind: 'doing',
    detail: '现成的高管交易表不含退市股，而「买入后少暴雷」恰恰取决于退市股；正在从沪深交易所的董监高变动库补齐（约 6,700 次请求）。',
    next: '补齐后重算事件数 → 写预注册 → 冻结后计算；只用到 2023-10，锁箱不碰。',
  },
  {
    id: 'L-050', title: '综合策略每周定档（对现行按月）', state: '描述性报告已出，不判定', stateKind: 'note',
    detail: '独立审稿认为这项检验做不出有意义的结论：1959–1972 年缺周度宏观输入、检验力约 0–10%，1973 年以后的数据在冷却期内（到 2027-02-23）。',
    next: '描述性报告已出（「防下跌 · 执行频率与刹车」）：按周换档更多、收益回撤几乎一样。维持按月；冷却期结束后再决定是否正式检验。',
  },
  {
    id: 'L-044', title: '美国四个经典因子的锁箱确认', state: '排期 2027-01', stateKind: 'todo',
    detail: '因子实验室第 9 轮留下的四个美国候选（净回购、低特质波动、高盈利收益率、四因子组合）。',
    next: '2027 年 1 月写预注册，一季度解封美国因子组合锁箱确认。',
  },
  {
    id: 'L-046', title: '因子实验室第 11–15 轮的 A 股候选', state: '没有候选', stateKind: 'fail',
    detail: '第 11–15 轮（动量、股息率、技术形态、趋势因子、价值回归）都没有产生能进锁箱的候选。',
    next: '这个编号留给 12 月解封前新晋级的 A 股候选；目前没有，不会用到。',
  },
  {
    id: 'L-059', title: 'A 股 ETF 份额净申购', state: '已撤回', stateKind: 'fail',
    detail: '样本已在站内同花顺资金流页展示过、检验前就被看过；独立审稿后撤回，不占试验次数，没有计算任何收益。',
    next: '不再做；若以后有站内没展示过的数据段再考虑。',
  },
]

export interface GapItem { title: string; why: string; blocker?: string }

/** 还没做、值得做的方向（按优先级） */
export const RESEARCH_GAPS: GapItem[] = [
  { title: '组合有效赌注数与压力测试工具', why: '对实际持仓和综合策略算「真正独立的赌注有几个」，再放进历史危机看合并亏损；工程类，不增加试验次数。' },
  { title: '港股南向持股变化', why: '港交所公开数据，从没用过；L-058 卖空持仓已不通过，南向是另一条独立线索。' },
  { title: '站内已展示的 A 股资金数据：国家队、龙虎榜机构、北向', why: '读者可能当信号用，值得检验是有用还是噪音；但历史多数不到 5 年，大概率只能描述。' },
  { title: '日历效应作减仓规则', why: '「五月卖出」、议息前漂移有多国文献；若成立，夏半年降仓能直接降回撤。主要风险是发表后衰减。' },
  { title: '按自己账户回撤减仓（CPPI、止损）', why: '和「回撤小于大盘」最直接相关；但与均线、波动率目标高度相关，可能不是新证据。' },
  { title: 'CBOE SKEW 指数', why: '期权市场对尾部风险的定价，免费公开，从没用过。' },
  { title: '美股内部人交易（SEC Form 4）', why: '美国证据最强的事件之一。', blocker: 'SEC 接口要求提供联系邮箱，需要你决定是否提供。' },
  { title: '补齐港股、美股退市股数据', why: '让港股、美股的因子结论能单独成立；数据工程量大。' },
]

export const CANNOT_DO: string[] = ['分析师一致预期修正（需 I/B/E/S、Wind 等付费数据）', '期权 Gamma / 0DTE 资金流（需付费期权数据）']

import { LAB_DIRECTION_SUMMARIES } from './aiLabDirections'

export interface NavItem {
  path: string
  label: string
}

export interface HubLink {
  path: string
  label: string
  desc: string
  /** 栏目页卡片上的短说明（14 字以内）；完整说明 desc 用于搜索与工作台 */
  short?: string
  /** 已舍弃的页面：保留可访问，子页面顶部显示这条说明 */
  archived?: string
  /** 次要入口：栏目页收进组内折叠区 */
  minor?: boolean
  /** 页签：这一页是 tabOf（组长路径）的页签；栏目页不单列卡片，进入后在切换条里切换 */
  tabOf?: string
  /** 页签条上的短名（默认 label） */
  tab?: string
  /** 组长：栏目页卡片与上一级切换条用这组页签的名字和短说明（默认 label / short） */
  family?: { label: string; short: string }
}

export interface HubGroup {
  id: string
  step?: string
  title: string
  hint?: string
  collapsed?: boolean
  links: HubLink[]
}

// 首页、主导航和关于页共用同一份栏目顺序与说明。
export const SECTIONS = [
  { path: '/invest', label: '投资', art: 'invest', short: '规则与研究', desc: '查公司、做估值，按自己的计划定期复盘。' },
  { path: '/ai', label: 'AI实验室', art: 'ai', short: '作品与学习', desc: '试用做好的工具，跟着学习路线动手做一个项目。' },
  { path: '/life', label: '自由之路', art: 'life', short: '工作与生活', desc: '记录全职工作之外，经营一人公司和分配时间的尝试。' },
  { path: '/blog', label: '博客', art: 'blog', short: '随笔与记录', desc: '读投资、技术和日常生活里的思考与实践。' },
] as const

export const NAV_ITEMS: NavItem[] = [
  { path: '/', label: '首页' },
  ...SECTIONS,
  { path: '/directory', label: '全站目录' },
  { path: '/about', label: '关于' },
]

// 一级工作区用于投资总览和全站目录，二级组同时决定子页切换、面包屑与搜索范围。
export interface InvestDesk {
  id: string
  title: string
  question: string
  groups: HubGroup[]
}

export const INVEST_DESKS: InvestDesk[] = [
  {
    id: 'plan', title: '今日决策', question: '今天有哪些事需要处理，仓位需要调整吗？',
    groups: [
      {
        id: 'mandate', title: '市场与仓位',
        hint: '看今天的待办，核对市场信号和仓位规则。',
        links: [
          { path: '/invest/daily', label: '每日决策中心', short: '个人待办、策略与市场信号', desc: '核对个人组合、投资计划、候选复查与财报，查看正式仓位和四组市场读数。' },
          { path: '/invest/dashboard', label: '投资决策仪表盘', short: '六维读数与本周变化', desc: '对照 SPY 标普 500、QQQ 纳指 100、沪深 300 和恒生指数，从估值、宏观、资金、盈利、市场宽度与行业轮动直达专题，查看全球市场有没有突然一起变差、策略失效监测、组合风险与复盘。' },
          { path: '/invest/strategy', label: '综合策略', short: '查看现行仓位规则与信号', family: { label: '综合策略', short: '查看仓位规则和市场环境' }, desc: '把宏观攻守和市场雷达合在一起看，直接回答现在怎么做、处在什么位置、为什么、什么情况下要动；仓位按宏观档位定，雷达的冷热决定这个阶段具体怎么做；附九种状态的历史表现与研究记录' },
          { path: '/invest/strategy/spec', label: '策略说明书', short: '现行规则的完整说明与依据', tabOf: '/invest/strategy', desc: '综合策略的完整规则：五档仓位怎么定、上限与按收益目标的配置、每条规则的检验依据、限制与版本记录' },
          { path: '/invest/macro-posture', label: '宏观攻守', short: '宏观指标与风险状态', tabOf: '/invest/strategy', desc: '参考九位宏观投资人公开方法提炼的美股综合攻守指标：五档仓位、置信度、距离改判，拿不准的指标分级放外圈；规则公开，附 1973 年以来回测；综合策略的页签' },
          { path: '/invest/market-radar', label: '市场雷达', short: '自建：估值、拥挤度与宽度', tabOf: '/invest/strategy', desc: '自建的指标体系，只从股市自身看冷热：流动性、估值、仓位与拥挤度、交易结构、盈利五个维度，每项给出读数、历史百分位与冷热；冷热的历史表现与综合分检验；综合策略的页签' },
        ],
      },
    ],
  },
  {
    id: 'account', title: '我的持仓', question: '我赚了多少，风险集中在哪，下次该复查什么？',
    groups: [
      {
        id: 'personal', title: '持仓与收益',
        hint: '从本机账本核对盈亏和持仓重合，再对照自己的预算与目标。',
        links: [
          { path: '/invest/returns', label: '收益归因', short: '我的持仓、现金与收益对比', desc: '从本机流水核对本金、价差、分红、汇兑与税费，比较资金加权收益率 XIRR、时间加权收益率 TWR 和基准指数。' },
          { path: '/invest/portfolio-risk', label: '组合底层风险', short: '持仓穿透、行业集中与压力回放', desc: '按基金全持仓查看公司和行业集中度，比较跨市场重合与收益相关性，分解波动与回撤的风险贡献度，回放历史行情和汇率影响。' },
          { path: '/invest/my-plan?view=local', label: '本机计划', short: '预算、配置与检查日', desc: '新建或查看自己的预算、配置、检查日、复盘与备份' },
          { path: '/money-freedom', label: '财富自由计算器', short: '估算生活开支所需本金', desc: '12×年数×X + K×n + M + H 估算一生所需（默认 480X），结合储蓄与收益率推算自由年龄，并对照 4% 法则' },
        ],
      },
      {
        id: 'decisions', title: '复查我的判断',
        hint: '对照当时的买入理由和财报目标，记录下一次要改进的地方。',
        links: [
          { path: '/invest/decision-quality', label: '个人决策质量', short: '到期复查、财报验证和执行纪律', desc: '自动关联财报，验证营收、利润、现金流等投资假设。对照决策记录与证伪条件，追踪重复错误和改进办法。评估仅保存在本机。' },
          { path: '/invest/review', label: '复盘：还要补什么', short: '我的决策复盘与改进清单进度', desc: '先看 12 月 8 日列的 8 件改进做到哪了：做完、做了一半、还没做，各写一句现状；再看「我的决策复盘」：按下次复查日列出本机候选记录，展开看上次理由和证伪条件（什么情况算看错）。当时的原文收在最下面' },
        ],
      },
      {
        id: 'portfolio', title: '作者模拟组合与示例',
        hint: '以下为作者公开示例，与本机账本分开。',
        links: [
          { path: '/invest/my-plan', label: '作者的模拟持仓', short: '今日盈亏、累计盈亏与仓位分布', desc: '查看作者公开模拟组合的持仓明细、各仓盈亏、收益对比和风险集中度。' },
          { path: '/investment-plan-2026', label: '2026 投资计划（作者示例）', short: '作者示例配置与红线', desc: '作者示例：三笔钱、再平衡、红线与回撤补仓，以及 AI 算力链等产业趋势判断；只读示例，不保存填写，自己的记录用「本机计划」' },
        ],
      },
    ],
  },
  {
    id: 'lab', title: '选择策略', question: '我适合长线还是短线？哪些条件已经满足，什么时候应该暂停？',
    groups: [
      {
        id: 'verify', title: '长短线策略与信号',
        hint: '先按期限和证据筛选，再核对触发条件、退出规则和失效预警。',
        links: [
          { path: '/invest/strategies', label: '策略总览', short: '长线、中线、短线与外部策略', desc: '按用途、来源和证据查全部投资策略，比较当前优先项、适用条件、失败风险和通用投资逻辑，追溯原始检验与前推。' },
          { path: '/invest/my-rules', label: '我的策略', short: '作者每月检查的四条规则', desc: '作者选用的四条规则：宏观攻守 v2.2 定美股股票比例、可转债双低放卫星、谷底回补 + 管理期货补位、A 股宽基 ETF「择时 + 只认金叉」；先给这个月要做什么，再是每条的读数、做法和代价；不构成投资建议' },
          { path: '/invest/strategy-health', label: '策略失效监测', short: '策略预警与自动复盘', desc: '对照前推净值和基准，查看策略失效预警、持续跑输与回撤恢复，按周或按月自动复盘。' },
        ],
      },
      {
        id: 'bond-option', title: '可转债与期权',
        hint: '核对双低筛选规则，比较不同期权方案的成本和风险。',
        links: [
          { path: '/invest/cbond-double-low-guide', label: '可转债双低 · 操作指南', short: '可转债双低操作指南', desc: 'L-093 规则的实操换算，不影响综合策略仓位' },
          { path: '/invest/bear-market-options', label: '熊市期权策略对比', short: '四种熊市期权方案对比', desc: '笔记整理：QQQ 上正股分批定投、现金担保卖 Put / 车轮、LEAPS + 现金杠铃、动态 PMCC 四套方案在 V 型快反、2022 式漫长熊市、死猫跳三种行情下的模型推演成绩单，三条铁律（Delta 0.8–0.85、杠杆换现金垫、卖 Put 与 PMCC 参数边界）和按市场阶段、账户体量的对照表；附本站核对：名次主要由股票暴露决定。模型推演，不构成投资建议' },
        ],
      },
      {
        id: 'related', title: '参考别人的做法',
        hint: '博主观点仅作研究线索，使用前请核对原始披露。',
        links: [
          { path: '/invest/blogger-views', label: '博主观点整理', short: '公开视频逐条整理，仅作了解', desc: '财经博主公开视频的逐条整理：讲了什么、给了哪些规则、哪些无法核实。仅作了解，不是本站方法' },
        ],
      },
    ],
  },
  {
    id: 'market', title: '市场动态', question: '今天市场发生了什么，接下来有哪些财报和宏观数据值得留意？',
    groups: [
      {
        id: 'today', title: '行情与资金',
        hint: '先比较美股、港股和 A 股的指数表现，再看涨跌分布。',
        links: [
          { path: '/watch', label: '市场快览', short: '三地指数、情绪与资金流向', desc: '原观察盘，查看美股、港股、A 股主要指数，涨跌家数、板块资金、期权情绪与宏观风险摘要' },
          { path: '/pulse', label: '股市热力图', short: '美股、港股、A股热力图与走势', desc: '按美股、港股、A股分页签看指数成分热力图，美股与 A 股附指数 K 线与成交；综合策略的页签，按《从这里开始》的建议先别开' },
        ],
      },
      {
        id: 'news', title: '财经要闻',
        hint: '对照已经发生的新闻与市场对后续事件的预期。',
        links: [
          { path: '/invest/news', label: '财经热点', short: '最近一周要闻，按事件归类', desc: '华尔街见闻最近 7 天的文章、热榜与重要快讯，同一事件的报道归在一起，分宏观与央行、政策与监管、公司与财报等六类；可按市场、六个中线题材、作者组合与关键词筛选；只列标题与摘录，点开读原文；每天更新两次，不构成投资建议' },
          { path: '/invest/polymarket', label: '预测市场', short: '事件合约与市场预期', tab: '预测市场', desc: 'Polymarket 上利率、衰退、通胀、股市与巨头的押注：每个问题一句话说清市场押的结果和概率，附概率走势与原盘链接；对照环境，不是仓位规则，不构成买卖建议；综合策略的页签' },
        ],
      },
      {
        id: 'events', title: '事件日历',
        hint: '查财报、经济数据和央行议息日期。行业会议见「题材跟踪」。',
        links: [
          { path: '/earnings', label: '财报日历', short: '财报日、预期与待验证', desc: '原名财报前瞻：公司库未来六周财报日历（盘前 / 盘后、是否确认）、一致预期与近四季超预期幅度、已公布结果，附站内评级、三情景与「这次要验证什么」' },
          { path: '/invest/macro-calendar', label: '宏观数据日历', short: '经济数据与央行议息', desc: '经济日历 / 财经日历：美国、中国、香港、欧洲、英国、日本等主要经济体未来五周的经济数据公布（CPI、非农、PMI、社融、LPR 等），带预期值、前值与公布值，以及央行议息、统计发布会、G20 与休市等宏观事件；北京时间，可按地区与重要程度筛选，可看过去一周已公布的结果；来源华尔街见闻财经日历，每天更新两次，不构成投资建议' },
        ],
      },
      {
        id: 'macro', title: '宏观与周期',
        hint: '对比历史周期与不同投资人的判断。',
        links: [
          { path: '/monitor', label: '宏观温度', short: '六项风险信号与经济周期', desc: '风险预算阶段、触发因素、中美港宏观与市场数据、牛熊周期和指标判断方法' },
          { path: '/monitor?tab=market-cycle', label: '市场周期', short: '对照历次牛熊阶段', desc: '宏观温度里的市场周期页签，按历史阶段对照当前读数' },
          { path: '/invest/macro-masters', label: '宏观大师', short: '不同投资框架下的周期判断', desc: '先给本站按公开数据归纳的当前位置：短线偏攻还是偏守、处在什么阶段、什么情况会改判；再对照德鲁肯米勒、达利欧、马克斯、都铎·琼斯、茨威格、格兰瑟姆、索罗斯、邓普顿、科斯托拉尼各自的方法、指标与可靠性；「六位精简版」（原顶级投资人页）按可核对的长期业绩选出六位。大师读数是本站映射，未经回测证实；综合攻守结论见宏观攻守页，不构成买卖建议' },
        ],
      },
    ],
  },
  {
    id: 'shortterm', title: '短线复盘', question: '哪些板块在走强？今天的情绪和成交情况支持短线交易吗？',
    groups: [
      {
        id: 'shortterm', title: '短线策略与情绪',
        hint: '对照今日情绪和扣费后的历史表现，区分观察信号与交易规则。',
        links: [
          { path: '/invest/short-term-theme', label: '短线策略回测与情绪分', short: '按回测结论、净收益筛选', desc: '按市场和回测结论分类，比较五日、十日净收益，查看春节期指、转债、逆回购、阴缩阳放等策略的样本和风险，以及今天的情绪分与题材读数' },
        ],
      },
      {
        id: 'third-party', title: 'A 股复盘',
        hint: '看涨跌停、资金流向和板块轮动。情绪视图使用公开行情，与平台官方无关。',
        links: [
          { path: '/daily-analysis', label: 'A股每日复盘', short: '涨跌停、连板与资金', desc: '自动获取 A 股行情、涨跌停与连板复盘' },
          { path: '/sector-rotation', label: 'A 股板块轮动', short: '板块强弱、轮动与资金流向', desc: '行业板块的相对强弱与轮动阶段；「资金流向」页签按当日、5 日、10 日、20 日列行业与概念的净流入、净流出排行与占成交额比例，附单板块 60 日资金趋势和头部板块近 10 日排名变化' },
          { path: '/limit-up-analysis', label: '涨停板块', short: '每日涨停按概念归类', desc: '每日涨停股按概念板块归类，含连板与涨停原因' },
          { path: '/market-mood', label: '开盘啦', short: '涨跌分布与短线情绪', desc: '收盘后的短线情绪：综合强度、涨跌分布、涨停与连板晋级、活跃股、大幅回撤、风向标、权重与融资余额' },
          { path: '/ths-mood', label: '同花顺', short: '从连板与涨停观察情绪', desc: '收盘后的情绪指数与情绪状态、涨跌分布、盘面评分与强弱指数、短线风向标、涨停封成比、涨停分析与近 10 日涨停数' },
        ],
      },
    ],
  },
  {
    id: 'company', title: '选股估值', question: '哪些公司值得跟踪，业务能否撑起现在的价格？',
    groups: [
      {
        id: 'candidates', title: '筛选和跟踪',
        hint: '从机会雷达和研究结果中挑选候选，记下判断、失效条件和复查日。',
        links: [
          { path: '/candidates', label: '候选池', short: '我的候选与研究筛出', family: { label: '我的候选池', short: '排序、备注、决策记录与云同步' }, desc: '我的候选池（备注、排序、决策记录、云同步）与按历史情景门槛筛选的研究公司，一键进入估值、DCF 与网格' },
          { path: '/candidates?tab=research', label: '研究筛出', short: '按情景盈亏比筛的研究公司', tabOf: '/candidates', desc: '按历史情景门槛（情景盈亏比与假设期望收益）筛出的研究公司，标出评级冲突；候选池的页签' },
          { path: '/radar', label: '机会雷达', short: '价值回归与快速增长短名单', tabOf: '/candidates', desc: '先按林奇分类，再分两条线筛：价值回归看正常盈利与 DCF 买入参考价，快速增长看增速持续与 PE 压力条件，护城河与财务稳健加减分；周期型与困境反转型不进主线。每日更新，可一键加入候选池' },
        ],
      },
      {
        id: 'research', title: '查公司与财报',
        hint: '先核实业务和财报。披露的机构持仓只代表报告期末。',
        links: [
          { path: '/research-notes', label: '公司研究', short: '公司库与个股查询', desc: '美股、港股、A 股公司库、个股查询、林奇六分类与研究方法' },
          { path: '/invest/screener', label: '全市场选股', short: '按财报条件筛美股', desc: '用 SEC 财报筛美股全市场：营收、利润率、增长、现金流与公众流通市值。市值与估值倍数待行情许可确认后开放。不构成买卖建议' },
          { path: '/invest/us-data', label: '美股数据中心', short: '个股、异动、期权与资金一处看', desc: '美股公开数据一处看：个股分析（多周期 K 线、新闻、评级、内部人交易、做空）、涨跌幅与成交量异动、板块追踪、新股上市、期权与资金、公司事件、资讯与存储芯片价格；不构成买卖建议' },
          { path: '/invest/national-team', label: '国家队持仓', short: '汇金证金社保持仓变化', desc: '汇金、证金、社保等持有哪些 A 股：按机构、行业、个股看持仓与季度变化' },
        ],
      },
      {
        id: 'tools', title: '估算合理价格',
        hint: '用现金流、可比估值和不同情景交叉核对，记录假设和估值日期。',
        links: [
          { path: '/dcf', label: 'DCF 计算器', short: '用现金流折现估算价值', tab: 'DCF', family: { label: '公司估值', short: 'DCF、估值工作台、综合估值' }, desc: '输入名称或代码自动取财报估算合理价、三情景与买入参考价，可逐项调整假设并保存记录' },
          { path: '/invest/comprehensive-valuation', label: '综合估值', short: '手动测算三种情景 · 原型', tabOf: '/dcf', desc: '资产质量、交叉估值、预期差与风险预算；三情景收益及赔率测算，导出研究卡；公司估值的模式页签' },
          { path: '/valuation', label: '估值工作台', short: '六种方法估值，需本机服务', tabOf: '/dcf', desc: '连接本机估值服务，自动采集财报，六方法三情景估值与报告导出；公司估值的模式页签' },
        ],
      },
    ],
  },
  {
    id: 'midterm', title: '题材跟踪', question: '哪些产业趋势值得跟踪？下一个事件能验证什么？',
    groups: [
      {
        id: 'midterm', title: '中线题材',
        links: [
          { path: '/invest/mid-term/ai', label: 'AI 主题', short: '芯片到应用的分层观点', desc: 'AI 中线题材：资本开支流向、9 层产业链偏多 / 中性 / 偏空、持有与回避的公司、事件日历与改判条件，直达 AI Token 页各页签和产业格局的 AI 算力、AI 应用' },
          { path: '/invest/mid-term/oncology', label: '定制抗癌', short: 'MRD、肿瘤AI、个体化疫苗', desc: '定制抗癌（精准肿瘤）中线题材：MRD 复发监测、肿瘤数据与 AI、个体化疫苗、早筛与中国市场的入口，催化剂时间表、跟踪指标、美股 10 家评级与 2:1 研究门槛、失效条件' },
          { path: '/invest/mid-term/adas', label: '智能驾驶', short: '城市NOA、Robotaxi', desc: '智能驾驶中线题材：城市 NOA 下沉、Robotaxi 商业化、激光雷达与智驾芯片，催化剂时间表、跟踪指标、15 家公司评级与 2:1 研究门槛、失效条件，直达产业格局的智能驾驶章节' },
          { path: '/invest/mid-term/robotics', label: '智能机器人', short: '人形量产与零部件', desc: '智能机器人中线题材：人形整机、核心零部件、工业与物流机器人，A/H 估值割裂，催化剂时间表、跟踪指标、公司评级与 2:1 研究门槛、失效条件' },
          { path: '/invest/mid-term/cn-semis', label: '中国半导体突破', short: '存储、代工与国产算力', desc: '中国半导体中线题材：存储、先进逻辑代工、国产 AI 芯片、设备材料与出口管制节点，催化剂时间表、跟踪指标、19 只公司与 ETF 的评级和 2:1 研究门槛、失效条件' },
          { path: '/invest/mid-term/biotech-global', label: '创新药出海', short: '授权出海与美国政策', desc: '创新药出海中线题材：对外授权与自主出海、全球 III 期读出、BIOSECURE 与 COINS 等美国政策节点，催化剂时间表、跟踪指标、公司评级与 2:1 研究门槛、失效条件' },
        ],
      },
      {
        id: 'industry', title: '产业链与竞争',
        hint: '沿上下游梳理定价权、竞争格局和参与公司。',
        links: [
          { path: '/industry-landscape', label: '产业格局', short: '行业结构、龙头与格局', desc: '固态电池、半导体、AI算力、AI应用、机器人、军工、新能源车、光伏储能、核电电网、创新药、精准肿瘤、低空与商业航天、消费电子、白酒、银行、新材料、前沿科技，和一页纸主题研究卡' },
          { path: '/future-trends', label: '主题研究', short: '按主题看产业链与公司', desc: 'AI、智驾、机器人、固态电池、创新药、航空航天、新能源等主题的产业链、核心公司与逐家研究' },
          { path: '/invest/narrative', label: '市场叙事引擎', tab: '叙事引擎', short: '主题担忧的预测与回测', desc: '自动从同花顺概念指数里找出萌芽、扩张、过热与退潮的主题，用跨资产行情度量七类宏观担忧，对照定价与趋势证据找预期差；每条预测带依据、置信度、验证时间与失效条件，按周冻结、到期结算，并在过去十年逐周回放检验；主题研究的页签；研究线索，不构成买卖建议' },
          { path: '/invest/ai-token-economics', label: 'AI Token 与产业链', short: '用量、价格与产业链研究', desc: '先回答四个问题（Token 用量、价格、AI 云增速、前沿实验室增速），再分页签看 OpenRouter、Claude 与 OpenAI、推理与数据平台、AI 云与资本开支，最后按芯片、云、模型、应用分层给出投资建议与公司研究评级；公司数字附出处' },
        ],
      },
    ],
  },
  {
    id: 'funds', title: '指数基金', question: '指数贵不贵，哪只 ETF 更合适，近期资金流向哪里？',
    groups: [
      {
        id: 'index', title: '判断指数贵不贵',
        hint: '区分历史分位与预期回报。星级仅用作估值参照。',
        links: [
          { path: '/invest/index-valuation', label: '指数估值', short: '宽基分位、股债息差与伯格预期', family: { label: '指数估值', short: '宽基分位、伯格预期与全景' }, desc: '只看美股、A 股、港股的主要宽基指数：离高点多远、价格与市盈率的历史分位、估值热力图、沪深300与标普500的股债息差，以及伯格公式拆解的长期预期收益；要看行业与主题指数用「指数全景」页签' },
          { path: '/invest/index-valuation?tab=bogle', label: '伯格预期收益', tab: '伯格预期', short: '股息+增速+估值变化', tabOf: '/invest/index-valuation', desc: '伯格公式：长期名义预期收益 = 股息率 + 盈利增速 + 估值变化年化；预设标普 / 沪深300 / 恒生，可改终点估值看投机项怎么吃收益；指数估值的页签' },
          { path: '/invest/index-valuation?tab=lookthrough', label: '红利低波穿透', tab: '红利低波', short: '拆到每家公司算贵不贵', tabOf: '/invest/index-valuation', desc: '把红利低波指数拆成 50 家公司，逐家估正常利润、分红和现金，再加总成一个 0 到 100 的评分；和 PE、股息率、股债利差的历史分位对照，公式是本站定的；指数估值的页签' },
          { path: '/index-panorama/', label: '指数全景', short: 'A 股宽基与行业，附港美对照', tabOf: '/invest/index-valuation', desc: '103 只 A 股宽基、行业与主题指数，另有港股 19 只（恒生系列，均有场内 ETF 跟踪）、美股 3 只宽基作跨境对照；详情看点位与 PE/PB 估值分位、回撤、成交热度、每日择时与指数共振，以及可按天/周/月显示的位置象限；首页可按 PB 分位排序，有相关性矩阵、风格轮动和多指数叠加；80 只附已核实的直接跟踪 ETF。独立页面，整页打开' },
          { path: '/jixing', label: '今天几星', short: '按公开行情对照估值星级', tabOf: '/invest/index-valuation', desc: '参照银行螺丝钉小程序的「星级」口径：本站自算的市场星级与历史星级、A 股指数估值表、港股与全球指数估值、牛熊信号板；估值分位口径与「指数估值」「指数全景」不同' },
        ],
      },
      {
        id: 'funds', title: '挑选 ETF',
        hint: '先看跟踪标的和集中度，再比较具体基金。',
        links: [
          { path: '/invest/etf', label: 'ETF 类型与风险', tab: '类型与风险', short: '各类 ETF 与主要风险', family: { label: 'ETF 选品', short: '类型、清单、美股科技与笔记' }, desc: '宽基、因子、主题、债券、商品等流派的主要 ETF 与风险；ETF 选品的第一个页签' },
          { path: '/industry-etf', label: 'A 股 ETF 清单', tab: 'A 股 ETF 清单', short: 'A 股宽基行业与债基', tabOf: '/invest/etf', desc: '宽基首选与 7 个行业组共 59 只 ETF，附趋势备注与独立分析笔记' },
          { path: '/invest/tech-etf-compare', label: '美股科技 ETF 对比', tab: '美股科技 ETF', short: 'XLK 等对比 QQQ', tabOf: '/invest/etf', desc: 'XLK、VGT、SMH、SOXX、IGV、MGK 等 16 只美股科技与成长 ETF 对比纳指 100（QQQ）：1 年到 20 年及成立以来的年化收益、超额、最大回撤（含 2000、2008、2020、2022 年）、波动、夏普、滚动 5 年跑赢比例、起点不同结论怎么变，以及官方持仓前十大、集中度和与 QQQ 的重合度；每个美股交易日收盘后更新；不构成买卖建议' },
          { path: '/notes', label: 'ETF 与行业研究笔记', tab: 'ETF 笔记', short: '基金、行业报告与交易方案', tabOf: '/invest/etf', desc: '逐只 ETF 的估值、权重、趋势与失效条件分析笔记' },
        ],
      },
      {
        id: 'signals', title: 'ETF 信号观察',
        hint: '跟踪资金与趋势，观察名单不代表组合持仓。',
        links: [
          { path: '/lab/etf-flow', label: 'ETF 资金流', short: '对比全市场与宽基申购净流入', desc: '同花顺原口径全市场与宽基 ETF 日度申购净流入，叠加上证指数；实验观察，不是买卖指令' },
          { path: '/lab/etf-uptrend', label: 'ETF 主升浪', short: '看新入池标的与历史涨幅', desc: '同花顺主升浪每日快照：趋势回踩、新入池、分类筛选、历史上涨区间与 AI 原因、倒推历史；来源非自有模型，观察中' },
        ],
      },
    ],
  },
  {
    id: 'backtest', title: '回测验证', question: '哪些策略通过了检验？哪些还要继续观察？',
    groups: [
      {
        id: 'evidence', title: '研究进度与结论',
        hint: '通过检验仅代表达到预设门槛。实际采用情况见策略说明书。',
        links: [
          { path: '/invest/strategy-lab', label: '研究中', short: '能用的、在验证的、不用了的', desc: '做过的每一项研究：总览先列美股 / A 股 / 港股 / 卫星各市场首选，再按「字母看回测、减号看证据」分成「可以用 / 证据还不够 / 在验证 / 不用了」四篮；「全部研究」可按新目标筛选并含综合排名；「查研究」按编号、题目、结论搜全部检验记录，试新想法前先查有没有做过；「哪天出结果」按日期列出还在记录的策略；「方法与可信度」讲研究纪律；「按主题」收着每一项研究的原始记录' },
          { path: '/invest/verified', label: '通过检验', short: '逐项说清要不要照做', desc: '通过检验的 9 项策略（港股高股息、五月卖出、谷底回补、板块轮动等），逐项写明要不要照做、怎么做、好处和坏处' },
        ],
      },
      {
        id: 'lab-observe', title: 'ETF 择时实验',
        hint: '查看规则怎样模拟买卖，再比较历史结果。',
        links: [
          { path: '/lab/etf-timing', label: '择时实验', short: '跟踪金叉规则的模拟表现', desc: '一条 ETF 择时规则的样本外与影子运行观察；未验证，不是买卖指令' },
          { path: '/lab/etf-signal-plans', label: '三方案回测', short: '比较三种信号的逐年表现', desc: '对单只 ETF 跑三套研究口径波段方案的全历史与逐年回测；不并入网格主流程', minor: true },
        ],
      },
      {
        id: 'execution', title: '网格与交易模拟',
        hint: '网格与 Train 均为模拟，费用和成交情况会影响结果。',
        links: [
          { path: '/grid-trading', label: '网格交易', short: 'A 股 / ETF 网格回测', desc: 'A 股与 ETF 网格模拟、回测与记录' },
          { path: '/train/', label: 'Train 策略', short: 'ETF 观察池、复盘与网格', desc: '同步自朋友项目的 ETF 复盘：分组观察池、日 / 周 / 月均线与 MACD 筛选、择时持仓、债基档案与分析报告、每日笔记，并连着网格列表与盈亏；数据源可在我们的与朋友的后端之间切换' },
          { path: '/invest/train-backtests', label: 'Train 长历史回测', tab: '长历史回测', short: 'ETF、指数与网格的多年对照', tabOf: '/train/', desc: '三套 Train 波段方案与持有对照，提供长历史指数、上市以来 ETF 和独立网格模拟' },
        ],
      },
      {
        id: 'quant-tools', title: '选股与组合回测',
        hint: '从单个因子到组合，核对选股规则和再平衡结果。',
        links: [
          { path: '/invest/factor-lab', label: '因子实验室', short: '三市场因子挖掘与回测', desc: '长期因子挖掘的研究基建：三个市场的数据、引擎校验、试验登记簿与锁箱护栏、每一轮挖掘的进度和候选；通过检验也不自动加入综合策略，不构成买卖建议' },
          { path: '/invest/fundamental-quant', label: '基本面量化', short: 'A 股全市场选股器与因子证据', desc: 'A 股基本面量化工作台：按事先写定的多套规则给全 A 股打分（选股器），公开每个因子与规则 2005–2023 年的历史证据、扣成本回测与回撤，按月冻结名单做前推跟踪；附方法手册' },
          { path: '/lab/portfolio-rebalance', label: '组合再平衡回测', short: '偏离目标权重时的再平衡', desc: '选几只美股设目标权重，对比不动、动态平衡、等权与纳指 100；支持大跌时分步切换稳定股；历史回测，不是买卖指令' },
        ],
      },
    ],
  },
  {
    id: 'library', title: '方法与档案', question: '刚开始投资怎么做？研究一笔投资要检查哪些问题？',
    groups: [
      {
        id: 'rules', title: '入门与投资流程',
        hint: '从自测选择路线，按流程检查每一步，也可以查阅原书和研究工具。',
        links: [
          { path: '/invest/start', label: '从这里开始', short: '五分钟自测投资路线', desc: '新手入门：5 分钟自测该不该投、走哪条路线（先打底 / 省心 / 结合 / 研究），了解定投与检查日；答案只存在本机' },
          { path: '/invest/playbook', label: '投资分析流程', short: '九步，每步判断什么', desc: '从定规则到复盘共九步，每一步写明判断什么、看什么、怎么定、什么时候停；附个股买入前 13 道门槛、把研究过的策略按作用分类、什么行情靠谁、十条建议与论文依据；判断线标明来自论文、本站回测还是经验值；不构成投资建议' },
          { path: '/first-book', label: '我的书', short: '《正念投资》全文与目录', desc: '《正念投资：普通人用规则代替盯盘的投资方法》全文与目录' },
          { path: '/ai/ai-skills', label: 'AI 投研 Skills', short: '投研流程与工具说明', desc: '任务深挖、开发协作、投资分析、视频创作与小说写作 Skills 的介绍和下载包' },
        ],
      },
      {
        id: 'fixed-income', title: '历史报告',
        hint: '保留研究时点的结论，使用前需更新数据。',
        links: [
          { path: '/invest/bond-fund-report', label: '债基研究报告（存档）', tab: '债基报告（存档）', short: '1—3 年持有的债基梳理', desc: '2026 年 10 月债券基金报告原文：中短债、纯债与二级债基的历史数据和风险提示' },
        ],
      },
      {
        id: 'archived', title: '已舍弃',
        hint: '以下旧策略与观察池已停止维护，仅供回看。',
        collapsed: true,
        links: [
          { path: '/trading-philosophy', label: '道与术（短线策略）', short: '早期短线方法', desc: '早期短线交易体系', archived: '已舍弃：早期的短线买卖办法，要天天盯盘。现在不用了，只留着存档。' },
          { path: '/investment-strategy', label: '综合投资策略框架', short: '旧版资产配置框架', desc: '巴菲特 · 邓普顿 · 双阶段轮动', archived: '已舍弃：旧办法，现在不用了，只留着存档。现在照「我的策略」做。' },
          { path: '/mainland-investment-targets', label: 'A 股观察池（AI 扩散）', short: '历史 A 股主题名单', desc: '2026 年 1 月的 AI 主题标的清单', archived: '已舍弃：旧名单，已经过期，里面的买卖说法和预测数字都不要照着做，只留着存档。' },
          { path: '/lab/etf-macd-good', label: '创业板择时名单', short: '回看创业板 ETF 择时表现', desc: '朋友研究按历史表现筛出的创业板择时 ETF 名单（历史回看）；本站检验 L-003 显示按 MACD 挑的名单本身没有预测力，只作观察；独立入口，不默认写入复盘', archived: '这份研究名单已停止更新。只留着存档。' },
          { path: '/lab/etf-hs300-timing', label: '沪深 300 择时名单', short: '回看沪深 300 历史名单', desc: '朋友研究按历史表现筛出的沪深300择时 ETF 名单（历史回看）；本站检验 L-003 显示按 MACD 挑的名单本身没有预测力，只作观察；独立入口，不默认写入复盘', archived: '这份研究名单已停止更新。只留着存档。' },
          { path: '/lab/etf-watch-pool', label: '行业观察池', short: '回看行业基金旧名单', desc: '研究导出的行业观察池：只显示历史对照与方案标签，不并入复盘、不发提醒', archived: '这份研究名单已停止更新。只留着存档。' },
        ],
      },
    ],
  },
]

export const INVEST_GROUPS: HubGroup[] = INVEST_DESKS.flatMap(desk => desk.groups)

/** 组所在的工作区 */
export const deskOfGroup = (groupId: string): InvestDesk | undefined => INVEST_DESKS.find(d => d.groups.some(g => g.id === groupId))

/** 旧分类并入新的工作区后，原链接仍定位到对应分组 */
const LEGACY_SECTION_GROUP: Record<string, string> = { tools: 'tools', follow: 'candidates', news: 'news', industry: 'industry' }

/**
 * 投资总览要显示哪个工作区、定位哪一组。
 * 优先级：#invest-<组> 锚点 > ?section=<工作区或旧任务名> > 默认第一个工作区。
 */
export function resolveInvestTarget(section: string | null, groupId: string): { desk: InvestDesk; groupId: string | null } {
  if (groupId === 'annex-title') groupId = 'verify'
  if (groupId === 'overview' || groupId === 'position-rules') return { desk: INVEST_DESKS[0], groupId }
  const byGroup = groupId ? deskOfGroup(groupId) : undefined
  if (byGroup) return { desk: byGroup, groupId }
  const bySection = INVEST_DESKS.find(d => d.id === section)
  if (bySection) return { desk: bySection, groupId: null }
  const legacy = section ? LEGACY_SECTION_GROUP[section] : undefined
  const byLegacy = legacy ? deskOfGroup(legacy) : undefined
  return byLegacy ? { desk: byLegacy, groupId: legacy ?? null } : { desk: INVEST_DESKS[0], groupId: null }
}

/** 重排前的任务名，按组记录：投资内搜索仍能用旧名找到 */
const LEGACY_DESK_TITLE: Record<string, string> = {
  portfolio: '组合与风险 持仓与风控', mandate: '组合与风险 持仓与风控 仓位规则', personal: '组合与风险 持仓与风控 我的投资',
  decisions: '持仓与风控 方法与档案 决策复盘', today: '市场环境 市场观察 市场与周期', macro: '市场环境 市场观察 市场与周期',
  news: '市场环境 新闻与事件 新闻热点', events: '候选与跟踪 财报 新闻与事件', 'third-party': '市场环境 市场观察',
  research: '公司与产业 公司研究', industry: '公司与产业 产业链与竞争', midterm: '公司与产业 中线题材 热门题材',
  tools: '公司研究 估值分析 公司估值', index: '估值分析 指数与基金', candidates: '公司研究 候选与跟踪 候选与决策',
  funds: '基金与交易 指数与基金 ETF 研究', execution: '基金与交易 交易与模拟 指数与基金', 'bond-option': '基金与交易 交易与模拟 指数与基金',
  verify: '策略验证 研究与检验', evidence: '策略验证 研究与检验', 'quant-tools': '策略验证', 'lab-observe': '策略验证',
  signals: '策略验证', related: '方法与档案 研究素材与改进', rules: '投资方法', shortterm: '短线策略',
}

/** 并入别页、改过名或常被换个说法找的页面：旧页名与用途词 */
const PAGE_ALIASES: Record<string, string[]> = {
  '/lab/etf-macd-good': ['创业板择时优选'],
  '/lab/etf-hs300-timing': ['沪深300择时名单', '沪深300择时优选'],
  '/invest/my-plan': ['作者模拟持仓', '我的持仓', 'wdcc'],
  '/invest/returns': ['我的持仓', '持仓账本', 'wdcc'],
  '/invest/my-rules': ['作者的策略', 'zzdcl', '持仓与风控', '四宽基'],
  '/invest/start': ['入门自测', '从这里开始'],
  '/invest/macro-masters': ['顶级投资人', '六位精简版', '大师持仓', '宏观框架'],
  '/candidates': ['观察池', '自选'],
  '/invest/news': ['热点', '新闻', '头条', '快讯', '华尔街见闻', '要闻'],
  '/candidates?tab=research': ['情景盈亏比'],
  '/earnings': ['财报日历', '财报前瞻', '业绩前瞻', '财报', '事件'],
  '/invest/macro-calendar': ['经济日历', '财经日历', '宏观日历', '数据日历', 'CPI', '非农', '议息', 'FOMC', '央行', 'PMI', 'LPR', '事件'],
  '/dcf': ['公司估值', '现金流折现', '合理价'],
  '/valuation': ['公司估值', '六方法'],
  '/jixing': ['螺丝钉', '星级'],
  '/invest/index-valuation': ['宽基估值', '股债息差'],
  '/invest/index-valuation?tab=bogle': ['伯格', '预期收益'],
  '/invest/index-valuation?tab=lookthrough': ['红利低波', '穿透估值', '512890'],
  '/train/': ['ETF 复盘', '旧版复盘'],
  '/daily-analysis': ['每日分析', '历史旧版', '每日复盘'],
  '/notes': ['ETF 笔记', '行业笔记'],
  '/invest/strategy': ['仓位规则', '现行规则'],
  '/invest/strategy/spec': ['说明书', '规则全文'],
  '/invest/bond-fund-report': ['债基研究报告', '债基'],
  '/invest/strategy-health': ['策略失效', '策略监测', '持续跑输', '回撤恢复', '前推净值'],
  '/invest/strategies': ['策略大全', '长线策略', '中长线策略', '短线策略', '研究中', '朋友策略', '别人', '策略推荐', '投资逻辑', '策略分类'],
  '/invest/strategy-lab': ['策略研究', '研究进度', '前推日历', '哪天出结果', '查研究', '研究登记', '有没有试过'],
  '/invest/us-data': ['暗池', '期权资金', '美股'],
  '/invest/screener': ['选股', '筛选', '财务库', 'Finviz'],
  '/money-freedom': ['FIRE', '4% 法则', '财务自由'],
  '/first-book': ['正念投资', '书'],
  '/invest/short-term-theme': ['冰点', '龙头', '打板', '首板', '做T', '缠论', '板块轮动', '湖滨四季', '短线', '短线题材', '阴缩阳放', '龙虎榜', '短线策略', '逆回购', '转债', '信用申购', '转债打新', '阴线缩量', '阳线放量', '董监高实际买卖', '资金费率'],
  '/invest/playbook': ['投资流程', '分析体系', '买入门槛', '买入检查', '策略分类', '投资论文', '分析框架'],
  '/invest/review': ['改进清单', '建站建议', '待办', '决策复盘', '我的决策复盘', '证伪条件', '复查日', '下次复查'],
  '/invest/daily': ['今日投资决策', '每日投资决策', '今日投资事项'],
  '/invest/portfolio-risk': ['组合智能体检', '模拟调仓', '穿透上限', '持仓穿透', '底层风险', 'ETF 重合', '公司敞口', '行业集中度', '重复持仓', '压力测试', '境内ETF穿透', '跨市场同一公司', '历史压力回放', '汇率压力回放', '相关性矩阵', '全持仓穿透'],
  '/invest/decision-quality': ['复盘', '决策复盘', '我的决策复盘', '到期复查', '复查日', '下次复查', '证伪条件', '财报验证', '投资假设', '财报目标', '决策质量评估', '决策日志', '证伪', '反复犯错', '执行纪律', '投资复盘'],
  '/life': ['本周复盘', '每周复盘', '周复盘', '本金目标', '400 万'],
  '/lab/portfolio-rebalance': ['再平衡', '权重'],
  '/invest/cbond-double-low-guide': ['可转债', '双低'],
  '/invest/bear-market-options': ['期权', '熊市', 'PMCC'],
  '/investment-plan-2026': ['投资计划', '三笔钱'],
}

/** 投资内搜索附加的词：旧页名、用途词、旧任务名；不进全站登记表 */
export function investSearchExtras(path: string, groupId: string): string {
  return [...(PAGE_ALIASES[path] ?? []), LEGACY_DESK_TITLE[groupId] ?? ''].filter(Boolean).join(' ')
}

const ALL_LINKS: Array<{ group: HubGroup; link: HubLink }> = INVEST_GROUPS.flatMap(group =>
  group.links.map(link => ({ group, link }))
)

function matchesPath(base: string, pathname: string): boolean {
  return pathname === base || pathname.startsWith(base + '/')
}

export function findInvestEntry(pathname: string): { group: HubGroup; link: HubLink } | null {
  if (matchesPath('/ai', pathname)) return null
  if (matchesPath('/daily-analysis/legacy', pathname)) {
    const parent = ALL_LINKS.find(entry => entry.link.path === '/daily-analysis')
    if (parent) return { group: parent.group, link: { path: '/daily-analysis/legacy', label: '每日分析 · 历史旧版', desc: '原有手工复盘、导入导出与云同步' } }
  }
  let best: { group: HubGroup; link: HubLink } | null = null
  for (const entry of ALL_LINKS) {
    if (!matchesPath(entry.link.path, pathname)) continue
    if (!best || entry.link.path.length > best.link.path.length) best = entry
  }
  return best
}

/** 页签组：[组长, ...页签]（按站点地图顺序）；这一页不在任何页签组里时返回 null */
export function tabFamily(group: HubGroup, link: HubLink): HubLink[] | null {
  const root = link.tabOf ?? link.path
  const tabs = group.links.filter(l => l.tabOf === root)
  if (tabs.length === 0) return null
  const head = group.links.find(l => l.path === root)
  return head ? [head, ...tabs] : tabs
}

/** 组内不是页签的入口（栏目页的卡片、上一级切换条） */
export const topLevelLinks = (group: HubGroup): HubLink[] => group.links.filter(l => !l.tabOf)

/** 页签条上的名字 */
export const tabLabel = (link: HubLink): string => link.tab ?? link.label

/** 组长在栏目页与上一级切换条上的名字 */
export const entryLabel = (link: HubLink): string => link.family?.label ?? link.label

export function isNavActive(itemPath: string, pathname: string): boolean {
  if (itemPath === '/') return pathname === '/'
  if (itemPath === '/directory') return ['/directory', '/knowledge', '/explore'].includes(pathname)
  if (itemPath === '/invest') {
    return matchesPath('/invest', pathname) || findInvestEntry(pathname) !== null
  }
  return matchesPath(itemPath, pathname)
}

export interface SearchablePage {
  path: string
  label: string
  group: string
  desc?: string
  archived?: boolean
  /** 页面名拼音首字母（小写，无空格；如 综合策略 → zhcl） */
  p?: string
}

export interface WorkbenchTool {
  path: string
  label: string
  desc: string
}

// 页面名拼音首字母（与 ⌘K 公司索引同口径；手写维护，覆盖中文标签）
const PAGE_PINYIN: Record<string, string> = {
  首页: 'sy', 全站目录: 'qzml', 全站蒲公英: 'qzpgy', 投资: 'tz', AI实验室: 'aisys', 博客: 'bk', 知识图谱: 'zstp', 自由之路: 'zyzl', 关于: 'gy',
  本机计划: 'bjjh', 我的书: 'wds', 作者的模拟持仓: 'zzdmncc', '2026 投资计划（作者示例）': '2026tzjhzzsl',
  市场快览: 'sckl gcp', 综合策略: 'zhcl', 宏观攻守: 'hggs', 市场雷达: 'scld', 宏观温度: 'hgwd', 预测市场: 'ycsc', 股市热力图: 'gsrlt qqhq',
  'A股每日复盘': 'agmrfp', 'A 股板块轮动': 'agbkld', 涨停板块: 'ztbk', 产业格局: 'cygj', 主题研究: 'ztyj',
  公司研究: 'gsyj', 财报日历: 'cbrl cbqz', 宏观数据日历: 'hgsjrl jjrl', 财经热点: 'cjrd', 国家队持仓: 'gjdcc', 候选池: 'hxc', 机会雷达: 'jhld',
  综合估值: 'zhgz', 宏观大师: 'hgds', 顶级投资人: 'djtzr', 'AI 降价与利润': 'aijjylr', 基本面量化: 'jbmlh',
  因子实验室: 'yzsys', 估值工作台: 'gzgzt', 'DCF 计算器': 'dcfjsq', 指数估值: 'zsgz', 伯格预期收益: 'bgqyys', 指数全景: 'zsqj',
  网格交易: 'wgjy', 财富自由计算器: 'cfzyjsq', 'ETF 类型与风险': 'etflxyfx', 'A 股 ETF 清单': 'agetfqd',
  'ETF 与行业研究笔记': 'etfyhyyjbj',
  我的策略: 'wdcl', 市场叙事引擎: 'scxsyq', 'AI Token 与产业链': 'aitokenycyl', 'AI 主题': 'aizt', 定制抗癌: 'dzka', 智能驾驶: 'znjs', 智能机器人: 'znjqr',
  中国半导体突破: 'zgbdttp', 创新药出海: 'cxych', 市场周期: 'sczq', 'Train 长历史回测': 'trainclshc', '可转债双低 · 操作指南': 'kzzsdczzn',
  熊市期权策略对比: 'xsqqcldb', '复盘：还要补什么': 'fphybsm', '债基研究报告（存档）': 'zjyjbgcd', 大师持仓: 'dscc', 研究筛出: 'yjsc', 债基研究报告: 'zjyjbg', 博主观点整理: 'bzgdzl', 'ETF 资金流': 'etfzjl',
  'ETF 主升浪': 'etfzsl', 行业观察池: 'hygcc', 创业板择时名单: 'cybzsmd', '沪深300择时名单': 'hs300zsmd', 策略总览: 'clzl', 策略说明书: 'clsms', 研究中: 'yjz', 通过检验: 'tgjy',
  三方案回测: 'sfahc', 择时实验: 'zssy', 组合再平衡回测: 'zhzphhc', 开盘啦: 'kpl', 同花顺: 'ths',
  今天几星: 'jtjx', 'AI 投研 Skills': 'aityskills', '道与术（短线策略）': 'dysdxcl',
  综合投资策略框架: 'zhtzclkj', 'A 股观察池（AI 扩散）': 'aggccai',
  '每日分析 · 历史旧版': 'mrfxlsjb', 从这里开始: 'czlks', 'Human 3.0 人生规划': 'human30rsgh', 我的一人公司: 'wdyrgs', 找生意: 'zsy',
  书的目录: 'sdml', 网格记录: 'wgjl', 'ETF 复盘 · 旧版': 'etffpjb', 'Train 策略': 'traincl', 全栈学习路线: 'qzxxlx',
  'dev-team 使用说明': 'devteamsysm', 美股数据中心: 'mgsjzx', '美股科技 ETF 对比': 'mgkjetfdb',
}

const withPinyin = (page: SearchablePage): SearchablePage => {
  const p = PAGE_PINYIN[page.label]
  return p ? { ...page, p } : page
}

// 不在导航和投资分组里、但有固定路径的页面（含并入别页的旧页面，地址指向它现在的页签）
const EXTRA_PAGES: SearchablePage[] = [
  { path: '/knowledge', label: '知识图谱', group: '个人工具', desc: '私人笔记，云端需访问码' },
  { path: '/explore', label: '全站蒲公英', group: '栏目', desc: '全站地图与搜索：站内每个页面、页签、书的章节、ETF 笔记、主题研究与公司都是一颗种子，按栏目聚团，亮线是真实的站内链接；可搜索、聚焦关联、直接打开' },
  { path: '/invest/macro-masters?view=top', label: '顶级投资人', group: '投资 · 宏观与周期', desc: '并入宏观大师的「六位精简版」页签（原 /invest/top-masters）：从九位宏观投资人中按可核对的长期业绩选出德鲁肯米勒、索罗斯、邓普顿、都铎·琼斯、达利欧、马克斯六位，各自的业绩与来源、怎么看周期、按其方法现在怎么看；读数为本站映射，不构成买卖建议' },
  { path: '/invest/macro-masters?view=holdings', label: '大师持仓', group: '投资 · 宏观与周期', desc: '宏观大师页的「大师持仓」页签：12 位投资人（价值组 6 位、宏观组 6 位）的 13F 季度持仓，点开每一位看各自的仓位分布（行业、资产类型、集中度）、完整持仓与季度变化；跨大师汇总；价值组持仓与公司库对接筛出可研究买入名单。每处标持仓真实日（报告期末）、申报日与下一期截止日；持仓只代表报告期末那一天，不是当前仓位，不构成买卖建议' },
  { path: '/life/one-person-company', label: '我的一人公司', group: '自由之路', desc: 'AI 时代个人公司战略 2027—2029：只学三样东西（导演、商人、老板）、六个探索方向（SaaS、自动化服务、投资工具、自媒体、小众电商、AI 创意）、24 周课程、投资研究生产线、时间分配与三年目标' },
  { path: '/life/opportunities', label: '找生意', group: '自由之路', desc: '商机研究的结论：查过多少条路、放下的都死在哪、现在在看的几条各自最大的疑问和停的条件、同类卖多少、怎么判断该不该投入、给自己定的期限' },
  { path: '/life/dual-track', label: '回国后的双线发展', group: '自由之路', desc: '一边找远程工作，一边做自己的事：AI Agent 应用开发、安卓开发、AI 短剧和 AI 视频三个方向查到什么、最大的疑问、看到什么停；先投简历再学的四关；三个作品找工作找生意都用得上；12 个月怎么走、签合同的六个条件、收入目标、什么时候考虑辞职；原计划的岗位、12 周学习和作品集' },
  { path: '/life/ai-video-studio', label: 'AI 视频工作室', group: '自由之路', desc: '文章自动做成视频值不值得做：有没有现成的、投资类视频的资质要求、先手工做 3 条的四关；AI 全自动视频生产系统工程蓝图 V1.0：LOCAL / PRO / HYBRID 三种模式、导演 · 素材 · 时间轴 · 质量四个引擎、理解配音字幕与图像视频音乐的模型选型、自动配乐与混音参数、项目 JSON 协议、Mac / Intel B60 / NVIDIA 硬件、离线验收与质检、五步开发里程碑；原版 PDF 可下载。只是设计，还没实测' },
  { path: '/life/ai-short-drama', label: 'AI 短剧工作台', group: '自由之路', desc: 'AI 短剧值不值得做：播放够高的有多少、播出要过什么审核、每一步最多花多少；LibTV 桌面端做短剧的策划：网站放自由之路、代码放本机 video-studio 当商业供应商、本地模型与工作室 LTX / Wan 并存；LibTV 能做什么（标明官网 / 官方仓库 / 第三方测评 / 没找到）、剧本到成片每步谁做留下什么、七条优化建议、用户协议要点、P1–P3 试点、Toonflow 等开源备选。只是策划，还没实测' },
  { path: '/life/human-3', label: 'Human 3.0 人生规划', group: '自由之路', desc: '四个大决定先怎么小试：离开全职工作、自由以后的每一天、远程工作、靠产品挣钱；怎么看是不是真想要；心智、身体、精神、事业四象限访谈与90天行动计划' },
  { path: '/daily-analysis/legacy', label: '每日分析 · 历史旧版', group: '投资 · 历史旧版', desc: '原有手工复盘、导入导出与云同步', archived: true },
  { path: '/first-book/slow-is-fast', label: '书的目录', group: '投资 · 入门与投资流程', desc: '《正念投资》目录与章节' },
  { path: '/grid-trading/records', label: '网格记录', group: '投资 · 网格与交易模拟', desc: '已保存的网格模拟与回测记录' },
  { path: '/etf-review/legacy', label: 'ETF 复盘 · 旧版', group: '投资 · 历史旧版', desc: '已由 Train 策略取代；保留用于导出本机浏览器里的旧复盘笔记', archived: true },
  { path: '/ai/fullstack-roadmap', label: '全栈学习路线', group: 'AI实验室', desc: 'AI 全栈开发学习计划' },
  { path: '/ai/dev-team', label: 'dev-team 使用说明', group: 'AI实验室', desc: 'Orca 开发团队的安装、自检、配置、派工与验证范围' },
].map(withPinyin)

/** 跳转面板与最近访问共用的页面注册表，由导航、投资分组和 AI 方向拼出，不另外手写 */
export const SEARCHABLE_PAGES: SearchablePage[] = [
  ...NAV_ITEMS.map(i => withPinyin({ path: i.path, label: i.label, group: '栏目' })),
  ...INVEST_DESKS.flatMap(desk => desk.groups.flatMap(g =>
    g.links.filter(l => !LAB_DIRECTION_SUMMARIES.some(d => l.path === `/ai/${d.slug}`)).map(l => withPinyin({
      path: l.path,
      label: l.label,
      group: `投资 · ${desk.groups.length === 1 ? desk.title : g.title}`,
      desc: l.desc,
      ...(l.archived ? { archived: true } : {}),
    }))
  )),
  ...EXTRA_PAGES,
  ...LAB_DIRECTION_SUMMARIES.map(d => withPinyin({ path: `/ai/${d.slug}`, label: d.title, group: 'AI实验室 · 方向', desc: d.reason })),
]

export function findSearchablePage(pathname: string): SearchablePage | null {
  return SEARCHABLE_PAGES.find(p => p.path === pathname) ?? null
}

/** 工作台卡片用短说明（≤18 字），不靠省略号截断长 desc */
const shortOf = (path: string, fallback: string): string => {
  const link = INVEST_GROUPS.flatMap(g => g.links).find(l => l.path === path)
  return link?.short ?? fallback
}

export const WORKBENCH_TOOLS: WorkbenchTool[] = [
  { path: '/invest/strategy', label: '综合策略', desc: shortOf('/invest/strategy', '宏观 + 股市：仓位怎么定') },
  { path: '/candidates', label: '候选池', desc: shortOf('/candidates', '我的候选与研究筛出') },
  { path: '/research-notes', label: '公司研究', desc: shortOf('/research-notes', '四个市场的公司库') },
  { path: '/valuation', label: '估值工作台', desc: shortOf('/valuation', '自动取财报，六法三情景') },
  { path: '/dcf', label: 'DCF', desc: shortOf('/dcf', '输入股票一键估算') },
  { path: '/grid-trading', label: '网格交易', desc: shortOf('/grid-trading', 'A 股 / ETF 网格回测') },
  { path: '/watch', label: '市场快览', desc: shortOf('/watch', '三地指数、情绪与资金流向') },
  { path: '/knowledge', label: '知识图谱', desc: '私人笔记，云端需访问码' },
  { path: '/explore', label: '全站蒲公英', desc: '公开的交互式站点地图' },
  { path: '/first-book', label: '我的书', desc: shortOf('/first-book', '《正念投资》全文与目录') },
]

/** 关键词按空格切开，每个词都要命中；label 开头 > label 包含 > 拼音首字母 > 其他字段；已舍弃永远最后 */
export function searchPages(query: string, pages: SearchablePage[] = SEARCHABLE_PAGES): SearchablePage[] {
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const first = terms[0]
  const py = /^[a-z]+$/.test(first ?? '') && (first?.length ?? 0) >= 2 ? first : ''
  const scored = pages.flatMap((page, index) => {
    const label = page.label.toLowerCase()
    // 别名（旧页名、用途词）也参与全站搜索；整词命中别名与页名包含同档，免得「复盘」只搜出名字里带复盘的旧页
    const aliases = (PAGE_ALIASES[page.path] ?? []).map(a => a.toLowerCase())
    const haystack = [page.label, page.group, page.desc ?? '', page.path, ...aliases].join(' ').toLowerCase()
    const pinyinHit = !!py && !!page.p && (page.p === py || page.p.startsWith(py))
    if (!terms.every(t => haystack.includes(t) || (page.p?.includes(t) ?? false))) return []
    const rank = !first ? 0
      : label.startsWith(first) ? 0
      : label.includes(first) || aliases.includes(first) ? 1
      : pinyinHit ? (page.p === py ? 2 : 3)
      : 4
    return [{ page, index, rank: rank + (page.archived ? 10 : 0) }]
  })
  return scored.sort((a, b) => a.rank - b.rank || a.index - b.index).map(s => s.page)
}

/** ⌘K 公司索引的一条（public/data/company-index.json，由 scripts/build-company-index.mjs 生成） */
export interface CompanyIndexEntry {
  c: string // 代码
  n: string // 名称
  m: 'us' | 'ndx' | 'adr' | 'hk' | 'cn'
  s?: string // 板块
  p?: string // 拼音首字母（仅含汉字的名称，构建时生成，如 txkg）
  q?: string // 全拼，无声调无空格（如 tengxunkonggu）
}

export const COMPANY_MARKET_LABEL: Record<CompanyIndexEntry['m'], string> = { us: '标普500', ndx: '纳指100', adr: '美股非标普', hk: '港股', cn: 'A股' }

export const companyPath = (e: Pick<CompanyIndexEntry, 'c' | 'm'>): string => `/research-notes/${e.m}/${encodeURIComponent(e.c)}`

const stripZeros = (s: string): string => s.replace(/^0+(?=.)/, '')

/**
 * 代码精确 > 代码前缀 > 名称前缀 > 名称包含 > 拼音首字母（精确 > 前缀）> 全拼（精确 > 前缀 > 包含）；不分大小写。
 * 纯数字查询对港股去掉前导零再比（700 / 0700 / 00700 都命中 00700）。
 * 拼音只对 2 个及以上纯字母的查询生效（可带空格，如 teng xun），排在代码和名称命中之后，
 * 所以 aapl 这类美股代码仍是代码命中排第一；全拼包含（maotai → 贵州茅台）至少 3 个字母，免得太散。
 */
export function searchCompanies(query: string, entries: CompanyIndexEntry[], limit = 8): CompanyIndexEntry[] {
  const q = query.trim().toLowerCase()
  if (!q) return []
  const digits = /^\d+$/.test(q)
  const py = /^[a-z\s]+$/.test(q) ? q.replace(/\s+/g, '') : ''
  const usePinyin = py.length >= 2
  const scored = entries.flatMap((e, index) => {
    const code = e.c.toLowerCase()
    const name = e.n.toLowerCase()
    const codeQ = digits && e.m === 'hk' ? stripZeros(q) : q
    const codeV = digits && e.m === 'hk' ? stripZeros(code) : code
    let rank = codeV === codeQ ? 0 : codeV.startsWith(codeQ) ? 1 : name.startsWith(q) ? 2 : name.includes(q) ? 3 : -1
    if (rank < 0 && usePinyin) {
      rank = e.p === py ? 4 : e.p?.startsWith(py) ? 5 : e.q === py ? 6 : e.q?.startsWith(py) ? 7 : py.length >= 3 && e.q?.includes(py) ? 8 : -1
    }
    return rank < 0 ? [] : [{ e, index, rank }]
  })
  return scored.sort((a, b) => a.rank - b.rank || a.index - b.index).slice(0, limit).map(s => s.e)
}

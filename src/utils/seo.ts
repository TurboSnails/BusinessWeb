import { LAB_DIRECTION_SUMMARIES } from '../data/aiLabDirections'
import { publishedManifest } from '../features/blog/generated-manifest'
import type { BlogEntry } from '../features/blog/catalog'

export const SITE_NAME = 'Live'
// canonical 始终指向主站（Vercel）；GitHub Pages 副本也会指向这里，避免重复收录
export const SITE_ORIGIN = (import.meta.env.VITE_SITE_URL as string | undefined) ?? 'https://business-web-black.vercel.app'

export interface RouteSeo {
  title: string
  description?: string
  /** 工具页、个人数据页不希望被收录 */
  noindex?: boolean
}

const DEFAULT_DESCRIPTION = '投资 · AI · 独立开发 · 自由生活。《正念投资》作者的长期实验。'

export const MACRO_MASTER_NAMES: Record<string, string> = {
  druckenmiller: '斯坦利·德鲁肯米勒',
  dalio: '瑞·达利欧',
  marks: '霍华德·马克斯',
  'tudor-jones': '保罗·都铎·琼斯',
  zweig: '马丁·茨威格',
  grantham: '杰里米·格兰瑟姆',
  soros: '乔治·索罗斯',
  templeton: '约翰·邓普顿爵士',
  kostolany: '安德烈·科斯托拉尼',
}

// 精确路径优先；其次按前缀匹配（最长前缀胜出）
const EXACT: Record<string, RouteSeo> = {
  '/': { title: 'Live｜投资 · AI · 独立开发 · 自由生活', description: DEFAULT_DESCRIPTION },
  '/invest': { title: '投资｜组合风险、公司研究与估值', description: '查看我的持仓、组合盈亏与市场环境，研究公司和基金，比较估值、记录候选并检验策略。' },
  '/invest/us-data': { title: '美股数据中心｜公司、行情与资金', noindex: true },
  '/notes': { title: 'ETF 与行业研究笔记', description: '宽基和行业基金的估值与趋势、行业报告、个股研究和交易方案。' },
  '/lab/portfolio-rebalance': { title: '组合再平衡回测｜历史风险与收益比较', noindex: true },
  '/invest/short-term-theme': { title: '短线策略｜分类回测排名与情绪分', description: '按回测结论、市场和持有期比较短线策略，查看扣费后净收益、风险和原始报告。含 A 股选股、可转债、基金与指数、期货期权、现金管理、海外市场及短线情绪分。' },
  '/invest/mid-term/ai': { title: 'AI 主题｜中线题材', description: 'AI 主题的产业逻辑、跟踪指标、失效条件、催化剂与公司研究。' },
  '/invest/mid-term/oncology': { title: '定制抗癌｜中线题材', description: '定制抗癌的产业逻辑、跟踪指标、失效条件、催化剂与公司研究。' },
  '/invest/mid-term/adas': { title: '智能驾驶｜中线题材', description: '智能驾驶的产业逻辑、跟踪指标、失效条件、催化剂与公司研究。' },
  '/invest/mid-term/robotics': { title: '智能机器人｜中线题材', description: '智能机器人的产业逻辑、跟踪指标、失效条件、催化剂与公司研究。' },
  '/invest/mid-term/cn-semis': { title: '中国半导体突破｜中线题材', description: '中国半导体突破的产业逻辑、跟踪指标、失效条件、催化剂与公司研究。' },
  '/invest/mid-term/biotech-global': { title: '创新药出海｜中线题材', description: '创新药出海的产业逻辑、跟踪指标、失效条件、催化剂与公司研究。' },
  '/invest/market-radar': { title: '市场雷达｜流动性、估值、拥挤度与交易结构', description: '自建的五维指标体系：流动性、估值、仓位与拥挤度、交易结构、盈利，各项读数与历史百分位，冷热的历史表现与公开检验；不构成买卖建议。' },
  '/invest/strategy/spec': { title: '综合策略说明书｜仓位规则完整版（带版本号）', description: '综合策略的完整规则：宏观攻守四支柱打分、五档仓位、熔断、十个月均线与修复确认、市场雷达冷热与九种状态的做法、执行节奏、回测证据与已知局限；每版带版本号，可逐章对比。不构成买卖建议。' },
  '/invest/factor-lab': { title: '因子实验室｜A 股、港股、美股因子挖掘与回测', description: '长期因子挖掘的研究基建：A 股（含退市股）、港股、美股与 SEC 财报数据，经典因子校验引擎，试验登记簿与锁箱护栏，每一轮挖掘的进度和候选。不构成买卖建议。' },
  '/invest/verified': { title: '通过检验｜9 项通过检验的策略，要不要照做', description: '通过检验的 9 项策略（港股高股息、A 股五月卖出、谷底回补 + 管理期货、板块轮动等），逐项用大白话写明要不要照做、怎么做、好处和坏处，并附过去的成绩和完整研究。不构成买卖建议。' },
  '/invest/train-backtests': { title: 'Train 策略长历史回测', description: '复算 Train 三套波段规则及 ETF 网格模拟，查看真实 ETF、指数代理和逐年收益与回撤。' },
  '/invest/strategy-health': { title: '策略失效监测｜前推表现与回撤恢复', description: '跟踪前推净值与基准差距，核对策略预警、回撤恢复和到期复核条件，查看自动复盘周报与月报。' },
  '/invest/strategies': { title: '策略总览｜长线配置、中线轮动与短线研究', description: '按期限、来源、研究进度和建议查投资策略，核对作者模拟组合、外部方法、回测证据与失效条件。' },
  '/invest/strategy-lab': { title: '研究中｜全部策略研究的记录、汇总与研究地图', description: '综合策略相关的全部预注册研究：按规则可信度、牛市后期、防下跌、仓位与分散、轮动、A 股 / 港股分页签；「全部汇总」把 77 项研究按能不能用列在一起，「研究地图」看 14 个方向哪些做过、哪些还空着，「监控」看影子与前推记录。不影响仓位，不构成买卖建议。' },
  '/invest/strategy': { title: '综合策略｜宏观攻守 + 市场雷达，仓位怎么定', description: '把宏观攻守和市场雷达合在一起看：仓位按宏观档位定，雷达冷热决定这一格怎么做；默认不借钱，× 1.3 配置只作对照；含九格历史表现与融合检验。不构成买卖建议。' },
  '/invest/top-masters': { title: '六位顶级投资人怎么看周期｜业绩、方法与当前读数', description: '德鲁肯米勒、索罗斯、邓普顿、都铎·琼斯、达利欧、马克斯六位：公开业绩与来源、周期框架、按其方法的当前判断，以及股票投资者能学什么；不构成买卖建议。' },
  '/invest/macro-masters': { title: '宏观大师怎么看周期｜当前位置与九位的方法', description: '汇总当前周期阶段与短线偏攻或偏守的证据，并对照九位宏观投资人的思路、指标与可靠性；均为本站口径，不构成买卖建议。' },
  '/invest/narrative': { title: '市场叙事引擎｜主题、担忧、预期差与可回测的预测', description: '自动发现 A 股主题的萌芽、扩张、过热与退潮，度量宏观担忧与预期差；预测带置信度与失效条件，按周冻结并做十年逐周回放；不构成买卖建议。', noindex: true },
  '/invest/polymarket': { title: '预测市场｜下注的人现在怎么想', description: 'Polymarket 上利率、衰退、通胀、巨头与 AI 泡沫的赌资共识：先看此刻一句读数和今天漂得最狠的，再扫宏观与股市两组。只作环境对照，不构成买卖建议。', noindex: true },
  '/invest/macro-posture': { title: '宏观攻守｜现在该进攻还是防守', description: '参考九位宏观投资人公开方法提炼的美股综合攻守指标：五档仓位与置信度、距离改判、外圈分级指标，以及 1973 年以来的公开回测。' },
  '/invest/index-valuation': { title: '指数估值｜历史分位、股债息差与伯格预期', description: '美股、A 股、港股主要指数的价格与市盈率历史分位、估值热力图、沪深300与标普500的股债息差，以及伯格公式（股息+盈利增速+估值变化）的长期预期收益拆解。分位高说明相对过去偏贵，不是卖出信号。' },
  '/ai/ai-skills': { title: 'AI Skills 工具库｜AI实验室', description: '下载项目决策三件套，跟着示例梳理设计原则、项目目标并验证想法。另有提问、开发协作、投资分析、视频创作与写作技能。' },
  '/industry-etf': { title: 'ETF 与债券基金清单', description: '宽基、策略、商品、货币 ETF、场外债基与 7 个行业组 59 只行业 ETF，附日周月均线、MACD、RSI 技术面与研究备注。' },
  '/invest/start': { title: '从这里开始｜普通人投资入门自测', description: '5 分钟自测：先确认该不该投，再看适合先打底、省心、结合还是研究路线；定下检查日。答案只存在你的浏览器，不构成投资建议、不承诺收益。' },
  '/invest/my-plan': { title: '作者的模拟持仓｜今日盈亏、累计盈亏与组合风险', description: '查看作者模拟组合的持仓明细、各仓盈亏、收益对比与风险分布。', noindex: true },
  '/invest/returns': { title: '收益归因｜个人投资流水与盈亏分解', description: '按本机流水核对本金、证券价差、分红、汇兑损益和交易税费。', noindex: true },
  '/invest/daily': { title: '每日决策中心｜个人组合与市场信号', description: '核对本机组合上限、计划与候选事项，查看最新策略档位和市场读数。', noindex: true },
  '/invest/portfolio-risk': { title: '组合底层风险｜持仓穿透与行业集中度', description: '查看个股和基金背后的跨市场公司敞口、行业分布与共同持仓，进行静态压力测试和历史压力回放。', noindex: true },
  '/invest/decision-quality': { title: '个人决策质量｜投资决策复盘', description: '核对投资依据、证伪条件和执行纪律，跟踪反复出现的错误。', noindex: true },
  '/invest/dashboard': { title: '投资决策仪表盘｜六维市场观察', description: '对照美股、A 股和港股的六维市场读数，检查本周变化、策略失效监测、组合风险与历史判断。', noindex: true },
  '/invest/etf': { title: 'ETF 投资指南', description: 'ETF 的选择、定投与网格交易思路。' },
  '/invest/tech-etf-compare': { title: '美股科技 ETF 对比｜XLK、VGT、SMH 等能长期跑赢 QQQ 吗', description: '16 只美股科技与成长 ETF 对比纳指 100（QQQ）：各期年化收益与超额、最大回撤（含 2000、2008、2020、2022 年）、波动、夏普、滚动 5 年跑赢比例、起点不同结论怎么变，官方持仓前十大与和 QQQ 的重合度；收盘后自动更新，不构成买卖建议。' },
  '/invest/bear-market-options': { title: '熊市期权策略对比｜正股定投、卖 Put、LEAPS 杠铃、PMCC 怎么选', description: 'QQQ 上四套熊市方案在 V 型快反、2022 式漫长熊市、死猫跳三种行情下的模型推演成绩单，三条铁律与按市场阶段、账户体量的对照表；附核对：名次主要由股票暴露决定。不构成投资建议。' },
  '/invest/my-rules': { title: '我的策略｜这个月要做什么', description: '作者选用的四条规则：宏观攻守 v2.2 定美股股票比例、可转债双低放卫星、谷底回补 + 管理期货补位、A 股宽基 ETF 择时；每月读数和该做的事。不构成投资建议。', noindex: true },
  '/invest/playbook': { title: '投资分析流程｜九个阶段各判断什么', description: '从定规则、定仓位、找方向、研究公司、估值、下单到卖出和复盘共九步：每步写明判断什么、怎么定、什么时候停，附个股买入前 13 道门槛、有效策略分类、行情对照和论文依据。不构成投资建议。' },
  '/invest/review': { title: '复盘：还要补什么｜改进清单做到哪了', description: '列过的 8 件改进做到哪了，再按复查日回头看自己写过的投资决定。不构成投资建议。', noindex: true },
  '/invest/cbond-double-low-guide': { title: '可转债双低 · 操作指南', description: '按 L-093 的月末名单换算整手和调仓差额，核对强赎与到期风险，下载调仓日历。' },
  '/invest/fundamental-quant': { title: '基本面量化｜A 股全市场选股器、因子证据与策略回测', description: '用事先写定的基本面规则给全 A 股打分：价值、质量、成长、盈余惊喜等 13 个因子的行业内位置，8 套规则的历史证据、扣成本回测、回撤与月度前推跟踪。' },
  '/invest/screener': { title: '全市场选股｜美股 SEC 财务筛选', description: '按营收、利润率、增长、现金流和公众流通市值筛选美股。数据来自 SEC EDGAR。市值与估值倍数待行情许可确认后开放。不构成买卖建议。' },
  '/invest/bond-fund-report': { title: '债基研究报告｜1—3 年持有', description: '2026 年 10 月债券基金研究报告存档，整理中短债、纯债与二级债基的历史数据和风险。原文数据未逐条复核。', noindex: true },
  '/invest/national-team': { title: '国家队持仓｜汇金、证金、社保的 A 股持仓', description: '按报告期追踪中央汇金、证金公司、社保基金等持有的 A 股：机构、行业、个股持仓与季度变化。' },
  // 对他人公开视频的整理，含未核实的说法，不交给搜索引擎
  '/invest/blogger-views': { title: '博主观点整理', description: '财经博主公开视频的逐条整理，仅作了解。', noindex: true },
  '/ai': { title: 'AI实验室｜独立开发与 AI 学习路线', description: '查看最新实验记录，试用 AI 工具，跟着 8 周学习路线做一个完整应用。' },
  '/blog': { title: '博客｜投资、AI 与自由生活', description: '关于投资的耐心、AI 的实践，和通往自由生活的每一步。' },
  '/ai/fullstack-roadmap': { title: 'AI 全栈学习路线', description: '从零到独立开发者的 AI 全栈学习计划。' },
  '/ai/dev-team': { title: 'dev-team 使用说明｜Orca 开发团队', description: 'Orca 开发团队 dev-team 的完整使用说明：安装、自检、项目配置、日常派工、交接与验证范围，含完整 ZIP 和原文下载。' },
  '/life/my-analysis': { title: '我的人生解析', description: '个人访谈结论，需密码解锁阅读。', noindex: true },
  '/life/dual-track': { title: '回国后的双线发展｜找远程工作和做自己的事', description: '查完市场再定方向：AI Agent、安卓、AI 视频三类岗位各自的证据和疑问，先投简历再学的四关，三个作品两头用，12 个月怎么走，看到什么就停。' },
  '/life/ai-video-studio': { title: 'AI 视频工作室', description: '文章自动做成视频，先手工做 3 条再决定写不写程序；附 AI 全自动视频生产系统工程蓝图：本地优先、商业旗舰双引擎，从文档到导演、配音、配乐、混音、字幕、渲染与质检；模型选型、硬件、里程碑与参考资料。' },
  '/life/ai-short-drama': { title: 'AI 短剧工作台｜LibTV 桌面端 + 本地模型', description: 'AI 短剧当兴趣可以，当生意很难：播放数据、播出审核和每一步的花费上限；附用 LibTV 桌面端做短剧的策划：放在哪里、LibTV 已核实与未核实的能力、剧本到成片的分工、优化建议、用户协议要点、三步试点和开源备选。' },
  '/life/one-person-company': { title: '我的一人公司', description: 'AI 时代个人公司战略 2027—2029：六个探索方向、24 周课程、投资研究生产线与三年目标。' },
  '/life/opportunities': { title: '找生意', description: '一个人找小生意的公开记录：查过哪些路、为什么放下、现在在看哪几条、怎么判断该继续还是该停。' },
  '/life/human-3': { title: 'Human 3.0 人生规划', description: '四个大决定先小试再拍板，再用逐题访谈梳理心智、身体、精神、事业与90天行动。', noindex: true },
  '/life': { title: '自由之路', description: '自由生活的长期实验记录：攒本金、经营一人公司、日常修行。' },
  '/about': { title: '关于', description: '《正念投资》作者，投资、AI 与独立开发的长期实验。' },
  '/pulse': { title: '股市热力图', description: '美股、港股、A股指数成分热力图与指数走势。' },
  '/investment-plan-2026': { title: '投资计划', description: '资产配置、纪律红线、风险阶段与产业趋势判断。' },
  '/mainland-investment-targets': { title: 'A 股观察池（存档）', description: '2026 年 1 月的 AI 主题标的清单存档，内容已过期，不构成投资建议。', noindex: true },
  '/daily-analysis': { title: '每日分析', description: '自动获取 A 股指数、成交额、涨跌停、连板梯队和股票排行榜，保留交易日快照。' },
  '/daily-analysis/legacy': { title: '每日分析 · 历史旧版', description: '原有手工复盘记录、导入导出与云同步。', noindex: true },
  '/limit-up-analysis': { title: '涨停板分析', description: '涨停板数据与题材轮动复盘。' },
  '/market-mood': { title: '开盘啦 · 市场情绪', description: '参照开盘啦市场情绪页，收盘后的 A 股短线情绪：综合强度、涨停表现、连板强度、活跃股与市场量能。' },
  '/market-mood/daban': { title: '开盘啦 · 打板', description: '参照开盘啦打板页：涨停、炸板、跌停、自然涨停、曾跌停、新股与竞价逐股列表，个股溢价基因。' },
  '/market-mood/lhb': { title: '开盘啦 · 龙虎榜', description: '参照开盘啦龙虎榜：每日上榜个股、买卖席位、机构与活跃营业部。' },
  '/market-mood/plates': { title: '开盘啦 · 板块题材', description: '参照开盘啦板块页：行业与概念排行、板块强度、题材涨停分布。' },
  '/market-mood/funds': { title: '开盘啦 · 资金', description: '参照开盘啦资金页：全市场与个股主力资金、行业资金流。' },
  '/market-mood/abnormal': { title: '开盘啦 · 异动监管', description: '参照开盘啦异动监管：偏离值与严重异动预警、停复牌、会不会上龙虎榜、盘中异动雷达。' },
  '/market-mood/review': { title: '开盘啦 · 复盘', description: '参照开盘啦复盘：赚钱效应、盘面亮点标签、亏钱效应、百日新高、涨跌停家数曲线。' },
  '/market-mood/rank': { title: '开盘啦 · 人气排行', description: '参照开盘啦榜单：人气榜、个股与板块区间排行、机构多日榜。' },
  '/market-mood/auction': { title: '开盘啦 · 竞价尾盘', description: '参照开盘啦竞价与尾盘：早盘竞价复盘、板块竞价、尾盘集合竞价。' },
  '/market-mood/disclosure': { title: '开盘啦 · 财报避雷', description: '参照开盘啦业绩与避雷：业绩披露日历与超预期、ST 与退市风险、股东人数、大宗交易、机构调研。' },
  '/market-mood/timeline': { title: '开盘啦 · 时间线', description: '参照开盘啦大盘直播与市场雷达：盘后还原的当日盘面时间线、板块异动与个股异动。' },
  '/market-mood/holders': { title: '开盘啦 · 持仓两融', description: '参照开盘啦资金与股东：融资融券个股排行、基金季度持仓变化、牛散追踪。' },
  '/market-mood/stock': { title: '开盘啦 · 个股', description: '盘后个股检索：区间统计、月度收益率、筹码分布模型、PE/PB 历史估值带与分位。' },
  '/market-mood/irm': { title: '开盘啦 · 互动问答', description: '参照开盘啦互动易：深交所互动易与上证 e 互动每日问答、问询函与监管函。' },
  '/jixing': { title: '今天几星 · 今日星级', description: '参照微信小程序「今天几星」：本站按公开估值数据自算的 A 股市场星级（1–5.9 星）与 2012 年以来的历史星级。' },
  '/jixing/table': { title: '今天几星 · 估值表', description: '参照「今天几星」估值表：A 股宽基、行业、红利等指数的市盈率、市净率、股息率及历史百分位，标注低估 / 正常 / 高估；支持按名称与代码搜索。' },
  '/jixing/threshold': { title: '今天几星 · 便宜线', description: '各指数再跌多少才便宜、再涨多少才算贵：便宜线和贵的线按近 10 年 30% / 70% 分位算。' },
  '/jixing/map': { title: '今天几星 · 指数地图', description: '把估值表指数按分组与规模×风格象限排布，一眼看估值状态；可跳到估值表对应行。' },
  '/jixing/daily': { title: '今天几星 · 指数日报', description: '每个交易日的星级变化、指数涨跌、PE/PB 分位变动，以及进入 / 退出低估与高估的名单。' },
  '/jixing/global': { title: '今天几星 · 港股全球', description: '参照「今天几星」港股与全球估值：恒生、恒生科技、标普 500、纳斯达克 100 等指数估值百分位与黄金。' },
  '/jixing/signals': { title: '今天几星 · 牛熊信号板', description: '参照「今天几星」牛熊信号板：巴菲特指标、股债性价比、全收益/M2、市净率百分位、融资成交与本站整理的市场消息。' },
  '/ths-mood': { title: '同花顺 · 市场情绪', description: '参照同花顺 App 的市场情绪与涨停模块，收盘后的 A 股情绪指数、盘面评分、短线风向标、涨停封成比与涨停分析。' },
  '/ths-mood/market': { title: '同花顺 · 市场', description: '参照同花顺「市场」分析页：主要指数估值分区、资金供需、货币与债市风向。' },
  '/ths-mood/cbond': { title: '同花顺 · 可转债', description: '参照同花顺可转债专区：转债全景、选债表、套利机会、打新债日历。' },
  '/ths-mood/datacenter': { title: '同花顺 · 数据中心', description: '参照同花顺数据中心：新股与次新、限售解禁、增减持、质押与商誉风险。' },
  '/ths-mood/hk': { title: '同花顺 · 港股通与AH', description: '参照同花顺港股通：南向资金、AH 溢价、港股通持股变化、港股卖空。' },
  '/ths-mood/etf': { title: '同花顺 · ETF资金', description: '参照同花顺 ETF 专区：宽基 ETF 份额与申购净流入、指数调仓。' },
  '/ths-mood/screener': { title: '同花顺 · 技术选股', description: '参照同花顺选股预设：收盘后按技术条件筛选全市场，附全市场新高与涨跌家数走势。' },
  '/ths-mood/industry': { title: '同花顺 · 行业景气', description: '参照同花顺板块景气度：行业估值分位、盈利与增速、股息率，以及指数贡献度。' },
  '/trading-philosophy': { title: '交易哲学', description: '长期主义的交易原则与纪律。' },
  '/sector-rotation': { title: '板块轮动', description: '行业板块轮动的观察框架与数据。' },
  '/investment-strategy': { title: '投资策略', description: '长期投资的策略框架与执行方法。' },
  '/first-book': { title: '我的书｜《正念投资》', description: '《正念投资》及相关写作全文在线阅读。' },
  '/first-book/slow-is-fast': { title: '正念投资｜在线阅读', description: '从家庭资金安排到公司研究，用规则管理投资。选择适合自己的阅读路线，学习配置、估值、风险与复盘。' },
  '/future-trends': { title: '主题研究', description: 'AI、机器人、固态电池等主题的产业链、核心公司与逐家研究。' },
  '/watch': { title: '市场快览', description: '三地主要指数、A 股情绪、资金流向与宏观风险摘要。', noindex: true },
  '/invest/macro-calendar': { title: '宏观数据日历｜经济数据与央行议息', description: '主要经济体未来五周的经济数据公布与央行议息、统计发布会等宏观事件，北京时间，带预期值、前值与公布值；来源华尔街见闻财经日历。不构成投资建议。', noindex: true },
  '/invest/news': { title: '财经热点｜最近一周要闻', description: '华尔街见闻最近 7 天的文章、热榜与重要快讯，按事件归类，可按市场、题材与关键词筛选；只列标题与摘录，链接原文。不构成投资建议。', noindex: true },
  '/candidates': { title: '候选池', description: '我的候选公司与按历史情景门槛筛选的研究公司，一键进入估值、DCF 与网格。', noindex: true },
  '/industry-landscape': { title: '产业格局', description: '重点产业链与竞争格局梳理。' },
  '/research-notes': { title: '研究笔记｜公司与行业研究', description: '沪深 A 股、港股、美股的公司研究笔记与审计报告。' },
  '/etf-review/legacy': { title: 'ETF 复盘 · 旧版', description: '已由 Train 策略取代，保留用于导出旧复盘笔记。', noindex: true },
  '/grid-trading': { title: '网格交易计算器', description: 'ETF 与个股网格交易的参数求解、回测与模拟。' },
  '/money-freedom': { title: '财富自由计算器', description: '用 480X + K×n + M + H 估算一生所需的钱，推算自由年龄，并对照 4% 法则。' },
  '/valuation': { title: '公司估值工作台', noindex: true },
  '/invest/ai-token-economics': { title: 'AI Token 与产业链｜用量、价格、AI 云与实验室增速', description: 'Token 用量与价格、Fireworks 与 Baseten、Databricks 与 Snowflake、AI 云增速与资本开支、OpenAI 与 Anthropic 收入，按维度综合分析，公司数字附出处。', noindex: true },
  '/invest/comprehensive-valuation': { title: '综合估值｜四维方法与三情景测算', description: '从资产质量、交叉估值、预期差到风险预算，手工测算三情景收益与赔率，导出公司研究卡。', noindex: true },
  '/dcf': { title: 'DCF 估值', noindex: true },
  '/index-panorama': { title: '指数全景｜宽基与行业估值分位', description: 'A 股宽基、行业与主题指数的点位与估值分位，另附港股、美股主要宽基作跨境对照；详情含可自定义时段的位置象限与已核实相关 ETF。静态收盘数据包。' },
  '/index-panorama/': { title: '指数全景｜宽基与行业估值分位', description: 'A 股宽基、行业与主题指数的点位与估值分位，另附港股、美股主要宽基作跨境对照；详情含可自定义时段的位置象限与已核实相关 ETF。静态收盘数据包。' },
  '/lab/etf-timing': { title: '择时实验｜择时＋只认金叉（观察中）', description: '一条 ETF 择时规则的逐步检验：样本外检验、2011 年起指数长历史检验与每周影子运行记录。观察中、未验证，不是买卖指令。', noindex: true },
  '/lab/etf-flow': { title: 'ETF 资金流｜全A/宽基申购净流入（实验）', description: '同花顺原口径全市场与宽基 ETF 日度申购净流入叠加上证指数。实验观察，不是买卖指令。', noindex: true },
  '/lab/etf-uptrend': { title: 'ETF 主升浪｜区间与倒推历史（实验）', description: '同花顺主升浪每日快照：名单、历史上涨区间、AI 上涨原因与倒推历史。来源非自有模型，观察中，不是买卖指令。', noindex: true },
  '/lab/etf-watch-pool': { title: '行业基金研究记录｜存档', description: '这份研究名单已停止更新。只留着存档。', noindex: true },
  '/lab/etf-macd-good': { title: '创业板研究名单｜存档', description: '这份研究名单已停止更新。只留着存档。', noindex: true },
  '/lab/etf-hs300-timing': { title: '沪深 300 研究名单｜存档', description: '这份研究名单已停止更新。只留着存档。', noindex: true },
  '/lab/etf-signal-plans': { title: '三方案回测｜创业板/沪深300/纯MACD（实验）', description: '单只 ETF 的三套研究口径波段回测。不并入网格，不是买卖指令。', noindex: true },
  '/earnings': { title: '财报日历', description: '公司库未来六周的财报日、一致预期与历史超预期幅度，附站内评级、三情景位置与这次要验证的事项。不预测、不荐股。' },
  '/radar': { title: '机会雷达', description: '按林奇分类分两条线的研究短名单：价值回归（正常盈利 + DCF 买入参考价）与快速增长（增速持续 + PE 压力条件），护城河与财务稳健加减分，每日更新。' },
  '/directory': { title: '全站目录', description: '按用途浏览投资计划、公司研究、市场观察、估值工具、AI 项目与生活笔记。' },
  '/knowledge': { title: '知识图谱', noindex: true },
  '/explore': { title: '全站蒲公英', description: '全站地图与搜索：每个页面、页签、章节、笔记、主题研究与公司都是一颗种子，按栏目聚团，亮线是真实的站内链接。' },
  '/monitor': { title: '监控面板', noindex: true },
}

const PREFIX: Array<[string, RouteSeo]> = [
  ['/grid-trading/records', { title: '网格交易记录', noindex: true }],
  ['/invest/blogger-views/', { title: '博主观点整理', noindex: true }],
  ['/first-book/read/', { title: '《正念投资》在线阅读', description: '《正念投资》章节全文在线阅读。' }],
  ['/notes/', { title: 'ETF 研究笔记｜基金分析', noindex: true }],
  ['/research-notes/', { title: '公司研究笔记', description: '单家公司的研究笔记、财务与估值要点。' }],
  ['/future-trends/solid-state/', { title: '固态电池｜公司研究', description: '固态电池公司业务敞口、财务质量、估值假设、多空观点与证据。' }],
  ['/future-trends/company/', { title: '主题研究｜公司研究', description: '公司经营、护城河、隐忧、情景估值与研究证据。' }],
  ['/ai/', { title: 'AI 实验方向', description: 'AI 独立开发的实验方向与笔记。' }],
]

export function resolveSeo(pathname: string, blogEntries: BlogEntry[] = publishedManifest): RouteSeo & { known: boolean } {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname
  const exact = EXACT[path]
  if (exact) return { ...exact, known: true }
  if (path.startsWith('/invest/macro-masters/')) {
    const name = MACRO_MASTER_NAMES[path.slice('/invest/macro-masters/'.length)]
    if (name) return { title: `${name}怎么看周期｜宏观大师`, description: `${name}的周期思路、观察指标、近似读数与公开局限；均为本站整理，不构成买卖建议。`, known: true }
    return { title: '页面不存在', noindex: true, known: false }
  }
  if (path.startsWith('/blog/')) {
    const slug = path.slice('/blog/'.length)
    const post = blogEntries.find(entry => entry.status === 'published' && entry.slug === slug)
    return post ? { title: `${post.title}｜博客`, description: post.summary, known: true } : { title: '页面不存在', noindex: true, known: false }
  }
  const direction = path.startsWith('/ai/') ? LAB_DIRECTION_SUMMARIES.find(d => d.slug === path.slice('/ai/'.length)) : undefined
  if (direction) return { title: `${direction.title}｜AI实验室`, description: direction.reason, known: true }
  let best: [string, RouteSeo] | undefined
  for (const entry of PREFIX) {
    const [prefix] = entry
    if (path.startsWith(prefix) && (!best || prefix.length > best[0].length)) best = entry
  }
  if (best) return { ...best[1], known: true }
  return { title: '页面不存在', noindex: true, known: false }
}

export function formatTitle(title: string): string {
  return title.includes(SITE_NAME) ? title : `${title} | ${SITE_NAME}`
}

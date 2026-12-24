// 九个阶段各判断什么。判断线的来源写在 basis：paper 论文、site 本站回测、rule 现行规则、habit 没检验过的经验值。
// 依据全文：docs/research/analysis-system-2026-12-23/RESULTS.md；改这里时一起改那份文档。
import { COOLING_RULE, SINGLE_CAP, THEME_CAP, WRONG_EXIT } from '../plan/decisionLines'
import type { Stage } from './types'

export const BASIS_LABEL = { paper: '论文', site: '本站回测', rule: '现行规则', habit: '经验值，未检验' } as const

export const STAGES: readonly Stage[] = [
  {
    id: 0, name: '定规则', question: '这笔钱多久不用、能亏多少、和谁比、归哪本账？', when: '每年一次',
    key: '先写下跌 40% 时你会怎么做，再谈买什么。',
    checks: [
      { q: '五年内要不要用这笔钱？', look: '未来五年的大额支出和应急钱', rule: '要用的不放股票，另留 6–12 个月开支。', basis: 'habit' },
      { q: '最多能亏多少元？', look: '把现有金额乘以 0.6，看剩下的数', rule: '看到这个数会想卖，就先降股票比例。现行方案遇到 2008 级别约跌 37%–40%。把能亏的金额写成一个数，后面定仓位要用。', basis: 'site' },
      { q: '能忍受落后几年？', look: '方案和只买标普的差距', rule: '2016 年起方案每年比只买标普少约 2.5 个百分点。忍不了就现在改，不要中途改。', basis: 'site' },
      { q: '归哪本账？', look: '买入理由和打算拿多久', rule: '长线写理由和认错条件；波段写价格和到期日，合计不超过 15%。', basis: 'rule' },
    ],
    stop: ['五年内要用的钱还没分开', '写不出跌 40% 时怎么做', '需要借钱'],
    ignore: ['只看美国过去一百年，就说拿 20 年一定赚', '只看平均年化，不看最差那几年'],
    tools: [{ label: '我的策略', to: '/invest/my-rules' }, { label: '本机计划', to: '/invest/my-plan?view=local' }],
    papers: ['Anarkulova-2022', 'WangLiLiu-2017', 'bian-2026'], studies: ['L-113', 'L-157', 'L-158'],
  },
  {
    id: 1, name: '定总仓位', question: '现在的大环境下，股票该放多少？', when: '每月一次，月末',
    key: '只看规则档位有没有变。没变就什么都不做。',
    checks: [
      { q: '宏观档位换了吗？', look: '宏观攻守的月末正式档位', rule: '五档对应股票 100%、85%、70%、50%、30%，只管策略资金里规则③那 40%，不管个股。没换档就不动。', basis: 'rule' },
      { q: '谷底回补触发了吗？', look: '恐慌、深跌、波动回落、站回十个月均线四个条件', rule: '四个全亮才把规则③补满股票，不借钱。', basis: 'rule' },
      { q: '市场贵不贵？', look: '市盈率、股债收益差', rule: '贵只下调未来十年的回报预期，不改仓位。', basis: 'paper' },
      { q: '这是长熊市还是急跌？', look: '跌了多久，档位有没有变', rule: '一两个月的急跌来不及躲，不追着卖。规则能帮的是拖一年以上的熊市。', basis: 'site' },
    ],
    stop: ['数据缺失或过期：保持上月仓位，不猜', '想做的动作不在规则里：写下来，月末再看'],
    ignore: ['市盈率超过 30 这类整数关口', '10 年减 2 年国债利差倒挂', '单月非农', '情绪和过热读数'],
    tools: [{ label: '综合策略', to: '/invest/strategy' }, { label: '宏观攻守', to: '/invest/macro-posture' }, { label: '每日决策中心', to: '/invest/daily' }],
    papers: ['Goyal-2024', 'CampbellThompson-2008', 'Zakamulin-2014', 'Cederburg-2020', 'Huang-2020', 'EngstromSharpe-2019', 'Boyd-2005'], studies: ['L-007', 'L-078', 'L-002', 'L-022', 'L-097'],
  },
  {
    id: 2, name: '分资产与市场', question: '美股、A 股、转债、管理期货、现金各放多少？', when: '每年第一个交易日',
    key: '比例定好，一年恢复一次，中间不因涨跌调整。',
    checks: [
      { q: '比例偏了吗？', look: '标普一直持有 40、美股按月调整 40、可转债双低 10、红利低波 5、A 股四只宽基 5', rule: '每年第一个交易日恢复，平时只执行各条规则自己的换仓。', basis: 'rule' },
      { q: '是不是太依赖一个国家？', look: '把个股也算进去，看美国、内地、香港各占多少', rule: '单一国家超过 80%，写下「它十年不涨我怎么办」。写不出就不再往那里加钱。', basis: 'habit' },
      { q: '有没有重复计算？', look: '红利低波、港股高股息是同一种风格；规则①③是同一个信号', rule: '同一来源合在一起看占比，不各算一份分散。', basis: 'site' },
      { q: '新来的钱怎么投？', look: '是否已有明确比例', rule: '按比例一次投入；怕后悔就分三个月，日期和金额先写死。', basis: 'paper' },
    ],
    stop: ['说不清这项资产在什么行情帮忙、什么行情拖累', '想加它的主要理由是最近涨得好'],
    ignore: ['哪国经济增长快', '优化软件算出的精确比例', '在国家之间追涨', '「黄金一定避险」'],
    tools: [{ label: '这笔钱怎么分', to: '/invest/my-rules#ip-owner-plan-title' }, { label: '组合底层风险', to: '/invest/portfolio-risk' }],
    papers: ['Asness-2011', 'Anarkulova-2024', 'Ritter-2005', 'Molenaar-2024', 'BaurMcDermott-2010', 'DeMiguel-2009', 'Dichtl-2014', 'FinlayZorn-2023', 'HutchinsonOBrien-2014'], studies: ['L-157', 'L-158', 'L-102', 'L-034'],
  },
  {
    id: 3, name: '找方向', question: '哪些行业、题材值得花时间研究？', when: '每季一次',
    key: '这一步只产出研究名单，不产出买单。',
    checks: [
      { q: '为什么不直接买宽基？', look: '你的判断和市场已经知道的有什么不同', rule: '写得出一条能被财报推翻的不同看法才继续；写不出就买宽基，到此为止。', basis: 'paper' },
      { q: '是不是已经涨过头？', look: '行业两年涨了多少，比大盘多涨多少', rule: '两个数都超过一倍就不新开仓：美国历史上，之后两年内跌四成以上的概率约 53%，平时是 14%。平均回报并不差，所以只管别重仓，不管清仓。', basis: 'paper' },
      { q: '工具是不是刚为热点发行？', look: '主题 ETF 的上市日期', rule: '上市不满五年先不买。美国这类 ETF 头五年经风险调整后累计约落后 30%，不是账户亏 30%。', basis: 'paper' },
      { q: '公司是不是刚上市？', look: '上市年数，上市前后的资产回报率', rule: '上市不满三年先放观察名单，利润率用上市后的。', basis: 'habit' },
    ],
    stop: ['理由只剩空间大、国家支持、别人都在说', '说不出这个行业谁在赚钱'],
    ignore: ['A 股行业过去一年的涨幅排名', '机构调研、龙虎榜、股东户数', '短线题材和首板'],
    tools: [{ label: '产业格局', to: '/industry-landscape' }, { label: '主题研究', to: '/future-trends' }, { label: '叙事引擎', to: '/invest/narrative' }],
    papers: ['Bessembinder-2023', 'Greenwood-2019', 'BenDavid-2023', 'Allen-2024', 'Moskowitz-1999', 'Chui-2022'], studies: ['L-037', 'L-052', 'L-143', 'L-159'],
  },
  {
    id: 4, name: '研究公司', question: '它靠什么赚钱，能不能持续，财报可不可信？', when: '每家一次，每次财报后更新',
    key: '先排雷，再看生意，最后看增长。排雷不过就不用往下看。',
    checks: [
      { q: '会不会撑不下去？', look: '现金、经营现金流、资本开支、一年内到期的债、是否连亏', rule: '现金加经营现金流减资本开支，不够还一年内到期的债，停。连亏两年还靠融资，停。银行和保险不适用。', basis: 'habit' },
      { q: '股份是不是越来越多？', look: '近三年总股本，每股利润和净利润的增速', rule: '股本三年多了 10% 以上、每股利润没跟上，停。', basis: 'habit' },
      { q: '账目可信吗？', look: '应收和存货、经营现金流、审计意见', rule: '一项说不清，查附注和问询函；两项说不清，停。', basis: 'habit' },
      { q: '是不是一门好生意？', look: '毛利 ÷ 总资产、投入资本回报率，和同行比五年', rule: '五年都高于同行中位数才算好；只有最近一年高，按会回落处理。', basis: 'habit' },
      { q: '高利润和高增长能持续多久？', look: '利润率离行业中位数多远，收入和利润分开看', rule: '默认逐年向行业中位数靠拢。想假设不回落，写明专利、网络、转换成本或牌照。', basis: 'paper' },
    ],
    stop: ['前两问任何一问不过', '三句话讲不清它向谁收钱、客户为什么不走', '所有理由都来自公司自己或卖方研报'],
    ignore: ['过去三年利润增速直接往后推', '高管增持、回购公告（A 股）', 'AI 过去预测很准的说法'],
    tools: [{ label: '公司研究', to: '/research-notes' }, { label: '财报日历', to: '/earnings' }, { label: '基本面量化', to: '/invest/fundamental-quant' }],
    papers: ['Campbell-2011', 'McLeanPontiffWatanabe-2009', 'Beneish-2022', 'Walkshausl-2020', 'NovyMarx-2013', 'FamaFrench-2000', 'Chan-2003', 'Martineau-2022', 'LopezLira-2025'], studies: ['L-038', 'L-043', 'L-054', 'L-161'],
  },
  {
    id: 5, name: '估值与赔率', question: '现价已经包含了什么，错了亏多少、对了赚多少？', when: '每家一次，每次财报后更新',
    key: '不问值多少钱，问现价要求它增长多快。',
    checks: [
      { q: '现价要求它增长多快？', look: 'DCF 页的隐含增速；先看起始那一年正不正常', rule: '要求利润十年年化增长超过 20%，历史上只有约一成美国公司做到。写不出它凭什么，停。', basis: 'paper' },
      { q: '这个估值经不经得起改？', look: '终值占比；折现率、终值增速分开各动 1 个百分点；和另一套估值比', rule: '终值占比超过 80%、一动结论就翻转，或两套估值差一倍以上，都算「不知道」，停。', basis: 'habit' },
      { q: '对了赚多少，错了亏多少？', look: '悲观、中性、乐观三种情形，写清利润和倍数', rule: '悲观再往下放一档；上涨空间至少是悲观跌幅的 2 倍。仓位 × 悲观跌幅，就是总资产会亏多少。', basis: 'habit' },
      { q: '是便宜，还是正在变坏？', look: '股价跌的时候，利润预期跌了多少', rule: '利润预期跌得和股价一样多，就没有变便宜。', basis: 'habit' },
    ],
    stop: ['只有乐观情形才赚钱', '换一个合理的折现率，结论就反过来', '估值依赖的利润要先融资才能实现'],
    ignore: ['分析师目标价', '分析师长期增长预测', '离最高点跌了多少', 'PEG 低于 1'],
    tools: [{ label: 'DCF 计算器', to: '/dcf' }, { label: '综合估值', to: '/invest/comprehensive-valuation' }, { label: '指数估值', to: '/invest/index-valuation' }],
    papers: ['Chan-2003', 'Bradshaw-2013', 'Green-2016', 'LiuNissimThomas-2002', 'BenDavid-2013', 'Liu-2019', 'Hou-2024', 'McLeanPontiff-2016'], studies: ['L-002'],
  },
  {
    id: 6, name: '下单', question: '买多少、怎么买、写下什么？', when: '每次买入前',
    key: '认错条件写不出来，就不买。',
    checks: [
      { q: '认错条件能核对吗？', look: '一个指标、一个数、一个日期', rule: '三样缺一样就不买。', basis: 'habit' },
      { q: '这是补仓吗？', look: '现价是否低于成本，上次买入后有没有新的经营证据', rule: '没有新证据就不补。跌得多不算证据。', basis: 'habit' },
      { q: '买多少？', look: '单只占比、同题材合计、一起跌一半亏多少元', rule: `${SINGLE_CAP}。${THEME_CAP}。凯利算出来的数只能往下调。`, basis: 'habit' },
      { q: '想法放满 3 天了吗？', look: '记下想法的日期和消息来源', rule: `${COOLING_RULE}。来自热榜、博主或 AI 的，用财报重写理由。`, basis: 'habit' },
      { q: '怎么成交？', look: '市场、溢价、费用', rule: 'A 股不急就等次日开盘。场内美股 ETF 溢价超过 3% 先不买，并写一个复核日，到期换渠道，不硬买。', basis: 'site' },
    ],
    stop: ['要借钱才能买', '买后单只或题材超过上限', '加仓的唯一理由是跌了很多', '想在低位加指数，但规则③没有触发'],
    ignore: ['自己的成本价', '买入人数和热榜', '博主粉丝数', '精确到小数的凯利比例'],
    tools: [{ label: '加仓前检查清单', to: '/invest/my-rules#ip-buy-checklist-title' }, { label: '候选池', to: '/candidates' }],
    papers: ['bian-2026', 'baker-mchale-2013', 'anton-2021', 'ivkovic-2008', 'qiao-dam-2020', 'linnainmaa-2010', 'barber-2022', 'kakhbod-2025'], studies: ['L-112', 'L-161', 'L-120'],
  },
  {
    id: 7, name: '持有与卖出', question: '什么情况加、减、卖，什么情况什么都不做？', when: '财报后，以及每月一次',
    key: '只为四种原因卖：认错条件触发、波段到价到期、仓位超限、换成明显更好的。',
    checks: [
      { q: '认错条件触发了吗？', look: '财报里那个事先写好的数', rule: `${WRONG_EXIT}。`, basis: 'habit' },
      { q: '只是价格跌了，经营没变？', look: '财报和行业数据', rule: '长线不动，也不自动补仓。', basis: 'paper' },
      { q: '波段到价或到期了吗？', look: '事先写的目标价、止损价、到期日', rule: '到了就执行，不改成长线。', basis: 'paper' },
      { q: '仓位超限或太贵了？', look: '单只、题材占比；现价要求的增长', rule: '超限就减回上限。太贵只停止加仓，等季度并排比较，不自动卖。', basis: 'habit' },
      { q: '要卖的话卖哪只？', look: '全部持仓并排看', rule: '先卖理由最弱的，不要先卖涨跌最显眼的。', basis: 'paper' },
    ],
    stop: ['刚大涨大跌、情绪很强，而事先写的条件都没触发：当天不操作', '想把波段改叫长线：不许改'],
    ignore: ['离回本还差多少', '每天的盈亏', '整个账户跌 10% 就机械减仓'],
    tools: [{ label: '两本账', to: '/invest/my-plan#ip-owner-books-title' }, { label: '财报日历', to: '/earnings' }],
    papers: ['akepanidtaworn-2023', 'fischbacher-2017', 'kaminski-lo-2014', 'odean-1998', 'barber-odean-2000', 'an-2022', 'jones-2025'], studies: ['L-105', 'L-017'],
  },
  {
    id: 8, name: '复盘', question: '赚亏来自什么，哪条规则该停？', when: '每季一次，年底一次',
    key: '先看有没有照做，再看赚了多少。',
    checks: [
      { q: '照计划做了吗？', look: '每笔的计划和实际', rule: '偏离超过两成，先改执行，不加新策略。', basis: 'habit' },
      { q: '赚亏来自哪里？', look: '我的收益、标普、同题材基金三个数', rule: '先减大盘，再减题材，剩下的才可能是选股。', basis: 'paper' },
      { q: '我的判断准吗？', look: '买入前写的概率和后来的结果', rule: '说七成的事，应约有七成发生。不到 20 条不下结论。', basis: 'habit' },
      { q: '哪条规则该停？', look: '前推开始前写死的停用条件', rule: '触发才停；只是落后，不停也不加码。', basis: 'rule' },
    ],
    stop: ['不到 20 笔就想总结自己擅长什么', '想因为最近一两次亏损改规则', '想在同一份历史上换参数再试'],
    ignore: ['单看胜率', '只挑大赚大亏的几笔', '三年跑赢就当成会选股'],
    tools: [{ label: '收益归因', to: '/invest/returns' }, { label: '个人决策质量', to: '/invest/decision-quality' }, { label: '策略失效监测', to: '/invest/strategy-health' }],
    papers: ['fama-french-2010', 'McLeanPontiff-2016', 'bailey-2014', 'mellers-2014', 'hayley-2014', 'urbach-2014'], studies: ['L-028', 'L-107', 'L-128'],
  },
]

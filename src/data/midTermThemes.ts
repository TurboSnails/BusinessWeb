/**
 * 中线题材：持有窗口约 6–15 个月、未来几个季度有可验证催化剂的主题。投资首页「中线题材」分组的两张卡各对应一页。
 * 每页是跟踪清单和入口，完整资料在别的页面：
 * - AI 主题：分层看法、事件日历直接读 AI Token 页的投资建议数据（investView），不另写一份；公司是 12-05 那次研究的八家，原样留档在 investArchive；
 * - 定制抗癌：数字取自精准肿瘤研究笔记（docs/research/precision-oncology-2026-12-05.md），改数字先改笔记再同步这里。
 * - 智能驾驶、智能机器人、中国半导体突破、创新药出海：数字取自 docs/research/ 下 2026-12-06 的四份研究笔记，
 *   并按各自的 .verify.md 复核处理：复核「无法核实」的数字要么不用，要么在页面上标「未核实」。改数字先改笔记再同步这里。
 */
import { CALENDAR, INVEST_AS_OF, LAYERS, detailHref } from '../features/ai-token-economics/investView'
import { ARCHIVED_COMPANIES } from '../features/ai-token-economics/investArchive'

/** 产业格局某个页签的某一章（章名是 JSON 顶层节点标题的第一行） */
export const landscapeChapter = (tab: string, chapter: string): string =>
  `/industry-landscape?tab=${tab}&ch=${encodeURIComponent(chapter)}`
export const oncologyChapter = (chapter: string): string => landscapeChapter('onco', chapter)

export interface ThemeLink {
  label: string
  to: string
  desc: string
}
export interface ThemeCatalyst {
  when: string
  what: string
  watch: string
  /** 原研究之后才出现、后来补进来的事项：写补充日期。只能加在列表末尾，前面的序号被提醒和链接引用 */
  added?: string
}
export interface ThemeCompany {
  name: string
  code: string
  rating: string
  note: string
  to?: string
}
export interface ThemeLayer {
  name: string
  stance: string
  reason: string
  flip: string
}
export interface MidTermTheme {
  id: 'ai' | 'oncology' | 'adas' | 'robotics' | 'cn-semis' | 'biotech-global'
  path: string
  title: string
  subtitle: string
  window: string
  asOf: string
  thesis: string
  /** 细分方向：每项直达一个章节或页签 */
  directions: ThemeLink[]
  /** 其它入口：全景、估值、日历、研究页 */
  entries: ThemeLink[]
  layers?: ThemeLayer[]
  catalysts: ThemeCatalyst[]
  indicators: string[]
  companies: ThemeCompany[]
  valuation: string
  invalidation: string[]
  source: string
}

const AI_PAGE = '/invest/ai-token-economics'
// 期限：12-21 送交总统，10 天不算星期日，截止 2027-01-01。条文见 mid-term/outcomes.ts 的出处
const CHIP_BILL = { when: '2027-01-01', what: '特朗普决定签不签芯片出口管制法案（S.6088）的期限', added: '2026-12-24' }

const aiTheme: MidTermTheme = {
  id: 'ai',
  path: '/invest/mid-term/ai',
  title: 'AI 主题',
  subtitle: '从芯片、代工到云、模型和应用，分层看钱流到哪里',
  window: '6–15 个月',
  asOf: `${INVEST_AS_OF.date}（价格 ${INVEST_AS_OF.priceDate}，Ramp ${INVEST_AS_OF.rampWeek} 当周）`,
  thesis:
    '四大云公司还在猛花钱：第三季度花了 2,087 亿美元，比去年同季多 84%，都说 2027 年继续加。钱先到设计芯片、造芯片和造机器的公司手里，这两层看好。做大模型的公司一边降价、一边背着巨额算力账单，借钱出租算力的新公司靠融资撑着，这两层不看好。其余五层一般。生意看好不等于现在能买：这些公司的股价都还没便宜。',
  directions: [
    { label: '九层怎么看，每家公司怎么看', to: `${AI_PAGE}?tab=invest`, desc: '九个环节哪个好哪个差、为什么；每家公司离便宜价还差多少、什么情况算看错。12 月 26 日按最新财报重看过' },
    { label: 'Token 用量与价格', to: `${AI_PAGE}?tab=price`, desc: 'Ramp 企业 Token 花费、同口径单价、GPU 租价' },
    { label: '大型云与资本开支', to: `${AI_PAGE}?tab=cloud`, desc: 'AWS、Azure、Google Cloud 增速、利润率与积压订单' },
    { label: '模型公司', to: `${AI_PAGE}?tab=labs`, desc: 'OpenAI、Anthropic 收入、利润与算力成本' },
    { label: 'AI 算力产业链', to: '/industry-landscape?tab=ai', desc: '算力芯片、服务器与网络、数据中心、云和模型应用的产业结构' },
    { label: 'AI 应用产业链', to: '/industry-landscape?tab=aiapp', desc: '办公、开发、搜索营销、游戏内容、行业应用与端侧硬件' },
  ],
  entries: [
    { label: 'AI Token 与产业链（总览）', to: AI_PAGE, desc: '先回答 Token 用量、价格、AI 云增速、前沿实验室增速四个问题' },
    { label: '定制抗癌 · 肿瘤数据与 AI', to: oncologyChapter('数据与 AI'), desc: 'AI 在医疗里的一个落地方向：临床—基因组数据授权与新抗原预测' },
  ],
  layers: LAYERS.map((l) => ({ name: l.name, stance: l.stance, reason: l.reasons[0]?.text ?? '', flip: l.flip })),
  catalysts: [
    ...CALENDAR.filter((c) => !c.added).map((c) => ({ when: c.when, what: c.what, watch: c.changes })),
    { ...CHIP_BILL, watch: '一旦生效，最强的 AI 芯片不能卖给中国，其他受管的要先拿许可；到期不签也会自动生效；否决了，要看国会来不来得及在 1 月 3 日换届前推翻' },
    ...CALENDAR.filter((c) => c.added).map((c) => ({ when: c.when, what: c.what, watch: c.changes, added: c.added })),
  ],
  indicators: [
    '四大云资本开支指引（2026 年合计约 7300 亿美元），2027 年措辞是否仍是「继续增加」',
    'H100 新兴云租价（Silicon Data 指数，2026-12 约 3.14 美元 / 小时），回到 2.00 美元以下说明算力不再稀缺',
    '企业用 AI 的用量和花费（12 月 18 日那周：四周里用量多 10.4%，花的钱只多 0.6%）：用得多、花得没多，说明还在降价',
    'OpenAI 一年收入（约 500 亿美元，两个月没涨）；Anthropic 上市后第一份季报里，收入比上季多不多三成、利润率回没回升',
    '微软云的增速守不守得住 40%；大云公司手里的订单会不会变少（甲骨文最近一季少了 260 亿美元，剩 6,380 亿）',
  ],
  companies: ARCHIVED_COMPANIES.map((c) => ({
    name: c.name,
    code: c.code,
    rating: c.note ? `${c.rating}（${c.note}）` : c.rating,
    note: c.reason,
    to: detailHref(c),
  })),
  valuation: '下面八家的评级和旧情景价是 12 月 5 日那次研究的留档，旧估价已经不算数。现在每家公司都按最新财报重算过，没有一家便宜到值得冒险买。现价和便宜价差多少，看 AI Token 页的「投资建议」。',
  invalidation: LAYERS.filter((l) => ['chip', 'cloud', 'app'].includes(l.id)).map((l) => `${l.name}：${l.flip}`),
  source: 'AI Token 页「投资建议」页签（2026-12-05 第一次写，2026-12-26 按最新财报和新闻重看）',
}

const oncologyTheme: MidTermTheme = {
  id: 'oncology',
  path: '/invest/mid-term/oncology',
  title: '定制抗癌',
  subtitle: '精准肿瘤：早筛、选药、MRD 复发监测、肿瘤数据与 AI、个体化疫苗',
  window: '6–15 个月',
  asOf: '2026-12-05（价格 2026-12-04 收盘）',
  thesis:
    '个体化抗癌是一条按患者走的流程：同一位患者从筛查、选药、术后监测到复发治疗，每一步都可能做一次分子检测，部分患者还会用到为自己单独制造的药。单位价值最大的在药（一个疗程 $10 万以上，但要承担临床风险），最稳的在 MRD 监测（同一位患者一年测多次、持续多年）。2026 年莫德纳 / 默沙东个体化 mRNA 疫苗 III 期成功，MRD 赛道则从 Natera 一家独大走向拥挤。',
  directions: [
    { label: 'MRD 复发监测', to: oncologyChapter('MRD 复发监测'), desc: '术后查血看有没有残留，单次约 $1,000–1,300；Natera Q3 肿瘤检测量 +60.9%，雅培、Tempus、Guardant、BillionToOne 相继进场' },
    { label: '肿瘤数据与 AI', to: oncologyChapter('数据与 AI'), desc: '临床—基因组数据授权给药企，Tempus 数据业务 +33%、毛利率约 72%；新抗原预测是个体化疫苗的核心算法' },
    { label: '个体化疗法', to: oncologyChapter('个体化疗法'), desc: 'intismeran 三期试验成功，美国药监局 12-22 已受理上市申请，2027-06-28 前给结果；BioNTech 结直肠癌二期终止；TIL、CAR-T' },
    { label: '早筛', to: oncologyChapter('早筛'), desc: 'Shield、Cologuard 结直肠癌早筛；GRAIL 多癌早筛等 FDA 结论' },
    { label: '中国市场', to: oncologyChapter('中国市场'), desc: '上市状态一览；国内尚无获批 MRD 与多癌早筛产品；CAR-T 首次进入基本医保' },
  ],
  entries: [
    { label: '精准肿瘤主题页（12 章）', to: '/industry-landscape?tab=onco', desc: '产业全景、上游测序、用药选择、支付监管、主要风险等完整资料' },
    { label: '研究方法与估值', to: oncologyChapter('研究方法与估值'), desc: '四道检查、估值方法、美股 9 家估值评级表、仓位纪律' },
    { label: '接下来看什么、什么情况算看错', to: oncologyChapter('验证日历与证伪'), desc: '8 个时间节点与整体失效条件' },
    { label: 'Natera 研究页', to: '/research-notes/us/NTRA', desc: '9 家美股研究页之一，其余见下方相关公司' },
  ],
  catalysts: [
    { when: '2026-12-15', what: 'BillionToOne Northstar Clear MRD 上市', watch: 'MRD 竞争加剧的第一批信号' },
    { when: '2026 年底', what: 'intismeran 上市申请是否提交；RESULTS Act 能否通过', watch: '前者决定测序与监测增量何时出现；后者决定 2027-01-01 起 PAMA 对约 775 项检测降价 15% 是否落地' },
    { when: '2027 年 1–3 月', what: 'NCCN 结直肠癌指南新版', watch: '是否推荐用 ctDNA 指导辅助治疗；升级则 MRD 龙头受益最多' },
    { when: '待公告', what: 'GRAIL Galleri PMA 结论', watch: '多癌早筛能否进入医保路径（二元事件）' },
    { when: '2027-02 下旬', what: 'Natera / Tempus / Guardant / Caris Q4 财报与 2027 指引', watch: 'Signatera 量与 ASP；Tempus 数据授权回款与首次含 Personalis 的指引；Caris 经营现金流是否回正' },
    { when: '待公告', what: 'Ninth Circuit 对 Guardant v. Natera 的判决', watch: '$2.925 亿赔偿与禁令范围' },
    { when: '2027-06-28', what: '美国药监局决定批不批定制抗癌疫苗（莫德纳和默沙东，代号 intismeran）', added: '2026-12-26', watch: '批了，每个用药的人都要先测基因，之后还要抽血跟踪，检测公司会多一点生意；不批或者推迟，莫德纳的股价会受大影响，因为现在的价格押的就是它' },
  ],
  indicators: [
    'Signatera 检测量增速（Q3 +60.9%），跌破 25% 是警戒线；实收 ASP（约 $1,290）是否开始下降',
    'Medicare（MolDX）新增覆盖的癌种与场景；PAMA 检验费降价已推迟到 2028 年（H.R. 2290，12-29 签署）',
    'Tempus 数据及应用收入增速（Q3 +33%）与已签订单的回款',
    'intismeran 能不能上市（美国药监局 2027-06-28 前决定）',
    '有没有竞争者主动降价 20% 以上换量',
  ],
  companies: [
    { name: 'Natera', code: 'NTRA', rating: '高质量不追价', note: 'MRD 龙头；2:1 研究门槛 ≤$147（现价 $306.53）', to: '/research-notes/us/NTRA' },
    { name: 'Tempus AI', code: 'TEM', rating: '观察', note: '检测 + 数据双引擎；基准价 $57 低于现价 $63.09，门槛 ≤$37', to: '/research-notes/us/TEM' },
    { name: 'Guardant Health', code: 'GH', rating: '不追价', note: '液体活检 + Shield 早筛；门槛 ≤$62', to: '/research-notes/us/GH' },
    { name: 'Caris Life Sciences', code: 'CAI', rating: '条件关注', note: '唯一悲观价 < 现价 < 基准价；≤$16 且经营现金流回正才考虑', to: '/research-notes/us/CAI' },
    { name: 'BillionToOne', code: 'BLLN', rating: '观察', note: '肿瘤收入 +96%，MRD 12/15 上市；门槛 ≤$77', to: '/research-notes/us/BLLN' },
    { name: 'Veracyte', code: 'VCYT', rating: '观察', note: '盈利型分子分型，扣 SBC 后并不便宜；门槛 ≤$22.6', to: '/research-notes/us/VCYT' },
    { name: 'Adaptive Biotechnologies', code: 'ADPT', rating: '不追价', note: 'clonoSEQ 血液 MRD；门槛 ≤$15', to: '/research-notes/us/ADPT' },
    { name: 'GRAIL', code: 'GRAL', rating: '事件观察（不估值）', note: 'Galleri 多癌早筛，FDA 结论是二元事件', to: '/research-notes/us/GRAL' },
    { name: 'Iovance', code: 'IOVA', rating: '高风险观察', note: '已上市个体化 TIL 疗法；门槛 ≤$4', to: '/research-notes/us/IOVA' },
    { name: '莫德纳', code: 'MRNA', rating: '高风险观察', note: 'intismeran 50% 权益；旧页基准价 $77 远低于现价 $253', to: '/research-notes/us/MRNA' },
  ],
  valuation: '现价下没有一家达到 2:1。Caris 12 月 25 日按去掉补记收入重算以后，现价也高过基准价，和其余龙头一样。这组股票 52 周回撤都在 54–61% 且同涨同跌，研究笔记的仓位纪律是整个主题 ≤5% 总资产、单只 ≤1.5%。',
  invalidation: ['Medicare 下调 MRD 价格或收紧覆盖', 'MRD 检测量增速跌破 25%', '行业出现以价换量的价格战（某家主动降价 20% 以上）', '数据授权收入连续两季下滑或大客户流失'],
  source: '精准肿瘤研究笔记（2026-12-05，经五方圆桌复核）',
}

const AS_OF_1206 = '2026-12-06（价格 2026-12-04 收盘）'
/** 这两章由产业格局数据另行补充：研究方法与估值、验证日历与证伪 */
const methodAndCalendar = (tab: string, theme: string): ThemeLink[] => [
  { label: '研究方法与估值', to: landscapeChapter(tab, '研究方法与估值'), desc: `${theme}的检查清单、估值方法、评级表与仓位纪律` },
  { label: '接下来看什么、什么情况算看错', to: landscapeChapter(tab, '验证日历与证伪'), desc: '时间节点与整体失效条件' },
]

const adasTheme: MidTermTheme = {
  id: 'adas',
  path: '/invest/mid-term/adas',
  title: '智能驾驶',
  subtitle: '城市 NOA 下沉、Robotaxi 商业化、激光雷达与智驾芯片',
  window: '6–15 个月',
  asOf: AS_OF_1206,
  thesis:
    '中国 L2+ 已经普及，城市 NOA 正往 15 万元以下车型下沉；Robotaxi 已在多个城市商业运营，但单车经济还没被证明；监管在 2026 年踩了两次刹车：4 月起中国因武汉萝卜快跑集体停摆冻结新牌照、7 月下旬才逐城恢复，11 月加州禁止 Waymo 在高速上无人驾驶。钱流向三处：车企自研和少数第三方算法、芯片；量大价跌的激光雷达；收入增长 75–200% 但每季度仍烧 5,000 万到 1 亿美元的 Robotaxi 运营方。股价已大幅出清（52 周回撤小马 −82%、Mobileye −63%、禾赛 −55%），但现价下没有一只达到 2:1：现在适合你列观察清单、挂条件单，不适合建仓。',
  directions: [
    { label: '智能驾驶', to: landscapeChapter('ev', '智能驾驶'), desc: '分级与现状、感知硬件、计算平台、算法与方案商：增量在 20 万元以下车型，头部车企把算法和芯片收回自研，第三方集中到一两家' },
    { label: '线控与制动', to: landscapeChapter('ev', '底盘与零部件'), desc: '底盘与零部件：伯特利赚的是线控底盘的钱，不押算法路线' },
    { label: '域控与座舱', to: landscapeChapter('ev', '智能座舱与车身电子'), desc: '座舱芯片、域控与软件：德赛西威的智驾域控与座舱，存储涨价压低毛利' },
    { label: '主题研究 · 智驾公司', to: '/future-trends?tab=adas', desc: '主题研究表：研究模型 10-09；选股名单/笔记门槛 12-04～12-06；页面行情列以研究索引为准（约 12-16）。模型价/评级已撤回，表内非排序结论；评级与门槛以本页为准' },
  ],
  entries: [
    { label: '新能源车与智驾（8 章）', to: '/industry-landscape?tab=ev', desc: '电池材料、电驱电控、智能驾驶与整车出海的完整产业链' },
    ...methodAndCalendar('ev', '智能驾驶'),
    { label: '智能机器人', to: '/invest/mid-term/robotics', desc: '激光雷达的增量来自机器人；特斯拉 Optimus 与 FSD 同属一套 AI 能力' },
  ],
  catalysts: [
    { when: '2026-12-15', what: '欧盟对特斯拉 FSD（监督版）表决', watch: '能否拿到至少 15 个成员国、65% 人口支持；再次推迟或否决，FSD 欧洲收入推迟到 2027 年以后' },
    { when: '2026-12-31', what: 'Waymo「年底每周超过 100 万单」目标；小马 3,500 辆、20 城', watch: 'Alphabet Q4 是否给出周单量、加州高速禁令是否解除；周单量低于 70 万或禁令延续到 2027Q1 以后，美国 Robotaxi 扩张节奏下调' },
    { when: '2027-01-01', what: 'GB 47955-2026 组合驾驶辅助安全国标实施', watch: '车企是否下线或降级部分 NOA 功能；多家下架城市 NOA，渗透率曲线变平' },
    { when: '2027-01-07 前后', what: 'Momenta 上市满 6 个月解禁（日期只见二手来源，以公司公告为准）', watch: '解禁后价格与成交量；跌破 HK$143（悲观价）且第三方份额下滑就放弃' },
    { when: '2027 年 1 月下旬', what: '特斯拉 Q4 财报；Mobileye Q4 财报与 2027 指引', watch: '特斯拉 Robotaxi 城市数、无安全员车辆数、FSD 订阅；Mobileye 2027 营收指引负增长，就说明看错了' },
    { when: '2027 年 2 月', what: 'Alphabet、百度 Q4 财报', watch: 'Waymo 周单量；萝卜快跑季度单量仍低于 200 万，说明中国 Robotaxi 恢复慢于预期' },
    { when: '2027 年 3 月', what: '禾赛、速腾、地平线、Momenta、小马、文远、小鹏年报', watch: '禾赛毛利率 ≥38%（跌破 35% 说明激光雷达价格战失控）；小马或文远单季消耗超过 1.2 亿美元' },
    { when: '2027 年 3–4 月', what: '德赛西威、伯特利年报与一季报', watch: '存储涨价能否传导、伯特利 EMB 定点；德赛单季归母同比转负、伯特利智能电控增速低于 25%，就说明看错了' },
    { when: '待定', what: '中国 L3 第二批准入名单', watch: '是否包含华为系、小鹏、理想，能否面向个人销售；2027 年中仍无第二批，L3 商业化推迟到 2028 年' },
    { when: '待定', what: '特斯拉 FSD 在中国获批（马斯克 12-03 说「最快本月」）', watch: '是否完整落地；2027 年中仍未获批，继续打折处理' },
    { when: '待定', what: '美国地面交通再授权（AV 框架、取消部署上限）；加州 DMV 对 Waymo 的处理', watch: '是否形成联邦优先的统一框架；联邦立法搁浅、各州加码限制，就说明看错了' },
    { when: '2027 年下半年', what: '大众—地平线合资公司 Carizon 交付 L3；Momenta 计划量产 L3 功能；Aurora 目标年底超过 1,000 辆卡车', watch: '是否按期；推迟一年以上，就说明看错了' },
  ],
  indicators: [
    '城市 NOA 渗透率（东吴证券月报口径，2026-09 新能源车 41.9%，未核实）：整体、15 万元以下价格带、比亚迪',
    '城市 NOA 芯片与算法份额：英伟达、地平线、车企自研；Momenta 第三方份额是否保持 20% 以上（东吴口径）',
    'Robotaxi 规模：Waymo 周单量（12-22 官方写上一周超过 92.5 万单，原文是 rides，不是付费单）、萝卜快跑季度单量、小马和文远的车队与单车日均单量',
    '激光雷达价格与毛利率：禾赛 Q3 41.0%，速腾 Q3 3.7%（含约 1.19 亿元更换拨备）',
    '现金消耗：小马、文远、地平线、速腾每季度的自由现金流或经营现金流',
    '监管事件：中国牌照节奏、加州 DMV、NHTSA 调查与召回',
  ],
  companies: [
    { name: '特斯拉', code: 'TSLA', rating: '不追价', note: '现价 $410.65 接近乐观价（Robotaxi 全面成功），基准价 $210；2:1 研究门槛 ≤$150', to: '/research-notes/us/TSLA' },
    { name: 'Alphabet（Waymo）', code: 'GOOGL', rating: '持有', note: 'Waymo 唯一公开渠道，按 1,260 亿美元估值只占市值约 3.6%，不当智驾纯标的；不估值', to: '/research-notes/us/GOOGL' },
    { name: '英伟达', code: 'NVDA', rating: '只作参考', note: '车端 Thor 加云端训练，汽车占比太小，买它是买 AI；不估值', to: '/research-notes/us/NVDA' },
    { name: 'Mobileye', code: 'MBLY', rating: '条件关注', note: 'EV/S 约 1.1×，赔率 1.3:1；门槛 ≤$4.4，且 2027 年营收指引增速 ≥5%；要防英特尔减持' },
    { name: '小马智行', code: 'PONY', rating: '高风险观察', note: '市值约 13.6 亿美元、现金 11.54 亿；赔率 1.3:1，门槛 ≤$2.8，只当彩票' },
    { name: '文远知行', code: 'WRD', rating: '高风险观察', note: 'Robotaxi 收入九成以上来自海外，季度现金消耗约为小马 1.4 倍；赔率 0.5:1，门槛 ≤$2.1' },
    { name: '百度（萝卜快跑）', code: 'BIDU', rating: '观察', note: '萝卜快跑占比小，母公司估值由搜索和 AI 云决定；不估值', to: '/research-notes/adr/BIDU' },
    { name: '地平线', code: '9660.HK', rating: '观察', note: '份额在涨，但经调整亏损扩大，比亚迪自研芯片会挤压；现价约等于基准价，门槛 ≤HK$2.2', to: '/research-notes/hk/09660' },
    { name: 'Momenta', code: '6880.HK', rating: '观察', note: '第三方算法份额第一、接近盈亏平衡；赔率 1.1:1，门槛 ≤HK$168，等 2027-01 解禁之后' },
    { name: '禾赛', code: 'HSAI', rating: '条件关注', note: '唯一 GAAP 连续盈利的激光雷达公司，净现金约占市值一半；赔率 1.0:1，门槛 ≤$12.3' },
    { name: '速腾聚创', code: '2498.HK', rating: '回避', note: 'Q3 毛利率 3.7%，现金不足两年；现价高于基准价，门槛 ≤HK$7.0' },
    { name: '小鹏汽车', code: 'XPEV', rating: '观察', note: '整车经济性差；赔率 0.7:1，门槛 ≤$7.0', to: '/research-notes/adr/XPEV' },
    { name: '德赛西威', code: '002920', rating: '观察', note: '智驾域控与座舱，存储涨价压毛利；赔率 0.5:1，门槛 ≤66 元', to: '/research-notes/cn/002920' },
    { name: '伯特利', code: '603596', rating: '条件关注', note: '线控制动与 EMB，不押算法路线；赔率 1.0:1，门槛 ≤16.8 元（价格已按 2026-11 转增复权）', to: '/research-notes/cn/603596' },
    { name: '经纬恒润', code: '688326', rating: '回避', note: '仍在亏损、经营现金流为负；现价高于基准价，门槛 ≤38 元', to: '/research-notes/cn/688326' },
  ],
  valuation:
    '现价下没有一只达到 2:1。最接近的是 Mobileye、小马（各 1.3:1）、Momenta（1.1:1）、伯特利、禾赛（各 1.0:1）；特斯拉现价已接近乐观价。研究笔记的仓位建议：现在都不够便宜，先不买。至少两只到门槛价后再分批买，合计 ≤3%；任何情况下守住站内规则「卫星合计 ≤5%、单只 ≤1.5%」，Robotaxi 公司单只 ≤0.5%。这组股票年化波动 60–80%、彼此高度相关，2008 级别危机里还可能从现价再跌 60–80%，按 5% 满配组合会多跌约 3–4 个百分点。',
  invalidation: [
    '出现致死的 Robotaxi 事故，并导致全国性或全州性停运超过三个月',
    '中国乘用车零售连续两个季度同比跌幅超过 15%，价格战传导到供应商年降超过 10%',
    'GB 47955 实施后城市 NOA 渗透率连续三个月下降',
    '资本市场关门，亏损公司无法再融资（看港股 IPO 和配售能否完成）',
  ],
  source: '智能驾驶研究笔记（2026-12-06）及独立复核（核实 46 项、改正 3 项已改入、无法核实 11 项：本页不用或标「未核实」）',
}

const roboticsTheme: MidTermTheme = {
  id: 'robotics',
  path: '/invest/mid-term/robotics',
  title: '智能机器人',
  subtitle: '人形整机量产第一年、核心零部件、工业与物流机器人',
  window: '6–15 个月',
  asOf: AS_OF_1206,
  thesis:
    '这个主题处在「量产爬坡第一年、商业化验证前夜」：出货是真的，2026 年上半年全球人形机器人出货约 2.5 万台、同比 +432%，中国占 77.9%（IDC，转引）；但钱还没流到零部件公司的利润表里。特斯拉 Optimus 产线 10 月开始早期生产，对外交付要等 2027 年底；大部分人形概念股的人形收入占比在 0–1%，股价却按 40–300 倍 PE 定价。A 股已经提前计入，港股已挤掉大部分泡沫：同一家公司的 H 股只有 A 股价格的 27–52%。被低估的是工业机器人周期，中国 1–10 月产量同比 +32.3%，驱动力是 AI 数据中心和半导体资本开支，不是人形。15 家现在都不够便宜，先不买。',
  directions: [
    { label: '人形与工业机器人整机', to: landscapeChapter('robot', '中游：机器人本体'), desc: '优必选 2026H1 卖出 921 台全尺寸人形，宇树已盈利；工业机器人订单在回升' },
    { label: '核心零部件', to: landscapeChapter('robot', '上游：核心零部件'), desc: '丝杠、谐波减速器、执行器、电机：只有拿到头部整机定点的少数几家有收入，恒立已向美国客户交付丝杠' },
    { label: '物流仓储与集成', to: landscapeChapter('robot', '下游：系统集成与应用'), desc: 'Symbotic 首个 GAAP 盈利财年，极智嘉经调整扭亏' },
    { label: '具身智能「大脑」与感知', to: landscapeChapter('robot', '具身智能「大脑」与感知'), desc: '一级市场估值快速抬升、商业收入很少，钱目前主要流向英伟达的算力与 Jetson Thor' },
    { label: '约束与风险', to: landscapeChapter('robot', '约束与风险'), desc: '投入产出比、成本与可靠性、数据不足、概念热度高于订单、部件路线未定型' },
    { label: '主题研究 · 机器人公司', to: '/future-trends?tab=robot', desc: '主题研究表：研究模型 10-09；选股名单/笔记门槛 12-04～12-06；页面行情列以研究索引为准（约 12-16）。模型价/评级已撤回，表内非排序结论；评级与门槛以本页为准' },
  ],
  entries: [
    { label: '机器人产业链（6 章）', to: '/industry-landscape?tab=robot', desc: '减速器、伺服、传感器到工业、服务、特种和人形机器人' },
    ...methodAndCalendar('robot', '智能机器人'),
    { label: '智能驾驶', to: '/invest/mid-term/adas', desc: '激光雷达、智驾芯片与特斯拉 FSD，和机器人共用一部分供应链' },
  ],
  catalysts: [
    { when: '2026-12 下旬', what: 'Optimus 执行「非预编程」任务的演示视频（马斯克 10-21 说「一个月左右」）', watch: '是否全自主、连续长时间、手部操作；再推迟或仍是遥操作，下调 2027 年外部交付的概率' },
    { when: '进行中', what: '软银收购 ABB Robotics，中国业务分拆方案（原计划 2026Q4 完成）', watch: '中国业务卖给谁、交割日期；国内买家接手，埃斯顿等国产龙头的定价权假设要重估' },
    { when: '2027-01-06 至 09', what: 'CES 2027', watch: 'Agility Digit 5、LG CLOiD 双足版、三星是否发布人形' },
    { when: '2027-01 中旬（日期未确认）', what: '安川 Q3（9–11 月）财报', watch: '机器人订单能否延续 +30%；同比转负，工业周期回升的判断就错了' },
    { when: '2027-01 下旬（日期未确认）', what: '特斯拉 Q4 2026 财报', watch: 'Optimus 周产量、V3 是否发布、外部交付是否维持「2027 年底」；推迟到 2028 年，零部件链的「特斯拉定点」溢价大幅下修' },
    { when: '2027-01 下旬（日期未确认）', what: '发那科 Q3 财报', watch: '指引是否再上调、中国订单；下调全年指引，就说明看错了' },
    { when: '2027-02 上旬（日期未确认）', what: 'Symbotic Q1 FY27', watch: '营收是否在 $8.05–8.25 亿区间、积压订单是否增加约 $70 亿' },
    { when: '2027-02-19', what: '宇树首批网下限售股解禁（约 227 万股，规模小）', watch: '解禁后股价反应' },
    { when: '2027 年 3 月', what: '全国两会：「十五五」未来产业 / 具身智能专项规划', watch: '准入与退出机制、补贴方向；出台限制「扎堆上市」的硬措施，A 股概念股估值承压' },
    { when: '2027 年 3 月下旬', what: '优必选、越疆、极智嘉 2026 年报', watch: '优必选全年营收能否达到 35 亿元、Q4 EBITDA，低于 30 亿元评级降为回避；极智嘉经营现金流' },
    { when: '2027Q1', what: '小鹏 IRON 门店投放与交付', watch: '实际台数；量产推迟到 2027 年下半年，就说明看错了' },
    { when: '2027 年 4 月底', what: 'A 股年报与一季报', watch: '拓普、三花、恒立是否单独披露机器人收入；绿的谐波毛利率跌破 30%、恒立人形收入低于 1 亿元，就说明看错了' },
    { when: '2027-08-19', what: '宇树上市满一年，首发原股东与员工战略配售限售股解禁', watch: '解禁规模、减持公告' },
    { when: '2027Q4 至 2028-01', what: '特斯拉 Optimus 对外交付窗口', watch: '是否有第一个外部客户；没有外部交付，主题的估值锚失效' },
  ],
  indicators: [
    'IDC / 高工的全球与中国季度人形出货（基准：2026H1 全球约 2.5 万台）；年化低于 4 万台说明增长停滞',
    '整机售价与毛利率：优必选 Walker S2（约 60 万元）、宇树毛利率；售价一年降超 40% 且毛利率同时下滑，说明价格战开始',
    '零部件公司公告口径的人形收入：恒立（2026 年能否超过 1 亿元）、HDS 北美 AI 机器人订单（约 12 亿日元 / 季）、柯力力传感器出货',
    '国家统计局工业机器人月度产量增速（基准：1–10 月 +32.3%）',
    '特斯拉 Optimus 的周产量和外部客户数（季度电话会）',
    '港股机器人股的配股频率与折价（衡量一级市场退出压力）',
  ],
  companies: [
    { name: '特斯拉（Optimus）', code: 'TSLA', rating: '事件观察（不估值）', note: 'Optimus 收入为 0，对外交付要等 2027 年底；期权价格无法从市值里剥离，不估值', to: '/research-notes/us/TSLA' },
    { name: 'Symbotic', code: 'SYM', rating: '观察', note: '仓储机器人，首个 GAAP 盈利财年；现价高于基准价，2:1 研究门槛 ≤$23.6' },
    { name: '优必选', code: '9880.HK', rating: '高风险观察', note: '订单和交付是真的，但全年目标要求下半年收入近上半年 2 倍、配股频繁；赔率 0.16:1，门槛 ≤HK$39.5' },
    { name: '宇树', code: '688836', rating: '回避', note: '约 106 倍 2026E 市销率，现价约为乐观价的 2 倍；门槛 ≤¥140' },
    { name: '越疆', code: '2432.HK', rating: '高风险观察', note: '协作机器人加具身，仍亏损；现价高于基准价，门槛 ≤HK$8.7' },
    { name: '极智嘉', code: '2590.HK', rating: '条件关注', note: '物流机器人，不计现金赔率 1.05:1，门槛 ≤HK$5.1；约 25 亿元净现金未核实，先读中报' },
    { name: '拓普集团', code: '601689', rating: '不追价', note: '机器人收入约占 0.1%，2026E PE 约 36×；门槛 ≤¥33.7', to: '/research-notes/cn/601689' },
    { name: '三花智控', code: '002050 / 2050.HK', rating: 'H 股：条件关注；A 股：不追价', note: 'H 股约为 A 股价格的 52%、约 17 倍 PE，机器人按零计价；H 股赔率 0.69:1，门槛 ≤HK$18.0', to: '/research-notes/cn/002050' },
    { name: '绿的谐波', code: '688017', rating: '回避', note: '机器人零部件占 74%，但 PE 334×、毛利率降到 32.7%，现价为乐观价的 91%；门槛 ≤¥105', to: '/research-notes/cn/688017' },
    { name: '双环传动', code: '002472', rating: '观察', note: '减速器与齿轮；赔率约 0:1，门槛 ≤¥30.6', to: '/research-notes/cn/002472' },
    { name: '汇川技术', code: '300124', rating: '高质量不追价', note: '伺服与工业机器人，经营现金流 −77%；赔率 0.11:1，门槛 ≤¥46.3', to: '/research-notes/cn/300124' },
    { name: '恒立液压', code: '601100', rating: '不追价', note: 'A 股人形证据最硬（已向美国客户交付丝杠），但人形收入不到 1%、PE 约 45×；门槛 ≤¥62.1', to: '/research-notes/cn/601100' },
    { name: '发那科', code: '6954.T', rating: '观察', note: '工业机器人周期的低风险代理；赔率 0.09:1，门槛 ≤¥4,210（日元）' },
    { name: 'Harmonic Drive（HDS）', code: '6324.T', rating: '不追价', note: '北美客户人形订单约 12 亿日元 / 季，PE 约 57×；门槛 ≤¥2,746（日元）' },
    { name: '安川电机', code: '6506.T', rating: '观察', note: '机器人分部约 41%；赔率 0.09:1，门槛 ≤¥2,709（日元）' },
    { name: '人形概念股组', code: '鸣志、兆威、北特等 8 家', rating: '回避', note: '公司公告已说明人形收入可以忽略，股价却按人形期权定价；不逐个估值' },
  ],
  valuation:
    '15 家覆盖标的里，没有一家在现价同时满足「悲观价 < 现价 < 基准价」和 2:1。最接近的是三花智控 H 股（0.69:1，门槛 HK$18.0）和极智嘉（不计现金 1.05:1，门槛 HK$5.1）；宇树、绿的谐波现价接近或高于乐观价，回避。研究笔记的仓位建议：现在都不够便宜，先不买。只在 2:1 门槛处买；拿满需要悲观价附近的价格加上可核实的交付证据，并始终守住站内规则「卫星合计 ≤5%、单只 ≤1.5%」。2008 级别压力按 −80% 计，宽基同期约 −50% 到 −55%，满配 5% 组合回撤约多出 1.25 个百分点。失效条件任意两条成立，就不再配置。',
  invalidation: [
    '特斯拉把 Optimus 对外交付推迟到 2028 年以后',
    '2027 年上半年全球人形出货同比增速低于 100%',
    '中国出台限制人形机器人企业上市或融资的硬措施',
    '头部整机厂售价一年内降幅超过 50%，并且毛利率跌破 30%',
    '工业机器人订单同比转负（AI 资本开支周期见顶的信号）',
  ],
  source: '智能机器人研究笔记（2026-12-06）及独立复核（核实 33 项、改正 2 项已改入、无法核实 1 项：本页未用；21 个收盘价全部吻合）',
}

const cnSemisTheme: MidTermTheme = {
  id: 'cn-semis',
  path: '/invest/mid-term/cn-semis',
  title: '中国半导体突破',
  subtitle: '存储、先进逻辑代工、国产 AI 芯片、设备材料与出口管制',
  window: '6–15 个月',
  asOf: AS_OF_1206,
  thesis:
    '国产替代仍在推进，但 2026 年的钱主要流向存储，不在先进逻辑和设备。长鑫科技 7 月上市，前三季度归母净利 1,320 亿元；长江存储科创板 IPO 已受理。这一轮赚钱靠 DRAM / NAND 涨价，不靠国产化本身。中芯 N+3 已用于麒麟 9030，三季度产能利用率 97.3%；国产 AI 芯片的增长受限于供给而不是需求，寒武纪前三季度营收 +107%，存货却升到 116.7 亿元；设备订单在涨、收入增速明显放缓，光刻仍是最大缺口。11-27 国常会提出加强「国家队」作用，但多数 A 股现价仍高于基准价，没有一只达到 2:1：你现在只建观察清单、写好触发价，不建仓。',
  directions: [
    { label: '晶圆制造与芯片设计', to: landscapeChapter('semi', '中游：核心制造环节'), desc: '中芯、华虹的产能利用率与毛利率；寒武纪、海光、摩尔线程、沐曦等国产 AI 芯片' },
    { label: '设备、材料与 EDA', to: landscapeChapter('semi', '上游：基础与工具'), desc: '北方华创、中微、拓荆、华海清科、安集、沪硅、华大九天；上海微电子进博会只展出干式机模型，EUV 只有光源样机' },
    { label: '终端应用与 AI 数据中心', to: landscapeChapter('semi', '下游：终端应用'), desc: '2026 上半年中国加速卡出货：英伟达 67.8 万张（同比 −44%），华为 57.2 万张（IDC）' },
    { label: '「卡脖子」环节小结', to: landscapeChapter('semi', '附：文字版总览'), desc: '上中下游的文字大纲，以及中国短板的一页小结' },
    { label: '主题研究 · 半导体公司', to: '/future-trends?tab=semi', desc: '主题研究表：研究模型 10-09；选股名单/笔记门槛 12-04～12-06；页面行情列以研究索引为准（约 12-16）。模型价/评级已撤回，表内非排序结论；评级与门槛以本页为准' },
  ],
  entries: [
    { label: '半导体产业链', to: '/industry-landscape?tab=semi', desc: '从材料与工具到设计、制造和终端应用的完整链路' },
    ...methodAndCalendar('semi', '中国半导体'),
    { label: 'AI 主题', to: '/invest/mid-term/ai', desc: '芯片、代工与设备在全球 AI 资本开支里的分层观点；国产算力是另一条线' },
  ],
  catalysts: [
    { when: '2026-12-07', what: '摩尔线程解禁 1.86 亿股（39.55%）', watch: '解禁后 5 个交易日跌幅、大宗折价；跌破 175 元可以复评' },
    { when: '2026-12-17', what: '沐曦解禁 1,092 万股', watch: '解禁后跌幅与大宗折价' },
    { when: '2026-12 中下旬（日期待定）', what: '美国国防法案表决（含 MATCH Act、Chip Security Act 等）', watch: 'S.6088 条文写的是维修先拿许可，不是一律禁止；1 月 1 日是否自动生效、荷兰跟不跟，中芯、华虹、长鑫的设备可得性要重看' },
    { when: '2027-01-10', what: '中美休战、50% 关联方规则暂停、稀土管制暂停同时到期', watch: '是否再延长、延长多久；不延长对实体清单企业子公司是利空，国产替代逻辑短期反而加强' },
    { when: '2027-01-19', what: 'BIS 远程访问规则意见截止', watch: '是否出终版、是否扩大到更低制程；延伸到 28nm 利好本土代工，利空海光、寒武纪的海外产能' },
    { when: '2027-01-27', what: '中国对美镓、锗、锑限制暂停到期', watch: '是否续停；恢复限制是中美关系转差的信号' },
    { when: '2027-01 底前', what: '科创板、主板 2026 年度业绩预告', watch: '寒武纪全年营收低于 125 亿元或计提大额存货跌价，「供给受限、需求无限」的叙事打折' },
    { when: '2027-02 上中旬（日期待公告）', what: '中芯、华虹 Q4 业绩与 2027 指引', watch: '毛利率、利用率、资本开支；中芯 Q1 指引毛利率低于 22% 或利用率低于 85%，代工回暖的判断就错了' },
    { when: '每月 / 2027-02 底', what: 'TrendForce DRAM 合约价', watch: '1Q27 是否继续上涨（笔记引的 +3–8% 区间未核实）；已转跌说明存储周期提前见顶，长鑫悲观价下移' },
    { when: '2027-03-24 至 26（日期未核实）', what: 'SEMICON China（上海）', watch: '国产浸没式 DUV 有没有真机与客户；依然只有模型，光刻「突破」就不成立' },
    { when: '2027-04-30 前', what: '2026 年报与 2027Q1 季报', watch: '设备公司合同负债与存货周转；北方华创、中微合同负债连续两季同比下降，就说明看错了' },
    { when: '2027-05-24 前 / 06-23', what: 'USTR 301 公布并实施成熟制程新税率', watch: '税率 ≥50% 且无豁免，对华虹、士兰微出口不利' },
    { when: '2027-07-27', what: '长鑫上市满一年（解禁规模待核）', watch: '解禁股数与股东减持意向' },
    { when: '待定', what: '长江存储上市委审议与注册', watch: '发行估值；发行市盈率很低，说明市场在给存储定周期顶部价' },
    { when: '2027 年 9 月（往年惯例）', what: '华为全联接大会', watch: '昇腾 960 是否按 2027Q4 计划推出、950DT 出货；推迟或规格下调是国产算力天花板的证据' },
    { ...CHIP_BILL, watch: '一旦生效，90 天内定设备名单，150 天内出规则；中芯、华虹、长鑫买设备和维修都会更难。到期不签也会自动生效；否决了，要看国会来不来得及在 1 月 3 日换届前推翻' },
    { when: '2027-07-10', what: '中美休战新的到期日（中美都已确认）', added: '2026-12-24', watch: '到期前再延还是谈崩。谈崩了关税会回升，稀土和芯片设备也会一起收紧' },
  ],
  indicators: [
    '中芯、华虹的产能利用率与毛利率（低于 85% / 低于 20% 报警）',
    'TrendForce 常规 DRAM 合约价季度环比（转负报警）',
    'IDC 中国加速卡国产份额（华为加其他国产，2026H1 已接近英伟达）',
    '设备龙头合同负债同比',
    '中国光刻设备进口额（Q3 超过 27 亿美元、环比约 +120%）：持续高位说明替代没有进入光刻环节',
    '中芯 A/H 价比（现在约 2.99；回到 2 以下说明 H 股重估、A 股泡沫收敛）',
  ],
  companies: [
    { name: '中芯国际 H', code: '0981.HK', rating: '条件关注', note: 'A/H 溢价约 199%，H 股 2027E PE 约 32 倍；赔率 0.60:1，2:1 研究门槛 ≤HK$41.3（还要跌约 19%），且 Q4 毛利率 ≥26%', to: '/research-notes/hk/00981' },
    { name: '中芯国际 A', code: '688981', rating: '回避（同一家公司，买 H 股）', note: '现价 129.25 元高于乐观价；门槛 ≤35.1 元（不现实）', to: '/research-notes/cn/688981' },
    { name: '华虹半导体 H', code: '1347.HK', rating: '观察（A 股 688347 回避）', note: '特色工艺代工，H 股 2027E PE 52.5×；门槛 ≤HK$40（−47%）', to: '/research-notes/hk/01347' },
    { name: '北方华创', code: '002371', rating: '高质量不追价', note: '设备平台，前三季度归母仅 +5.1%，一致预期偏乐观；赔率 0.02:1，门槛 ≤367 元（−33%）', to: '/research-notes/cn/002371' },
    { name: '中微公司', code: '688012', rating: '不追价', note: '刻蚀，归母 41.3 亿元里约 19.4 亿元是投资收益；门槛 ≤131 元', to: '/research-notes/cn/688012' },
    { name: '拓荆科技', code: '688072', rating: '不追价', note: '薄膜沉积，利润大头是公允价值收益，现价高于乐观价；门槛 ≤167 元', to: '/research-notes/cn/688072' },
    { name: '华海清科', code: '688120', rating: '不追价', note: 'CMP，2026E PE 80×；门槛 ≤124 元', to: '/research-notes/cn/688120' },
    { name: '寒武纪', code: '688256', rating: '高风险观察', note: '营收 +107%，但存货 116.7 亿元、合同负债只有 1.4 亿元；门槛 ≤498 元（−51%）', to: '/research-notes/cn/688256' },
    { name: '海光信息', code: '688041', rating: '不追价', note: 'CPU 加 DCU，经营现金流 −24.4 亿元；门槛 ≤101 元', to: '/research-notes/cn/688041' },
    { name: '长鑫科技', code: '688825', rating: '不追价（周期顶部定价风险）', note: 'DRAM，前三季度归母 1,320 亿元，利润靠涨价；门槛 ≤19.9 元（−49%）' },
    { name: '摩尔线程', code: '688795', rating: '高风险观察（12-07 解禁 39.55%）', note: 'GPU，2026E 市销率约 26×，情景置信度低；赔率 0.10:1，门槛 ≤175 元' },
    { name: '沐曦股份', code: '688802', rating: '高风险观察', note: 'GPU，市销率约 37×，情景置信度低；门槛 ≤174 元' },
    { name: '安集科技', code: '688019', rating: '高质量不追价', note: '抛光液与湿化学品，毛利率 56%，现价约等于基准价；门槛 ≤153 元（−35%）', to: '/research-notes/cn/688019' },
    { name: '沪硅产业', code: '688126', rating: '不追价', note: '12 英寸硅片，前三季度归母 −7.28 亿元；门槛 ≤11.3 元', to: '/research-notes/cn/688126' },
    { name: '华大九天', code: '301269', rating: '不追价', note: 'EDA，2026E PE 351×；门槛 ≤47 元', to: '/research-notes/cn/301269' },
    { name: '长电科技', code: '600584', rating: '不追价', note: '封测，2026E PE 46×；门槛 ≤34 元', to: '/research-notes/cn/600584' },
    { name: '科创芯片 ETF（嘉实）', code: '588200', rating: '条件关注', note: '指数层面不做三情景；指数 ≤2,600 点（约等于回吐 2026 年全部涨幅）才分批' },
    { name: '科创半导体 ETF（华夏）', code: '588170', rating: '观察（板块重叠，选一只即可）', note: '跟踪设备材料指数，不估值；买了它就不另买设备股' },
    { name: 'Global X 中国半导体', code: '3191.HK', rating: '观察（规模小、流动性一般）', note: '港股 ETF，不估值' },
  ],
  valuation:
    '现在没有一只达到 2:1。离门槛最近的三个：中芯 H（≤HK$41.3，还要跌约 19%）、北方华创（≤367 元，−33%）、安集（≤153 元，−35%）。研究笔记的仓位建议：触发前仓位为 0；条件逐个满足后合计上限约 3–3.5%（单只最多 1.0%），在站内规则「卫星合计 ≤5%、单只 ≤1.5%」之内，同一条链只算一份。2008 级危机里 A 股半导体个股复权最大回撤平均约 −81%（同期沪深 300 −72.3%），压力假设主题篮子 −80%：满配 5% 组合绝对损失约 4 个百分点。失效条件任意两条同时出现，主题降为「回避」。',
  invalidation: [
    'MATCH Act 以「禁止维修」版本落地且荷兰执行',
    'DRAM 合约价在 2027 年中以前转跌',
    '中芯产能利用率跌破 85%',
    '昇腾 950DT 在 2027 年中仍未规模出货',
    '国家队托底后板块再创 11-03 新低（科创芯片低于 2,541 点），说明政策底失效',
  ],
  source: '中国半导体研究笔记（2026-12-06）及独立复核（核实 32 项、改正 4 项均为站内旧数据、无法核实 8 项：本页不用或标「未核实」）',
}

const biotechGlobalTheme: MidTermTheme = {
  id: 'biotech-global',
  path: '/invest/mid-term/biotech-global',
  title: '创新药出海',
  subtitle: '对外授权、自主出海、全球 III 期读出与美国政策节点',
  window: '6–15 个月',
  asOf: AS_OF_1206,
  thesis:
    '出海已经从「卖期权」走到「交作业」，第一份成绩单好坏参半。授权交易还在加速，但首付款只占总金额的一小部分，其余要靠海外临床兑现里程碑。11 月的两件事正好对应两种结局：FDA 拒绝依沃西单抗（康方 / Summit）在 EGFR 突变肺癌的上市申请，理由是总生存期没有统计学显著改善；11-30 公布的全球多中心 III 期 HARMONi-3 鳞癌队列在 PFS 上击败 K 药加化疗（HR 0.70），默沙东 / 科伦博泰的 sac-TMT 在子宫内膜癌拿到 OS 获益、获优先审评。结论：只有中国数据的资产会被 FDA 打折，带非中国患者的全球 III 期才算硬通货。钱流向已在美国放量的自主出海公司（百济）、握有首付款和大药企背书的平台药企（恒瑞），以及受政策影响最大的 CXO。13 家里没有一家够便宜。美国那份限制名单本该 12 月 18 日公布，到 12 月 31 日还没出来。出来之前先不买。',
  directions: [
    { label: '出海模式', to: landscapeChapter('drug', '商业化与支付'), desc: '授权还是自主出海：首付款是真钱，里程碑是期权；百济 Q3 泽布替尼美国单季约 10 亿美元，全年营收指引 69–70 亿美元' },
    { label: '肿瘤：ADC 与双抗', to: landscapeChapter('drug', '治疗领域与技术平台'), desc: 'HARMONi-3 鳞癌队列 PFS HR 0.70；sac-TMT 子宫内膜癌美国审批截止 2027-06-15' },
    { label: 'CXO 与 BIOSECURE', to: landscapeChapter('drug', 'CXO与研发服务'), desc: '美国那份限制名单本该 12 月 18 日公布，到 12 月 31 日还没出来。出来之前先不买' },
    { label: '代表公司', to: landscapeChapter('drug', '代表公司'), desc: '国内与海外创新药公司一览' },
    { label: '约束与风险', to: landscapeChapter('drug', '约束与风险'), desc: '临床失败、靶点同质化、医保降价、美国政策限制、里程碑不等于确定收入' },
    { label: '主题研究 · 创新药公司', to: '/future-trends?tab=biotech', desc: '主题研究表：研究模型 10-09；选股名单/笔记门槛 12-04～12-06；页面行情列以研究索引为准（约 12-16）。模型价/评级已撤回，表内非排序结论；评级与门槛以本页为准' },
  ],
  entries: [
    { label: '创新药产业链（6 章）', to: '/industry-landscape?tab=drug', desc: '研发流程、治疗领域、CXO 与对外授权' },
    ...methodAndCalendar('drug', '创新药出海'),
    { label: '定制抗癌', to: '/invest/mid-term/oncology', desc: 'CAR-T 等个体化疗法、MRD 与肿瘤数据，和本页的肿瘤出海资产有重叠' },
  ],
  catalysts: [
    { when: '2026-12-07', what: 'COINS 拟议规则评论截止', watch: '业界是否要求把公开证券、授权交易排除在外' },
    { when: '2026-12-18', what: 'OMB 首批 BIOSECURE「受关注生物技术公司」名单', watch: '扩大到药明以外的中国创新药公司：主题整体降级、暂停所有建仓；只列药明系：CXO 按悲观价算，创新药不受影响；未列药明：CXO 解除一半风险折价' },
    { when: '2027-01-01', what: '2026 年版医保目录执行', watch: '新纳入品种 Q1 是否放量；销量没有因降价放大，国内收入假设下修' },
    { when: '2027 年 1 月中（日期未核实）', what: 'JPM 医疗大会', watch: '当年第一批大额授权与首付款规模；明显低于 2026 年同期是交易周期见顶的信号' },
    { when: '2027 年 2 月下旬（日期待公告）', what: '百济、传奇、再鼎 Q4 与 2027 年指引', watch: '百济 2027 指引低于 +15%，基准价下修约 15%；传奇 Carvykti 美国连续两季环比下降，取消条件关注' },
    { when: '2027-03-13', what: 'COINS 最终规则法定期限', watch: '生物技术是否仍在「禁止类」、公开证券是否豁免；终稿把授权交易或公开证券纳入，主题整体评级下调一档' },
    { when: '2027 年 3 月', what: '港股年报（康方、信达、翰森、石药、科伦博泰、和黄）；恒瑞年报（3–4 月）', watch: '首付款以外的产品收入增速与净现金；恒瑞产品销售增速低于 0%、石药核心业务利润低于 30 亿元，对应评级下调' },
    { when: '2027 年上半年', what: 'HARMONi-3 非鳞队列顶线（约 1,000 例）', watch: 'PFS 未达到或 OS 趋势不利，康方回到悲观价（约 HK$50）；两队列都阳性且 OS 有利，基准价上调到约 HK$120' },
    { when: '2027-04 至 10', what: 'AACR、ASCO、WCLC、ESMO 学术会议', watch: 'HARMONi-3 完整数据与 OS；依沃西 OS 风险比高于 0.85 或置信区间跨过 1，拒信逻辑会在一线重演' },
    { when: '2027-06-15', what: 'sac-TMT 子宫内膜癌：美国药监局审批截止日', watch: '获批是第一款「中国源 ADC 由大药企在美上市」的样本；拒信则中国 ADC 出海逻辑受重创，科伦博泰回到悲观价' },
    { when: '约 2027 年 6 月', what: 'OMB BIOSECURE 实施指引', watch: '采购禁令细则' },
    { when: '2027 年内', what: '恒瑞从 BMS 收第二笔 1.75 亿美元；BINSA 立法进展', watch: '款项是否按时到账；BINSA 通过任一院，授权模式整体降级' },
  ],
  indicators: [
    '季度对外授权首付款合计（不看总额）：连续两季同比下降超过 30%，交易周期见顶',
    '授权里有全球 III 期、且含非中国患者的资产占比；大药企退回权益的案例数',
    '泽布替尼美国季度销售增速（百济估值的主变量），以及 Carvykti 美国季度环比',
    'FDA 对中国源资产的审批结果，以及拒信里是否出现「数据地域集中」的表述',
    '港股创新药 ETF（513120）份额与南向资金：规模从 233 亿元回落三成以上，说明主题资金撤退',
    '美国政策节点：OMB 名单、COINS 终稿、BINSA',
  ],
  companies: [
    { name: '百济神州', code: 'ONC / 6160.HK', rating: '高质量不追价', note: '泽布替尼美国放量、GAAP 盈利，但价格在 52 周高点、高于基准价；2:1 研究门槛 ≤US$267（H 股 ≤HK$161），不买溢价约 34% 的 A 股', to: '/research-notes/adr/ONC' },
    { name: '恒瑞医药', code: '1276.HK / 600276', rating: '观察（只看 H 股）', note: 'BMS 首付 6 亿美元、诺和诺德首付 3 亿美元；H 股赔率 0.65:1，门槛 ≤HK$39.6', to: '/research-notes/cn/600276' },
    { name: '信达生物', code: '1801.HK', rating: '观察', note: '国内放量加武田授权；赔率 0.10:1，门槛 ≤HK$66.7', to: '/research-notes/hk/01801' },
    { name: '康方生物', code: '9926.HK', rating: '事件观察（粗估）', note: '单资产双抗依沃西，拒信后已反弹并计入 HARMONi-3 好消息；粗估赔率 0.22:1，门槛 ≤HK$65' },
    { name: 'Summit（参考）', code: 'SMMT', rating: '事件观察（不估值）', note: '依沃西美国权益，价格已计入 HARMONi-3 批准预期，只作康方的情绪参考' },
    { name: '科伦博泰', code: '6990.HK', rating: '不追价', note: 'sac-TMT（默沙东）好资产，但现价高于基准价；门槛 ≤HK$257' },
    { name: '翰森制药', code: '3692.HK', rating: '观察', note: '平台型授权（GLP-1 / ADC）；赔率 0.02:1，门槛 ≤HK$26.0', to: '/research-notes/hk/03692' },
    { name: '石药集团', code: '1093.HK', rating: '观察', note: '阿斯利康 GLP-1 授权加仿创，约 200 亿元净现金未核实；赔率 0.26:1，门槛 ≤HK$6.9', to: '/research-notes/hk/01093' },
    { name: '百利天恒', code: '688506', rating: '事件观察（不估值）', note: '双抗 ADC 单资产（BMS），美国 BLA 未提交、III 期以中国为主', to: '/research-notes/cn/688506' },
    { name: '和黄医药', code: 'HCM', rating: '观察（现金托底，增长弱）', note: '呋喹替尼授权武田；赔率 0.17:1，门槛 ≤US$12.5' },
    { name: '传奇生物', code: 'LEGN', rating: '条件关注', note: '赔率约 1.0:1，门槛 ≤US$17.2；还要等 Q4 Carvykti 美国销售环比重新增长（笔记称 Q3 环比持平，未核实）' },
    { name: '再鼎医药', code: 'ZLAB', rating: '高风险观察', note: '引进模式，与出海主题关系弱，仍亏损；赔率 0.03:1，门槛 ≤US$16.7' },
    { name: '药明生物（CXO 参考）', code: '2269.HK', rating: '事件观察（名单出来前不动）', note: '悲观价假设被列入 OMB 名单；门槛 ≤HK$25.1', to: '/research-notes/hk/02269' },
    { name: '广发港股创新药 ETF', code: '513120', rating: '观察', note: '跟踪中证香港创新药指数，规模 233.2 亿元（2026-09-30）；美国那份限制名单公布后才考虑，买前查一次持仓' },
    { name: '银华港股创新药 ETF', code: '159567', rating: '观察（备选）', note: '跟踪国证港股通创新药指数，规模 74.1 亿元（2026-09-30）' },
  ],
  valuation:
    '13 家里没有一家现价到 2:1 研究门槛。最接近的是传奇生物（US$19.28，门槛 US$17.2，约 1.0:1），其次是恒瑞 H 股（HK$45.04，门槛 HK$39.6）和石药（HK$8.485，门槛 HK$6.9）；百济神州质量最好，但现价高于基准价。研究笔记的仓位建议：主题合计 ≤3%（站内卫星上限 5%，笔记主动压低），单只 ≤1.5%。美国那份限制名单本该 12 月 18 日公布，到 12 月 31 日还没出来。出来之前先不买。2008 级别危机的最差回撤按 −75% 到 −80% 计（港股流动性冲击叠加生物科技融资冻结）：3% 权重组合约多跌 0.7 个百分点，5% 约多跌 1.2 个百分点。失效条件满足任一条，主题从「观察」降为「回避」。',
  invalidation: [
    'OMB 名单或 COINS 终稿把中国创新药公司本身或授权交易纳入限制',
    'FDA 再出现一次以「数据主要来自中国」为主要理由的拒信，且对象是全球 III 期资产',
    '2027 年上半年季度首付款同比腰斩',
    'HARMONi-3 非鳞队列和 sac-TMT 美国审批两件事同时失利',
  ],
  source: '创新药出海研究笔记（2026-12-06）及独立复核（核实 29 项、无法核实 15 项：本页不用或标「未核实」；笔记本身无需改正）',
}

export const MID_TERM_THEMES: readonly MidTermTheme[] = [aiTheme, oncologyTheme, adasTheme, roboticsTheme, cnSemisTheme, biotechGlobalTheme]
export const midTermTheme = (id: MidTermTheme['id']): MidTermTheme => MID_TERM_THEMES.find((t) => t.id === id)!

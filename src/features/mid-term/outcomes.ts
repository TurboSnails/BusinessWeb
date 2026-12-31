import type { MidTermTheme } from '../../data/midTermThemes'

/**
 * 计划事件的实际结果：时间过了就核对，写三句话——发生了什么、对原判断意味着什么、出处。
 * 只记录结果，不改原研究的结论和评级；改评级走下一次复核。
 * waiting：期限已过但还没结果（例如名单没公布），页面仍提示继续等。
 */
export interface Outcome {
  day: string
  text: string
  so: string
  sources: { label: string; href: string }[]
  waiting?: boolean
  /** 还没到日子，先记下最新进展：仍排在「今天起」，也继续提醒 */
  early?: boolean
}

/** 核对日：没有结果的事项写「到这一天没查到」 */
export const OUTCOME_DAY = '2026-12-31'

const CHIP_BILL_EVENT = '特朗普决定签不签芯片出口管制法案（S.6088）的期限'
const chipBillSources = [
  { label: '美联社 12-27', href: 'https://apnews.com/article/trump-china-chips-nvidia-controls-c71d4ef00d5decd2a4ab04734edd265d' },
  { label: 'NBC 12-27', href: 'https://www.nbcnews.com/politics/white-house/trump-wont-sign-ai-chip-export-bill-unanimously-passed-cong-rcna616142' },
  { label: '中国商务部 12-25', href: 'https://www.mofcom.gov.cn/xwfb/xwfyrth/art/2026/art_4f1aca32e418439db04c76bdc83e97a6.html' },
  { label: '期限怎么算', href: 'https://casrai.org/news/us-china-truce-july-2027-bis-affiliates-rule' },
]
const chipBillNews = `特朗普 12-27 改口：不签这份法案，但也不否决，让它 1 月 1 日自动生效。12-24 他还对 NBC 说会签。到 ${OUTCOME_DAY}，法案还没成为法律。中国商务部 12-25 说，真的实施就会反制。`

const outcomes: Record<MidTermTheme['id'], Record<string, Outcome>> = {
  ai: {
    [CHIP_BILL_EVENT]: {
      day: '2026-12-27',
      early: true,
      text: chipBillNews,
      so: '多半会生效。签字与否已经不挡生效；真生效、中国出反制的那几天，芯片股还可能大起大落。评级不变，不用抢在前面买卖。',
      sources: chipBillSources,
    },
    '英伟达 10-Q 延展期截止（12b-25 规则：原截止日后 5 个日历日）': {
      day: '2026-12-09',
      text: '12-09 补交了季报，以前的数字没有改。但公司自己承认内部管控有重大缺陷：高管没有以身作则，也没有如实上报关系。美国证监会、司法部和商务部都在查。季报还写明，给部分大客户延长了付款时间，应收账款因此变多。',
      so: '按时补交、没改旧数字，都做到了；但公司说整改要多久还说不准，「有时间表」这一条没做到。评级还是「等待证据」，不转回避，也不转观察。',
      sources: [
        { label: '英伟达季报（美国证监会）', href: 'https://www.sec.gov/Archives/edgar/data/0001045810/000104581026000101/nvda-20261025.htm' },
        { label: 'CNBC', href: 'https://www.cnbc.com/2026/12/09/nvidia-files-delayed-10-q-after-jensen-huang-return.html' },
      ],
    },
    '黄仁勋出席众议院情报委员会闭门听证': {
      day: '2026-12-10',
      text: '听证按时开了，内容不公开。会后有几位共和党议员说不满意他的回答。没有新的财务数字。',
      so: '没有能核实的新财务事实，评级不变。',
      sources: [{ label: 'CNBC', href: 'https://www.cnbc.com/2026/12/10/nvidia-jensen-huang-capitol-hill-classified.html' }],
    },
    'Oracle 季报：RPO 与 OCI 增速': {
      day: '2026-12-14',
      text: '云基础设施（OCI）收入 100 亿美元，比去年多 146%。已签还没做的订单（RPO）6,380 亿美元，比上季少 260 亿。一个季度花了 308 亿美元建设，自由现金流是 −244 亿美元。',
      so: '「订单比上季少」发生了，云收入却还在加速，一坏一好。对大型云和新兴云继续谨慎，评级不变。',
      sources: [{ label: '甲骨文季报解读', href: 'https://everymegawatt.com/oracle-q2-fy27-earnings-rpo-638b-fcf-burn' }],
    },
    'Ramp 下一期 Tokenomics；OpenAI 12 月年化收入': {
      day: '2026-12-18',
      text: '到 12-18 那一周，企业花在 AI 上的钱比四周前多 0.6%，用量多 10.4%。OpenAI 11 月底的年化收入约 500 亿美元，从 9 月底起没怎么涨；12 月的数字还没有。',
      so: '花费止住了下跌，但 OpenAI 还没重新增长。两个条件只满足一个，先不上调。',
      sources: [
        { label: 'Ramp', href: 'https://ramp.com/data/ai-index' },
        { label: 'OpenAI 收入报道', href: 'https://www.thebrief.news/en/standard/article/50558/openais-revenue-reaches-a-50-billion-run-rate-but-growth-stalls' },
      ],
    },
  },
  oncology: {
    'intismeran 上市申请是否提交；RESULTS Act 能否通过': {
      day: '2026-12-29',
      text: '两件都有结果。第一件：定制抗癌疫苗的上市申请，美国药监局 12-22 公布已受理，还给了加快审批，2027-06-28 前决定批不批。试验有 1,137 个做完手术的皮肤癌（黑色素瘤）病人。加了这个疫苗的，两年没复发的占 82.2%，没加的占 70.0%。能不能让人活得更久，还看不出来。第二件：原来盯的那个法案（RESULTS Act）没单独通过。国会 12-20 通过了 H.R. 2290，第 203 条把检验费按 PAMA 降价整年推迟：2027 年不降，每年最多降 15% 改从 2028、2029、2030 年起。总统 12-29 签了。',
      so: '两件都是好消息。原来担心 2027 年 1 月 1 日就降检验费，这一关过了，不是只拖到 4 月。疫苗就算批了，检测公司也只多一点收入，利润表最先受益的是莫德纳和默沙东。评级不变，不因为这条新闻去买。',
      sources: [
        { label: 'OncLive 12-22', href: 'https://www.onclive.com/view/fda-grants-priority-review-to-intismeran-pembrolizumab-in-melanoma' },
        { label: '审批日期', href: 'https://www.pharmaceutical-technology.com/news/priority-review-countdown-begins-for-moderna-and-msds-personalised-cancer-vaccine/' },
        { label: 'H.R. 2290 成稿第 203 条', href: 'https://www.govinfo.gov/content/pkg/BILLS-119hr2290enr/html/BILLS-119hr2290enr.htm' },
        { label: '众议院能源与商务委员会 12-29', href: 'https://energycommerce.house.gov/news/documentsingle.aspx?DocumentID=21327' },
      ],
    },
    'BillionToOne Northstar Clear MRD 上市': {
      day: '2026-12-15',
      text: '12-15 按时上市，只要抽一管血。公司自己的肠癌对照研究里，和需要肿瘤组织的方法 96% 一致。刚上市时还没有美国医保付费，公司预计 2027 年只带来少量收入。',
      so: 'Natera 多了一个对手，但一年内影响应该不大。医保一旦同意付费，要重新看。',
      sources: [
        { label: '公司公告', href: 'https://www.biospace.com/press-releases/billiontoone-launches-northstar-clear-an-ultrasensitive-tissue-free-mrd-test-with-proven-performance-against-both-exome-and-genome-based-tissue-informed-testing' },
        { label: '三季度电话会摘要', href: 'https://www.tradingkey.com/news/transcripts/262283448-' },
      ],
    },
  },
  adas: {
    '欧盟对特斯拉 FSD（监督版）表决': {
      day: '2026-12-15',
      text: '12-15 投票通过：22 国赞成，1 国弃权。欧盟委员会还要正式批准，自己说在 1 月，没给具体日子。荷兰车辆认证机构随后才能把批准改成全欧盟有效。有的国家法律要求手不离方向盘，就算能卖，那里也用不了。到 12-31，正式决定还没公布。',
      so: '「推迟或否决」没有发生，欧洲这一关比原来想的顺。正式批准前还不算落地。',
      sources: [
        { label: '欧盟委员会投票记录', href: 'https://ec.europa.eu/transparency/comitology-register/screen/documents/120276/1' },
        { label: '荷兰车辆认证机构 12-15', href: 'https://www.rdw.nl/en/news/2026/rdw-explanation-of-european-type-approval-for-tesla-assisted-driving' },
        { label: 'Agence Europe 12-15', href: 'https://agenceurope.eu/en/bulletin/article/14004/6/member-states-approve-possibility-of-eu-wide-authorisation-for-teslas-assisted-driving-system' },
      ],
    },
    'Waymo「年底每周超过 100 万单」目标；小马 3,500 辆、20 城': {
      day: '2026-12-31',
      waiting: true,
      text: 'Waymo 12-22 年终回顾：商业运营从 5 城扩到 15 城，车队超过 7,000 辆，上一周提供超过 925,000 单。原文写的是 rides，没有写付费单。到 12-31，公司没有再公布更高的周单量，也没有宣布达到每周 100 万单。加州车辆管理局 11-11 起禁止 Waymo 在本州高速上无人驾驶；12-08 管理局仍说禁令有效。到 12-31，没查到解除通知。小马最近一次车队数仍是 9-30 的 2,768 辆。12-30 公司只公布国内 App 注册用户超过 200 万，没有公布年底 3,500 辆、20 城的实际数。',
      so: 'Waymo 最新官方数是上一周超过 92.5 万单，这是下限，不能据此断定没到 100 万。小马年底车队数还没公布。高速禁令还在。两条年底目标都还没对上最终数，继续等。评级都不变。Alphabet 四季报若给出新的周单量，再对一次。',
      sources: [
        { label: 'Waymo 12-22 年终回顾', href: 'https://waymo.com/blog/2026/12/2026-year-in-review/' },
        { label: '美联社 11-17 高速禁令', href: 'https://apnews.com/article/waymo-driverless-vehicle-california-freeway-ban-37bcd5371a4699a1850b7666b271946b' },
        { label: '小马三季报', href: 'https://ir.pony.ai/news-releases/news-release-details/pony-ai-inc-reports-third-quarter-2026-financial-results-total' },
        { label: '小马 12-30 用户数', href: 'https://www.globenewswire.com/news-release/2026/12/30/3428385/0/en/pony-ai-inc-s-ponypilot-tops-2-million-registered-users-in-china.html' },
      ],
    },
  },
  robotics: {
    'Optimus 执行「非预编程」任务的演示视频（马斯克 10-21 说「一个月左右」）': {
      day: '2026-12-31',
      text: '马斯克 10-21 电话会说，大约一个月后可能放出 Optimus 做事的视频，并强调不要预先编排好的动作。11-18 他又说也许还要一两个月。12-03 股东会没有公布这段视频，也没有给出 V3 亮相日期。12-05 至 06 伦敦有一台 Optimus 做桌上抓取展示，特斯拉没有说明是自主还是遥控。到 12-31，特斯拉官方没有放出所说的非预编程演示。',
      so: '原计划写明：再推迟或仍是遥操作，就下调 2027 年外部交付的概率。窗口过了，视频没来。外部交付仍写 2027 年底，要等四季报再对产量和交付。评级先不动，这次只记结果。',
      sources: [
        { label: '特斯拉三季度电话会录像', href: 'https://www.youtube.com/watch?v=tFezqXBF-gw' },
        { label: 'Yahoo 12-04 股东会', href: 'https://finance.yahoo.com/markets/stocks/article/teslas-optimus-v3-robot-is-8-months-late-and-musk-still-isnt-saying-when-well-see-it-170918981.html' },
      ],
    },
    '软银收购 ABB Robotics，中国业务分拆方案（原计划 2026Q4 完成）': {
      day: '2026-12-31',
      text: '软银 11-06、ABB 随后确认：中国外商投资安全审查工作机制办公室 11-04 禁止软银收购 ABB 机器人的中国业务。两家都说交易还在谈，没有宣布终止。到 12-31，没有查到交割公告，也没有新的价格、拆分方案或完成日期。原计划 2026 年四季度完成，没有做成。',
      so: '中国业务卖给谁、国内买家会不会接手，都还没定。埃斯顿等国产龙头的定价权假设先不重估。评级不变。',
      sources: [
        { label: '软银 11-06', href: 'https://group.softbank/en/news/press/20261106' },
        { label: 'ABB 更新', href: 'https://www.abb.com/global/en/news/140154/update-on-divestment-of-abb-robotics' },
      ],
    },
  },
  'cn-semis': {
    '摩尔线程解禁 1.86 亿股（39.55%）': {
      day: '2026-12-11',
      text: '解禁当天收 285.05 元，比前一天涨 4.6%。五个交易日后（12-11）收 346.10 元，比解禁前高 27%。大宗交易的折价没查到。',
      so: '没有因为解禁大跌，也没跌破 175 元，所以还不到重新评估的时候。',
      sources: [{ label: '腾讯行情', href: 'https://gu.qq.com/sh688795' }],
    },
    '沐曦解禁 1,092 万股': {
      day: '2026-12-23',
      text: '解禁当天收 412.69 元，跌 3.6%。五个交易日后（12-23）收 390.55 元，比解禁前低 8.8%。大宗交易的折价没查到。',
      so: '有卖压，但不算大跌。价格仍高于原研究的基准价，评级不变。',
      sources: [{ label: '腾讯行情', href: 'https://gu.qq.com/sh688802' }],
    },
    '美国国防法案表决（含 MATCH Act、Chip Security Act 等）': {
      day: '2026-12-27',
      text: '国防法案卡住了，芯片条款被单独拿出来，变成 S.6088。两院都通过了（众议院 331 比 0），12-21 已送到特朗普那里。他 12-24 说会签，12-27 改口不签、也不否决，让它 1 月 1 日自动生效。到 12-31，还没成为法律。条文写明：关键设备（包括所有浸没式光刻机）对中国管制，被限制的工厂买不到；维修要先拿许可，不是一律禁止。荷兰、日本等国要在 150 天内跟上，最多再延 90 天。',
      so: '还没成为法律，原来写的「禁止维修」也没有出现，评级先不变。生效以后，最该看维修许可批不批、荷兰跟不跟。',
      sources: [
        { label: '法案全文', href: 'https://www.govinfo.gov/content/pkg/BILLS-119s6088enr/html/BILLS-119s6088enr.htm' },
        { label: '众议院公告', href: 'https://chinaselectcommittee.house.gov/media/press-releases/house-passes-moolenaar-backed-export-control-legislation' },
        { label: '美联社 12-27', href: 'https://apnews.com/article/trump-china-chips-nvidia-controls-c71d4ef00d5decd2a4ab04734edd265d' },
      ],
    },
    '中美休战、50% 关联方规则暂停、稀土管制暂停同时到期': {
      day: '2026-12-31',
      early: true,
      text: '中美都确认了：美国财政部长 12-23、中国商务部 12-24 先后宣布，休战安排从 2027-01-10 再延半年，到 2027-07-10。商务部说，两边会各自再发公告落实。到 12-31，美国联邦公报上「50% 关联方规则」的暂停仍写到 2027-01-10；中国商务部稀土相关暂停公告仍写到 2027-01-10。两份把期限改到 7 月 10 日的落实公告，都还没查到。',
      so: '政治上 1 月 10 日这一关已经谈妥延期，这是好消息；法律文本还停在旧日期。下一次要看的日子仍是落实公告，以及 2027-07-10。评级不变。',
      sources: [
        { label: '中国商务部 12-24', href: 'https://www.mofcom.gov.cn/xwfb/rcxwfb/art/2026/art_ad459360529c4a17ac03431e17383c3c.html' },
        { label: '50% 规则现行公告（美国联邦公报）', href: 'https://www.federalregister.gov/documents/2026/11/09/2026-22793/extension-of-the-suspension-of-expansion-of-end-user-controls-for-affiliates-of-certain-listed' },
        { label: '商务部稀土暂停公告 2026 年第 58 号', href: 'https://www.mofcom.gov.cn/zwgk/zcfb/art/2026/art_91466027f465467985942a639a9485f4.html' },
      ],
    },
    [CHIP_BILL_EVENT]: {
      day: '2026-12-27',
      early: true,
      text: chipBillNews,
      so: '多半会生效。那样中芯、华虹、长鑫以后买设备会更难，修设备也要先拿许可。接下来看 1 月 1 日是否自动生效、荷兰和日本跟不跟、中国怎么反制。评级不变。',
      sources: chipBillSources,
    },
  },
  'biotech-global': {
    'COINS 拟议规则评论截止': {
      day: '2026-12-07',
      text: '征求意见已经结束。美国患者团体 NHC 要求缩小限制范围，不要把普通的新药研发也管进去。业界对公开交易股票的提法没查到。最终规则依法要在 2027-03-13 前出来。',
      so: '还没有定论，等最终规则。',
      sources: [{ label: 'NHC 意见书', href: 'https://nationalhealthcouncil.org/letters-comments/nhc-comments-on-proposed-outbound-investment-security-program-regulations-implementing-the-coins-act/' }],
    },
    'OMB 首批 BIOSECURE「受关注生物技术公司」名单': {
      day: OUTCOME_DAY,
      waiting: true,
      text: `法定期限 12-18 已过。到 ${OUTCOME_DAY}，美国联邦公报当天目录和「biotechnology companies of concern」检索里都没有这份名单。`,
      so: '风险没有解除，药明系的风险折价先保留，等名单出来再改。',
      sources: [
        { label: '联邦公报 12-31 目录', href: 'https://www.federalregister.gov/documents/2026/12/31' },
        { label: '联邦公报检索', href: 'https://www.federalregister.gov/documents/search?conditions%5Bterm%5D=%22biotechnology+companies+of+concern%22&order=newest' },
      ],
    },
  },
}

export const outcomeOf = (theme: MidTermTheme['id'], what: string): Outcome | undefined => outcomes[theme][what]
/** 已经有结果（不含仍在等的和只有新进展的） */
export const settled = (theme: MidTermTheme['id'], what: string): boolean => {
  const found = outcomeOf(theme, what)
  return Boolean(found && !found.waiting && !found.early)
}
export const outcomeKeys = Object.entries(outcomes).flatMap(([theme, items]) => Object.keys(items).map(what => ({ theme: theme as MidTermTheme['id'], what })))

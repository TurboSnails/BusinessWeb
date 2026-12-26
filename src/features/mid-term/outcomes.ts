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
export const OUTCOME_DAY = '2026-12-26'

const CHIP_BILL_EVENT = '特朗普决定签不签芯片出口管制法案（S.6088）的期限'
const chipBillSources = [
  { label: '半岛电视台 12-25', href: 'https://www.aljazeera.com/news/2026/12/25/trump-set-to-sign-bill-seeking-ai-chip-curbs-on-china-what-we-know' },
  { label: '雅虎新闻 12-24', href: 'https://www.yahoo.com/news/politics/articles/trump-tells-nbc-sign-chip-211340925.html' },
  { label: '中国商务部 12-25', href: 'https://www.mofcom.gov.cn/xwfb/xwfyrth/art/2026/art_4f1aca32e418439db04c76bdc83e97a6.html' },
  { label: '期限怎么算', href: 'https://casrai.org/news/us-china-truce-july-2027-bis-affiliates-rule' },
]
const chipBillNews = `特朗普 12-24 对美国 NBC 电视台说会签：「这个法案可能带来很多麻烦，但我会签」，还说不会否决。前两天他的口气还是偏向不签，所以也可能再变。哪天签，他和白宫都没说。到 ${OUTCOME_DAY}，还没查到已经签字的公告。到 1 月 1 日不签也不否决，法案一样会生效。中国商务部说，真的实施就会反制。`

const outcomes: Record<MidTermTheme['id'], Record<string, Outcome>> = {
  ai: {
    [CHIP_BILL_EVENT]: {
      day: '2026-12-24',
      early: true,
      text: chipBillNews,
      so: '多半会生效。12-22 芯片股大跌过一次（费城半导体指数一天跌 5.5%），说明市场怕它；真签字、中国出反制的那几天，股价还可能大起大落。评级不变，不用抢在前面买卖。',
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
      day: '2026-12-22',
      text: '两件都有结果。第一件：定制抗癌疫苗的上市申请，美国药监局 12-22 公布已受理，还给了加快审批，2027-06-28 前决定批不批。试验有 1,137 个做完手术的皮肤癌（黑色素瘤）病人。加了这个疫苗的，两年没复发的占 82.2%，没加的占 70.0%。能不能让人活得更久，还看不出来。第二件：原来盯的那个法案（RESULTS Act）没单独通过，但国会 12-20 通过了另一个医疗法案，把检验费降价推迟到 2028 年，12-22 已送交总统，还没查到签字。就算不签，也要到 2027-04-01 才开始降。',
      so: '两件都是好消息。原来担心 2027 年 1 月 1 日就降检验费，这一关先过了。疫苗就算批了，检测公司也只多一点收入，利润表最先受益的是莫德纳和默沙东。评级不变，不因为这条新闻去买。',
      sources: [
        { label: 'OncLive 12-22', href: 'https://www.onclive.com/view/fda-grants-priority-review-to-intismeran-pembrolizumab-in-melanoma' },
        { label: '审批日期', href: 'https://www.pharmaceutical-technology.com/news/priority-review-countdown-begins-for-moderna-and-msds-personalised-cancer-vaccine/' },
        { label: '医疗法案内容', href: 'https://hooperlundy.com/congress-passes-bipartisan-health-care-package-addressing-medicare-payments-medicaid-medicare-advantage-and-health-care-transparency/' },
        { label: '检验费推迟到哪天', href: 'https://synergiehealthcare.com/blog/medicare-lab-cuts-delayed-what-labs-should-budget-2027/' },
        { label: '送交总统', href: 'https://watch.vote/congress/119/bills/119-hr-2290' },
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
      text: '投票通过，达到了 15 国、65% 人口的门槛。欧盟委员会还要正式批准，预计在 1 月。有的国家法律要求手不离方向盘，就算能卖，那里也用不了。',
      so: '「推迟或否决」没有发生，欧洲这一关比原来想的顺。正式批准前还不算落地。',
      sources: [
        { label: 'investingLive', href: 'https://investinglive.com/stocks/tesla-wins-eu-vote-on-assisted-driving-after-three-concessions-final-nod-due-in-january/' },
        { label: '各国规定', href: 'https://www.goodcarbadcar.net/tesla-assisted-driving-eu-vote-december-2026/' },
      ],
    },
  },
  robotics: {},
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
      day: '2026-12-21',
      text: '国防法案卡住了，芯片条款被单独拿出来，变成 S.6088。两院都通过了（众议院 331 比 0），12-21 已送到特朗普那里；他 12-24 说会签，还没查到签字的公告。条文写明：关键设备（包括所有浸没式光刻机）对中国管制，被限制的工厂买不到；维修要先拿许可，不是一律禁止。荷兰、日本等国要在 150 天内跟上，最多再延 90 天。',
      so: '还没成为法律，原来写的「禁止维修」也没有出现，评级先不变。签字以后，最该看维修许可批不批、荷兰跟不跟。',
      sources: [
        { label: '法案全文', href: 'https://www.govinfo.gov/content/pkg/BILLS-119s6088enr/html/BILLS-119s6088enr.htm' },
        { label: '众议院公告', href: 'https://chinaselectcommittee.house.gov/media/press-releases/house-passes-moolenaar-backed-export-control-legislation' },
        { label: '审议进度', href: 'https://watch.vote/congress/119/bills/119-s-6088' },
      ],
    },
    '中美休战、50% 关联方规则暂停、稀土管制暂停同时到期': {
      day: '2026-12-24',
      early: true,
      text: '中美都确认了：美国财政部长 12-23、中国商务部 12-24 先后宣布，休战安排从 2027-01-10 再延半年，到 2027-07-10。商务部说，两边会各自再发公告落实。所以还差两份公告：美国的「50% 关联方规则」（被限制的公司持股一半以上的子公司也一起受限）和中国的稀土管制，现在的公告写的还是暂停到 1 月 10 日。路透社还说，中国在考虑收紧稀土出口，用来回应芯片法案。',
      so: '1 月 10 日这一关基本过去了，这是好消息；只差两份公告，上一次的公告是到期前一天才出的。下一次要看的日子是 2027-07-10。评级不变。',
      sources: [
        { label: '中国商务部 12-24（华尔街见闻转载全文）', href: 'https://wallstreetcn.com/articles/3788821' },
        { label: '澳洲广播公司 12-24', href: 'https://abc.net.au/news/2026-12-24/us-says-china-trade-truce-extended-for-six-months/107534346' },
        { label: '50% 规则现行公告（美国联邦公报）', href: 'https://www.federalregister.gov/documents/2026/11/09/2026-22793/extension-of-the-suspension-of-expansion-of-end-user-controls-for-affiliates-of-certain-listed' },
        { label: '两件公告的期限', href: 'https://casrai.org/news/us-china-truce-july-2027-bis-affiliates-rule' },
      ],
    },
    [CHIP_BILL_EVENT]: {
      day: '2026-12-24',
      early: true,
      text: chipBillNews,
      so: '多半会生效。那样中芯、华虹、长鑫以后买设备会更难，修设备也要先拿许可。接下来看哪天签、荷兰和日本跟不跟、中国怎么反制。评级不变。',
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
      text: `法定期限 12-18 已过。到 ${OUTCOME_DAY}，美国联邦公报上还没有这份名单，新闻里也没查到。`,
      so: '风险没有解除，药明系的风险折价先保留，等名单出来再改。',
      sources: [{ label: '联邦公报检索', href: 'https://www.federalregister.gov/documents/search?conditions%5Bterm%5D=%22biotechnology+companies+of+concern%22&order=newest' }],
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

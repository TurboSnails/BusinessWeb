// AI 产业链怎么看：九层看法、每家公司的一句话和接下来要看的日子。
// 2026-12-26 第二次复核：按 12-05 以来的季报和新闻重看九层，36 家公司都改用站内按最新财报重算的结论
//（底稿 docs/research/ai-chain-refresh-2026-12-26/；第一次的看法留档在同一目录的 view-2026-12-05.ts.txt）。
// 价格、评级和便宜价不写在这里，页面从 company-refs.json 实时读，和公司页同一份。
import type { AteTab } from './tabIds'
import { COMPANY_LINES } from './investCompanies'
import { OWNER_LINES } from '../investment-plan/ownerPortfolio'

export const INVEST_AS_OF = {
  /** 观点日 */
  date: '2026-12-26',
  /** 写看法时用的收盘价 */
  priceDate: '2026-12-24',
  /** 写看法时 Ramp 的最新一期；页面据此判断数据是否已更新 */
  rampWeek: '2026-12-18',
} as const

export type Stance = '偏多' | '中性' | '偏空'

/** 一条理由：文字 + 出自模块哪个页签 */
export interface Evidence { text: string; tab: AteTab; seg?: string; section?: string }

export type LayerId = 'chip' | 'fab' | 'memory' | 'network' | 'neocloud' | 'cloud' | 'model' | 'data' | 'app'

export interface LayerView {
  id: LayerId
  name: string
  /** 这层是做什么的 */
  what: string
  stance: Stance
  /** 2026-12-05 那次的看法 */
  was: Stance
  /** 一句话说为什么 */
  why: string
  reasons: Evidence[]
  /** 最能反驳这个看法的事实 */
  counter: string
  /** 出现什么就改看法 */
  flip: string
  /** 上次写的条件，到这次核对时怎么样了 */
  checked: string
  /** 读的时候要留意什么 */
  heed?: string
}

export const LAYERS: LayerView[] = [
  {
    id: 'chip', name: '设计芯片', what: '英伟达、博通、AMD 这些公司设计 AI 芯片。', stance: '偏多', was: '偏多',
    why: '云公司还在加钱买芯片，订单最先落到它们手里。生意好，不等于股价便宜。',
    reasons: [
      { text: '四大云公司第三季度花了 2,087 亿美元建机房、买芯片，比去年同季多 84%。谷歌、亚马逊、Meta 都说 2027 年还要接着投。', tab: 'cloud' },
      { text: '博通 12 月 9 日的季报里，AI 芯片收入 223 亿美元，是去年同季的 3 倍多。公司预计下一季有 260 亿。', tab: 'cloud' },
      { text: '租一块英伟达 H100 芯片，每小时要 2.7 到 3.7 美元（各家报价不同），没有跌回 2 美元。更新的 B200 芯片说法不一：一家网站 12 月跌了约 19%，另一家统计涨了约 7%。', tab: 'price', section: 'ate-compute' },
    ],
    counter: '有些订单靠卖方先垫钱。客户还没付给英伟达的货款，从 1 月底的 385 亿美元涨到 810 亿。博通替两家客户作担保，公司预计明年秋天会到约 500 亿美元。客户筹不到钱，订单会一起掉。英伟达还承认内部管控有重大缺陷，正在被查。',
    flip: '1 月底微软或谷歌说 2027 年不再多花钱，或者 H100 每小时租金跌回 2 美元以下，就降成「一般」。',
    checked: '租金没跌回去。谷歌 10 月说过 2027 年会明显多花；微软和谷歌的新说法，要等 1 月底的财报。',
  },
  {
    id: 'fab', name: '造芯片和造机器', what: '台积电造芯片，阿斯麦、泛林、科磊造机器，新思、铿腾做设计软件。', stance: '偏多', was: '偏多',
    why: '看好的主要是台积电：不管哪家的芯片卖得好，多半都要找它造。造机器和做设计软件的，各有各的麻烦。',
    reasons: [
      { text: '台积电 11 月收入比去年同月多 63.5%（比 10 月少约 4%），前 11 个月加起来多 45.3%。', tab: 'cloud', section: 'ate-foundry' },
      { text: '台积电 11 月批了约 409 亿美元，用来建厂和买机器；12 月 17 日又宣布在美国德州建一座新厂。', tab: 'cloud', section: 'ate-foundry' },
    ],
    counter: '美国的芯片出口法案（S.6088）多半会生效，会挡住一部分卖给中国的机器。泛林、科磊最近一季都有约三成五的收入来自中国，阿斯麦约两成。做设计软件的铿腾和新思，12 月 22 日一天跌了 14% 和 11%，有人怕 AI 以后替代这类软件。',
    flip: '台积电（1 月 14 日）或阿斯麦（1 月下旬）下次财报调低扩产或 AI 收入的说法，或者两家大云公司同时少花钱，就降成「一般」。',
    checked: '财报还没到。没有查到两家大云公司同时砍开支。',
  },
  {
    id: 'memory', name: '内存', what: '美光这类公司做内存芯片。', stance: '中性', was: '中性',
    why: '现在赚得最多，可这门生意跌价时会亏钱，跌价的苗头已经有了。',
    reasons: [
      { text: '美光 12 月 17 日的季报：每卖 100 美元，扣掉制造成本还剩 87 美元。公司预计下一季收入再多 7%。', tab: 'memory' },
      { text: '12 月里，零买的内存价跌了约 4% 到 16%。做硬盘用的闪存，从 11 月底到 12 月中跌了约三成。', tab: 'memory' },
    ],
    counter: '客户已经签了 29 份长期合同，2027 年最高档的内存也卖完了。好日子可能比以前长。',
    flip: '美光调低下一季的收入，或者每 100 美元剩下的钱变少，降成「不看好」。每 100 美元剩下超过 88 美元，而且提前签好的量继续变多，升成「看好」。',
    checked: '美光没有调低，反而调高了收入预计；每 100 美元剩下的钱和上季一样。上次的条件要看最高档内存单独的量和价，公司不公布，这次改成看整体。',
  },
  {
    id: 'network', name: '网络设备和服务器', what: 'Arista 做网络设备，戴尔、超微把芯片装成整机。', stance: '中性', was: '中性',
    why: '这层有两种生意：Arista 又快又赚钱，可客户太集中；戴尔、超微卖得多，赚得薄。',
    reasons: [
      { text: 'Arista 最近一季收入比去年同季多 58.5%，没有借钱，公司初步说 2027 年再多约四成。', tab: 'cloud' },
      { text: '可它只靠两家客户就占了 42% 的收入，还答应供应商要买 114 亿美元的货，一年前是 48 亿。哪家客户少买，货就压在手里。', tab: 'cloud' },
    ],
    counter: '云公司花的钱还在变多，机房建到哪里，网络设备和整机就卖到哪里。只要这笔钱不停，这层可能比我们想的好。',
    flip: 'Arista 下一季收入比上一季还少，或者超微全年又倒贴大笔现金，降成「不看好」。Arista 2027 年上半年收入都多四成以上，超微也不再倒贴现金，升成「看好」。',
    checked: '还没到时间，下一次财报在 2 月前后。上次的条件是「Arista 连续两季增速低于 25%」，离现在太远，等于没设，这次改严了。',
  },
  {
    id: 'neocloud', name: '出租算力的新公司', what: 'CoreWeave、Nebius 借钱买芯片，再租给别人用。', stance: '偏空', was: '偏空',
    why: '借的钱太多，赚的还不够付利息。',
    reasons: [
      { text: 'CoreWeave 第三季度做生意赚了 3.79 亿美元，利息要付 8.46 亿。公司说第四季度的利息还会涨到 10.5 亿以上。', tab: 'cloud' },
      { text: 'Nebius 说 2027 年要花 400 亿到 450 亿美元建机房，预计那年的收入只有 120 亿到 130 亿。', tab: 'cloud' },
      { text: '没有好客户担保的钱很难筹：英国同行 Nscale 因为钱没到位，停了一个 690 亿美元的项目。', tab: 'cloud' },
    ],
    counter: 'CoreWeave 手里有 1,325 亿美元的合同，最大的客户是微软和 Meta 这样付得起钱的公司。它 12 月新借的 43 亿美元，利率约 7.4%，比以前借的还低一点。',
    flip: 'CoreWeave 连续两季做生意赚的钱够付利息，升成「一般」。',
    checked: '还差得很远，下一次财报在 2 月下旬。上次写的 1.28 亿和 6.4 亿是第二季度的数，这次换成第三季度的。上次还要求「收回的现金够自己盖机房」，这几年都做不到，去掉了。',
  },
  {
    id: 'cloud', name: '大型云公司', what: '微软、谷歌、亚马逊、甲骨文出租机房和 AI 服务。', stance: '中性', was: '中性',
    why: '前三家赚钱很稳，但花的钱也越来越多；甲骨文已经在倒贴现金。',
    reasons: [
      { text: '亚马逊、微软、谷歌的云收入分别比去年同季多 39%、48%、103%。', tab: 'cloud' },
      { text: '甲骨文 12 月 14 日的季报：云机房收入多 146%，可手里的订单一季少了 260 亿美元，还倒贴 244 亿现金。', tab: 'cloud' },
    ],
    counter: '甲骨文订单变少，不全是没人要：有一部分是美国新规不让租到海外的，还有一份 70 亿美元的腾讯合同取消了。另外两家手里的订单还是很多：亚马逊约 5,780 亿美元，谷歌约 5,610 亿。',
    flip: '1 月底微软、谷歌的云增速和利润率都稳住，而且 OpenAI 的收入重新增长，升成「看好」。甲骨文订单再降，而且亚马逊、微软、谷歌里有两家的云增速慢下来，降成「不看好」。',
    checked: '甲骨文「订单变少」发生了，「云增速变慢」没有发生，只碰到一半，看法不变。',
  },
  {
    id: 'model', name: '做大模型的公司', what: 'Anthropic、OpenAI 做 AI 模型，按用量收钱。', stance: '偏空', was: '偏空',
    heed: '写这份研究的 Claude 就是 Anthropic 做的，看法可能偏心，夸多了或骂多了都有可能。看这家公司时，请多留个心眼。',
    why: '收入涨得快，可还没证明付完算力账单以后能剩下多少钱，股价却已经按成功算了。',
    reasons: [
      { text: 'Anthropic 全公司按现价值约 2.1 万亿美元，是最近一年收入的约 60 倍。把发给员工的股票也算成花费，它这一年只赚了约 10 亿。公司年报公布以后，最多还有 17 亿股可以拿出来卖。', tab: 'labs' },
      { text: '它答应以后要付的算力和机房费约 9,009 亿美元，一直付到 2045 年，其中约 1,862 亿有条件或者可以取消。', tab: 'labs' },
      { text: 'OpenAI 一年收入约 500 亿美元（按最近一个月推算），两个月没涨。媒体说它想筹 200 亿美元，还没筹满。', tab: 'labs' },
      { text: '同样的用量，一批美国企业最近四周付的钱又便宜了约 9%（用花的钱除以用量算的）。', tab: 'price' },
    ],
    counter: 'Anthropic 第三季度收入是去年同季的 12 倍，不算发给员工的股票，做生意赚了约 25 亿美元，比上一季的 22 亿多。它手里约有 2,400 亿美元现金，往后一年要付的算力账单约 707 亿。',
    flip: 'Anthropic 上市后第一份季报里，收入比上季多 30% 以上、利润率（不算发给员工的股票）回到 19% 以上、算力花费低于收入的 58%，三条都做到就升成「一般」。',
    checked: '还没到时间，日期没查到。按分析师的平均预计推算，收入只会比上季多约 21%。',
  },
  {
    id: 'data', name: '数据和工具软件', what: 'Snowflake、MongoDB、Datadog 帮企业存数据、看运行情况。', stance: '中性', was: '中性',
    why: '企业用 AI，它们也跟着卖得多，可三家快慢不一，AI 功能的成本也更高。',
    reasons: [
      { text: 'Snowflake 产品收入比去年同季多 45%。可每 100 美元收入，扣掉机房这些成本只剩 72.6 美元，去年同季剩 76；公司把全年目标也从 74 调低到 73.5。', tab: 'middle', seg: 'data' },
      { text: 'Datadog 最大的客户在减少用量，公司预计下一季收入和这一季差不多。MongoDB 预计下一季只多 17% 到 18%，这一季多了 24%。', tab: 'middle', seg: 'data' },
    ],
    counter: 'Snowflake 的老客户一年多花了 29%，说明客户越用越多。同行 Databricks（没上市）一年收入超过 80 亿美元，比去年多 70% 以上。',
    flip: 'Snowflake 连续两季每 100 美元剩下 74 美元以上、收入仍多 40% 以上，升成「看好」。跌破 72.6 美元，或老客户多花不到 25%，降成「不看好」。',
    checked: '还没到时间，下一季财报约在 2 月下旬。',
  },
  {
    id: 'app', name: 'AI 应用软件', what: 'Palantir、Salesforce、Adobe 把 AI 做进软件里卖。', stance: '中性', was: '中性',
    why: '用 AI 的企业越来越多，可还看不到数据能证明，应用公司自己的收入因此加快了。',
    reasons: [
      { text: '一批美国企业里，付钱用 AI 的占 57.8%（11 月），10 月是 56.7%。', tab: 'rivals' },
      { text: 'Adobe 12 月 9 日说，明年固定订阅收入只会多约 3%，今年多了 9.5%。它自己也说 AI 抢走了一部分生意。', tab: 'rivals' },
    ],
    counter: 'Palantir 最近一季收入多了 96%。投资公司 Menlo 调查了约 400 人，估计企业一年花在 AI 应用上的钱约 770 亿美元，去年是 190 亿。',
    flip: '看 ServiceNow（1 月底）和 Salesforce（2 月底前后）的下一份财报，去掉收购别的公司带来的部分：两家增速都比上一季快，升成「看好」；两家都变慢，降成「不看好」。',
    checked: '上次写的升级条件，字面上碰到了：企业花在 AI 上的钱最近三期分别多 2.5%、12.2%、0.6%，用 AI 的企业也变多。可那是付给做模型的公司的钱，不是应用公司的收入，所以没有升。这算我们一次失误：条件写错了对象。同一条里的降级条件也一起作废，它离碰到也不远：用量增速从 17.2% 降到 13.3%，再降到 10.4%，线是 10%。',
  },
]

export interface CompanyView {
  code: string
  name: string
  layer: LayerId
  /** 站内个股页所在市场（/research-notes/:market/:code）；没有公司页的不填 */
  market?: 'us' | 'adr' | 'ndx'
  /** 一句话：生意怎么样、为什么先不买（和公司页的结论同一句） */
  lead: string
  /** 出现什么说明看错了 */
  down: string
}

/** 没上市、或没有公司页的，单独写 */
const OUTSIDE: CompanyView[] = [
  {
    code: 'OpenAI', name: 'OpenAI（没上市）', layer: 'model',
    lead: '做 ChatGPT 的公司，没上市，买不到它的股票。一年收入约 500 亿美元，两个月没涨；第三季度还亏约 135 亿。它能不能付得起账单，会影响微软、甲骨文和 CoreWeave。',
    down: '收入重新涨起来，而且亏损变少。',
  },
]

export const COMPANIES: CompanyView[] = LAYERS.flatMap(l => [...COMPANY_LINES, ...OUTSIDE].filter(c => c.layer === l.id))

/** 站内个股页地址；公司库没有收录返回 undefined */
export const detailHref = (c: Pick<CompanyView, 'market' | 'code'>): string | undefined => c.market ? `/research-notes/${c.market}/${c.code}` : undefined

/** 同一公司的另一类股：作者持 GOOG（C 类），本页公司库记 GOOGL（A 类），按同一家算 */
const SAME_ISSUER: Record<string, string> = { GOOGL: 'GOOG' }
const ownerLine = (code: string) => OWNER_LINES.find(l => l.code === code || l.code === SAME_ISSUER[code])

/** 作者模拟组合里有的代码（读 ownerPortfolio，不在这里另写一份；GOOG 持仓也标到 GOOGL 上） */
export const OWNER_CODES: ReadonlySet<string> = new Set([
  ...OWNER_LINES.map(l => l.code),
  ...Object.keys(SAME_ISSUER).filter(c => ownerLine(c)),
])

/** 作者在某只上的目标仓位（%），未持有返回 undefined */
export const ownerTarget = (code: string): number | undefined => ownerLine(code)?.target

/** added：不在 12-05 那次的清单里，后来补上的日期。只能加在末尾，前面的序号被题材页的链接引用 */
export interface CalendarItem { when: string; what: string; changes: string; added?: string }
/** 这一条在 AI 主题题材页时间表里的序号（#mt-event-N）：那边在旧清单后面多插了一条芯片法案 */
export const themeEventIndex = (i: number): number => i + (CALENDAR[i].added ? 1 : 0)
export const CALENDAR: CalendarItem[] = [
  { when: '约 12-09', what: '英伟达 10-Q 延展期截止（12b-25 规则：原截止日后 5 个日历日）', changes: '按期补交且无重述：英伟达重估、可转观察；逾期或重述：转回避' },
  { when: '12-10', what: '黄仁勋出席众议院情报委员会闭门听证', changes: '闭门，公开信息可能有限；只有带来可核实的新财务事实才改评级' },
  { when: '12 月中旬', what: 'Oracle 季报：RPO 与 OCI 增速', changes: 'RPO 环比下降：大型云与新兴云更谨慎' },
  { when: '12 月', what: 'Ramp 下一期 Tokenomics；OpenAI 12 月年化收入', changes: '花费恢复正增长、OpenAI 重新增长：模型层与应用层上修' },
  { when: '2027-01 底', what: '微软、Alphabet 季报与 2027 年资本开支措辞', changes: '两家都说 2027 年继续多花钱：设计芯片这层不变；有一家说不多花了：降成「一般」' },
  { when: '待公告', what: 'Anthropic 上市后首份季报', changes: '收入比上季多 30% 以上、利润率回到 19% 以上、算力花费低于收入的 58%，三条都做到：做大模型这层升成「一般」' },
  { when: '2027-01-14', what: '台积电四季度财报，说 2027 年准备花多少钱扩产', changes: '调低扩产或 AI 收入的说法：造芯片这层降成「一般」', added: '2026-12-26' },
  { when: '2027-01-05', what: 'Anthropic 又有约 3 亿股可以卖', changes: '卖的人多，股价容易大起大落。1 月 19 日、2 月 2 日还有两批，年报公布后还有更大的一批。这不改变看法，只是提醒别在那几天追', added: '2026-12-26' },
]

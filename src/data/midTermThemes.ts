/**
 * 中线题材：持有窗口约 6–15 个月、未来几个季度有可验证催化剂的主题。投资首页「中线题材」分组的两张卡各对应一页。
 * 每页是跟踪清单和入口，完整资料在别的页面：
 * - AI 主题：分层观点、公司评级、事件日历直接读 AI Token 页的投资建议数据（investView），不另写一份；
 * - 定制抗癌：数字取自精准肿瘤研究笔记（docs/research/precision-oncology-2026-12-05.md），改数字先改笔记再同步这里。
 */
import { CALENDAR, COMPANIES, INVEST_AS_OF, LAYERS, detailHref } from '../features/ai-token-economics/investView'

export const oncologyChapter = (chapter: string): string =>
  `/industry-landscape?tab=onco&ch=${encodeURIComponent(chapter)}`

export interface ThemeLink {
  label: string
  to: string
  desc: string
}
export interface ThemeCatalyst {
  when: string
  what: string
  watch: string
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
  id: 'ai' | 'oncology'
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
const names = (rating: string): string[] => COMPANIES.filter((c) => c.rating === rating).map((c) => c.name)
const recheck = COMPANIES.filter((c) => c.note === '优先重估').map((c) => c.name)

const aiTheme: MidTermTheme = {
  id: 'ai',
  path: '/invest/mid-term/ai',
  title: 'AI 主题',
  subtitle: '从芯片、代工到云、模型和应用，分层看钱流到哪里',
  window: '6–15 个月',
  asOf: `${INVEST_AS_OF.date}（价格 ${INVEST_AS_OF.priceDate}，Ramp ${INVEST_AS_OF.rampWeek} 当周）`,
  thesis:
    'AI 资本开支仍在加速：四大云三季度资本开支 2087 亿美元、同比 +84%，2026 年指引合计约 7300 亿，2027 年都说继续增加。钱先流到芯片、代工与设备（偏多）；模型公司在降价与算力成本下偏空，新兴算力云的回收依赖融资与少数亏损客户（偏空）；大型云、数据中间层、AI 应用中性。',
  directions: [
    { label: '分层观点与公司评级', to: `${AI_PAGE}?tab=invest`, desc: '9 层产业链的偏多 / 中性 / 偏空，36 家公司的评级、赔率与证伪条件（三方研究、Claude 裁决）' },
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
  catalysts: CALENDAR.map((c) => ({ when: c.when, what: c.what, watch: c.changes })),
  indicators: [
    '四大云资本开支指引（2026 年合计约 7300 亿美元），2027 年措辞是否仍是「继续增加」',
    'H100 新兴云租价（2026-10 约 2.88 美元 / 小时），回到 2.00 美元以下说明算力不再稀缺',
    'Ramp 企业 Token 花费与用量（最新一期花费 −10.6%）：花费恢复正增长是模型与应用层上修的前提',
    'OpenAI 年化收入（约 500 亿美元，两个月持平）与 Anthropic 上市后首份季报的环比增速和利润率',
    'Azure 增速是否守住 40%、各家 RPO 是否环比下降',
  ],
  companies: COMPANIES.filter((c) => c.rating === '持有' || c.rating === '回避' || c.note === '优先重估').map((c) => ({
    name: c.name,
    code: c.code,
    rating: c.note ? `${c.rating}（${c.note}）` : c.rating,
    note: c.reason,
    to: detailHref(c),
  })),
  valuation: `${COMPANIES.length} 家公司里没有「买入」；评「持有」的是 ${names('持有').join('、')}。${recheck.join('、')} 赔率看起来超过 2:1，但来自未认证初稿或周期高位盈利，列为优先重估；${names('回避').join('、')} 回避。每家的最新价赔率在 AI Token 页「投资建议」页签按每日报价实时计算。`,
  invalidation: LAYERS.filter((l) => ['chip', 'cloud', 'app'].includes(l.id)).map((l) => `${l.name}：${l.flip}`),
  source: 'AI Token 页「投资建议」页签（2026-12-05，Codex、Kimi、Cursor 三方独立研究，Claude 裁决）',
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
    { label: '个体化疗法', to: oncologyChapter('个体化疗法'), desc: 'intismeran III 期顶线达标、上市申请预计 2026 年底；BioNTech 结直肠癌二期终止；TIL、CAR-T' },
    { label: '早筛', to: oncologyChapter('早筛'), desc: 'Shield、Cologuard 结直肠癌早筛；GRAIL 多癌早筛等 FDA 结论' },
    { label: '中国市场', to: oncologyChapter('中国市场'), desc: '上市状态一览；国内尚无获批 MRD 与多癌早筛产品；CAR-T 首次进入基本医保' },
  ],
  entries: [
    { label: '精准肿瘤主题页（12 章）', to: '/industry-landscape?tab=onco', desc: '产业全景、上游测序、用药选择、支付监管、主要风险等完整资料' },
    { label: '研究方法与估值', to: oncologyChapter('研究方法与估值'), desc: '四道检查、估值方法、美股 9 家估值评级表、仓位纪律' },
    { label: '验证日历与证伪', to: oncologyChapter('验证日历与证伪'), desc: '8 个时间节点与整体失效条件' },
    { label: 'Natera 研究页', to: '/research-notes/us/NTRA', desc: '9 家美股研究页之一，其余见下方相关公司' },
  ],
  catalysts: [
    { when: '2026-12-15', what: 'BillionToOne Northstar Clear MRD 上市', watch: 'MRD 竞争加剧的第一批信号' },
    { when: '2026 年底', what: 'intismeran 上市申请是否提交；RESULTS Act 能否通过', watch: '前者决定测序与监测增量何时出现；后者决定 2027-01-01 起 PAMA 对约 775 项检测降价 15% 是否落地' },
    { when: '2027 年 1–3 月', what: 'NCCN 结直肠癌指南新版', watch: '是否推荐用 ctDNA 指导辅助治疗；升级则 MRD 龙头受益最多' },
    { when: '待公告', what: 'GRAIL Galleri PMA 结论', watch: '多癌早筛能否进入医保路径（二元事件）' },
    { when: '2027-02 下旬', what: 'Natera / Tempus / Guardant / Caris Q4 财报与 2027 指引', watch: 'Signatera 量与 ASP；Tempus 数据授权回款与首次含 Personalis 的指引；Caris 经营现金流是否回正' },
    { when: '待公告', what: 'Ninth Circuit 对 Guardant v. Natera 的判决', watch: '$2.925 亿赔偿与禁令范围' },
  ],
  indicators: [
    'Signatera 检测量增速（Q3 +60.9%），跌破 25% 是警戒线；实收 ASP（约 $1,290）是否开始下降',
    'Medicare（MolDX）新增覆盖的癌种与场景',
    'Tempus 数据及应用收入增速（Q3 +33%）与已签订单的回款',
    'intismeran 上市申请与 FDA 时间表',
    '有没有竞争者主动降价 20% 以上换量',
  ],
  companies: [
    { name: 'Natera', code: 'NTRA', rating: '高质量不追价', note: 'MRD 龙头；2:1 研究门槛 ≤$147（现价 $306.53）', to: '/research-notes/us/NTRA' },
    { name: 'Tempus AI', code: 'TEM', rating: '观察', note: '检测 + 数据双引擎；Base $57 低于现价 $63.09，门槛 ≤$37', to: '/research-notes/us/TEM' },
    { name: 'Guardant Health', code: 'GH', rating: '不追价', note: '液体活检 + Shield 早筛；门槛 ≤$62', to: '/research-notes/us/GH' },
    { name: 'Caris Life Sciences', code: 'CAI', rating: '条件关注', note: '唯一 Bear < 现价 < Base；≤$16 且经营现金流回正才考虑', to: '/research-notes/us/CAI' },
    { name: 'BillionToOne', code: 'BLLN', rating: '观察', note: '肿瘤收入 +96%，MRD 12/15 上市；门槛 ≤$77', to: '/research-notes/us/BLLN' },
    { name: 'Veracyte', code: 'VCYT', rating: '观察', note: '盈利型分子分型，扣 SBC 后并不便宜；门槛 ≤$22.6', to: '/research-notes/us/VCYT' },
    { name: 'Adaptive Biotechnologies', code: 'ADPT', rating: '不追价', note: 'clonoSEQ 血液 MRD；门槛 ≤$15', to: '/research-notes/us/ADPT' },
    { name: 'GRAIL', code: 'GRAL', rating: '事件观察（不估值）', note: 'Galleri 多癌早筛，FDA 结论是二元事件', to: '/research-notes/us/GRAL' },
    { name: 'Iovance', code: 'IOVA', rating: '高风险观察', note: '已上市个体化 TIL 疗法；门槛 ≤$4', to: '/research-notes/us/IOVA' },
    { name: '莫德纳', code: 'MRNA', rating: '高风险观察', note: 'intismeran 50% 权益；旧页 Base $77 远低于现价 $253', to: '/research-notes/us/MRNA' },
  ],
  valuation: '现价下没有一家达到 2:1；Caris 是唯一 Bear < 现价 < Base 的，其余龙头现价都高于 Base。这组股票 52 周回撤都在 54–61% 且同涨同跌，研究笔记的仓位纪律是整个主题 ≤5% 总资产、单只 ≤1.5%。',
  invalidation: ['Medicare 下调 MRD 价格或收紧覆盖', 'MRD 检测量增速跌破 25%', '行业出现以价换量的价格战（某家主动降价 20% 以上）', '数据授权收入连续两季下滑或大客户流失'],
  source: '精准肿瘤研究笔记（2026-12-05，经五方圆桌复核）',
}

export const MID_TERM_THEMES: readonly MidTermTheme[] = [aiTheme, oncologyTheme]
export const midTermTheme = (id: MidTermTheme['id']): MidTermTheme => MID_TERM_THEMES.find((t) => t.id === id)!

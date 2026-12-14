// 作者持仓的「两本账」：每只先定好是长线还是波段，不中途换（2026-12-14 作者认可「分开两本账」后由我草拟，作者改）。
// 长线：写买入理由和「什么情况说明我错了」，不设卖出价，只在偏离目标太多时再平衡。
// 波段：合计不超过 OWNER_SWING_CAP_PCT，允许设买卖价，写退出规则（目标价或时间止损）。
// 数字门槛是草拟的检查点，不是研究结论；财报后对照一次。

export type OwnerBook = 'long' | 'swing'
export const OWNER_BOOK_LABEL: Record<OwnerBook, string> = { long: '长线', swing: '波段' }
/** 波段仓合计上限（占本金，%） */
export const OWNER_SWING_CAP_PCT = 15

export type OwnerThesis = {
  book: OwnerBook
  /** 买入理由（一两句） */
  thesis: string
  /** 长线：什么情况说明我错了；波段：退出规则 */
  check: string
}

export const OWNER_THESES: Readonly<Record<string, OwnerThesis>> = {
  AVGO: {
    book: 'long',
    thesis: 'AI 定制加速芯片（ASIC）和数据中心网络芯片的龙头，VMware 软件带来稳定现金流。',
    check: 'AI 半导体收入连续两个季度同比增速低于 20%，或最大的定制芯片客户转向自研或别家。',
  },
  GOOG: {
    book: 'long',
    thesis: '搜索和 YouTube 的广告现金流撑得起 AI 投入；自研 TPU 加 Gemini，模型和云两头都有位置。',
    check: '搜索广告收入连续两个季度同比下滑，或谷歌云营收增速跌破 20%。',
  },
  CBRS: {
    book: 'long',
    thesis: '晶圆级芯片做大模型推理，速度领先；押的是推理需求放量和客户变分散。站内三方研究都认为它证据最弱。',
    check: '营收连续两个季度环比下滑，或最大客户的收入占比不降，或现金消耗快过融资。',
  },
  NTRA: {
    book: 'long',
    thesis: '无创产前检测和 Signatera 肿瘤微小残留病（MRD）检测的龙头，检测量和医保覆盖在扩大。',
    check: 'Signatera 检测量增速连续两个季度低于 20%，或主要适应症的医保报销被收紧。',
  },
  CB: {
    book: 'long',
    thesis: '全球最大的上市财险公司之一，承保纪律好，是组合里的防守仓。',
    check: '综合成本率连续两年高于 95%，或出现大额准备金补提。',
  },
  TCEHY: {
    book: 'long',
    thesis: '微信生态里的游戏、广告和支付现金流，市盈率约 12 倍、持续回购。不再按研究笔记的 440 / 480 港元做波段。',
    check: '广告和游戏收入合计连续两个季度同比下滑，或回购明显缩减。',
  },
  CAI: {
    book: 'long',
    thesis: '肿瘤分子图谱检测（全外显子加全转录组），积累的临床与分子数据库是壁垒。',
    check: '检测量增速连续两个季度低于 15%，或毛利率连续两个季度同比下降。',
  },
  INTC: {
    book: 'long',
    thesis: '美国本土先进制程制造几乎唯一的选项，18A 量产和外部代工客户是关键。',
    check: '到 2027 年底仍没有大客户在 18A / 14A 下量产订单，或毛利率持续低于 35%。',
  },
  AXP: {
    book: 'long',
    thesis: '高收入客户的消费支付网络，年费和消费额双驱动，是组合里的防守仓。',
    check: '持卡人消费额同比增速连续两个季度低于 5%，或核销率明显上升。',
  },
  LEN: {
    book: 'swing',
    thesis: '利率周期：按揭利率回落时，房屋销量和毛利率回升。',
    check: '毛利率连续两个季度回升后分批了结；到 2028-06 还没兑现就时间止损。',
  },
  SOFI: {
    book: 'swing',
    thesis: '利率周期：降息时贷款需求和信贷质量改善，会员数仍在高增长。',
    check: '涨回上一轮高点附近分批了结；会员增速跌破 20% 或坏账率上升就止损；到 2028-06 时间止损。',
  },
  SOTGY: {
    book: 'swing',
    thesis: '车载镜头出货全球第一，手机光学复苏的波段。',
    check: '沿用研究笔记：港股低于 65 港元买，到 74 港元卖一半、77 港元全部卖（约合 ADR 83 / 95 / 98 美元）。',
  },
  RKLB: {
    book: 'long',
    thesis: '小火箭 Electron 发射稳定，中型可复用火箭 Neutron 和卫星业务是增长点；小仓位。',
    check: 'Neutron 首飞或复用再推迟一年以上，或发射业务毛利率转负。',
  },
}

/** 按目标比例汇总两本账（占本金，%） */
export function bookTotals(lines: readonly { code: string; target: number }[], theses = OWNER_THESES): Record<OwnerBook, number> {
  const out: Record<OwnerBook, number> = { long: 0, swing: 0 }
  for (const l of lines) {
    const t = theses[l.code]
    if (t) out[t.book] += l.target
  }
  return out
}

/** 目标比例合计超过主题上限的主题（按目标从大到小） */
export function themesOverCap(lines: readonly { theme: string; target: number }[], capPct: number): { theme: string; total: number }[] {
  const sum = new Map<string, number>()
  for (const l of lines) sum.set(l.theme, (sum.get(l.theme) ?? 0) + l.target)
  return [...sum].filter(([, v]) => v > capPct).map(([theme, total]) => ({ theme, total })).sort((a, b) => b.total - a.total)
}

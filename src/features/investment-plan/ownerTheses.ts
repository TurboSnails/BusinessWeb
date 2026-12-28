// 作者持仓的「两本账」：每只先定好是长线还是波段，不中途换（2026-12-14 作者认可「分开两本账」后由我草拟，作者改）。
// 长线：写买入理由和「什么情况说明我错了」，不设卖出价，只在偏离目标太多时再平衡。
// 波段：允许设买卖价，写退出规则（目标价或时间止损）。
// 数字门槛是草拟的检查点，不是研究结论；财报后对照一次。
// 2026-12-24 把说不清的条件补成数字，从各家下次财报起用；原来的写法、取数理由和两份独立方案的分歧见
// docs/research/holdings-exit-rules-2026-12-24/README.md（12-28 又改了 Cerebras 两处，也记在那里）。研究页的「证伪条件」与这里同一句（测试核对）。

export type OwnerBook = 'long' | 'swing'
export const OWNER_BOOK_LABEL: Record<OwnerBook, string> = { long: '长线', swing: '波段' }
export type OwnerThesis = {
  book: OwnerBook
  /** 买入理由（一两句） */
  thesis: string
  /** 长线：什么情况说明我错了；波段：退出规则 */
  check: string
  /** 波段才有：退出价和到期日。没写就不填，页面会提示；stop 是收盘价低于多少就走 */
  exit?: { price: string; due: string; stop: number }
}

export const OWNER_THESES: Readonly<Record<string, OwnerThesis>> = {
  AVGO: {
    book: 'long',
    thesis: 'AI 定制加速芯片（ASIC）和数据中心网络芯片的龙头，VMware 软件带来稳定现金流。',
    check: 'AI 半导体收入连续两个季度同比增速低于 20%，或最大的定制芯片客户转向自研或别家。',
  },
  MRVL: {
    book: 'long',
    thesis: '与博通共用定制芯片仓位，跟踪云客户定制芯片量产和高速互联需求。',
    check: '数据中心收入连续两个季度比上一季少，或同比增速连续两个季度低于 20%；或公司把 2028 财年收入目标降到 200 亿美元以下；或最大直接客户的收入占比连续两个季度高于去年同期。',
  },
  TSM: {
    book: 'long',
    thesis: '跟踪先进制程与封装的需求、产能利用率和资本回报。',
    check: '毛利率连续两个季度低于 65%，或美元营收同比增速连续两个季度低于 20%。',
  },
  MSFT: {
    book: 'long',
    thesis: '与谷歌共用 AI 云仓位，跟踪云服务收入与企业软件变现。',
    check: 'Azure 收入同比增速连续两个季度低于 20%，或花完投资后剩下的现金连续两个季度是负数，或毛利率连续两个季度低于 66%。',
  },
  SLV: {
    book: 'swing',
    thesis: '跟踪金银比反转的假设，通过 SLV 提前布局可能的降息周期。',
    check: '收盘跌破 32.64 美元，或到 2027-02-16，就全部卖出。跌到这个价，大约亏掉账户的 1%。这条是买入后（12 月 24 日）才补写的，1% 是草拟的数。',
    exit: { price: '收盘跌破 32.64 美元', due: '2027-02-16', stop: 32.64 },
  },
  GOOG: {
    book: 'long',
    thesis: '搜索和 YouTube 的广告现金流撑得起 AI 投入；自研 TPU 加 Gemini，模型和云两头都有位置。',
    check: '搜索广告收入连续两个季度同比下滑，或谷歌云营收增速跌破 20%，或花完投资后剩下的现金连续两个季度是负数。',
  },
  CBRS: {
    book: 'long',
    thesis: '晶圆级芯片做大模型推理，速度领先；押的是推理需求放量和客户变分散。站内三方研究都认为它证据最弱。',
    check: '营收连续两个季度环比下滑，或前两大客户以外的收入连续两个季度低于去年同期，或公司把 OpenAI 机房赶上进度的时间推迟到 2027 年下半年以后，或被取消的 OpenAI 容量累计超过合同的 5%，或手里的钱照当季速度花撑不过四个季度。',
  },
  NTRA: {
    book: 'long',
    thesis: '无创产前检测和 Signatera 肿瘤微小残留病（MRD）检测的龙头，检测量和医保覆盖在扩大。',
    check: '临床残留病检测量（Signatera 加 Latitude）增速连续两个季度低于 20%，或主要适应症的医保报销被收紧。',
  },
  AXP: {
    book: 'long',
    thesis: '高收入客户的消费支付网络，年费和消费额双驱动。比组合里其他股票稳一些，但大跌时也会跟着跌。',
    check: '持卡人消费额同比增速连续两个季度低于 5%，或核销率超过 2.5%。',
  },
  RKLB: {
    book: 'long',
    thesis: '小火箭 Electron 发射稳定，中型可复用火箭 Neutron 和卫星业务是增长点。',
    check: '到 2027 年底 Neutron 还没有首飞，或发射业务连续两个季度收入抵不上成本。',
  },
}

export const EXIT_MISSING = '还没写退出价和到期日，补齐前不加仓'
/** 波段没写齐退出价和到期日 */
export const exitMissing = (t: OwnerThesis | undefined): boolean => t?.book === 'swing' && !(t.exit?.price && t.exit.due)

/** 按目标比例汇总两本账（占本金，%） */
export function bookTotals(lines: readonly { code: string; target: number }[], theses = OWNER_THESES): Record<OwnerBook, number> {
  const out: Record<OwnerBook, number> = { long: 0, swing: 0 }
  for (const l of lines) {
    const t = theses[l.code]
    if (t) out[t.book] += l.target
  }
  return { long: Number(out.long.toFixed(2)), swing: Number(out.swing.toFixed(2)) }
}

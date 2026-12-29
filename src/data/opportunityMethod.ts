// 「找生意」页里不随每轮研究变的部分：怎么判断、每一步的门槛、给自己定的期限。
// 规则以 BizLode 的 docs/gates.md 为准，那边改了，这里跟着改。

export interface NamedText {
  name: string
  text: string
}

/** 线上三问：有一问答「不能」，就放下 */
export const THREE_QUESTIONS: readonly NamedText[] = [
  { name: '人在哪', text: '买家在哪个公开的地方出现？要写到具体的市场、版块或搜索词。' },
  { name: '能成交吗', text: '陌生人能在那里看到我，也能把钱付给我吗？' },
  { name: '能交付吗', text: '我一个人，能不能全程在线上交付？' },
]

export interface RulerLevel {
  id: string
  name: string
  need: string
}

/** 第一把尺子：真有人为这件事付出代价吗 */
export const MARKET_RULER: readonly RulerLevel[] = [
  { id: 'M0', name: '推测', need: '还没有证据。AI 自己推断的，一律算这一级。' },
  { id: 'M1', name: '有人说', need: '1 个真实的人讲过具体场景。' },
  { id: 'M2', name: '有人花力气', need: '3 个互不相干的人，已经花了时间、自己搭了工具，或雇了人。' },
  { id: 'M3', name: '有人在花钱', need: '满足上一级，而且至少 1 个人已经为别的办法付过钱。' },
]

/** 第二把尺子：有人要我的办法吗 */
export const SOLUTION_RULER: readonly RulerLevel[] = [
  { id: 'S0', name: '没接触', need: '还没和目标客户说过话。' },
  { id: 'S1', name: '愿意谈', need: '1 位目标客户和我聊过，确认有这个问题。卖给个人的，得是从我打算找客户的地方来的陌生人。' },
  { id: 'S2', name: '愿意投入', need: '1 位给了真实文件或数据，试用了我手工做的版本，或者帮我引荐了付钱的人。' },
  { id: 'S3', name: '付钱', need: '公司客户 1 位，不能是亲友；或者个人客户 5 位，都得是陌生人。' },
]

export interface Gate {
  name: string
  allow: string
  need: string
}

/** 走到哪一步，才许投入多少。前面的条件都要满足，不能跳 */
export const GATES: readonly Gate[] = [
  { name: '候选', allow: '只在网上查', need: '说得清是谁、什么麻烦' },
  { name: '访谈', allow: '约人聊', need: 'M1，并写好去哪找人、最可能错在哪、什么情况就放弃' },
  { name: '报价', allow: '手工做、报价', need: 'M2 加 S1，另一个 AI 盲审过，公开证据换个会话对过原文' },
  { name: '原型', allow: '限时做个能用的样子', need: 'S2' },
  { name: '开发', allow: '正式做产品', need: 'S3，说得清怎么长期交付，盲审的分歧逐条回应过' },
]

export const HARD_RULES: readonly NamedText[] = [
  { name: '同时最多做两个', text: '从访谈到开发，手上最多两个机会。' },
  { name: '14 天没和真人说上话，就不建新卡', text: '对方回了话或付了钱才算。这期间照样找人聊、查线索、推进手上的。' },
  { name: '没人回，不等于没需求', text: '只说明这个找法不行，换个地方再找。' },
]

/** 一轮怎么走 */
export const ROUND_STEPS: readonly NamedText[] = [
  { name: '扫信号', text: '看平台新规、发单、标价和停服公告，只当线索。' },
  { name: '先筛一遍', text: '我做得了吗？有没有免费或便宜的同类？过不了就写一行理由，放下。' },
  { name: '找到真人', text: '找一个真为这事花过时间或钱的人，存下原话和出处。' },
  { name: '找反证', text: '专门找能推翻它的材料，再让另一个 AI 不看结论挑错。' },
  { name: '我来拍板', text: '继续、搁置还是放弃，由我定。对外的消息也由我自己发。' },
]

export interface Checkpoint {
  /** 从第一个方向定下来那天算起的第几天 */
  day: number
  must: string
  otherwise: string
}

export const CHECKPOINTS: readonly Checkpoint[] = [
  { day: 14, must: '写完一张机会卡，并且联系过客户', otherwise: '缩小方向' },
  { day: 30, must: '至少和一位客户真正聊过', otherwise: '算这套办法失败，停下来复盘' },
  { day: 45, must: '至少做一次试验，通过和放弃的条件事先写好', otherwise: '不再查新的，只做试验' },
  { day: 90, must: '有一个机会到「付钱」那一级，或者两个机会各自被事先写好条件的试验淘汰', otherwise: '算失败' },
]

/** 放下的主要原因。一条只算一个最主要的 */
export const DROP_REASONS = {
  taken: { name: '已经有人做了', text: '有免费的、官方自带的，或者便宜到没法比的。' },
  unfit: { name: '我做不了', text: '要流利英语、当地证件、专门设备，或者人要到场。' },
  contest: { name: '比赛', text: '要赶截止日，和上班冲突，一律不报。' },
  nobuyer: { name: '没找到肯花钱的人', text: '有人抱怨，没找到付过钱的。' },
  small: { name: '钱太少', text: '单价低、太挤，或者见到的新卖家几乎卖不动。' },
  late: { name: '时间不对', text: '期限已过、又延期了，或者没人被逼着改。' },
  rule: { name: '规则不让做', text: '要资质，或者平台的协议有限制。' },
} as const

export type DropReason = keyof typeof DROP_REASONS

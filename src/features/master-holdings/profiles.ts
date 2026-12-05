// 人物卡用的一句话风格与头像字。
// 宏观组直接取宏观大师研究页的 oneLiner（masters.ts）与精选页定位（top.ts 的 role）；
// 价值组 6 位在宏观大师页没有资料，这里各写一句，只写本人公开说过的投资原则，不写业绩数字，并注明依据。
import { MASTERS } from '../macro-masters/masters'
import { TOP_MASTERS } from '../macro-masters/top'

export type ValueProfile = {
  oneLiner: string
  /** 这句话的出处（本人公开材料），页面上作为悬停说明，便于核对 */
  basis: string
}

export const VALUE_PROFILES: Record<string, ValueProfile> = {
  buffett: {
    oneLiner: '用合理的价格买下有护城河、管理层可靠的好生意，然后长期持有；看不懂的不碰。',
    basis: '伯克希尔·哈撒韦历年致股东信（「以合理价格买入优秀公司，好过以低廉价格买入平庸公司」「能力圈」）。',
  },
  'duan-yongping': {
    oneLiner: '买股票就是买公司：只买自己看得懂、生意模式好的少数几家，不懂不做，拿得很久。',
    basis: '段永平在雪球、网易博客的公开问答，整理见《段永平投资问答录》（「买股票就是买公司」「不懂不做」）。',
  },
  'li-lu': {
    oneLiner: '在能力圈里深挖少数被低估的好公司，把自己当成企业的长期所有者，集中持有。',
    basis: '李录《文明、现代化、价值投资与中国》及其在哥伦比亚大学等处的公开演讲。',
  },
  ackman: {
    oneLiner: '集中持有十来家现金流稳健的大公司，必要时以激进投资者身份推动管理层改变。',
    basis: '潘兴广场（Pershing Square）年度致投资者信与公开投资者会议材料中的「简单、可预测、自由现金流充沛」选股标准。',
  },
  akre: {
    oneLiner: '「三条腿凳子」：非凡的生意、能干又正直的管理层、能把赚来的钱再投出好回报，三者都有才买，买了就少动。',
    basis: 'Akre Capital Management 官网与致投资者信中的「three-legged stool」投资框架。',
  },
  'terry-smith': {
    oneLiner: '买好公司，别出高价，然后什么都不做——专挑资本回报高、不靠借钱增长的公司长期拿着。',
    basis: 'Fundsmith 年度致股东信与基金说明书中的三步法「Buy good companies. Don\'t overpay. Do nothing.」。',
  },
}

/** 切换条上的短名；未列出的取姓名最后一段 */
const SHORT_NAME: Record<string, string> = {
  'tudor-jones': '都铎·琼斯',
}

/** 头像字：姓氏首字；未列出的取姓名最后一段的首字 */
const INITIAL: Record<string, string> = {
  'tudor-jones': '都',
}

export function shortName(slug: string, name: string): string {
  if (SHORT_NAME[slug]) return SHORT_NAME[slug]
  const parts = name.split('·')
  return parts[parts.length - 1] || name
}

export function avatarInitial(slug: string, name: string): string {
  if (INITIAL[slug]) return INITIAL[slug]
  const last = shortName(slug, name)
  return Array.from(last)[0] ?? '?'
}

export type MasterProfile = {
  oneLiner: string | null
  basis: string | null
  /** 精选页的一句话定位，如「宏观交易：流动性、信用与趋势」；没有则为 null */
  role: string | null
  tags: string[]
  initial: string
  shortName: string
}

export function masterProfile(slug: string, name: string): MasterProfile {
  const macro = MASTERS.find(m => m.slug === slug)
  const value = VALUE_PROFILES[slug]
  const top = TOP_MASTERS.find(m => m.slug === slug)
  return {
    oneLiner: macro?.oneLiner ?? value?.oneLiner ?? null,
    basis: macro ? '本站宏观大师研究页' : value?.basis ?? null,
    role: top?.role ?? null,
    tags: macro?.tags ?? [],
    initial: avatarInitial(slug, name),
    shortName: shortName(slug, name),
  }
}

import { MID_TERM_THEMES, midTermTheme, type MidTermTheme } from '../../data/midTermThemes'
import { OWNER_LINES } from '../investment-plan/ownerPortfolio'
import type { NewsItem, ThemeId } from './types'

const BASE_THEME_TERMS: Record<ThemeId, string[]> = {
  // 不放单独的「AI」：宏观、监管、消费新闻里到处是 AI 两个字，只收带产业含义的组合词。
  ai: [
    '大模型', '算力', '数据中心', 'GPU', 'AI芯片', '推理', 'OpenAI', 'Anthropic', '英伟达', 'Token', '云计算',
    'AI模型', '生成模型', '视频模型', '前沿模型', '智能体', 'Agent', 'AI助手', 'AI应用',
    'Gemini', 'Claude', 'ChatGPT', 'GPT', 'Grok', 'xAI', 'DeepSeek', '智谱', 'MiniMax', '月之暗面', 'Kimi', '豆包', '千问', '火山引擎',
    'AI泡沫', 'AI交易', 'AI支出', 'AI基建', 'AI投资', 'AI资本开支', '超大规模云', 'AWS', '甲骨文', 'Oracle',
    'HBM', '美光', 'SK海力士', 'AMD', 'TPU', 'ASIC', '光模块', '液冷', 'Colossus',
  ],
  oncology: [
    'MRD', 'ctDNA', '肿瘤', '癌症疫苗', '个体化疫苗', '液体活检', '新抗原', '早筛', 'Signatera',
    '癌症', '多癌', '癌种', '血检', 'CAR-T', '细胞疗法', 'TIL', 'BioNTech', 'intismeran', 'Galleri', 'Cologuard',
  ],
  adas: [
    '智驾', '智能驾驶', 'Robotaxi', 'NOA', '激光雷达', '自动驾驶', '无人驾驶', '萝卜快跑', 'Waymo',
    'FSD', '辅助驾驶', 'L2+', 'L3', 'L4', 'Cybercab', '无人车', '小鹏', '如祺', 'Zoox',
  ],
  robotics: [
    '人形机器人', '机器人', '灵巧手', '减速器', 'Optimus', '具身智能', '工业机器人', '执行器',
    '丝杠', '谐波', '智元', '傅利叶', 'Figure AI', '波士顿动力', 'Jetson Thor',
  ],
  'cn-semis': [
    '中芯', '长江存储', '长鑫', '国产芯片', '光刻', '出口管制', '华为昇腾', '存储芯片', '晶圆代工',
    '昇腾', '麒麟芯片', '国芯', '国产替代', '国产化替代', '输华芯片', '对华芯片', '芯片去向', '中昊芯英', '上海微电子', 'EDA',
  ],
  // 只放中国药企出海语境里才出现的词。「FDA批准」「减肥药」这类海外药企新闻也常用的词不放，免得把诺和诺德、礼来的消息挂进来。
  'biotech-global': [
    '创新药', '对外授权', 'License-out', '授权交易', '海外授权', '授权引进', '全球BD', 'BD交易', 'BD之王', 'NewCo', '首付款', '里程碑付款',
    'III期', '全球临床', '国产药获FDA批准', '中国药企', '中国生物科技', '中国医药', '港股医药', '医药股', 'CXO', 'CDMO',
    'BIOSECURE', '生物安全法', 'COINS', 'BINSA', 'PDUFA', 'JPM医疗大会', '医保目录', '医保谈判',
    '小核酸', '双抗', 'ADC药物', '依沃西', 'HARMONi', '泽布替尼', 'Carvykti', 'sac-TMT', '药明康德', '药明合联',
  ],
}

const companyThemes = new Map<string, Set<ThemeId>>()
for (const theme of MID_TERM_THEMES) {
  for (const company of theme.companies) {
    const key = company.name.replace(/[（(].*$/, '').trim().toLocaleLowerCase()
    companyThemes.set(key, (companyThemes.get(key) ?? new Set<ThemeId>()).add(theme.id))
  }
}

function eligibleCompany(themeId: ThemeId, company: { name: string; rating: string }): boolean {
  const key = company.name.replace(/[（(].*$/, '').trim().toLocaleLowerCase()
  const themes = companyThemes.get(key)
  return themes?.size === 1 && themes.has(themeId) && !company.rating.includes('只作参考')
}

export const THEME_TERMS: Record<ThemeId, string[]> = Object.fromEntries(
  MID_TERM_THEMES.map(theme => [theme.id, [...new Set([
    ...BASE_THEME_TERMS[theme.id],
    // 「药明生物（CXO 参考）」这类带「参考」括注的名字，新闻里只会写括号前的部分。
    // 「百度（萝卜快跑）」这类括号里是业务名的不拆：单写「百度」太宽，业务名已在上面的关键词里。
    ...theme.companies.filter(company => eligibleCompany(theme.id, company))
      .map(company => company.name.replace(/[（(][^）)]*参考[）)]$/, '').trim())
      .filter(name => name.length >= 2),
  ])]]),
) as Record<ThemeId, string[]>

const THEME_SYMBOLS = new Map<string, ThemeId[]>()
for (const theme of MID_TERM_THEMES) {
  for (const company of theme.companies.filter(company => eligibleCompany(theme.id, company))) {
    for (const symbol of company.code.match(/[A-Z0-9.]+/g) ?? []) {
      THEME_SYMBOLS.set(symbol.toUpperCase(), [...(THEME_SYMBOLS.get(symbol.toUpperCase()) ?? []), theme.id])
    }
  }
}

const EXTRA_ALIASES: Record<string, string[]> = {
  GOOG: ['谷歌', 'Alphabet', 'Google'],
  MSFT: ['微软', 'Microsoft'],
  TSM: ['台积电', 'TSMC'],
  AVGO: ['博通', 'Broadcom'],
  MRVL: ['迈威尔', 'Marvell'],
  AXP: ['美国运通', 'American Express'],
  NTRA: ['Natera'],
  RKLB: ['Rocket Lab'],
  CBRS: ['Cerebras'],
  SLV: ['白银'],
}

const NEGATIVE_CONTEXT: Record<string, string[]> = {
  SLV: ['白银时代', '白银市'],
}

const OWNER_ALIASES: Array<{ code: string; terms: string[] }> = OWNER_LINES.map(line => ({
  code: line.code,
  terms: [...new Set([line.code, line.name, ...(EXTRA_ALIASES[line.code] ?? [])])],
}))

export function ownerAliases(): Array<{ code: string; terms: string[] }> {
  return OWNER_ALIASES
}

function containsTerm(text: string, term: string): boolean {
  if (!term) return false
  if (/[A-Za-z]/.test(term)) {
    const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    return new RegExp(`(?<![A-Za-z0-9])${escaped}(?![A-Za-z0-9])`, 'i').test(text)
  }
  return text.toLocaleLowerCase().includes(term.toLocaleLowerCase())
}

function containsOwnerTerm(text: string, code: string, term: string): boolean {
  if (term.toUpperCase() === code.toUpperCase() && /^[A-Z0-9.]+$/.test(code) && code.length <= 3) return false
  if (code === 'SLV' && term === '白银') {
    const cleaned = NEGATIVE_CONTEXT.SLV.reduce((current, negative) => current.replaceAll(negative, ''), text)
    return cleaned.includes(term)
  }
  return containsTerm(text, term)
}

const itemText = (item: NewsItem): string => `${item.title} ${item.excerpt ?? ''}`

// 公司名只看标题：收评、盘前快讯的摘录常顺带列一串个股，按摘录匹配会把大盘消息挂到题材上。
const THEME_COMPANY_TERMS: Record<ThemeId, string[]> = Object.fromEntries(
  MID_TERM_THEMES.map(theme => [theme.id, THEME_TERMS[theme.id].filter(term => !BASE_THEME_TERMS[theme.id].includes(term))]),
) as Record<ThemeId, string[]>

// 海外大药企是中国授权交易的买家：标题同时出现大药企和收购/授权类动作，才算创新药出海相关。
// 单出现大药企（新药获批、财报指引）不算，那是它们自己的生意。
const BIG_PHARMA = ['辉瑞', '默沙东', '阿斯利康', '诺华', '罗氏', '赛诺菲', '葛兰素', 'GSK', '百时美施贵宝', 'BMS', '强生', '艾伯维', '礼来', '诺和诺德', '拜耳', '武田', '吉利德', '安进', '再生元', '渤健']
const PHARMA_DEAL = ['收购', '并购', '授权', '许可', '引进', 'BD']

// 中美芯片博弈的标题常写成「美国愿向中国出口更多芯片」，没有固定词组：标题里同时有「芯片」和中国指代才算。
const CHINA_REF = ['中国', '中方', '对华', '输华', '国产']

function chinaChip(title: string): boolean {
  return title.includes('芯片') && CHINA_REF.some(term => title.includes(term))
}

function bigPharmaDeal(title: string): boolean {
  return BIG_PHARMA.some(term => containsTerm(title, term)) && PHARMA_DEAL.some(term => containsTerm(title, term))
}

export function matchThemes(item: NewsItem): ThemeId[] {
  const text = itemText(item)
  const symbols = new Set(item.symbols.map(symbol => symbol.toUpperCase()))
  return MID_TERM_THEMES.filter(theme =>
    BASE_THEME_TERMS[theme.id].some(term => containsTerm(text, term))
    || (theme.id === 'biotech-global' && bigPharmaDeal(item.title))
    || (theme.id === 'cn-semis' && chinaChip(item.title))
    || THEME_COMPANY_TERMS[theme.id].some(term => containsTerm(item.title, term))
    || [...symbols].some(symbol => THEME_SYMBOLS.get(symbol)?.includes(theme.id)),
  ).map(theme => theme.id)
}

/**
 * 题材页用的严格匹配：只看标题，不算「市场与资金」类（收评、盘前、指数异动常在标题或摘录里罗列一串板块），也不算花边（soft）。
 * 财经热点页的题材筛选仍用宽口径 matchThemes。
 */
export function matchThemesStrict(item: NewsItem): ThemeId[] {
  if (item.category === 'market' || item.soft) return []
  return matchThemes({ ...item, excerpt: null })
}

export function matchOwner(item: NewsItem): string[] {
  const text = itemText(item)
  const symbols = new Set(item.symbols.map(symbol => symbol.toUpperCase()))
  return ownerAliases().filter(({ code, terms }) =>
    symbols.has(code.toUpperCase()) || terms.some(term => containsOwnerTerm(text, code, term)),
  ).map(({ code }) => code)
}

export function themeLabel(id: ThemeId): string {
  return midTermTheme(id).title
}

export type { MidTermTheme }

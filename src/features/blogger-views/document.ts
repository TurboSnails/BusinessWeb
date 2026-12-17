import { Marked } from 'marked'

/** 章节分组：总览（框架与速览）→ 原文主题（逐条整理）→ 反证与复盘（矛盾、总评、取舍） */
export type ChapterGroup = 'overview' | 'topics' | 'review'

export const CHAPTER_GROUPS: readonly { key: ChapterGroup; label: string; hint: string }[] = [
  { key: 'overview', label: '总览', hint: '先看框架和全部思路的速览' },
  { key: 'topics', label: '原文主题', hint: '按主题逐条整理，附出处与评价' },
  { key: 'review', label: '反证与复盘', hint: '思路之间的矛盾、总评和取舍' },
]

export interface ChapterItem { id: string; title: string }

export interface Chapter {
  /** 旧深链 blogger-view-section-N，保持不变 */
  id: string
  n: number
  title: string
  group: ChapterGroup
  html: string
  items: ChapterItem[]
}

export interface BloggerDocument {
  /** 一级标题与第一个二级标题之间的说明（依据、来源、核实范围、风险提醒） */
  preamble: string
  chapters: Chapter[]
  /** 整份渲染结果，章节与说明按原顺序拼起来就是它 */
  html: string
}

export function groupOf(title: string): ChapterGroup {
  if (/矛盾|总评|只留|保留的部分|反证/.test(title)) return 'review'
  if (/总体框架|速览/.test(title)) return 'overview'
  return 'topics'
}

const SECTION_START = /^<h2 id="blogger-view-section-\d+">/gm

// 只渲染仓库内审过的整理稿，不接收用户输入。
export function parseBloggerDocument(markdown: string): BloggerDocument {
  const titles: string[] = []
  const items: ChapterItem[][] = []
  let itemCount = 0
  const parser = new Marked({ renderer: {
    heading({ depth, text, tokens }) {
      if (depth === 1) return '' // 页面标题由页头提供
      let id = ''
      if (depth === 2) {
        id = `blogger-view-section-${titles.length + 1}`
        titles.push(text)
        items.push([])
      } else if (depth === 3 && titles.length) {
        id = `blogger-view-item-${++itemCount}`
        items[titles.length - 1].push({ id, title: text })
      }
      return `<h${depth}${id ? ` id="${id}"` : ''}>${this.parser.parseInline(tokens)}</h${depth}>\n`
    },
    link({ href, tokens }) {
      return `<a href="${href}" target="_blank" rel="noopener noreferrer nofollow">${this.parser.parseInline(tokens)}</a>`
    },
  } })
  const html = parser.parse(markdown) as string
  const starts = [...html.matchAll(SECTION_START)].map(m => m.index ?? 0)
  const chapters: Chapter[] = starts.map((start, i) => ({
    id: `blogger-view-section-${i + 1}`,
    n: i + 1,
    title: titles[i],
    group: groupOf(titles[i]),
    html: html.slice(start, starts[i + 1] ?? html.length),
    items: items[i],
  }))
  return { preamble: html.slice(0, starts[0] ?? html.length), chapters, html }
}

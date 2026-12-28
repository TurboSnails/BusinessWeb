import { Marked, type Token } from 'marked'

export interface BlogHeading {
  id: string
  title: string
  depth: number
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')
}

function safeUrl(value: string, baseUrl: string): string | null {
  const trimmed = value.trim()
  if (/^(https?:|mailto:)/i.test(trimmed)) return trimmed
  if (trimmed.startsWith('#')) return trimmed
  if (trimmed.startsWith('//') || /[\u0000-\u001f]/.test(trimmed)) return null
  if (trimmed.startsWith('/')) return `${baseUrl.replace(/\/$/, '')}${trimmed}`
  if (/^[a-z][a-z\d+.-]*:/i.test(trimmed) || trimmed.startsWith('\\')) return null
  return `${baseUrl.replace(/\/$/, '')}/${trimmed.replace(/^\.\//, '')}`
}

const LEAD_HEADING = /^(先说结论|一句话结论)$/

/** 博客正文的阅读排版：结论段成卡片、表格可横向滚动、「来源：」行弱化。原始 HTML 已被转义，这里只会匹配到渲染器自己的标签。 */
function articleLayout(html: string): string {
  return html
    .replace(/<table>/g, '<div class="blog-table"><table>').replace(/<\/table>/g, '</table></div>')
    .replace(/<p>来源：/g, '<p class="blog-source">来源：')
}

export function renderBlogMarkdown(markdown: string, baseUrl: string, { layout = false }: { layout?: boolean } = {}): { html: string; toc: BlogHeading[] } {
  const toc: BlogHeading[] = []
  const seen = new Map<string, number>()
  const parser = new Marked({ gfm: true, renderer: {
    html({ text }) { return escapeHtml(text) },
    heading({ depth, text, tokens }) {
      const title = text.replace(/<[^>]*>/g, '').replace(/[`*_~]/g, '').trim()
      const stem = title.toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'section'
      const count = (seen.get(stem) || 0) + 1
      seen.set(stem, count)
      const id = count === 1 ? stem : `${stem}-${count}`
      if (depth >= 2 && depth <= 3) toc.push({ id, title, depth })
      return `<h${depth} id="${escapeHtml(id)}">${this.parser.parseInline(tokens)}</h${depth}>\n`
    },
    link({ href, title, tokens }) {
      const safe = safeUrl(href, baseUrl)
      const label = this.parser.parseInline(tokens)
      if (!safe) return label
      const external = /^https?:\/\//i.test(safe)
      return `<a href="${escapeHtml(safe)}"${title ? ` title="${escapeHtml(title)}"` : ''}${external ? ' target="_blank" rel="noopener noreferrer"' : ''}>${label}</a>`
    },
    image({ href, title, text }) {
      // 富文本编辑器（Milkdown Crepe）把图片高度比例存在 alt 里（如 1.00），图片说明存在 title：此时改用说明做替代文字
      const alt = /^\d+(\.\d+)?$/.test(text.trim()) ? (title || '') : text
      const safe = safeUrl(href, baseUrl)
      if (!safe) return escapeHtml(alt)
      return `<img src="${escapeHtml(safe)}" alt="${escapeHtml(alt)}"${title ? ` title="${escapeHtml(title)}"` : ''} loading="lazy">`
    },
  } })
  if (!layout) return { html: parser.parse(markdown) as string, toc }
  const groups: Token[][] = [[]]
  for (const token of parser.lexer(markdown)) {
    if (token.type === 'heading' && token.depth === 2) groups.push([])
    groups[groups.length - 1].push(token)
  }
  const html = groups.map(tokens => {
    const part = parser.parser(tokens)
    const first = tokens[0]
    return first?.type === 'heading' && LEAD_HEADING.test(first.text.trim()) ? `<section class="blog-lead">${part}</section>\n` : part
  }).join('')
  return { html: articleLayout(html), toc }
}

import { marked } from 'marked'

const plain = tokens => (tokens ?? []).map(token => {
  if (['html', 'image', 'code', 'hr', 'space'].includes(token.type)) return ''
  if (token.type === 'table') {
    return [token.header, ...token.rows].map(row => row.map(cell => plain(cell.tokens)).join(' ')).join('\n')
  }
  if (token.type === 'list') return token.items.map(item => plain(item.tokens)).join('\n')
  if (token.tokens) return plain(token.tokens)
  if (token.type === 'br') return ' '
  return token.text ?? ''
}).join('')

export function markdownSections(markdown, book = false) {
  const input = markdown.replace(/\r\n?/g, '\n')
  const tokens = marked.lexer(input)
  const links = []
  marked.walkTokens(tokens, token => { if (token.type === 'link') links.push(token.href) })
  // The reader numbers raw ## lines, including headings marked only by its own parser.
  // Match each eligible heading by its position so skipped HTML/code cannot shift anchors.
  const offsets = new Map([...input.matchAll(/^##\s+[^\n]*$/gm)].map((match, i) => [match.index, i]))
  const sections = [{ text: [] }]
  let anchor
  let offset = 0
  for (const token of tokens) {
    if (token.type === 'heading' && (token.depth === 2 || token.depth === 3)) {
      const number = book && token.depth === 2 ? offsets.get(offset) : undefined
      if (token.depth === 2) anchor = number === undefined ? undefined : `chapter-section-${number}`
      const title = plain(token.tokens).trim()
      sections.push({ title, anchor, startsAnchor: number !== undefined, text: [title] })
    } else {
      const text = plain([token]).trim()
      if (text) sections.at(-1).text.push(text)
    }
    offset += token.raw.length
  }
  return { sections: sections.map(section => ({ ...section, text: section.text.join('\n') })), links }
}

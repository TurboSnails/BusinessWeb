import { describe, expect, it } from 'vitest'
import { renderBlogMarkdown } from './markdown'

describe('blog Markdown rendering', () => {
  it('renders tables and code while assigning distinct IDs to repeated Chinese headings', () => {
    const { html, toc } = renderBlogMarkdown('## 观察\n\n## 观察\n\n| 名称 | 值 |\n| --- | --- |\n| A | 1 |\n\n```js\nconst a = 1\n```', '/')
    expect(toc.map(h => h.id)).toEqual(['观察', '观察-2'])
    expect(html).toContain('<table>')
    expect(html).toContain('<code')
    expect(html).toContain('id="观察-2"')
  })
  it('blocks raw HTML, event handlers, and script URLs', () => {
    const { html } = renderBlogMarkdown('<script>alert(1)</script>\n\n<img src=x onerror=alert(1)>\n\n[bad](javascript:alert%281%29)\n\n[good](https://example.com)', '/')
    expect(html).not.toMatch(/<script|<img src=x|<[^>]*\bonerror=|href="javascript:/i)
    expect(html).toContain('href="https://example.com"')
  })
  it('prefixes local blog assets for Pages while keeping external links', () => {
    const { html } = renderBlogMarkdown('![图](/blog/assets/sample/chart.png) [文章](/blog/next) [外链](https://example.com)', '/BusinessWeb/')
    expect(html).toContain('src="/BusinessWeb/blog/assets/sample/chart.png"')
    expect(html).toContain('href="/BusinessWeb/blog/next"')
    expect(html).toContain('href="https://example.com"')
  })

  it('article layout turns the conclusion into a card, wraps tables and mutes source lines', () => {
    const md = '> 说明\n\n## 先说结论\n\n- 一\n\n## 正文\n\n| 名称 | 值 |\n| --- | --- |\n| A | 1 |\n\n来源：[甲](https://example.com)\n\n<table>'
    const { html, toc } = renderBlogMarkdown(md, '/', { layout: true })
    expect(html).toMatch(/<section class="blog-lead"><h2 id="先说结论">[\s\S]*?<\/ul>\s*<\/section>\s*<h2 id="正文">/)
    expect(html.match(/<div class="blog-table"><table>/g)).toHaveLength(1)
    expect(html).toContain('</table></div>')
    expect(html).toContain('<p class="blog-source">来源：<a href="https://example.com"')
    expect(html).toContain('&lt;table&gt;')
    expect(toc.map(h => h.title)).toEqual(['先说结论', '正文'])
    expect(renderBlogMarkdown(md, '/').html).not.toContain('blog-')
  })

  it('treats a numeric alt from the rich editor as a size ratio, using the caption as alt text', () => {
    expect(renderBlogMarkdown('![1.00](https://img.example.com/a.webp "收入结构")', '/').html).toContain('alt="收入结构" title="收入结构"')
    expect(renderBlogMarkdown('![1.00](https://img.example.com/a.webp)', '/').html).toContain('alt=""')
    expect(renderBlogMarkdown('![估值图](https://img.example.com/a.webp)', '/').html).toContain('alt="估值图"')
  })
})

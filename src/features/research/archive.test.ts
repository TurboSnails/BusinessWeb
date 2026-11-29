import { describe, expect, it } from 'vitest'
import { isArchived, researchHref } from './archive'

describe('research archive links', () => {
  it('points archived snapshots at the same file on GitHub', () => {
    expect(researchHref('/research/data-refresh-2026-11-29/tencent-quotes.json', '/')).toBe('https://github.com/TurboSnails/BusinessWeb/blob/main/public/research/data-refresh-2026-11-29/tencent-quotes.json')
    expect(researchHref('public/research/comprehensive-valuation-2026-10-22/a b.json', '/BusinessWeb/')).toBe('https://github.com/TurboSnails/BusinessWeb/blob/main/public/research/comprehensive-valuation-2026-10-22/a%20b.json')
    expect(isArchived('research/lynch-inputs-2026-11-29/x.json')).toBe(true)
  })
  it('keeps deployed research files on the site, honouring the GitHub Pages base', () => {
    expect(isArchived('research/adr-2026-10-07/index.html')).toBe(false)
    expect(researchHref('research/adr-2026-10-07/index.html', '/BusinessWeb/')).toBe('/BusinessWeb/research/adr-2026-10-07/index.html')
    expect(researchHref('/data/us.json', '/')).toBe('/data/us.json')
  })
})

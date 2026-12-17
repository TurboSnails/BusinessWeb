import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
/** 显式带扩展名，避免 macOS 大小写不敏感把 CompanySources.tsx / companySources.ts 冲掉 */
import { CompanySources } from './CompanySources.tsx'
import * as companySources from './companySources.ts'
import type { CatalogFile } from './companySources.ts'

const catalog: CatalogFile = {
  asOf: '2026-10-07',
  updatedAt: '2026-12-17',
  trends: [
    {
      id: 'ai',
      name: '人工智能',
      chain: [
        {
          link: '算力',
          cn: [],
          us: [
            {
              name: '英伟达',
              code: 'NVDA',
              role: 'GPU',
              exposure: '直接业务',
              evidence: '产品页',
              sourceKind: 'reviewed',
              sourceUrl: 'https://developer.nvidia.com/isaac',
              sourceTitle: 'Isaac 官方产品',
            },
            {
              name: '超威',
              code: 'AMD',
              role: 'GPU',
              exposure: '直接业务',
              evidence: '10-K',
              sourceKind: 'report',
              sourceUrl: 'https://www.sec.gov/Archives/edgar/data/2488/000000248826000018/amd-20251227.htm',
              sourceTitle: 'AMD · 10-K',
            },
          ],
        },
      ],
    },
  ],
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

function stubCatalog(impl: () => Promise<CatalogFile> = async () => catalog) {
  return vi.spyOn(companySources, 'loadFutureTrendsCatalog').mockImplementation(impl)
}

function openSources(container: HTMLElement) {
  const details = container.querySelector('#cd-company-sources') as HTMLDetailsElement
  details.open = true
  fireEvent(details, new Event('toggle'))
  return details
}

describe('CompanySources', () => {
  it('does not load catalog until first expand; keeps Body after collapse', async () => {
    const spy = stubCatalog()
    const { container } = render(<CompanySources market="us" code="AMD" />)
    expect(spy).not.toHaveBeenCalled()
    expect(screen.queryByText('一手资料加载中…')).toBeNull()
    expect(screen.queryByText('AMD · 10-K')).toBeNull()

    const details = openSources(container)
    expect(spy).toHaveBeenCalledTimes(1)
    await screen.findByText('AMD · 10-K')

    details.open = false
    fireEvent(details, new Event('toggle'))
    expect(screen.getByText('AMD · 10-K')).toBeTruthy()
    expect(spy).toHaveBeenCalledTimes(1)
  })

  it('renders stable rn-card collapse shell with id and data-cd-title', async () => {
    stubCatalog()
    const { container } = render(<CompanySources market="us" code="AMD" />)
    const root = container.querySelector('#cd-company-sources')!
    expect(root.tagName).toBe('DETAILS')
    expect(root.className).toContain('rn-card')
    expect(root.getAttribute('data-cd-title')).toBe('一手资料')
    expect(screen.getByText('一手资料')).toBeTruthy()
    openSources(container)
    await screen.findByText('AMD · 10-K')
    expect(screen.getByText('监管披露原件')).toBeTruthy()
    expect(screen.getByText(/不保证最新/)).toBeTruthy()
  })

  it('shows issuer page for NVDA and empty state for unknown', async () => {
    stubCatalog()
    const { container, rerender } = render(<CompanySources market="us" code="NVDA" />)
    openSources(container)
    await screen.findByText('Isaac 官方产品')
    expect(document.querySelector('.cd-cs__tag')?.textContent).toBe('发行人产品/业务页')

    rerender(<CompanySources market="us" code="NOSUCH" />)
    openSources(container)
    await screen.findByText(/暂无与该证券身份严格匹配/)
  })

  it('does not leak previous stock when switching', async () => {
    stubCatalog()
    const { container, rerender } = render(<CompanySources market="us" code="AMD" />)
    openSources(container)
    await screen.findByText('AMD · 10-K')
    rerender(<CompanySources market="us" code="NVDA" />)
    expect(screen.queryByText('AMD · 10-K')).toBeNull()
    expect(screen.queryByText('Isaac 官方产品')).toBeNull()
    openSources(container)
    await waitFor(() => expect(screen.queryByText('AMD · 10-K')).toBeNull())
    expect(screen.getByText('Isaac 官方产品')).toBeTruthy()
  })

  it('isolates load failure and retries', async () => {
    const spy = stubCatalog()
    spy.mockRejectedValueOnce(new Error('boom'))
    const { container } = render(<CompanySources market="us" code="AMD" />)
    openSources(container)
    await screen.findByText(/boom/)
    fireEvent.click(screen.getByText('重试'))
    await screen.findByText('AMD · 10-K')
  })

  it('returns null without market/code', () => {
    const { container } = render(<CompanySources market="" code="AMD" />)
    expect(container.querySelector('#cd-company-sources')).toBeNull()
  })
})

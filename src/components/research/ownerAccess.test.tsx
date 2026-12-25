// @vitest-environment-options {"url": "https://example.com/"}
import React from 'react'
import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import CompanyDetailHeader from './CompanyDetailHeader'

afterEach(() => { cleanup(); localStorage.clear(); sessionStorage.clear() })

const page = () => render(<MemoryRouter><CompanyDetailHeader market="us" name="苹果" code="AAPL" sector="信息技术" rating="观察" ratingTone="blue"
  isCandidate={false} onToggleCandidate={vi.fn()} valuationHref="/valuation" dcfHref="/dcf" notesHref="/notes" back={<a href="/research-notes">返回</a>} /></MemoryRouter>)
const names = () => screen.getAllByRole('link').map(a => a.textContent)

describe('公司页顶部按钮', () => {
  it('普通访客看不到估值模型和研究笔记', () => {
    page()
    expect(names()).toContain('DCF 估值')
    expect(names()).not.toContain('估值模型')
    expect(names()).not.toContain('研究笔记')
  })
  it('解锁过的设备两个都在；只装过估值服务的只多估值模型', () => {
    localStorage.setItem('blog-owner-device', '1')
    page()
    expect(names()).toEqual(expect.arrayContaining(['估值模型', '研究笔记']))
    cleanup()
    localStorage.clear()
    localStorage.setItem('valuation-bridge-connected', '1')
    page()
    expect(names()).toContain('估值模型')
    expect(names()).not.toContain('研究笔记')
  })
})

import { existsSync } from 'node:fs'
import { fireEvent, render } from '@testing-library/react'
import React from 'react'
import { describe, expect, it } from 'vitest'
import iconList from '../data/companyIcons.json'
import { CompanyIcon, companyIconKey } from './CompanyIcon'

describe('公司图标', () => {
  it('纳指与中概沿用美股，港股补足五位', () => {
    expect(companyIconKey('ndx', 'msft')).toBe('us-MSFT')
    expect(companyIconKey('hk', '700.HK')).toBe('hk-00700')
    expect(companyIconKey('us', 'NO-SUCH')).toBeNull()
  })
  it('没有图标或加载失败时显示代码', () => {
    const { container, rerender } = render(<CompanyIcon market="us" code="NO-SUCH" />)
    expect(container.textContent).toBe('NO-SUCH')
    rerender(<CompanyIcon market="us" code="MSFT" />)
    fireEvent.error(container.querySelector('img')!)
    expect(container.querySelector('img')).toBeNull()
    expect(container.textContent).toBe('MSFT')
  })
  it('清单里的每个图标都有文件', () => {
    const missing = Object.entries(iconList).flatMap(([m, codes]) => codes.split(' ').filter(c => c && !existsSync(`public/company-icons/${m}-${c}.webp`)))
    expect(missing).toEqual([])
  })
})

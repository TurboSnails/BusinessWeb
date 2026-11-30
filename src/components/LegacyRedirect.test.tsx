import React from 'react'
import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, describe, expect, it } from 'vitest'
import LegacyRedirect, { legacyTarget } from './LegacyRedirect'

afterEach(cleanup)

function Where(): JSX.Element {
  const { pathname, search, hash } = useLocation()
  return <output data-testid="where">{pathname + search + hash}</output>
}

describe('LegacyRedirect', () => {
  it('目标自带的查询参数优先，旧地址的其余参数与锚点照带', () => {
    expect(legacyTarget('/invest/macro-masters?view=top', '', '')).toBe('/invest/macro-masters?view=top')
    expect(legacyTarget('/invest/macro-masters?view=top', '?view=all&x=1', '#tm-soros')).toBe('/invest/macro-masters?view=top&x=1#tm-soros')
    expect(legacyTarget('/a', '?x=1', '')).toBe('/a?x=1')
  })

  it('旧顶级投资人地址落到宏观大师的六位精简版', () => {
    render(
      <MemoryRouter initialEntries={['/invest/top-masters#tm-dalio']}>
        <Routes>
          <Route path="/invest/top-masters" element={<LegacyRedirect to="/invest/macro-masters?view=top" />} />
          <Route path="*" element={<Where />} />
        </Routes>
      </MemoryRouter>,
    )
    expect(screen.getByTestId('where').textContent).toBe('/invest/macro-masters?view=top#tm-dalio')
  })
})

import React from 'react'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FOLDS_KEY } from '../utils/foldMemory'
import PlainFold from './PlainFold'
import Short from '../features/kpl-event-plain/Short'
import { Details } from './ui'

const wide = (on: boolean): void => {
  vi.stubGlobal('matchMedia', () => ({ matches: on, addEventListener: () => undefined, removeEventListener: () => undefined }))
}
const fold = (id: string): HTMLDetailsElement => document.getElementById(id)!.querySelector('details')!
const Blocks = (): JSX.Element => <>
  <PlainFold id="body" title="正文" plain="今天涨多跌少，点开看每一项。">数字</PlainFold>
  <PlainFold id="how" title="怎么算的" plain="按收盘价算。" note>算法</PlainFold>
  <Details foldId="why" data-testid="why"><summary>为什么</summary>理由</Details>
</>

beforeEach(() => localStorage.clear())
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe('电脑上直接铺开', () => {
  it('正文铺开，来源和算法仍收着', () => {
    wide(true)
    render(<Blocks />)
    expect(fold('body').open).toBe(true)
    expect(screen.getByTestId<HTMLDetailsElement>('why').open).toBe(true)
    expect(fold('how').open).toBe(false)
  })
  it('手机上都收着', () => {
    wide(false)
    render(<Blocks />)
    for (const id of ['body', 'how']) expect(fold(id).open).toBe(false)
    expect(screen.getByTestId<HTMLDetailsElement>('why').open).toBe(false)
  })
  it('自己收起或打开过的，下次照旧', () => {
    wide(true)
    render(<Blocks />)
    fireEvent.click(screen.getByText('正文'))
    fireEvent.click(screen.getByText('怎么算的'))
    fireEvent.click(screen.getByText('数字'))
    cleanup()
    render(<Blocks />)
    expect(fold('body').open).toBe(false)
    expect(fold('how').open).toBe(true)
    expect(Object.keys(JSON.parse(localStorage.getItem(FOLDS_KEY)!))).toHaveLength(2)
  })
  it('本机记录坏了也照常显示', () => {
    wide(true)
    localStorage.setItem(FOLDS_KEY, '[oops')
    render(<Blocks />)
    expect(fold('body').open).toBe(true)
  })
})

describe('「点开看」的提示单独包起来', () => {
  it.each([
    ['今天涨多跌少，点开看每一项。', '，点开看每一项。'],
    ['有 3 只要留意。点开看是哪几只', '点开看是哪几只'],
    ['展开看全部', '展开看全部'],
  ])('%s', (plain, cue) => {
    render(<PlainFold id="x" title="标题" plain={plain}>内容</PlainFold>)
    expect(document.querySelector('.pf-cue')?.textContent).toBe(cue)
  })
  it('前面句子里的「展开」不算提示', () => {
    render(<PlainFold id="x" title="标题" plain="行情展开得很快。今天不用动。">内容</PlainFold>)
    expect(document.querySelector('.pf-cue')).toBeNull()
  })
})

describe('长列表', () => {
  const list = (n: number): void => { render(<Short total={n}><ul>{Array.from({ length: n }, (_, i) => <li key={i}>{i}</li>)}</ul></Short>) }
  it('电脑上 30 条以内全部显示，更长的先露 20 条', () => {
    wide(true)
    list(30)
    expect(screen.queryByRole('button')).toBeNull()
    expect(document.querySelector('[data-short]')).toBeNull()
    cleanup()
    list(45)
    expect(screen.getByRole('button', { name: '再看 25 条' })).toBeTruthy()
  })
  it('手机上先露 6 条', () => {
    wide(false)
    list(30)
    expect(screen.getByRole('button', { name: '再看 24 条' })).toBeTruthy()
  })
})

import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { WarningNotice } from './WarningNotice'
import type { Episode } from './alertTypes'

const event:Episode={kind:'behind',anchor:'2026-11-01',triggered:'2026-12-01',triggerValue:-0.01,
  worst:-0.014,worstDate:'2026-12-03',ended:null,current:-0.005}
afterEach(()=>{cleanup();vi.restoreAllMocks();localStorage.clear()})
it('同次持续预警保留已读状态，复发或换原因重新提示',()=>{
  const show=(e:Episode)=>render(<WarningNotice id="x" event={e}/>)
  const first=show(event)
  expect(screen.getByText(/连续 30 天没恢复/)).toBeTruthy()
  fireEvent.click(screen.getByRole('button',{name:/标为已读/}))
  first.unmount()
  const second=show({...event,current:-0.04})
  expect(screen.getByRole('button',{name:/撤销已读/})).toBeTruthy()
  second.unmount()
  const third=show({...event,triggered:'2027-01-04'})
  expect(screen.getByRole('button',{name:/标为已读/})).toBeTruthy()
  third.unmount()
  show({...event,kind:'drawdown'})
  expect(screen.getByRole('button',{name:/标为已读/})).toBeTruthy()
})
it('本机写入异常仍显示预警，不伪造已读',()=>{
  vi.spyOn(Storage.prototype,'setItem').mockImplementation(()=>{throw Error('denied')})
  render(<WarningNotice id="x" event={event}/>)
  fireEvent.click(screen.getByRole('button'))
  expect(screen.getByRole('status').textContent).toContain('无法保存')
  expect(screen.getByRole('button').getAttribute('aria-pressed')).toBe('false')
})

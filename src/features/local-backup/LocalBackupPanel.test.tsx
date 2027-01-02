import React from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import LocalBackupPanel from './LocalBackupPanel'
import { serializeLocalBackup } from './backup'

describe('LocalBackupPanel', () => {
  const blobs: Blob[] = []
  beforeEach(() => {
    localStorage.clear(); blobs.length = 0
    vi.spyOn(URL, 'createObjectURL').mockImplementation(blob => { blobs.push(blob as Blob); return 'blob:lb' })
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
  })
  afterEach(() => { cleanup(); vi.restoreAllMocks() })

  it('说明两站数据不通，导出不含 token', async () => {
    localStorage.setItem('rn-candidates', '[]')
    localStorage.setItem('rn-candidates-token', 't'.repeat(32))
    render(<LocalBackupPanel />)
    expect(screen.getByText(/Vercel 主站与 GitHub Pages 镜像的本机数据互不相通/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '导出本机备份' }))
    await waitFor(() => expect(blobs.length).toBeGreaterThan(0))
    const text = await blobs[0].text()
    expect(text).toContain('"kind": "local-backup"')
    expect(text).toContain('rn-candidates')
    expect(text).not.toContain('rn-candidates-token')
  })

  it('恢复前展示覆盖/新增/保留，确认后先下载快照再写入', async () => {
    localStorage.setItem('rn-candidates', '[]')
    localStorage.setItem('life-weekly-review-v1', '{"keep":true}')
    render(<LocalBackupPanel />)
    const file = new File([serializeLocalBackup({
      app: 'businessweb', kind: 'local-backup', version: 1, exportedAt: 't', origin: 'https://from.test',
      items: { 'rn-candidates': '[{"imported":true}]', 'rn-decision-quality-v1': '{"version":1,"reviews":[]}' },
    })], 'bak.json', { type: 'application/json' })
    fireEvent.change(screen.getByLabelText('选择本机备份文件'), { target: { files: [file] } })
    expect(await screen.findByText('将覆盖')).toBeTruthy()
    expect(screen.getByText('新增')).toBeTruthy()
    expect(screen.getByText('本机有而备份无（保留不删）')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '确认恢复' }))
    await waitFor(() => expect(localStorage.getItem('rn-candidates')).toBe('[{"imported":true}]'))
    expect(localStorage.getItem('rn-decision-quality-v1')).toBe('{"version":1,"reviews":[]}')
    expect(localStorage.getItem('life-weekly-review-v1')).toBe('{"keep":true}')
    await waitFor(async () => expect((await Promise.all(blobs.map(b => b.text()))).some(text => text.includes('"rn-candidates": "[]"'))).toBe(true))
  })
})

it('预览后别处已改动的键不被覆盖', async () => {
  localStorage.clear()
  render(<LocalBackupPanel />)
  const file = new File([serializeLocalBackup({
    app: 'businessweb', kind: 'local-backup', version: 1, exportedAt: 't', origin: 'o',
    items: { 'rn-candidates': '[]' },
  })], 'test.json')
  fireEvent.change(screen.getByLabelText('选择本机备份文件'), { target: { files: [file] } })
  const button = await screen.findByRole('button', { name: '确认恢复' })
  localStorage.setItem('rn-candidates', '[1]')
  fireEvent.click(button)
  expect(screen.getByRole('alert').textContent).toMatch(/发生变化/)
  expect(localStorage.getItem('rn-candidates')).toBe('[1]')
  cleanup()
  localStorage.clear()
})

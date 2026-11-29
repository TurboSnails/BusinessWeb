import React from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import BlogEditor, { countWords } from './BlogEditor'
import { cloudPost, fakeCloudApi, PASSWORD } from '../features/blog/fakeCloudApi'
import { BlogCloudError, type BlogCloudApi } from '../features/blog/cloud'

// jsdom 跑不了 ProseMirror 编辑器：用一个文本框替身，接口与真编辑器相同
vi.mock('../features/blog/RichMarkdownEditor', () => ({
  default: ({ initialValue, onChange }: { initialValue: string; onChange: (value: string) => void }) =>
    <textarea aria-label="富文本替身" defaultValue={initialValue} onChange={e => onChange(e.target.value)} />,
}))

afterEach(() => { cleanup(); sessionStorage.clear(); localStorage.clear() })

function Where(): JSX.Element { return <output data-testid="where">{useLocation().pathname}</output> }
function renderAt(url: string, api: BlogCloudApi) {
  return render(<MemoryRouter initialEntries={[url]}><Where /><Routes>
    <Route path="/blog" element={<p>博客首页</p>} />
    <Route path="/blog/write" element={<BlogEditor cloudApi={api} staticEntries={[]} />} />
    <Route path="/blog/:slug/edit" element={<BlogEditor cloudApi={api} staticEntries={[]} />} />
    <Route path="/blog/:slug" element={<p>文章页</p>} />
  </Routes></MemoryRouter>)
}

describe('BlogEditor', () => {
  it('visitors opening an editor address see an ordinary not-found page', () => {
    const { api } = fakeCloudApi([cloudPost()])
    const view = renderAt('/blog/write', api)
    expect(screen.getByText('这一页不存在')).toBeTruthy()
    expect(screen.queryByPlaceholderText('输入编辑口令')).toBeNull()
    expect(screen.queryByText(/写文章|编辑口令/)).toBeNull()
    view.unmount()
    renderAt('/blog/online-post/edit', api)
    expect(screen.getByText('这一页不存在')).toBeTruthy()
  })

  it('a password expiring mid-edit shows the unlock form, not a 404', async () => {
    sessionStorage.setItem('blog-edit-token', PASSWORD)
    const { api } = fakeCloudApi([cloudPost()])
    const expiring: BlogCloudApi = { ...api, update: async () => { throw new BlogCloudError('编辑口令不正确', 401) } }
    renderAt('/blog/online-post/edit', expiring)
    await screen.findByDisplayValue('在线文章')
    fireEvent.change(screen.getByPlaceholderText('文章标题'), { target: { value: '改了标题' } })
    fireEvent.click(screen.getByRole('button', { name: /保存/ }))
    expect(await screen.findByPlaceholderText('输入编辑口令')).toBeTruthy()
    expect(screen.getByText(/口令已失效/)).toBeTruthy()
    expect(screen.queryByText('这一页不存在')).toBeNull()
  })

  it('#unlock shows the password form before the editor', async () => {
    const { api } = fakeCloudApi()
    renderAt('/blog/write#unlock', api)
    expect(screen.getByText(/输入编辑口令后才能写作和修改/)).toBeTruthy()
    expect(screen.queryByPlaceholderText('文章标题')).toBeNull()
    fireEvent.change(screen.getByPlaceholderText('输入编辑口令'), { target: { value: 'wrong' } })
    fireEvent.click(screen.getByRole('button', { name: '解锁' }))
    expect((await screen.findByRole('alert')).textContent).toMatch(/口令不正确/)
    expect(screen.queryByPlaceholderText('文章标题')).toBeNull()
    fireEvent.change(screen.getByPlaceholderText('输入编辑口令'), { target: { value: PASSWORD } })
    fireEvent.click(screen.getByRole('button', { name: '解锁' }))
    expect(await screen.findByPlaceholderText('文章标题')).toBeTruthy()
    expect(localStorage.getItem('blog-owner-device')).toBe('1')
  })

  it('new posts default to private, save through the API and stay in the editor', async () => {
    sessionStorage.setItem('blog-edit-token', PASSWORD)
    const { api, posts } = fakeCloudApi()
    renderAt('/blog/write', api)
    expect((screen.getByRole('radio', { name: /私密/ }) as HTMLInputElement).checked).toBe(true)
    fireEvent.change(screen.getByPlaceholderText('文章标题'), { target: { value: 'My First Note' } })
    expect((screen.getByDisplayValue('my-first-note') as HTMLInputElement).value).toBe('my-first-note')
    fireEvent.change(await screen.findByLabelText('富文本替身'), { target: { value: '## 小节\n\n正文' } })
    const tagInput = screen.getByLabelText('添加标签')
    fireEvent.change(tagInput, { target: { value: '方法' } })
    fireEvent.keyDown(tagInput, { key: 'Enter' })
    fireEvent.change(tagInput, { target: { value: '复盘，' } })
    fireEvent.change(tagInput, { target: { value: '方法' } })
    fireEvent.keyDown(tagInput, { key: 'Enter' })
    expect(screen.getByRole('button', { name: '移除标签 方法' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /保存为私密/ }))
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/blog/my-first-note/edit'))
    expect(posts[0]).toMatchObject({ slug: 'my-first-note', title: 'My First Note', visibility: 'private', tags: ['方法', '复盘'], content: '## 小节\n\n正文' })
    expect(screen.getAllByRole('status').some(node => /已保存/.test(node.textContent || ''))).toBe(true)
    expect(screen.getByRole('link', { name: /查看文章/ }).getAttribute('href')).toBe('/blog/my-first-note')
    // 保存后不重新读取，正文仍在
    expect((screen.getByLabelText('富文本替身') as HTMLTextAreaElement).value).toBe('## 小节\n\n正文')
  })

  it('saves with Cmd/Ctrl+S and removes tags with backspace', async () => {
    sessionStorage.setItem('blog-edit-token', PASSWORD)
    const { api, posts } = fakeCloudApi([cloudPost({ tags: ['在线', '旧标签'] })])
    renderAt('/blog/online-post/edit', api)
    await screen.findByDisplayValue('在线文章')
    fireEvent.keyDown(screen.getByLabelText('添加标签'), { key: 'Backspace' })
    expect(screen.queryByRole('button', { name: '移除标签 旧标签' })).toBeNull()
    fireEvent.keyDown(window, { key: 's', metaKey: true })
    await waitFor(() => expect(posts[0]).toMatchObject({ tags: ['在线'], revision: 2 }))
  })

  it('switching to public changes the save button and stores visibility', async () => {
    sessionStorage.setItem('blog-edit-token', PASSWORD)
    const { api, posts } = fakeCloudApi([cloudPost({ visibility: 'private', publishedAt: null })])
    renderAt('/blog/online-post/edit', api)
    expect(await screen.findByDisplayValue('在线文章')).toBeTruthy()
    fireEvent.click(screen.getByRole('radio', { name: /公开/ }))
    expect(screen.getByText(/所有访客都能在博客列表里看到/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /保存并公开/ }))
    await waitFor(() => expect(posts[0]).toMatchObject({ visibility: 'public', revision: 2 }))
    expect(screen.getByRole('button', { name: /保存并公开/ }).hasAttribute('disabled')).toBe(true)
  })

  it('source mode edits raw Markdown and preview renders it', async () => {
    sessionStorage.setItem('blog-edit-token', PASSWORD)
    const { api } = fakeCloudApi([cloudPost()])
    renderAt('/blog/online-post/edit', api)
    await screen.findByDisplayValue('在线文章')
    fireEvent.click(screen.getByRole('tab', { name: /Markdown 源码/ }))
    fireEvent.change(screen.getByLabelText('Markdown 正文'), { target: { value: '## 新小节\n\n| A | B |\n| - | - |\n| 1 | 2 |' } })
    fireEvent.click(screen.getByRole('tab', { name: /发布效果/ }))
    expect(screen.getByRole('heading', { name: '新小节' })).toBeTruthy()
    expect(screen.getByRole('table')).toBeTruthy()
  })

  it('shows validation and conflict errors instead of losing the draft', async () => {
    sessionStorage.setItem('blog-edit-token', PASSWORD)
    const { api, posts } = fakeCloudApi([cloudPost()])
    renderAt('/blog/online-post/edit', api)
    await screen.findByDisplayValue('在线文章')
    fireEvent.change(screen.getByDisplayValue('online-post'), { target: { value: 'write' } })
    fireEvent.click(screen.getByRole('button', { name: /保存/ }))
    expect((await screen.findByRole('alert')).textContent).toMatch(/保留链接名/)
    fireEvent.change(screen.getByDisplayValue('write'), { target: { value: 'online-post' } })
    posts[0] = { ...posts[0], revision: 5 }
    fireEvent.change(screen.getByPlaceholderText('文章标题'), { target: { value: '改过的标题' } })
    fireEvent.click(screen.getByRole('button', { name: /保存/ }))
    expect((await screen.findByRole('alert')).textContent).toMatch(/别处更新/)
    expect(screen.getByDisplayValue('改过的标题')).toBeTruthy()
    await waitFor(() => expect(localStorage.getItem('blog-draft:online-post')).toContain('改过的标题'))
  })

  it('deletes after confirmation', async () => {
    sessionStorage.setItem('blog-edit-token', PASSWORD)
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    const { api, posts } = fakeCloudApi([cloudPost()])
    renderAt('/blog/online-post/edit', api)
    await screen.findByDisplayValue('在线文章')
    fireEvent.click(screen.getByRole('button', { name: /删除/ }))
    expect(await screen.findByText('博客首页')).toBeTruthy()
    expect(posts).toHaveLength(0)
  })

  it('source mode uploads an image and inserts Markdown at the cursor', async () => {
    sessionStorage.setItem('blog-edit-token', PASSWORD)
    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 200 })))
    const { api, posts } = fakeCloudApi([cloudPost({ content: '第一段\n\n第二段' })])
    renderAt('/blog/online-post/edit', api)
    await screen.findByDisplayValue('在线文章')
    fireEvent.click(screen.getByRole('tab', { name: /Markdown 源码/ }))
    const textarea = screen.getByLabelText('Markdown 正文') as HTMLTextAreaElement
    textarea.setSelectionRange(3, 3)
    fireEvent.change(screen.getByLabelText('选择图片'), { target: { files: [new File([new Uint8Array(100)], '估值图.png', { type: 'image/png' })] } })
    await waitFor(() => expect(textarea.value).toBe('第一段\n\n![](https://img.test/test-1.png)\n\n第二段'))
    fireEvent.click(screen.getByRole('button', { name: /保存/ }))
    await waitFor(() => expect(posts[0].content).toContain('![](https://img.test/test-1.png)'))
    vi.unstubAllGlobals()
  })

  it('counts Chinese characters and English words, ignoring code and images', () => {
    expect(countWords('## 小节\n\n你好 world, two words\n\n```js\nconst ignored = 1\n```\n\n![图](https://x/a.png)')).toBe(7)
  })
})

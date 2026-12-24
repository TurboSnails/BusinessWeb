import { describe, expect, it } from 'vitest'
import { errorText, plainErrorText } from './errorText'

describe('浏览器英文报错换成中文', () => {
  it.each([
    ['Failed to fetch', '网络没连上'], ['Load failed', '网络没连上'], ['NetworkError when attempting to fetch resource.', '网络没连上'],
    [`Unexpected token '<', "<!doctype "... is not valid JSON`, '收到的数据格式不对'], ['JSON Parse error: Unrecognized token', '收到的数据格式不对'], ['The operation was aborted.', '等太久了，没有收到'],
    ['HTTP 500', 'HTTP 500'], ['数据文件还没有生成', '数据文件还没有生成'],
  ])('%s', (raw, plain) => expect(plainErrorText(raw)).toBe(plain))
  it('不是 Error 时用备用说法', () => {
    expect(errorText('x', '加载失败')).toBe('加载失败')
    expect(errorText(new TypeError('Failed to fetch'))).toBe('网络没连上')
  })
})

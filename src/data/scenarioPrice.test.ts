import { readFileSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { isScenarioPrice, parseScenarioPriceText, scenarioPoint, scenarioPriceText, toScenarioPrice } from './scenarioPrice'
import { parseDetails } from './detailParser'

const rt = (text: string, market?: string) => scenarioPriceText(parseScenarioPriceText(text, market))

describe('情景价结构化（3.6）', () => {
  it('常见写法解析成数值 + 币种，展示文本逐字复现', () => {
    expect(parseScenarioPriceText('9.3 元')).toEqual({ status: 'ok', value: 9.3, currency: 'CNY' })
    expect(parseScenarioPriceText('$142')).toEqual({ status: 'ok', value: 142, currency: 'USD' })
    expect(parseScenarioPriceText('US$27.22')).toEqual({ status: 'ok', value: 27.22, currency: 'USD', fmt: { sym: 'US$' } })
    expect(parseScenarioPriceText('HK$5.83（敏感性草案）')).toEqual({ status: 'ok', value: 5.83, currency: 'HKD', note: '敏感性草案' })
    expect(parseScenarioPriceText('18.40 元（估值初稿）')).toEqual({ status: 'ok', value: 18.4, currency: 'CNY', note: '估值初稿', fmt: { dp: 2 } })
    expect(parseScenarioPriceText('$175–190')).toEqual({ status: 'ok', value: 175, high: 190, currency: 'USD' })
    expect(parseScenarioPriceText('$1,225')).toEqual({ status: 'ok', value: 1225, currency: 'USD', fmt: { group: true } })
    expect(parseScenarioPriceText('$73.00+')).toEqual({ status: 'ok', value: 73, currency: 'USD', fmt: { dp: 2, plus: true } })
    expect(parseScenarioPriceText('9.80元（PB敏感性草案，未认证）')).toEqual({ status: 'ok', value: 9.8, currency: 'CNY', note: 'PB敏感性草案，未认证', fmt: { dp: 2, tight: true } })
    for (const s of ['9.3 元', '$142', 'US$27.22', 'HK$5.83（敏感性草案）', '18.40 元（估值初稿）', '$175–190', '$1,225', '$73.00+', '9.80元（PB敏感性草案，未认证）']) expect(rt(s)).toBe(s)
  })

  it('缺失记 null + status，原因保留；裸数字按市场币种', () => {
    expect(parseScenarioPriceText('[MISSING]（未认证）')).toEqual({ status: 'missing', value: null, currency: null, note: '未认证' })
    expect(parseScenarioPriceText('[MISSING]')).toEqual({ status: 'missing', value: null, currency: null })
    expect(rt('[MISSING]（撤回旧情景价格）')).toBe('[MISSING]（撤回旧情景价格）')
    expect(parseScenarioPriceText('32', 'cn')).toEqual({ status: 'ok', value: 32, currency: 'CNY', fmt: { sym: 'none' } })
    expect(rt('32', 'cn')).toBe('32')
  })

  it('不是单一每股价的写法原文照存，不参与计算', () => {
    const p = parseScenarioPriceText('市值 $55.6bn')
    expect(p).toEqual({ status: 'text', value: null, currency: null, text: '市值 $55.6bn' })
    expect(scenarioPoint(p)).toBeNull()
    expect(scenarioPriceText(parseScenarioPriceText('A 111.99 元 / H HK$60.9'))).toBe('A 111.99 元 / H HK$60.9')
  })

  it('scenarioPoint 只给单一每股价；toScenarioPrice 兼容旧字符串', () => {
    expect(scenarioPoint(parseScenarioPriceText('$175–190'))).toBeNull()
    expect(scenarioPoint(parseScenarioPriceText('$73.00+'))).toBeNull()
    expect(scenarioPoint(parseScenarioPriceText('6.19 元（估值初稿）'))).toBe(6.19)
    expect(toScenarioPrice('HK$27.02')).toEqual({ status: 'ok', value: 27.02, currency: 'HKD' })
    const obj = parseScenarioPriceText('$80')
    expect(toScenarioPrice(obj)).toBe(obj)
    expect(toScenarioPrice(42)).toEqual({ status: 'missing', value: null, currency: null })
    expect(isScenarioPrice({ status: 'ok', value: '9.3', currency: 'CNY' })).toBe(false)
  })

  it('深度研究页文本 s: 行解析成结构化情景价', () => {
    const d = parseDetails('@hk:00700\ns: 悲观|25%|假设|10×|HK$300（估值初稿）|-10%|触发\n@cn:600519\ns: 基准||假设||1,850|+5%|')
    expect(d['hk:00700'].scenarios?.[0].price).toEqual({ status: 'ok', value: 300, currency: 'HKD', note: '估值初稿' })
    expect(d['cn:600519'].scenarios?.[0].price).toEqual({ status: 'ok', value: 1850, currency: 'CNY', fmt: { sym: 'none', group: true } })
  })
})

describe('研究档案数据：情景价全部结构化', () => {
  it('public/data/{cn,hk,us,adr}.json 没有字符串情景价，且都是合法结构', () => {
    const counts = { ok: 0, missing: 0, text: 0 }
    for (const market of ['cn', 'hk', 'us', 'adr']) {
      const env = JSON.parse(readFileSync(resolve(`public/data/${market}.json`), 'utf8')) as { schemaVersion: number; data: { scenarios?: { price: unknown }[] }[] }
      expect(env.schemaVersion, market).toBe(4)
      for (const c of env.data) for (const s of c.scenarios ?? []) {
        expect(isScenarioPrice(s.price), JSON.stringify(s.price)).toBe(true)
        counts[(s.price as { status: keyof typeof counts }).status]++
      }
    }
    expect(counts.ok + counts.missing).toBeGreaterThan(3000)
  })

  it('深度研究页 s: 行的隐含价全部能逐字复现', () => {
    const dir = resolve('src/data/details')
    let n = 0
    for (const f of readdirSync(dir).filter(x => x.endsWith('.ts'))) {
      let market = ''
      for (const raw of readFileSync(resolve(dir, f), 'utf8').split('\n')) {
        const line = raw.trim()
        if (line.startsWith('@')) market = line.slice(1).split(':')[0]
        const m = line.match(/^s:\s*(.*)$/)
        if (!m) continue
        const price = m[1].split('|')[4]?.trim()
        if (price === undefined) continue
        expect(rt(price, market), `${f} ${price}`).toBe(price)
        n++
      }
    }
    expect(n).toBeGreaterThan(1500)
  })
})

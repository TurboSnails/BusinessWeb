import { describe, expect, it } from 'vitest'
import { applyFinancialLines, applyFinancialStrings, FINANCIAL_OVERRIDES } from './financialOverrides'
import { hkDetails } from './details/hk'
import { cnDetails } from './details/cn'
import { adrDetails } from './details/adr'
import { hkValuationDetails } from './details/hkValuation'
import { adrValuationDetails } from './details/adrValuation'
import { cnSectorResearch } from './details/cnSectorResearch'
import { resolveMarket } from './companyCore'
import { loadCompanyDetails } from './companyDetails'

const block = (source: string, key: string): string => {
  const start = source.indexOf(`\n@${key}\n`)
  expect(start, `${key} 不在文本源里`).toBeGreaterThanOrEqual(0)
  const end = source.indexOf('\n@', start + 2)
  return source.slice(start, end < 0 ? undefined : end)
}
const sourceOf = (key: string): string => (key.startsWith('hk:') ? hkDetails : key.startsWith('adr:') ? adrDetails : cnDetails)
const valuationOf = (key: string): string => (key.startsWith('hk:') ? hkValuationDetails : adrValuationDetails)

describe('财务覆盖层（冻结生成文件之上的新财报数字）', () => {
  it('每条整行替换都命中冻结文本源：生成文件保持生成器原样，旧行仍在、新行只在覆盖层', () => {
    for (const o of FINANCIAL_OVERRIDES) {
      const frozen = block(sourceOf(o.key), o.key).split('\n')
      for (const [old, next] of o.lines ?? []) {
        expect(frozen, `${o.key} 旧行缺失：${old.slice(0, 40)}`).toContain(old)
        for (const line of typeof next === 'string' ? [next] : next) expect(frozen).not.toContain(line)
      }
    }
  })

  it('每条片段替换都命中事实层或估值层：生成脚本改了措辞会在这里报错，不会悄悄退回旧结论', () => {
    const withPhrases = FINANCIAL_OVERRIDES.filter(o => o.phrases?.length)
    expect(withPhrases.map(o => o.key)).toEqual(['hk:00700', 'adr:PDD'])
    for (const o of withPhrases) {
      const both = block(sourceOf(o.key), o.key) + block(valuationOf(o.key), o.key)
      for (const [old, next] of o.phrases!) {
        expect(both, `${o.key} 旧片段缺失：${old}`).toContain(old)
        expect(next.includes(old), `${o.key} 新片段含旧片段，重复套用会叠加`).toBe(false)
      }
    }
  })

  it('每条字符串替换都命中冻结分册对象', () => {
    for (const o of FINANCIAL_OVERRIDES.filter(x => x.strings?.length)) {
      const frozen = JSON.stringify(cnSectorResearch[o.key.split(':')[1]])
      for (const [old, next] of o.strings!) {
        expect(frozen, `${o.key} 旧值缺失：${old.slice(0, 40)}`).toContain(JSON.stringify(old))
        expect(frozen).not.toContain(JSON.stringify(next))
      }
    }
  })

  it('重复套用是幂等的（文本源与分册对象）', () => {
    for (const source of [hkDetails, cnDetails, adrDetails, hkValuationDetails, adrValuationDetails]) {
      const once = applyFinancialLines(source)
      expect(once).not.toBe(source)
      expect(applyFinancialLines(once)).toBe(once)
    }
    for (const code of ['002920', '688326']) {
      const once = applyFinancialStrings(`cn:${code}`, cnSectorResearch[code])
      expect(once).not.toEqual(cnSectorResearch[code])
      expect(applyFinancialStrings(`cn:${code}`, once)).toEqual(once)
    }
  })

  it('只改覆盖到的公司块：其他公司的文本逐字不变', () => {
    const keys = new Set(FINANCIAL_OVERRIDES.map(o => o.key))
    const split = (s: string) => s.split(/\n(?=@)/)
    const before = split(hkDetails)
    const after = split(applyFinancialLines(hkDetails))
    expect(after).toHaveLength(before.length)
    before.forEach((b, i) => {
      const key = /^@(\S+)/.exec(b)?.[1]
      if (!key || !keys.has(key)) expect(after[i]).toBe(b)
    })
  })

  it('没有覆盖的公司返回同一对象', () => {
    const obj = { profile: '2026H1 收入' }
    expect(applyFinancialStrings('cn:600519', obj)).toBe(obj)
  })
})

describe('2026-12-24 三季报核对', () => {
  it('腾讯、拼多多：公司页换成三季度数字，旧结论只留在存档里，情景价不变', async () => {
    const [hk, adr] = await Promise.all([loadCompanyDetails('hk'), loadCompanyDetails('adr')])
    const cases = [
      { page: hk['hk:00700'], old: 'Q2归属增长0.7%', stale: '2047.85亿', fresh: '2073.36亿元', prices: [346.6, 577.67, 830.4] },
      { page: adr['adr:PDD'], old: '平台规模增长与普通股净利下降同时存在', stale: 'RMB112.4bn', fresh: '1083.41亿元', prices: [86.93, 160.43, 240.19] },
    ]
    for (const { page, old, stale, fresh, prices } of cases) {
      const metrics = Object.fromEntries(page.metrics!)
      expect(metrics['上轮结论存档']).toContain(old)
      const rest = JSON.stringify({ ...page, metrics: page.metrics!.filter(([label]) => label !== '上轮结论存档') })
      expect(rest).not.toContain(old)
      expect(rest).not.toContain(stale)
      expect(page.profile).toContain(fresh)
      expect(page.headline).toContain('三季度收入')
      expect(metrics['财报期']).toContain('2026-09-30')
      expect(metrics['三季报核对日']).toContain('2026-12-24')
      expect(page.scenarios!.map(s => s.price.value)).toEqual(prices)
    }
  })

  it('中芯 H 补单季利润与现金；舜宇没有三季度业绩，数字仍是上半年', async () => {
    const hk = await loadCompanyDetails('hk')
    const smic = Object.fromEntries(hk['hk:00981'].metrics!)
    expect(smic['三季度单季']).toContain('归母净利4.28亿美元')
    expect(smic['三季度现金']).toContain('11.82亿美元')
    const sunny = Object.fromEntries(hk['hk:02382'].metrics!)
    expect(sunny['三季度业绩']).toContain('公司没有发')
    expect(sunny['原件财务核读']).toContain('H1收入219.05704亿人民币')
  })
})

describe('公司页读到前三季度数字（与 990ad08de 原文一致）', () => {
  it('中芯 H、华虹 H：港股公司页', async () => {
    // 港股公司页 = public/data/hk.json 程序化记录 + 详情（companyCore.resolveMarket 的 merge 用的就是这份详情）
    const details = await loadCompanyDetails('hk')
    const smic = details['hk:00981']
    expect(smic.profile).toContain('2026前三季度（中国会计准则、人民币，未经审计）收入606.18亿元，同比+22.4%')
    expect(smic.profile).not.toContain('H1收入55.11075亿美元')
    const smicMetrics = Object.fromEntries(smic.metrics!)
    expect(smicMetrics['财报期']).toBe('截至2026-09-30的前三季度（2026年第三季度报告，未经审计）；部分事实单列Q3；披露2026-11-13；后续公告不等于新财报。')
    expect(smicMetrics['原件财务核读']).toContain('https://static.cninfo.com.cn/finalpage/2026-11-13/1225669092.PDF')
    const hh = details['hk:01347']
    expect(hh.profile).toContain('收入186.11亿元，同比+14.1%')
    expect(Object.fromEntries(hh.metrics!)['原件财务核读']).toContain('https://static.cninfo.com.cn/finalpage/2026-11-06/1225659080.PDF')
  })

  it('德赛西威、经纬恒润：A 股公司页（文本源 + 分册对象两层都套用）', async () => {
    const { base } = await resolveMarket('cn', { codes: ['002920', '688326'] })
    const desay = base.find(c => c.code === '002920')!
    expect(desay.profile).toContain('2026前三季度合并口径：收入 244.20 亿元（同比+9.33%）')
    expect(JSON.stringify(desay)).not.toContain('149.01 亿元')
    expect(desay.metrics).toContainEqual(['2026前三季度收入 / 同比', '244.20 亿元 / 9.33%（Q3单季 95.19 亿元 / 23.75%）'])
    const jw = base.find(c => c.code === '688326')!
    expect(jw.profile).toContain('收入 43.03 亿元（同比-3.60%）')
    expect(jw.metrics).toContainEqual(['2026-09-30归母权益', '36.57 亿元'])
  })
})

import { describe, expect, it } from 'vitest'
import { applyFinancialLines, applyFinancialStrings, FINANCIAL_OVERRIDES } from './financialOverrides'
import { hkDetails } from './details/hk'
import { cnDetails } from './details/cn'
import { cnSectorResearch } from './details/cnSectorResearch'
import { resolveMarket } from './companyCore'
import { loadCompanyDetails } from './companyDetails'

const block = (source: string, key: string): string => {
  const start = source.indexOf(`\n@${key}\n`)
  expect(start, `${key} 不在文本源里`).toBeGreaterThanOrEqual(0)
  const end = source.indexOf('\n@', start + 2)
  return source.slice(start, end < 0 ? undefined : end)
}
const sourceOf = (key: string): string => (key.startsWith('hk:') ? hkDetails : cnDetails)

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
    for (const source of [hkDetails, cnDetails]) {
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

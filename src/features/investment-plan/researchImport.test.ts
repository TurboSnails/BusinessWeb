import { describe, expect, it } from 'vitest'
import type { CandidateItem } from '../candidates/validation'
import {
  buildCompanyBook,
  buildResearchRows,
  extractAllocField,
  IMPORT_LIMITS,
  NON_SECURITY_EXPOSURE,
  parseAlloc,
  parseResearchPaste,
  parseSecurityCode,
  researchRowKey,
  splitLine,
  type CompanyRef,
} from './researchImport'
import { createEmptyPlan, type ResearchPosition } from './types'
import { parsePlanDocument } from './validation'

// 全是虚构清单用的常见代码，不对应任何人的真实持仓
const COMPANIES: CompanyRef[] = [
  { c: 'MSFT', n: '微软', m: 'us', s: '信息技术' },
  { c: 'AAPL', n: '苹果', m: 'us', s: '信息技术' },
  { c: 'BRK.B', n: '伯克希尔', m: 'us', s: '金融' },
  { c: 'ZZNQ', n: '纳指样例', m: 'ndx', s: '通信服务' },
  { c: '00700', n: '腾讯控股', m: 'hk', s: '软件服务' },
  { c: '600519', n: '贵州茅台', m: 'cn', s: '主要消费' },
]
const book = buildCompanyBook(COMPANIES)

const research = (over: Partial<ResearchPosition>): ResearchPosition => ({
  id: 'research-x',
  label: '研究持仓',
  mark: { value: null, asOf: null, source: 'manual', verifiedAt: null },
  instrument: null,
  candidateRef: null,
  riskTags: [],
  exposure: { currency: null, market: null, sector: null },
  holding: null,
  ...over,
})

describe('parseSecurityCode', () => {
  it('美股、港股、A 股代码各种写法', () => {
    expect(parseSecurityCode('msft')).toEqual({ venue: 'us', code: 'MSFT' })
    expect(parseSecurityCode('BRK-B')).toEqual({ venue: 'us', code: 'BRK.B' })
    expect(parseSecurityCode('brk.b')).toEqual({ venue: 'us', code: 'BRK.B' })
    expect(parseSecurityCode('700')).toEqual({ venue: 'hk', code: '00700' })
    expect(parseSecurityCode('0700.HK')).toEqual({ venue: 'hk', code: '00700' })
    expect(parseSecurityCode('hk00700')).toEqual({ venue: 'hk', code: '00700' })
    expect(parseSecurityCode('９９８８．ＨＫ')).toEqual({ venue: 'hk', code: '09988' })
    expect(parseSecurityCode('600519')).toEqual({ venue: 'cn', code: '600519' })
    expect(parseSecurityCode('600519.SH')).toEqual({ venue: 'cn', code: '600519' })
    expect(parseSecurityCode('sz000001')).toEqual({ venue: 'cn', code: '000001' })
    expect(parseSecurityCode('微软')).toBeNull()
    expect(parseSecurityCode('1234567')).toBeNull()
    expect(parseSecurityCode('0')).toBeNull()
    expect(parseSecurityCode('Apple', true)).toBeNull()
  })
})

describe('splitLine', () => {
  it('| 、全角｜、Tab 都能分出主题', () => {
    expect(splitLine('MSFT 微软 | 云计算')).toEqual({ left: 'MSFT 微软', right: '云计算' })
    expect(splitLine('MSFT 微软｜云计算')).toEqual({ left: 'MSFT 微软', right: '云计算' })
    expect(splitLine('MSFT\t微软\t云计算')).toEqual({ left: 'MSFT 微软', right: '云计算' })
    expect(splitLine('MSFT 微软\t云计算')).toEqual({ left: 'MSFT 微软', right: '云计算' })
    expect(splitLine('MSFT 微软')).toEqual({ left: 'MSFT 微软', right: '' })
  })
})

describe('parseResearchPaste', () => {
  it('三地代码 + 名称 + 主题；交易地、名称来源、公司库核对', () => {
    const r = parseResearchPaste('MSFT 微软 | 云计算\n700 | 互联网\n600519\t白酒\n\n# 注释行\n', { companies: book })
    expect(r.lines).toHaveLength(3)
    const [a, b, c] = r.lines
    expect(a).toMatchObject({ line: 1, status: 'new', kind: 'security', venue: 'us', code: 'MSFT', name: '微软', nameSource: 'input', label: 'MSFT 微软', themes: ['云计算'] })
    expect(a.company?.s).toBe('信息技术')
    expect(b).toMatchObject({ line: 2, venue: 'hk', code: '00700', name: '腾讯控股', nameSource: 'company', label: '00700 腾讯控股', themes: ['互联网'] })
    // Tab 分隔：最后一列是主题
    expect(c).toMatchObject({ line: 3, venue: 'cn', code: '600519', name: '贵州茅台', themes: ['白酒'] })
  })

  it('名称在前、代码在后也能认；多个主题用逗号 / 顿号', () => {
    const r = parseResearchPaste('苹果 AAPL | 消费电子，硬件、AI', { companies: book })
    expect(r.lines[0]).toMatchObject({ code: 'AAPL', name: '苹果', themes: ['消费电子', '硬件', 'AI'] })
  })

  it('纳指分组的公司也能在公司库里查到；不在公司库的代码给提醒但仍可添加', () => {
    const r = parseResearchPaste('ZZNQ | 测试\nQQQX 某ETF | 宽基', { companies: book })
    expect(r.lines[0].company?.n).toBe('纳指样例')
    expect(r.lines[1].status).toBe('new')
    expect(r.lines[1].company).toBeNull()
    expect(r.lines[1].warnings.join()).toContain('公司库里没有这个代码')
  })

  it('名称和公司库不一致时提醒核对代码', () => {
    const r = parseResearchPaste('MSFT 苹果 | 测试', { companies: book })
    expect(r.lines[0].warnings.join()).toContain('公司库里这个代码是「微软」')
  })

  it('比特币 / 以太坊 / 黄金 / 白银（无代码）→ 非证券，instrument 为空、敞口按约定', () => {
    const r = parseResearchPaste('ETH 以太坊 | 加密\n比特币 | 加密\n黄金 | 防守\n实物 白银 | 贵金属\nGLD 黄金ETF | 防守', { companies: book })
    const [eth, btc, gold, silver, gld] = r.lines
    expect(eth).toMatchObject({ kind: 'crypto', status: 'new', label: 'ETH 以太坊', code: null, venue: null })
    expect(eth.exposure).toEqual(NON_SECURITY_EXPOSURE.crypto)
    expect(eth.exposure).toEqual({ currency: 'OTHER', market: 'other', sector: '加密资产' })
    expect(btc).toMatchObject({ kind: 'crypto', status: 'new', label: '比特币' })
    expect(gold).toMatchObject({ kind: 'gold', label: '黄金' })
    expect(gold.exposure).toEqual({ currency: 'XAU', market: 'other', sector: null })
    expect(silver).toMatchObject({ kind: 'silver', label: '实物 白银' })
    expect(silver.exposure.currency).toBe('OTHER')
    // 有代码的黄金 ETF 是证券
    expect(gld).toMatchObject({ kind: 'security', venue: 'us', code: 'GLD' })
  })

  it('解析不了的行列出原因，不添加', () => {
    const r = parseResearchPaste('随便写点什么 | 主题\n| 只有主题\n???', { companies: book })
    expect(r.lines.map(l => l.status)).toEqual(['error', 'error', 'error'])
    expect(r.lines[0].error).toContain('认不出代码')
    expect(r.lines[1].error).toContain('只有主题')
  })

  it('公司库里能按完整名称找到代码时用上并提醒核对', () => {
    const r = parseResearchPaste('贵州茅台 | 消费', { companies: book })
    expect(r.lines[0]).toMatchObject({ status: 'new', venue: 'cn', code: '600519' })
    expect(r.lines[0].warnings.join()).toContain('按名称')
  })

  it('与已有研究持仓重复 → duplicate；清单内重复 → repeat', () => {
    const existing = [
      research({ instrument: { market: 'us', code: 'MSFT' } }),
      research({ candidateRef: { market: 'hk', code: '700' } }),
      research({ label: '纸黄金' }),
    ]
    const r = parseResearchPaste('msft | A\n00700 | B\n黄金 | C\nAAPL | D\nAAPL 苹果 | E\nETH | F\n以太坊 | G', { companies: book, existing })
    expect(r.lines.map(l => l.status)).toEqual(['duplicate', 'duplicate', 'duplicate', 'new', 'repeat', 'new', 'repeat'])
  })

  it('自动关联本机候选池（同一证券不同分组 / 写法也能对上）', () => {
    const candidates: CandidateItem[] = [
      { market: 'ndx', code: 'MSFT', addedAt: '2026-11-01T00:00:00.000Z' },
      { market: 'hk', code: '700', addedAt: '2026-11-01T00:00:00.000Z' },
    ]
    const r = parseResearchPaste('MSFT | A\n0700.HK | B\n600519 | C', { companies: book, candidates })
    expect(r.lines[0].candidateRef).toEqual({ market: 'ndx', code: 'MSFT' })
    expect(r.lines[1].candidateRef).toEqual({ market: 'hk', code: '700' })
    expect(r.lines[2].candidateRef).toBeNull()
  })

  it('超长主题截断、主题超过 8 个只留 8 个、超长标签截断，并记录调整', () => {
    const longTag = '长'.repeat(40)
    const many = Array.from({ length: 10 }, (_, i) => `T${i}`).join(',')
    const longName = '名'.repeat(100)
    const r = parseResearchPaste(`MSFT ${longName} | ${longTag},${many}`, { companies: book })
    const l = r.lines[0]
    expect(l.themes).toHaveLength(IMPORT_LIMITS.tagsPerRow)
    expect(l.themes[0]).toHaveLength(IMPORT_LIMITS.tagMax)
    expect(l.label.length).toBeLessThanOrEqual(IMPORT_LIMITS.labelMax)
    expect(l.adjustments.join()).toContain('已截断')
    expect(l.adjustments.join()).toContain('只保留前 8 个')
  })

  it('没有公司库时仍能解析，只是不核对', () => {
    const r = parseResearchPaste('MSFT | A')
    expect(r.lines[0]).toMatchObject({ status: 'new', code: 'MSFT', name: null, label: 'MSFT' })
    expect(r.lines[0].warnings).toEqual([])
  })
})

describe('researchRowKey', () => {
  it('证券按交易地 + 规范代码；非证券按类别', () => {
    expect(researchRowKey(research({ instrument: { market: 'hk', code: '700' } }))).toBe('hk:00700')
    expect(researchRowKey(research({ candidateRef: { market: 'adr', code: 'brk-b' } }))).toBe('us:BRK.B')
    expect(researchRowKey(research({ label: 'BTC 比特币' }))).toBe('crypto:BTC')
    expect(researchRowKey(research({ label: '某基金' }))).toBeNull()
  })
})

describe('buildResearchRows', () => {
  const NOW = '2026-11-14T12:00:00.000Z'
  it('生成的行能通过计划文档校验；金额留空；默认跳过重复', () => {
    const existing = [research({ id: 'research-old', instrument: { market: 'us', code: 'MSFT' }, label: 'MSFT' })]
    const r = parseResearchPaste('MSFT | A\n00700 | B\nBTC | 加密\n黄金 | 防守\n乱码行', { companies: book, existing })
    const out = buildResearchRows(r.lines, { includeDuplicates: false, room: 200, makeId: i => `research-new-${i}` })
    expect(out.rows.map(x => x.label)).toEqual(['00700 腾讯控股', 'BTC', '黄金'])
    expect(out.rows.every(x => x.mark.value === null)).toBe(true)
    expect(out.rows[0].instrument).toEqual({ market: 'hk', code: '00700' })
    expect(out.rows[1].instrument).toBeNull()
    const doc = { ...createEmptyPlan(NOW, 'plan-1'), research: [...existing, ...out.rows] }
    expect(parsePlanDocument(doc, '2026-11-14').ok).toBe(true)

    const withDup = buildResearchRows(r.lines, { includeDuplicates: true, room: 200, makeId: i => `research-d-${i}` })
    expect(withDup.rows.map(x => x.instrument?.code ?? x.label)).toEqual(['MSFT', '00700', 'BTC', '黄金'])
  })

  it('按剩余行数截断（配置类别 + 研究持仓 ≤ 200）', () => {
    const r = parseResearchPaste('MSFT\nAAPL\n00700', { companies: book })
    const out = buildResearchRows(r.lines, { includeDuplicates: false, room: 2, makeId: i => `research-${i}` })
    expect(out.rows).toHaveLength(2)
    expect(out.overflow.map(l => l.code)).toEqual(['00700'])
  })
})

describe('行尾比例 / 金额', () => {
  it('parseAlloc：15% → 1500 基点；$15000 / USD 15,000.5 / 15000 美元 → 美元金额；纯数字分不清', () => {
    expect(parseAlloc('15%')).toEqual({ ok: true, alloc: { kind: 'weight', bps: 1500, text: '15%' } })
    expect(parseAlloc('12.5 ％')).toMatchObject({ ok: true, alloc: { kind: 'weight', bps: 1250 } })
    expect(parseAlloc('$15000')).toMatchObject({ ok: true, alloc: { kind: 'amount', usd: '15000.00' } })
    expect(parseAlloc('USD 15,000.5')).toMatchObject({ ok: true, alloc: { kind: 'amount', usd: '15000.50' } })
    expect(parseAlloc('15000 美元')).toMatchObject({ ok: true, alloc: { kind: 'amount', usd: '15000.00' } })
    expect(parseAlloc('15')).toEqual({ ok: false, reason: 'ambiguous' })
    expect(parseAlloc('120%')).toEqual({ ok: false, reason: 'invalid' })
    expect(parseAlloc('0%')).toEqual({ ok: false, reason: 'invalid' })
    expect(parseAlloc('$1,50,00')).toEqual({ ok: false, reason: 'invalid' })
    expect(parseAlloc('$0')).toEqual({ ok: false, reason: 'invalid' })
  })

  it('extractAllocField：| 或 Tab 隔开的比例列被取出，其余原样交给 splitLine', () => {
    expect(extractAllocField('MSFT 微软 | 云计算 | 15%')).toEqual({ rest: 'MSFT 微软 | 云计算 ', field: '15%' })
    expect(extractAllocField('MSFT | $15000')).toEqual({ rest: 'MSFT ', field: '$15000' })
    expect(extractAllocField('MSFT\t云计算\t15%')).toEqual({ rest: 'MSFT\t云计算', field: '15%' })
    expect(extractAllocField('MSFT 微软 | 云计算')).toEqual({ rest: 'MSFT 微软 | 云计算', field: null })
    expect(extractAllocField('MSFT 15%')).toEqual({ rest: 'MSFT 15%', field: null })
  })

  it('解析：比例 / 金额写进 alloc，主题不受影响；价格代码按 Yahoo 写法；BTC、BTC-USD 都是无代码的加密行并对到 BTC-USD 价格', () => {
    const r = parseResearchPaste('MSFT 微软 | 云计算 | 40%\nBRK.B | $15000\nBTC | 加密 | 10%\nBTC-USD\n00700 | 互联网 | 5%\nAAPL | 消费 | 15', { companies: book })
    const [msft, brk, btc, btcDup, hk, aapl] = r.lines
    expect(msft).toMatchObject({ themes: ['云计算'], alloc: { kind: 'weight', bps: 4000 }, priceSymbol: 'MSFT' })
    expect(brk).toMatchObject({ themes: [], alloc: { kind: 'amount', usd: '15000.00' }, priceSymbol: 'BRK-B' })
    expect(btc).toMatchObject({ kind: 'crypto', code: null, alloc: { kind: 'weight', bps: 1000 }, priceSymbol: 'BTC-USD', themes: ['加密'] })
    expect(btcDup).toMatchObject({ kind: 'crypto', status: 'repeat', priceSymbol: 'BTC-USD' })
    expect(hk).toMatchObject({ venue: 'hk', priceSymbol: null, alloc: { bps: 500 } })
    expect(aapl.alloc).toBeNull()
    expect(aapl.themes).toEqual(['消费'])
    expect(aapl.warnings.join()).toMatch(/看不出是比例还是金额/)
    expect(parseResearchPaste('ETH | 加密 | 5%').lines[0]).toMatchObject({ kind: 'crypto', priceSymbol: null })
  })

  it('buildResearchRows：有建仓明细的行写 holding 与 mark，尾行（现金）在行数够时追加；能过计划文档校验', () => {
    const r = parseResearchPaste('MSFT | 云计算 | 50%\n600519 | 消费', { companies: book })
    const fx = { rate: '7.1', asOf: '2026-11-13', source: 'cfets-ccpr' as const }
    const holding = { currency: 'USD' as const, amount: '400.00', cost: '400.00', shares: '1', fx }
    const mark = { value: { currency: 'CNY' as const, amount: '2840.00' }, asOf: '2026-11-13', source: 'manual' as const, verifiedAt: '2026-11-14T00:00:00.000Z' }
    const cash = {
      label: '美元现金（建仓余数）',
      mark: { ...mark, value: { currency: 'CNY' as const, amount: '710.00' } },
      instrument: null,
      candidateRef: null,
      riskTags: ['现金'],
      exposure: { currency: 'USD' as const, market: 'other' as const, sector: '现金' },
      holding: { currency: 'USD' as const, amount: '100.00', cost: '100.00', shares: null, fx },
    }
    const out = buildResearchRows(r.lines, { includeDuplicates: false, room: 10, makeId: i => `research-${i}`, fills: new Map([[1, { holding, mark }]]), tail: [cash] })
    expect(out.rows.map(x => x.label)).toEqual(['MSFT 微软', '600519 贵州茅台', '美元现金（建仓余数）'])
    expect(out.rows[0]).toMatchObject({ holding, mark })
    expect(out.rows[1].holding).toBeNull()
    expect(out.rows[2].id).toBe('research-2')
    const doc = { ...createEmptyPlan('2026-11-14T00:00:00.000Z', 'p'), research: out.rows }
    expect(parsePlanDocument(doc, '2026-11-14').ok).toBe(true)
    const tight = buildResearchRows(r.lines, { includeDuplicates: false, room: 2, makeId: i => `r-${i}`, tail: [cash] })
    expect(tight.rows).toHaveLength(2)
  })
})

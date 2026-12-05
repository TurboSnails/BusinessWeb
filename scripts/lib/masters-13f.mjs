import { THOUSAND_DOLLAR_ACCESSIONS } from './masters-13f-config.mjs'

const XML_ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }

export function readXmlField(xml, localName) {
  const tag = `(?:[\\w.-]+:)?${localName}`
  const match = xml.match(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}\\s*>`, 'i'))
  return match?.[1].trim().replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, entity) => {
    if (entity.startsWith('#x')) return String.fromCodePoint(Number.parseInt(entity.slice(2), 16))
    if (entity.startsWith('#')) return String.fromCodePoint(Number(entity.slice(1)))
    return XML_ENTITIES[entity]
  }) ?? null
}

function numberField(xml, tag) {
  const value = readXmlField(xml, tag)
  if (!value || !/^\d+(?:\.\d+)?$/.test(value) || !Number.isFinite(Number(value))) {
    throw new Error(`13F 信息表的 ${tag} 字段无效`)
  }
  return Number(value)
}

export function parseInfoTable(xml) {
  const content = xml.replace(/<!--[\s\S]*?-->/g, '')
  if (!/<(?:[\w.-]+:)?informationTable\b/i.test(content)) throw new Error('13F 信息表格式无效')
  return Array.from(content.matchAll(/<(?:[\w.-]+:)?infoTable(?:\s[^>]*)?>([\s\S]*?)<\/(?:[\w.-]+:)?infoTable\s*>/gi), ([, row]) => {
    const cusip = readXmlField(row, 'cusip')?.toUpperCase()
    const issuer = readXmlField(row, 'nameOfIssuer')
    const titleOfClass = readXmlField(row, 'titleOfClass')
    const putCall = readXmlField(row, 'putCall')
    if (!cusip || !issuer || !titleOfClass || (putCall && putCall !== 'Put' && putCall !== 'Call')) {
      throw new Error('13F 信息表的证券标识无效')
    }
    const amountType = readXmlField(row, 'sshPrnamtType')
    const managers = readXmlField(row, 'otherManager')
    return {
      cusip, issuer, titleOfClass, value: numberField(row, 'value'), shares: numberField(row, 'sshPrnamt'),
      amountType, putCall: putCall || null,
      ...(managers && { managers: managers.split(/[,\s]+/) }),
    }
  })
}

export function filingValuation(rows, { filedAt, accession }) {
  if (filedAt < '2023-01-03' || THOUSAND_DOLLAR_ACCESSIONS.has(accession)) {
    return { multiplier: 1000, note: '申报以千美元填报，已换算' }
  }
  const prices = rows.filter(row => row.amountType === 'SH' && !row.putCall && row.shares > 0)
    .map(row => row.value / row.shares).sort((a, b) => a - b)
  if (prices.length) {
    const middle = Math.floor(prices.length / 2)
    const median = prices.length % 2 ? prices[middle] : (prices[middle - 1] + prices[middle]) / 2
    if (median < 1) return { multiplier: 1, note: '金额单位疑似千美元，待核' }
  }
  return { multiplier: 1 }
}

export function readConfidentialOmitted(primary) {
  const summary = readXmlField(primary, 'summaryPage')
  if (!summary) return undefined
  const text = readXmlField(summary, 'isConfidentialOmitted') ?? readXmlField(summary, 'confidentialOmitted')
  if (/^(true|1|yes)$/i.test(text)) return true
  if (/^(false|0|no)$/i.test(text)) return false
  return undefined
}

export function aggregate(rows, multiplier = 1) {
  const groups = new Map()
  for (const { cusip, issuer, value, shares, putCall, amountType } of rows) {
    const key = cusip.slice(0, 6)
    if (!groups.has(key)) {
      groups.set(key, { position: { key, cusip, issuer, value: 0, shares: 0, weight: 0, options: [] }, classValues: new Map() })
    }
    const { position, classValues } = groups.get(key)
    const dollars = value * multiplier
    if (putCall) {
      position.options.push({ putCall, value: dollars })
      continue
    }
    if (amountType === 'PRN') {
      position.other ??= []
      position.other.push({ kind: 'PRN', cusip, value: dollars, principal: shares })
      continue
    }
    position.value += dollars
    position.shares += shares
    const classValue = (classValues.get(cusip) ?? 0) + dollars
    if (classValue > (classValues.get(position.cusip) ?? -1)) {
      position.cusip = cusip
      position.issuer = issuer
    }
    classValues.set(cusip, classValue)
  }
  const positions = Array.from(groups.values(), ({ position, classValues }) => {
    if (classValues.size) position.classCusips = [...classValues.keys()]
    return position
  })
  const total = positions.reduce((sum, position) => sum + position.value, 0)
  for (const position of positions) position.weight = total ? position.value / total : 0
  return positions
}

export function diffPositions(prev, cur) {
  const previous = new Map(prev?.filter(position => position.shares > 0).map(position => [position.key, position]))
  const current = new Set(cur.filter(position => position.shares > 0).map(position => position.key))
  const actions = Object.fromEntries(cur.map(({ key, shares }) => {
    if (!prev || shares === 0) return [key, { kind: 'hold', sharesChangePct: null }]
    const before = previous.get(key)
    if (!before) return [key, { kind: 'new', sharesChangePct: null }]
    const change = (shares - before.shares) / before.shares
    const kind = change >= 0.1 ? 'add' : change <= -0.1 ? 'trim' : 'hold'
    return [key, { kind, sharesChangePct: change * 100 }]
  }))
  return { actions, exits: Array.from(previous.values()).filter(position => !current.has(position.key)) }
}

export function quartersHeld(history, key) {
  const firstAbsent = history.findIndex(positions => !positions.some(position => position.key === key && position.shares > 0))
  return firstAbsent === -1 ? history.length : firstAbsent
}

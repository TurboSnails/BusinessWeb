// contacts.yaml 约定为空列表，或每条记录一个短横线、每个字段一行、缩进两格。
// 遇到模板以外的写法就停下，不能把读不懂的记录当成零次，也不能把备注里的字当成回复。
const fields = ['date', 'direction', 'opportunity', 'person', 'channel', 'type', 'replied', 'note']
const types = ['sent', 'talked', 'offered', 'paid']

export function countTalks(source) {
  const rows = source.split(/\r?\n/).filter(line => !/^\s*(?:#.*)?$/.test(line))
  if (/^\s*\[\s*\]\s*(?:#.*)?$/.test(rows.join('\n'))) return 0
  if (!rows.length) throw Error('contacts.yaml 是空的。没有记录要写 []，不然分不清是没有还是文件坏了')
  const records = []
  for (const row of rows) {
    const [, start, key, rest] = row.match(/^(- | {2})(\w+):(?:\s+(.*))?$/) ?? []
    if (!fields.includes(key)) throw Error('contacts.yaml 格式不对，请按模板每个字段写一行')
    if (start === '- ') records.push({})
    const record = records.at(-1)
    if (!record) throw Error('contacts.yaml 缺记录开头')
    if (Object.hasOwn(record, key)) throw Error(`contacts.yaml 有一条记录写了两次 ${key}`)
    record[key] = (rest ?? '').replace(/(?:^|\s+)#.*$/, '').trim().replace(/^(['"])(.*)\1$/, '$2')
  }
  return records.filter(({ type, replied }) => {
    if (!types.includes(type)) throw Error(`contacts.yaml 的 type 应是 ${types.join('、')}`)
    if (!/^(?:true|false)?$/i.test(replied ?? '')) throw Error('contacts.yaml 的 replied 应是 true 或 false')
    return type === 'paid' || /^true$/i.test(replied ?? '')
  }).length
}

function section(source, name) {
  const headings = source.split(/^## +/m)
  const body = headings.find(h => h.split('\n', 1)[0].trim() === name)
  if (!body) throw Error(`leads-archive.md 缺「${name}」`)
  return body
}

export function readLedger(leads, archive, contacts, cards, directions) {
  const status = new Map()
  const counts = { digging: 0, watching: 0, carded: 0, dropped: 0 }
  function add(id, state) {
    if (status.has(id)) throw Error(`线索编号重复 ${id}`)
    status.set(id, state)
    counts[state]++
  }
  for (const [, id, title] of leads.matchAll(/^## +(L-\d{3,}) +(.+)$/gm)) {
    const state = title.match(/[，,]\s*(待挖|观察|已建卡)/)?.[1]
    if (!state) throw Error(`${id} 标题没有可识别的状态`)
    add(id, { 待挖: 'digging', 观察: 'watching', 已建卡: 'carded' }[state])
  }
  for (const [, id] of section(archive, '已放弃').matchAll(/^\|\s*(L-\d{3,})\s*\|/gm)) add(id, 'dropped')
  const rounds = section(archive, '扫描记录').matchAll(/^\|\s*(\d+)\s*\|\s*(\d{4}-\d\d-\d\d)\s*\|/gm)
  const last = Array.from(rounds).at(-1)
  if (!last) throw Error('读不到最后一轮扫描记录')
  const cardStatus = new Map()
  const cardLevel = new Map()
  for (const card of cards) {
    const header = card.match(/^---\r?\n([\s\S]*?)^---\s*$/m)?.[1]
    const id = header?.match(/^id:\s*['"]?(OP-\d{3,})['"]?\s*$/m)?.[1]
    const state = header?.match(/^status:\s*['"]?([a-z_-]+)['"]?\s*$/m)?.[1]
    if (!id || !state || cardStatus.has(id)) throw Error('卡片头部编号重复或缺少 id、status')
    cardStatus.set(id, state)
    const level = key => header.match(new RegExp(`^${key}:\\s*\\{\\s*level:\\s*([MS]\\d)\\b`, 'm'))?.[1]
    if (!level('market') || !level('solution')) throw Error(`${id} 读不到 market 或 solution 的等级`)
    cardLevel.set(id, { market: level('market'), solution: level('solution') })
  }
  // 期限从第一个方向的 created 算起，见 BizLode 的 docs/gates.md「硬规则」。
  const startedOn = directions.map(d => d.match(/^created:\s*(\d{4}-\d\d-\d\d)/m)?.[1]).filter(Boolean).sort()[0]
  if (!startedOn) throw Error('directions/ 里读不到第一个方向的 created')
  return { status, counts, cardStatus, cardLevel, startedOn, round: Number(last[1]), asOf: last[2], talks: countTalks(contacts) }
}

export function differences(data, ledger) {
  const issues = []
  function compare(label, web, biz) {
    if (web !== biz) issues.push(`${label}：网站 ${web ?? '没有'}，BizLode ${biz ?? '没有'}`)
  }
  compare('总数', Object.values(data.counts).reduce((a, b) => a + b, 0), ledger.status.size)
  for (const key of Object.keys(ledger.counts)) compare(key, data.counts[key], ledger.counts[key])
  for (const key of ['round', 'asOf', 'talks', 'startedOn']) compare(key, data[key], ledger[key])
  for (const id of Object.keys(data.dropped)) compare(id, 'dropped', ledger.status.get(id))
  for (const [id, state] of ledger.status) {
    if (state === 'dropped' && !Object.hasOwn(data.dropped, id)) issues.push(`网站漏了放弃的 ${id}`)
  }
  for (const { id, status } of data.active) compare(id, status, ledger.status.get(id))
  const cards = new Map(data.cards.map(c => [c.id, c.status]))
  for (const id of new Set([...cards.keys(), ...ledger.cardStatus.keys()])) {
    compare(id, cards.get(id), ledger.cardStatus.get(id))
  }
  for (const { id, market, solution } of data.cards) {
    const level = ledger.cardLevel.get(id)
    if (level) compare(`${id} 等级`, `${market}/${solution}`, `${level.market}/${level.solution}`)
  }
  return issues
}

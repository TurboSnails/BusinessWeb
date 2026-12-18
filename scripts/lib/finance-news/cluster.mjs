import { beijingDay } from './wscn.mjs'

export const normalizedTitle = title => title.normalize('NFKC').toLowerCase().replace(/[\p{P}\p{S}\s]/gu, '')
const chronological = (a, b) => a.publishedAt.localeCompare(b.publishedAt) || a.id.localeCompare(b.id)
const action = /(?<verb>加息|升息|降息|维持利率|上调|下调|回购|收购|合并|增持|减持|发布|推出|量产|投产|起诉|处罚|制裁|批准|签署|上涨|下跌|收涨|收跌|财报|营收|净利润|袭击|遇袭|停火)/u
const reportedPeriod = /\d{4}\s*[-年/.]\s*\d{1,2}(?:\s*[-月/.]\s*\d{1,2})?|\d{1,2}月(?:\d{1,2}日)?|(?:第?[一二三四1234]季(?:度)?|[Qq][1-4]|上半年|下半年|上季|本季|明年|去年|今日|昨日|同比|环比)/gu
const figures = /[+-]?\d+(?:[,.]\d+)*(?:\s*(?:百分[点比]|个?基点|万亿|亿|万|千|%|美元|元|吨|桶|股|倍|台|人))?/gu
const directions = /(?:上涨|攀升|上调|增加|升至|增长|走强|反弹|收涨|加息|升息|拉升|翻红|涨超)|(?:下跌|下降|下调|减少|跌至|收缩|走弱|回落|收跌|降息|翻绿|跌超)/gu

function setKey(values) {
  return [...new Set(values)].sort().join('|')
}


export function comparableFigures(title) {
  return setKey(Array.from(title.normalize('NFKC').matchAll(figures),
    ([n]) => n.replace(/[\s,]/g, '').replace('个基点', '基点')))
}

function details(item) {
  const title = item.title.normalize('NFKC').toLowerCase()
  const match = action.exec(title)
  const subject = normalizedTitle(title.slice(0, match?.index ?? 0)
    .replace(/(?:宣布|如期|意外|决定|正式|证实|确认|已)+$/, ''))
  const verb = match?.groups.verb === '升息' ? '加息' : match?.groups.verb
  const text = normalizedTitle(title
    .replace(/宣布|如期|意外|决定|正式|证实|确认/g, '')
    .replace(/升息/g, '加息'))
  const stages = setKey(title.match(/测试|试制|量产|试点|商用|研发/g) ?? [])
  const object = match ? normalizedTitle(title.slice(match.index + match[0].length)
    .replace(/^(?:在|于)/, '').replace(/个基点/g, '基点')) : ''
  const chars = Array.from(text)
  const bigrams = new Set(chars.slice(1).map((char, i) => chars[i] + char))
  const direction = setKey(Array.from(title.matchAll(directions), ([word]) =>
    /^(上涨|攀升|上调|增加|升至|增长|走强|反弹|收涨|加息|升息|拉升|翻红|涨超)$/.test(word) ? 'up' : 'down'))
  const modalityText = title.replace(/符合预期|超出预期|低于预期/g, '')
  const modality = /否认|澄清/.test(modalityText) ? 'denied' :
    /预计|预期|可能|预测|料将|拟|有望|或将|据称|传闻|尚未|将于|\?|？/.test(modalityText) ? 'pending' : 'reported'
  return {
    bigrams, subject, verb, direction, modality, stages, object,
    figures: comparableFigures(title),
    period: setKey(Array.from(title.matchAll(reportedPeriod), ([p]) => p.replace(/\s/g, ''))),
  }
}

function similarity(a, b) {
  const shared = [...a].filter(part => b.has(part)).length
  return shared / (a.size + b.size - shared || 1)
}

function similar(a, b, facts) {
  if (a.category !== b.category || Math.abs(Date.parse(a.publishedAt) - Date.parse(b.publishedAt)) > 48 * 3600_000) return false
  const x = facts.get(a.id)
  const y = facts.get(b.id)
  if (x.subject.length < 2 || !x.verb || x.subject !== y.subject || x.verb !== y.verb ||
      x.direction !== y.direction || x.modality !== y.modality || x.figures !== y.figures ||
      x.stages !== y.stages || x.object !== y.object ||
      x.period !== y.period || (!x.period && a.day !== b.day)) return false
  if (a.symbols.length && b.symbols.length && !a.symbols.some(symbol => b.symbols.includes(symbol))) return false
  return similarity(x.bigrams, y.bigrams) >= 0.5
}

function corroborates(live, article, facts) {
  if (live.kind !== 'live' || article.kind !== 'article' || live.category !== article.category ||
      Math.abs(Date.parse(live.publishedAt) - Date.parse(article.publishedAt)) > 48 * 3600_000) return false
  if (live.markets.length && article.markets.length && !live.markets.some(market => article.markets.includes(market))) return false
  if (live.symbols.length && article.symbols.length && !live.symbols.some(symbol => article.symbols.includes(symbol))) return false
  const x = facts.get(live.id)
  const y = facts.get(article.id)
  if (x.figures && y.figures && x.figures !== y.figures) return false
  if (x.direction && y.direction && x.direction !== y.direction) return false
  if (x.modality !== y.modality || (x.period && y.period && x.period !== y.period)) return false
  // The feed also links to related coverage. A link alone cannot establish identity.
  return (x.verb && x.verb === y.verb && x.subject.length >= 2 && x.subject === y.subject && x.object === y.object) ||
    similarity(x.bigrams, y.bigrams) >= 0.3
}

function representativeOrder(a, b) {
  return Number(b.pageviews !== null) - Number(a.pageviews !== null) ||
    Number(b.important) - Number(a.important) || chronological(b, a)
}

export function clusterItems(items, previousEvents = [], articleLinks = new Map()) {
  const itemById = new Map(items.map(item => [item.id, item]))
  const facts = new Map(items.map(item => [item.id, details(item)]))
  const prevByItem = new Map(previousEvents.flatMap(event => event.itemIds.map(id => [id, event.id])))
  const confirmedLinks = new Map()
  for (const [liveId, articleId] of articleLinks) {
    const live = itemById.get(liveId)
    const article = itemById.get(articleId)
    if (live && article && corroborates(live, article, facts)) confirmedLinks.set(liveId, articleId)
  }
  const explicitGroups = new Map()
  const reps = []
  // Evaluate linked coverage through the target article, even if the live item arrived first.
  const anchors = items.filter(item => !confirmedLinks.has(item.id)).sort(chronological)
  for (const row of anchors) {
    const group = reps.find(candidate => similar(row, candidate[0], facts))
    if (group) {
      group.push(row)
      group.sort(representativeOrder)
      explicitGroups.set(row.id, group)
    } else {
      const singleton = [row]
      reps.push(singleton)
      explicitGroups.set(row.id, singleton)
    }
  }
  for (const row of items) {
    const group = explicitGroups.get(confirmedLinks.get(row.id))
    if (group && !explicitGroups.has(row.id)) group.push(row)
  }
  reps.sort((a, b) => chronological([...a].sort(chronological)[0], [...b].sort(chronological)[0]))
  const claimedIds = new Set()
  return reps.map(group => {
    const oldest = [...group].sort(chronological)[0]
    const previousId = [oldest, ...group].map(row => prevByItem.get(row.id))
      .find(id => id && !claimedIds.has(id) && (!itemById.has(id) || group.some(row => row.id === id)))
    const id = previousId ?? oldest.id
    claimedIds.add(id)
    group.sort(representativeOrder)
    const [representative] = group
    for (const item of group) item.eventId = id
    return {
      id, itemIds: group.map(item => item.id), category: representative.category,
      markets: [...new Set(group.flatMap(item => item.markets))].sort(),
      latestAt: group.reduce((latest, item) => item.publishedAt > latest ? item.publishedAt : latest, oldest.publishedAt),
      day: representative.day,
    }
  }).sort((a, b) => b.latestAt.localeCompare(a.latestAt) || a.id.localeCompare(b.id))
}

const reasonOrder = { 'week-hot': 0, 'day-hot': 1, important: 2, followups: 3 }

function onBoard(board) {
  return new Map(board.filter(entry => entry.itemId).map(entry => [entry.itemId, entry.rank]))
}

/**
 * 首屏只放硬新闻：「其他」类（规则没认出是宏观、政策、公司、产业、市场、地缘的）不进，
 * 标题带花边词的、日程前瞻类栏目也不进，不论分到哪一类。它们仍在按天回看里。
 */
export const SOFT_TITLE = /重磅日程|一周前瞻|本周看点|下周看点|日程前瞻|刷屏|炸场|惨绝人寰|网友|八卦|吐槽|段子|热议|走红|出圈|爆火|名场面|彩蛋|整活|离谱|一匹马|直播间|晒出|官宣恋情|颜值/

export function isHardNews(item) {
  return item.category !== 'other' && !SOFT_TITLE.test(item.title)
}

function candidate(event, itemsById, week, day) {
  const representative = itemsById.get(event.itemIds[0])
  const items = event.itemIds.map(id => itemsById.get(id))
  if (items.some(item => item.unverified)) return null
  if (!isHardNews(representative)) return null
  const count = items.length
  const weekRank = week.get(representative.id)
  const dayRank = day.get(representative.id)
  let reason
  let rank = null
  if (weekRank) {
    reason = 'week-hot'
    rank = weekRank
  } else if (dayRank) {
    reason = 'day-hot'
    rank = dayRank
  } else if (items.some(item => item.important)) reason = 'important'
  else if (count >= 3) reason = 'followups'
  else return null
  return { event, symbol: representative.symbols[0], headline: { eventId: event.id, reason, rank, count } }
}

function candidateOrder(a, b) {
  const x = a.headline
  const y = b.headline
  return reasonOrder[x.reason] - reasonOrder[y.reason] || x.rank - y.rank ||
    (x.reason === 'followups' ? y.count - x.count : 0) ||
    b.event.latestAt.localeCompare(a.event.latestAt) || a.event.id.localeCompare(b.event.id)
}

function hasQuota(selected, row) {
  return selected.filter(pick => pick.event.category === row.event.category).length < 3 &&
    (!row.symbol || selected.filter(pick => pick.symbol === row.symbol).length < 2)
}

export function pickHeadlines(events, itemsById, hot, now) {
  const week = onBoard(hot.week)
  const day = onBoard(hot.day)
  const today = beijingDay(now)
  const candidates = events.map(event => candidate(event, itemsById, week, day)).filter(Boolean).sort(candidateOrder)
  const selected = []
  for (const row of candidates) {
    if (hasQuota(selected, row)) selected.push(row)
    if (selected.length === 8) break
  }
  // These are priority seats. Today's events already selected by rank may also appear.
  if (selected.length === 8) {
    for (const row of candidates) {
      if (selected.filter(pick => pick.event.day === today).length >= 2) break
      if (row.event.day !== today || selected.includes(row)) continue
      const last = selected.findLastIndex((pick, i) =>
        pick.event.day !== today && hasQuota(selected.filter((_, index) => index !== i), row))
      if (last >= 0) selected.splice(last, 1, row)
    }
  }
  return selected.sort(candidateOrder).map(row => row.headline)
}

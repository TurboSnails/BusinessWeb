// 白名单按「网站 + 页面 + 来源类型」放行，要人工核对，不能从待检查的数据自动放行。
// 整站都是官方或卖家自己内容的写 any；有用户投稿的网站，只写核对过的那一页。
const any = /^\//
const pages = new Map(Object.entries({
  'ask.dcloud.net.cn': ['price', /^\/article\/13015$/],
  'blog.google': ['official', any],
  'dev.mi.com': ['official', any],
  'developer.android.com': ['official', any],
  'docs.comfy.org': ['official', any],
  'fastapi.tiangolo.com': ['official', any],
  'ffmpeg.org': ['official', any],
  'finance.ifeng.com': ['report', /^\/c\/8yxDaQbGjYI$/],
  'finance.sina.cn': ['report', /^\/2026-12-27\/detail-inkfqufc0608885\.d\.html$/],
  'juejin.cn': ['price', /^\/book\/7626976407423303731$/],
  'm.gmw.cn': ['report', /^\/toutiao\/2026-09\/17\/content_39006024\.htm$/],
  'm.thepaper.cn': ['report', /^\/newsDetail_forward_(?:26221489|33665132|33816090)$/],
  'moges.cn': ['price', any],
  'rtl.berkeley.edu': ['official', any],
  'support.google.com': ['official', /^\/googleplay\/android-developer\/answer\/\d+(?:\?hl=[a-z-]+)?$/i],
  'tech.ifeng.com': ['report', /^\/c\/8zDqOyIFDWC$/],
  'vheap.org': ['price', any],
  'www.bjnews.com.cn': ['report', /^\/detail\/1797338495129228\.html$/],
  'www.cac.gov.cn': ['official', any],
  'www.cnr.cn': ['report', any],
  'www.donews.com': ['report', /^\/news\/detail\/4\/6590575\.html$/],
  'www.federalregister.gov': ['official', any],
  'www.fitconverter.com': ['price', any],
  'www.fully-kiosk.com': ['price', any],
  'www.gov.cn': ['official', any],
  'www.ithome.com': ['report', /^\/0\/983\/021\.htm$/],
  // 这一页是新华网刊登的规定全文，别的页是新闻
  'www.news.cn': ['official', /^\/legal\/20260731\/4b8eea40226644d0a347c72ea1b21b75\/c\.html$/],
  'www.pingwest.com': ['report', /^\/a\/320714$/],
  'www.remotion.dev': ['official', any],
  'www.tmtpost.com': ['report', /^\/7173392\.html$/],
  'www.todesk.com': ['price', any],
  'www.woshipm.com': ['report', /^\/\?p=6442702$/],
  'www.xunde.org': ['price', any],
}))

export function dropReasons(source) {
  // 只读常量的键，不加载或执行 TS。
  const body = source.match(/export\s+const\s+DROP_REASONS\s*=\s*\{([\s\S]*?)\}\s*as const/)?.[1]
  return new Set(Array.from(body?.matchAll(/(?:^|[},])\s*['"]?(\w+)['"]?\s*:\s*\{/g) ?? [], m => m[1]))
}

const forbidden = [
  /https?:|\w+:\/\/|[\w.+-]+@[\w.-]+\.\w+|private[\\/]|drafts[\\/]|[`]|<\/?[a-z!][^>]*>/i,
  /(?<![a-z0-9])(?:P|EV|DIR|OP|L)[-‐‑–—]\d+/i,
  /(?<![\w.])@[a-z0-9_\p{Script=Han}][\w\p{Script=Han}-]+/iu,
  /(?<!\d)1[3-9](?:[- ]?\d){9}(?!\d)|\+\d(?:[- ()]?\d){7,14}(?!\d)/,
  /(?:微[信芯]|weixin|wechat|wx|vx|v信|加V)\s*(?:号(?:码)?|ID)?\s*[:=是-]?\s*[a-z0-9_-]{5,}/i,
  /Q\s*Q\s*(?:号(?:码)?|群)?\s*[:=是]?\s*\d(?:[ -]?\d){4,}/i,
]

function safeText(value) {
  const normalized = value.normalize('NFKC').replace(/\p{Cf}/gu, '')
  return !forbidden.some(pattern => pattern.test(normalized))
}

function allowedLink(value, kind) {
  if (!/^https:\/\/[^/]/i.test(value) || /[\s\\]/.test(value)) return false
  try {
    const url = new URL(value)
    const [type, page] = pages.get(url.host) ?? []
    if (url.username || url.password || url.hash || !page?.test(url.pathname + url.search)) return false
    if (kind && kind !== type) return false
    return safeText(decodeURIComponent(value.slice(8)))
  } catch {
    return false
  }
}

/** JSON 还原之后的全部文字，包括键名。读不懂就给原文 */
export function phrases(raw) {
  const found = []
  try {
    JSON.parse(raw, (key, value) => {
      found.push(key)
      if (typeof value === 'string') found.push(value)
      return value
    })
  } catch {
    return [raw]
  }
  return found
}

/** 某个版本里有没有不该公开的链接。只看链接，不管当时的结构对不对 */
// JSON 里同名的键只留最后一个，所以原文也查一遍。
const links = text => text.match(/https?:[^\s"'<>）)]+/gi) ?? []
export const badLinks = raw => [raw, ...phrases(raw)].flatMap(links).some(url => !allowedLink(url))

/**
 * 写在 TS 里的来源逐行查。只认一种写法：一行一条，url 和 kind 在同一行、都直接写成字符串。
 * 别的写法（分行、变量、拼接、简写、反引号）一律不放行，宁可误伤，改成认得的写法就行。
 */
export function badSource(line) {
  const code = line.replace(/^\s*\/\/+/, '').replace(/\burl\??\s*:\s*string\b/g, '')
  const seen = name => code.match(new RegExp(`(?<![\\w$])${name}(?![\\w$])`, 'g'))?.length ?? 0
  const value = name => code.match(new RegExp(`(?<![\\w$])${name}\\s*:\\s*(['"])([^'"\\\\]*)\\1\\s*[,}]`))?.[2]
  const loose = code.match(/(?:https?:)?\/\/[^\s"'`<>）)]+/gi) ?? []
  if (!seen('url') && !seen('kind')) return loose.length > 0
  const url = value('url')
  // 没写类型的是学习资料，只许官方文档
  const kind = seen('kind') ? value('kind') : 'official'
  return seen('url') !== 1 || seen('kind') > 1 || !url || !kind || loose.length !== 1 || !allowedLink(url, kind)
}

const text = value => typeof value === 'string' && !!value.trim() && safeText(value)
const count = value => Number.isSafeInteger(value) && value >= 0
const amount = value => Number.isFinite(value) && value > 0
const lead = value => typeof value === 'string' && /^L-\d{3,}$/.test(value)
const sources = [{
  kind: value => ['official', 'report', 'price'].includes(value),
  label: text,
  url: value => typeof value === 'string' && allowedLink(value),
}]

function schema(today) {
  function date(value) {
    return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && value <= today
      && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().startsWith(value)
  }
  return {
    asOf: date, startedOn: date, round: count, talks: count,
    counts: { digging: count, watching: count, carded: count, dropped: count },
    next: { title: text, how: text, why: text, noReply: text },
    active: [{
      id: lead, status: value => ['digging', 'watching'].includes(value),
      name: text, who: text, seen: text, doubt: text, go: text, stop: text,
      price: { min: amount, max: amount, per: text, note: text }, sources,
    }],
    cards: [{
      id: value => typeof value === 'string' && /^OP-\d{3,}$/.test(value),
      status: value => ['candidate', 'interview', 'offer', 'prototype', 'build', 'parked', 'killed'].includes(value),
      name: text, market: value => ['M0', 'M1', 'M2', 'M3'].includes(value), solution: value => ['S0', 'S1', 'S2', 'S3'].includes(value),
      who: text, found: text, why: [text], restart: value => value === undefined || text(value), sources,
    }],
    practice: {
      status: text, what: text, why: text, steps: [{ name: text, pass: text }], writing: text, review: text, sources,
    },
    droppedPicks: [{ id: lead, name: text, why: text, sources }],
    lessons: [{ name: text, text }],
    dropped: record,
  }
}

const record = value => value !== null && typeof value === 'object' && !Array.isArray(value)

function validate(rule, value, path, errors) {
  if (typeof rule === 'function') {
    if (!rule(value)) errors.push(`${path} 缺失、格式不对或含不能公开的内容`)
  } else if (Array.isArray(rule)) {
    if (!Array.isArray(value)) errors.push(`${path} 应为列表`)
    else value.forEach((item, i) => validate(rule[0], item, `${path}[${i}]`, errors))
  } else if (!record(value)) {
    errors.push(`${path} 应为对象`)
  } else {
    if (Object.keys(value).some(k => !Object.hasOwn(rule, k))) errors.push(`${path} 有未定义的字段`)
    for (const [k, child] of Object.entries(rule)) validate(child, value[k], `${path}.${k}`, errors)
  }
}

export function checkPublic(data, reasons, today) {
  const errors = []
  validate(schema(today), data, '网站', errors)
  if (errors.length) return errors
  const { counts, active, cards, dropped, droppedPicks } = data
  if (data.startedOn > data.asOf) errors.push('startedOn 晚于 asOf')
  for (const [id, reason] of Object.entries(dropped)) {
    if (!lead(id)) errors.push('dropped 编号格式不对')
    else if (!reasons.has(reason)) errors.push(`${id} 放弃原因不在 DROP_REASONS 里`)
  }
  if (Object.keys(dropped).length !== counts.dropped) errors.push('counts.dropped 与放弃条数不符')
  for (const group of [...active, ...cards, ...droppedPicks, data.practice].map(x => x.sources)) {
    for (const { kind, url } of group) if (!allowedLink(url, kind)) errors.push(`${new URL(url).host} 的来源类型不对`)
  }
  if (!data.practice.steps.length) errors.push('practice.steps 不能空着')
  for (const { id, status, restart, why } of cards) {
    if (!why.length) errors.push(`${id} 没写 why`)
    if (status === 'parked' && !restart) errors.push(`${id} 搁置了，要写什么时候重启`)
  }
  for (const [name, list, max] of [['active', active, 5], ['droppedPicks', droppedPicks, 8], ['lessons', data.lessons, 4]]) {
    if (list.length > max) errors.push(`${name} 最多 ${max} 条`)
  }
  for (const group of [active, cards, droppedPicks]) {
    if (new Set(group.map(x => x.id)).size !== group.length) errors.push('列表里有重复编号')
  }
  for (const { id } of droppedPicks) {
    if (!Object.hasOwn(dropped, id)) errors.push(`${id} 不在放弃列表里`)
  }
  for (const { id, price } of active) {
    if (Object.hasOwn(dropped, id)) errors.push(`${id} 已放弃，不能还在看`)
    if (price.min > price.max) errors.push(`${id} 最低价比最高价高`)
  }
  for (const status of ['digging', 'watching']) {
    if (active.filter(x => x.status === status).length > counts[status]) errors.push(`展示条数超过 counts.${status}`)
  }
  return errors
}

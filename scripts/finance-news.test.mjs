import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { buildWeek, collectSources, sizeLimitedEnvelope, updateFinanceNews } from './finance-news.mjs'
import { beijingDay, clip, createWscnClient, fetchPaged, parseArticles, parseHot, parseLives } from './lib/finance-news/wscn.mjs'
import { classify, TAXONOMY_VERSION } from './lib/finance-news/taxonomy.mjs'
import { clusterItems, isHardNews, normalizedTitle, pickHeadlines } from './lib/finance-news/cluster.mjs'

const fixture = name => JSON.parse(readFileSync(new URL(`./fixtures/finance-news/${name}.json`, import.meta.url), 'utf8'))
const NOW = new Date('2026-12-18T13:00:00Z')
const articlesPayload = fixture('articles')
const livesPayload = fixture('lives')
const hotPayload = fixture('hot')

test('real API fixtures map articles, hot ranks and score 2 lives', () => {
  const articles = parseArticles(articlesPayload, NOW)
  const lives = parseLives(livesPayload, NOW)
  const hot = parseHot(hotPayload, NOW)
  assert.ok(articles.length > 0 && lives.length > 0 && hot.day.length > 0 && hot.week.length > 0)
  assert.equal(articles[0].publishedAt, new Date(articlesPayload.data.items[0].resource.display_time * 1000).toISOString())
  assert.equal(articles[0].pageviews, null)
  assert.equal(articles[0].important, false)
  for (const row of [...articles, ...lives]) {
    assert.match(row.id, /^wscn:(?:article|live):\d+$/)
    assert.match(row.url, /^https?:\/\//)
    assert.ok(row.title.length > 0)
    assert.ok(Array.from(row.excerpt ?? '').length <= 100)
    assert.equal(row.important, row.kind === 'live')
    assert.ok(Array.isArray(row.symbols) && Array.isArray(row.channels))
  }
  for (const row of lives) assert.equal(livesPayload.data.items.find(item => String(item.id) === row.id.split(':').at(-1)).score, 2)
  for (const row of hot.week) assert.equal(hotPayload.data.week_items[row.rank - 1].title, row.title)
})

test('publication filters, HTML, Unicode, duplicate live excerpts, and Beijing midnight', () => {
  const row = articlesPayload.data.items[0]
  const base = row.resource
  const sample = (id, overrides) => ({ ...row, resource: { ...base, id, ...overrides } })
  const payload = { code: 20000, data: { items: [
    sample(11, { is_priced: true }),
    sample(12, { is_in_vip_privilege: true }),
    sample(13, { is_paid: true }),
    sample(14, { title: '年终礼遇送礼' }),
    sample(15, { uri: 'javascript:alert(1)' }),
    sample(16, { display_time: (Number(NOW) + 301_000) / 1000 }),
    sample(17, { title: '<em>涨幅</em>', content_short: '<p>甲&nbsp;和&amp;乙</p><script>ignore()</script> &#x4e2d;' }),
  ] } }
  const [item, duplicate] = parseArticles(payload, NOW)
  assert.equal(duplicate, undefined)
  assert.equal(item.title, '涨幅')
  assert.equal(item.excerpt, '甲 和&乙 中')
  assert.equal(beijingDay('2026-12-17T15:59:00Z'), '2026-12-17')
  assert.equal(beijingDay('2026-12-17T16:01:00Z'), '2026-12-18')
  assert.equal(clip('𠮷'.repeat(101)), '𠮷'.repeat(99) + '…')
  const live = livesPayload.data.items[0]
  const parseLive = extra => parseLives({ code: 20000, data: { items: [{ ...live, score: 2, ...extra }] } }, NOW)[0]
  assert.equal(parseLive({ title: '快讯', content_text: '快讯<br>正文' }).excerpt, '正文')
  const titleless = parseLive({ title: '', content_text: '字'.repeat(80), article: { id: 456 }, symbols: ['msft', { symbol: '00700' }] })
  assert.equal(titleless.title, '字'.repeat(59) + '…')
  assert.equal(titleless.excerpt, null)
  assert.equal(titleless.articleId, 'wscn:article:456')
  assert.deepEqual(titleless.symbols, ['MSFT', '00700'])
  assert.throws(() => parseArticles({ code: 20000, data: { items: [] } }, NOW), /为空/)
  assert.throws(() => parseLives({ code: 20000, data: { items: [{ unknown: 1 }] } }, NOW), /结构/)
})

test('pagination stops on repeated or cycling cursors and repeats no blocked request', async () => {
  for (const sequence of [['a', 'a'], ['a', 'b', 'a'], ['a', '']]) {
    const seen = []
    const { error } = await fetchPaged({
      path: '/articles', params: {}, maxPages: 18, parse: () => [],
      request: async (_path, { cursor }) => {
        const next_cursor = sequence[seen.length]
        seen.push(cursor)
        return { code: 20000, data: { next_cursor } }
      },
    })
    assert.equal(error, null)
    assert.deepEqual(seen, [undefined, ...sequence.slice(0, -1)])
  }
  for (const status of [403, 429]) {
    let calls = 0
    const { error } = await fetchPaged({
      path: '/articles', params: {}, maxPages: 18, parse: () => [],
      fetchImpl: async () => { calls++; return new Response('', { status }) },
    })
    assert.equal(error.status, status)
    assert.equal(calls, 1)
  }
})

test('HTTP retries transient failures, surfaces timeouts and rejects HTML', async () => {
  let calls = 0
  const json = JSON.stringify(articlesPayload)
  const request = createWscnClient({
    sleepImpl: async () => {},
    fetchImpl: async () => (++calls < 3 ? new Response('', { status: 503 }) : new Response(json)),
  })
  assert.equal((await request('/articles', {})).code, 20000)
  assert.equal(calls, 3)
  const html = createWscnClient({ fetchImpl: async () => new Response('<html>error</html>') })
  await assert.rejects(html('/articles', {}), { kind: 'parse' })
  const timeout = createWscnClient({
    timeoutMs: 5, sleepImpl: async () => {},
    fetchImpl: async (_url, { signal }) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true })),
  })
  await assert.rejects(timeout('/articles', {}), { kind: 'timeout' })
})

const labels = ['macro', 'policy', 'company', 'industry', 'market', 'geo', 'other']

function classificationResults(rows) {
  const matrix = Object.fromEntries(labels.map(label => [label, Object.fromEntries(labels.map(key => [key, 0]))]))
  let matches = 0
  let marketsMatch = 0
  let other = 0
  for (const row of rows) {
    const got = classify(row)
    matrix[row.expected.category][got.category]++
    matches += Number(row.expected.category === got.category)
    marketsMatch += Number(row.expected.markets?.join() === got.markets.join())
    other += Number(got.category === 'other')
  }
  return { matrix, matches, marketsMatch, other }
}

test('golden accuracy for titles annotated before implementation', () => {
  const rows = fixture('golden')
  const { matrix, matches, marketsMatch, other } = classificationResults(rows)
  assert.equal(TAXONOMY_VERSION, 2)
  assert.equal(rows.length, 150)
  assert.equal(rows.filter(row => row.kind === 'live').length, 30)
  console.error('Golden confusion matrix (expected × predicted):', JSON.stringify(matrix))
  console.error(`主类 ${matches}/150，市场 ${marketsMatch}/150，其他 ${other}/150`)
  for (const label of labels) assert.ok(Object.values(matrix[label]).reduce((a, b) => a + b) >= 15, label)
  assert.ok(matches / rows.length >= 0.85)
  assert.ok(marketsMatch / rows.length >= 0.8)
  assert.ok(other / rows.length <= 0.15)
})

test('frozen holdout accuracy on 100 stories outside the golden sample', () => {
  const rows = fixture('holdout')
  const goldenTitles = new Set(fixture('golden').map(row => normalizedTitle(row.title)))
  assert.equal(rows.length, 100)
  assert.equal(new Set(rows.map(row => row.id)).size, 100)
  assert.ok(rows.every(row => !goldenTitles.has(normalizedTitle(row.title))))
  const { matrix, matches, other } = classificationResults(rows)
  console.error('Holdout confusion matrix (expected × predicted):', JSON.stringify(matrix))
  console.error(`主类 ${matches}/100，其他 ${other}/100`)
  assert.ok(matches / rows.length >= 0.85)
  assert.ok(other / rows.length <= 0.15)
})

test('economic releases, individual companies and product developments have distinct categories', () => {
  const examples = {
    macro: ['美国11月制造业产出环比 -0.2%，预期 0.1%，前值 0.3%', '欧元区10月工业产出', '新西兰11月出口'],
    company: ['摩根士丹利首次覆盖Anthropic，给予增持评级，目标价175美元', '高盛上调台积电目标价', 'Moderna盘前暴涨42%', '特斯拉获欧盟关键放行'],
    industry: ['Gemini个人Agent', 'OpenAI推出Skydive', '贾跃亭转战机器人', '车企或出局'],
    market: ['日经225指数盘中跌幅扩大至3%', '欧洲股市走低，法拉利股价下跌'],
    geo: ['现货白银日内涨幅达3.0%，报43.23美元/盎司'],
  }
  for (const [category, titles] of Object.entries(examples)) {
    for (const title of titles) assert.equal(classify({ title }).category, category, title)
  }
})

const news = (id, title, overrides = {}) => ({
  id, kind: 'article', title, excerpt: null, url: `https://wallstreetcn.com/articles/${id}`,
  publishedAt: '2026-12-18T00:00:00.000Z', day: '2026-12-18', category: 'macro',
  markets: ['us'], assets: [], symbols: [], important: false, unverified: false, pageviews: null, ...overrides,
})

test('candidate pairs cannot merge different companies, figures, periods, or forecast and realized reports', () => {
  const cases = fixture('cluster-pairs')
  assert.equal(cases.length, 50)
  for (const [a, b, same] of cases) {
    const second = { publishedAt: '2026-12-18T10:00:00.000Z' }
    assert.equal(clusterItems([news('a', a), news('b', b, second)]).length, same ? 1 : 2, `${a} / ${b}`)
  }
})

test('event IDs survive a representative change and a linked live can precede its article', () => {
  const a = news('a', '美联储加息25个基点')
  const b = news('b', '美联储宣布加息25个基点', { publishedAt: '2026-12-18T10:00:00.000Z', pageviews: 40 })
  const previous = [{ id: 'legacy', itemIds: ['a'] }]
  const c = news('c', '美联储加息25个基点，决议已经公布', { kind: 'live', important: true, publishedAt: '2026-12-17T22:00:00.000Z', day: '2026-12-18' })
  const [event, extra] = clusterItems([b, c, a], previous, new Map([['c', 'a']]))
  assert.equal(extra, undefined)
  assert.equal(event.id, 'legacy')
  assert.deepEqual(event.itemIds, ['b', 'c', 'a'])
  assert.ok([a, b, c].every(row => row.eventId === 'legacy'))
})

test('a live source pointer to another market or conflicting figures stays separate', () => {
  const article = news('a', '美联储宣布加息25个基点')
  const numbers = news('b', '美联储宣布加息50个基点', { kind: 'live' })
  const related = news('c', '创业板指数午后跌超1%', { kind: 'live', markets: ['cn'] })
  assert.equal(clusterItems([article, numbers, related], [], new Map([['b', 'a'], ['c', 'a']])).length, 3)
})

test('headlines respect source reason, topic and company quota, today seats, and rumor exclusion', () => {
  const categories = ['macro', 'macro', 'macro', 'macro', 'macro', 'policy', 'policy', 'policy', 'industry', 'industry', 'geo', 'market', 'company']
  const rows = categories.map((category, i) => news(String(i), `title ${i}`, {
    category, symbols: i < 8 ? ['ABC'] : [], unverified: i === 9,
    day: i > 10 ? '2026-12-18' : '2026-12-17',
  }))
  const hot = { week: rows.map((item, i) => ({ itemId: item.id, rank: i + 1 })), day: [] }
  const selection = pickHeadlines(clusterItems(rows), new Map(rows.map(row => [row.id, row])), hot, NOW)
  const picked = selection.map(headline => rows[Number(headline.eventId)])
  assert.equal(picked.filter(row => row.symbols[0] === 'ABC').length, 2)
  assert.equal(picked.filter(row => row.day === '2026-12-18').length, 2)
  assert.ok(picked.every(row => !row.unverified))
  assert.ok(selection.every(row => row.reason === 'week-hot'))
  const macros = rows.slice(0, 5).map(row => ({ ...row, symbols: [] }))
  const macroSelection = pickHeadlines(clusterItems(macros), new Map(macros.map(row => [row.id, row])), hot, NOW)
  assert.equal(macroSelection.length, 3)

  const many = ['macro', 'policy', 'company', 'industry', 'geo', 'market', 'other', 'macro', 'company', 'geo', 'market']
    .map((category, i) => news(String(i), `row ${i}`, { category, day: i >= 9 ? '2026-12-18' : '2026-12-17' }))
  const board = { week: many.map((item, i) => ({ itemId: item.id, rank: i + 1 })), day: [] }
  const filled = pickHeadlines(clusterItems(many), new Map(many.map(row => [row.id, row])), board, NOW)
  assert.equal(filled.length, 8)
  assert.deepEqual(filled.map(row => row.eventId), ['0', '1', '2', '3', '4', '5', '9', '10'])
})

test('headlines keep only hard news: no other-category items and no gossip titles', () => {
  const rows = [
    news('0', '周末刷屏！某公司老板重大决策先问一匹马', { category: 'company' }),
    news('1', 'OpenAI新模型实测，网友直呼惨绝人寰', { category: 'other' }),
    news('2', '某科技公司新品发布会细节曝光', { category: 'other' }),
    news('3', '美联储宣布加息25个基点', { category: 'macro' }),
    news('4', '美光财季营收增长366%', { category: 'company' }),
  ]
  const hot = { week: rows.map((item, i) => ({ itemId: item.id, rank: i + 1 })), day: [] }
  const selection = pickHeadlines(clusterItems(rows), new Map(rows.map(row => [row.id, row])), hot, NOW)
  assert.deepEqual(selection.map(row => row.eventId).sort(), ['3', '4'])
  assert.equal(isHardNews(rows[0]), false)
  assert.equal(isHardNews(rows[2]), false)
  assert.equal(isHardNews(rows[3]), true)
  assert.equal(isHardNews(news('6', '本周重磅日程：G20峰会、欧日英或加息', { category: 'macro' })), false)
  // 正经标题里带问号、感叹号不算花边
  assert.equal(isHardNews(news('5', '周三加息，周五印钞？美联储重启100亿美元短债购买', { category: 'macro' })), true)
})

const fullSources = {
  articles: { items: parseArticles(articlesPayload, NOW), error: null },
  lives: { items: parseLives(livesPayload, NOW), error: null },
  hot: { data: parseHot(hotPayload, NOW), error: null },
}

test('seven-day rolling snapshots carry failed feeds and remove offline articles and hot entries', () => {
  const previous = buildWeek({ ...fullSources, now: NOW })
  const removed = previous.items.find(row => row.kind === 'article')
  const result = buildWeek({
    ...fullSources, previous, now: NOW,
    articles: { items: [], error: Error('403') },
    hot: { data: { ...fullSources.hot.data, offlineIds: [removed.id.split(':').at(-1)] }, error: null },
  })
  assert.deepEqual(result.window, { from: '2026-12-12', to: '2026-12-18' })
  assert.equal(result.sourceStatus.articles, 'carried')
  assert.equal(result.items.filter(row => row.kind === 'article').length, previous.items.filter(row => row.kind === 'article').length - 1)
  assert.ok(!result.items.some(row => row.id === removed.id))
  assert.ok(!result.hot.week.some(row => row.itemId === removed.id))
  assert.equal(sizeLimitedEnvelope(result).status, 'partial')

  const hotError = buildWeek({ ...fullSources, previous, now: NOW, hot: { error: Error('429') } })
  assert.equal(hotError.sourceStatus.hot, 'carried')
  assert.deepEqual(hotError.hot, previous.hot)
  assert.ok(hotError.headlines.every(row => !row.reason.endsWith('-hot')))
})

test('title deduplication ignores tracking parameters and punctuation while preserving numeric changes', () => {
  const items = [
    news('a', '央行利率1.5%', { url: 'https://example.com/a?utm_source=one' }),
    news('b', '央行利率1.5%！', { url: 'https://example.com/b' }),
    news('c', '央行利率15%', { url: 'https://example.com/c' }),
    news('d', '央行利率新数字', { url: 'https://example.com/a?utm_source=two' }),
  ]
  const week = buildWeek({
    ...fullSources, articles: { items }, lives: { items: [] }, now: NOW,
  })
  assert.deepEqual(week.items.map(row => row.id), ['a', 'c'])
  assert.equal(week.events.length, 2)
})

test('an unavailable snapshot cannot clobber the previous file, including on empty and invalid API responses', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'finance-news-test-'))
  try {
    const out = join(dir, 'week.json')
    const previous = JSON.stringify(sizeLimitedEnvelope(buildWeek({ ...fullSources, now: NOW })))
    writeFileSync(out, previous)
    const request = async path => path.endsWith('/lives') ? { code: 20000, data: { items: [] } } : { code: 20000, data: {} }
    await assert.rejects(updateFinanceNews({ out, now: NOW, request }), /所有接口失败/)
    assert.equal(readFileSync(out, 'utf8'), previous)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('size cap strips only article excerpts and then fails if the wrapped file is still too large', () => {
  const week = buildWeek({ ...fullSources, now: NOW })
  const items = week.items.map(row => row.kind === 'article' ? { ...row, excerpt: '字'.repeat(12000) } : row)
  const envelope = sizeLimitedEnvelope({ ...week, items })
  assert.ok(Buffer.byteLength(JSON.stringify(envelope)) < 1024 * 1024)
  assert.ok(envelope.data.items.filter(row => row.kind === 'article').every(row => row.excerpt === null))
  assert.deepEqual(envelope.data.items.filter(row => row.kind === 'live'), week.items.filter(row => row.kind === 'live'))
  assert.throws(() => sizeLimitedEnvelope({ ...week, items: items.map(row => ({ ...row, title: '字'.repeat(12000) })) }), /1024 KiB/)
})

test('incremental overlap and bootstrap never exceed the source page budgets', async () => {
  const counts = {}
  const request = async (path, params) => {
    const name = path.split('/').at(-1)
    counts[name] = (counts[name] ?? 0) + 1
    if (name === 'hot') return hotPayload
    const payload = name === 'lives' ? livesPayload : articlesPayload
    return { ...payload, data: { ...payload.data, next_cursor: Number(params.cursor ?? 0) + 1 } }
  }
  const sources = await collectSources(null, NOW, request)
  assert.deepEqual(counts, { 'information-flow': 18, hot: 1, lives: 45 })
  const previous = buildWeek({ ...sources, now: NOW })
  previous.items.push(news('old', 'old', { publishedAt: '2026-12-12T05:00:00Z', day: '2026-12-12' }))
  await collectSources(previous, NOW, request)
  assert.deepEqual(counts, { 'information-flow': 19, hot: 2, lives: 46 })
})

test('successful updates write a loadable snapshot and ignore fetch timestamps for unchanged content', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'finance-news-test-'))
  try {
    const out = join(dir, 'week.json')
    const request = async path => {
      if (path.endsWith('/hot')) return hotPayload
      const payload = path.endsWith('/lives') ? livesPayload : articlesPayload
      return { ...payload, data: { ...payload.data, next_cursor: null } }
    }
    assert.equal((await updateFinanceNews({ out, now: NOW, request })).changed, true)
    const first = readFileSync(out, 'utf8')
    assert.ok(JSON.parse(first).data.items.length)
    assert.equal((await updateFinanceNews({ out, now: new Date(+NOW + 60_000), request })).changed, false)
    assert.equal(readFileSync(out, 'utf8'), first)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('offline reclassification retains source facts and rebuilds events and headlines', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'finance-news-test-'))
  const out = join(dir, 'week.json')
  const request = () => assert.fail('offline reclassification attempted a source request')
  try {
    const live = news('wscn:live:42', '美国11月制造业产出环比 -0.2%，前值 0.3%', {
      kind: 'live', category: 'other', important: true, markets: ['global'], assets: ['fx'],
    })
    const complete = buildWeek({ ...fullSources, articles: { items: [] }, lives: { items: [] }, now: NOW })
    const sourceStatus = { ...complete.sourceStatus, hot: 'carried', errors: ['热榜暂不可用'] }
    const week = { ...complete, items: [{ ...live, eventId: live.id }], events: [], headlines: [], sourceStatus }
    await assert.rejects(updateFinanceNews({ out, request, reclassify: true }), /现有的财经热点快照/)
    writeFileSync(out, JSON.stringify(sizeLimitedEnvelope(week)) + '\n')
    const { changed, envelope } = await updateFinanceNews({
      out, request, reclassify: true, now: new Date('2027-01-01T00:00:00Z'),
    })
    assert.ok(changed)
    assert.equal(envelope.data.fetchedAt, week.fetchedAt)
    assert.deepEqual(envelope.data.window, week.window)
    assert.deepEqual(envelope.data.sourceStatus, sourceStatus)
    assert.deepEqual(envelope.data.hot, week.hot)
    assert.deepEqual(envelope.data.items[0], { ...live, category: 'macro', eventId: live.id, soft: false })
    assert.equal(envelope.data.events[0].category, 'macro')
    assert.deepEqual(envelope.data.headlines, [{ eventId: live.id, reason: 'important', rank: null, count: 1 }])
    assert.equal((await updateFinanceNews({ out, request, reclassify: true })).changed, false)
    await assert.rejects(updateFinanceNews({ out, request, reclassify: true, backfill: true }), /不能同时使用/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('every published item carries a soft flag that follows the gossip and agenda title rules', () => {
  const week = buildWeek({ ...fullSources, now: NOW })
  assert.ok(week.items.length)
  for (const item of week.items) {
    assert.equal(typeof item.soft, 'boolean')
    assert.equal(item.soft, /刷屏|网友|重磅日程/.test(item.title) ? true : item.soft)
  }
  const tagged = buildWeek({
    ...fullSources, now: NOW,
    articles: { items: [...fullSources.articles.items, { ...fullSources.articles.items[0], id: 'wscn:article:soft', title: '周末刷屏！某公司老板重大决策先问一匹马', url: 'https://wallstreetcn.com/articles/soft' }], error: null },
  })
  assert.equal(tagged.items.find(item => item.id === 'wscn:article:soft')?.soft, true)
})

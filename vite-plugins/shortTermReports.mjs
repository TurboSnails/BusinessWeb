// Only the listed reviews, their reports and finished interactive figures.
// Raw data and scripts stay in the repository. Relative links work under either site base.
import { readFileSync } from 'node:fs'
import { join, posix, resolve } from 'node:path'
import { marked } from 'marked'

const root = resolve(import.meta.dirname, '../docs/research')
const longDirs = ['long-term-2026-12-29', 'long-term-domestic-2026-12-29', 'long-term-currency-2026-12-29', 'long-term-currency-transfer-2026-12-29', 'long-term-currency-etf-2026-12-29', 'long-term-allocation-2026-12-29', 'long-term-diversification-2026-12-29', 'long-term-structure-2026-12-29']
const repo = 'https://github.com/TurboSnails/BusinessWeb/blob/main/docs/research/'
const days = [29, 28, 27, 26, 25]
const archive = ['short-term-index.md', 'short-term-groups.csv', 'short-term-studies.csv']
const reviews = days.map(day => `short-term-review-2026-12-${day}.md`)

function files() {
  // Only publish finished work explicitly linked in the strategy catalog.
  const reports = JSON.parse(readFileSync(resolve(import.meta.dirname, '../src/features/short-term-theme/reports.json'), 'utf8'))
  const sources = Object.values(reports).flatMap(({ dir, chart, supplements = [] }) =>
    ['RESULTS.md', ...(chart ? [chart] : []), ...supplements.map(item => item.path)].map(file => dir + '/' + file))
  return new Map([...archive, ...reviews, ...sources].map(file => [file.replace(/\.md$/, '.html'), file]))
}

// This study keeps all price and trade series private. Only multi-year totals feed the figure.
function weekendFigure(dir) {
  const { sun } = JSON.parse(readFileSync(join(root, dir, 'overview.json'), 'utf8'))
  const data = {}
  for (const scenario of ['main', 'cost2x', 'late']) {
    data[scenario] = {}
    for (const period of ['full', 'early', 'late']) {
      const row = sun[scenario][period]
      if (!(row.n > 0 && row.n === row.traded && row.hit >= row.recoveredWin + row.recoveredLoss)) {
        throw new Error('周末回补汇总笔数不一致')
      }
      const fields = ['n', 'traded', 'mean', 'gross', 'hit', 'recoveredLoss', 'recoveredWin', 'wins', 'thin', 'worstLow', 'dd', 'ending', 'already']
      data[scenario][period] = Object.fromEntries(fields.map(key => {
        if (!Number.isFinite(row[key])) throw new Error('周末回补汇总字段无效 ' + key)
        return [key, row[key]]
      }))
    }
  }
  return readFileSync(join(root, dir, 'viewer.tpl'), 'utf8').replace('__DATA__', JSON.stringify(data))
}

function render(name, pages, long) {
  const file = pages.get(name)
  const source = file === 'short-term-weekend-gap-2026-12-29/viewer.html'
    ? weekendFigure(posix.dirname(file))
    : readFileSync(join(root, file), 'utf8')
  if (file.endsWith('.csv')) return source
  const dir = posix.dirname(name)
  const link = url => {
    if (!url || /^(?:[a-z]+:|[/#])/i.test(url)) return url
    const [target] = url.split(/[?#]/)
    const path = posix.join(dir, target)
    const page = path.replace(/\.md$/, '.html')
    if (pages.get(page) === path) return posix.relative(dir, page) + url.slice(target.length)
    const base = target.endsWith('/') ? repo.replace('/blob/', '/tree/') : repo
    return new URL(url, base + file).href
  }
  const rewrite = html => html.replace(/(<a\b[^>]*?\shref=)(["'])([^"']*)\2/gi, (_, start, quote, href) => start + quote + link(href) + quote)
  if (file.endsWith('.html')) return rewrite(source)
  const body = rewrite(marked.parse(source))
  const main = dir.split('/')[0] + '/RESULTS.html'
  const back = pages.has(main) && main !== name ? `<a href="${posix.relative(dir, main)}">返回本项回测报告</a>` : ''
  const title = (source.match(/^#\s+(.+)$/m)?.[1] ?? file).replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  return `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<style>
*{box-sizing:border-box}body{margin:auto;max-width:980px;padding:24px 5% 80px;font:16px/1.8 system-ui,sans-serif;color:#223340;overflow-wrap:anywhere}nav{display:flex;gap:8px 20px;flex-wrap:wrap;font-size:15px}a{color:#075d92;text-underline-offset:3px}h1,h2,h3{line-height:1.4}h1{font-size:clamp(24px,4vw,34px)}h2{font-size:22px;border-top:1px solid #dae2e6;padding-top:24px;margin-top:32px}table,pre{display:block;overflow:auto;background:#f6f9fb}table{border-collapse:collapse;font-size:15px;font-variant-numeric:tabular-nums}th,td{padding:8px 12px;border:1px solid #dae2e6;min-width:7em;vertical-align:top}th{background:#e9f1f5}pre{padding:12px}img{max-width:100%}ul,ol{padding-left:1.5em}
.archive table{display:table;width:100%}
.archive :is(th,td){min-width:0}
.archive th{vertical-align:middle}
.archive table:first-of-type tbody tr:last-child{font-weight:700;background:#e9f1f5}
@media(max-width:600px){
  .archive table{font-size:13px;line-height:1.5}
  .archive :is(th,td){padding:8px 4px;vertical-align:middle}
  .archive table:first-of-type :is(th,td):first-child,.archive table:first-of-type th:last-child{white-space:nowrap}
  .archive table:first-of-type th:nth-child(3){width:5em}
  .archive table:not(:first-of-type) :is(th,td):nth-child(2){width:5.5em;white-space:nowrap}
  .archive table:not(:first-of-type) th:last-child{width:5em}
}
</style>
<nav>${long ? `<a href="${posix.relative(dir, '../../invest/strategy-lab')}/?tab=long">中长线策略</a>${back}` : `<a href="${posix.relative(dir,'../../invest/short-term-theme')}/">短线策略回测与情绪分</a>
${back}
${file === archive[0] ? '' : `<a href="${link(posix.relative(dir, archive[0]))}">分类总览与下载</a>`}
${reviews.map((review, i) => `<a href="${link(posix.relative(dir, review))}">12 月 ${days[i]} 日汇总</a>`).join('\n')}`}</nav>
<main${file === archive[0] ? ' class="archive"' : ''}>${body}</main></html>`
}

export function shortTermReportsPlugin() {
  return reportPlugin('short-term', files)
}

export function longTermReportsPlugin() {
  return reportPlugin('long-term', () => new Map(longDirs.flatMap(dir =>
    ['PLAN', 'RESULTS'].map(key => [dir + '/' + key + '.html', dir + '/' + key + '.md']))))
}

function reportPlugin(scope, collect) {
  const prefix = 'research/' + scope + '/'
  const long = scope === 'long-term'
  return {
    name: scope + '-reports',
    configureServer(server) {
      const pages = collect()
      const base = server.config.base + prefix
      server.middlewares.use((req, res, next) => {
        const path = req.url?.split('?')[0] ?? ''
        if (!path.startsWith(base) || !pages.has(path.slice(base.length))) return next()
        res.setHeader('Content-Type', path.endsWith('.csv') ? 'text/csv; charset=utf-8' : 'text/html; charset=utf-8')
        res.end(render(path.slice(base.length), pages, long))
      })
    },
    generateBundle() {
      const pages = collect()
      for (const name of pages.keys()) this.emitFile({ type: 'asset', fileName: prefix + name, source: render(name, pages, long) })
    },
  }
}

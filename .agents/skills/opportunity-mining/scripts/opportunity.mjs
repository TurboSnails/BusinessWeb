#!/usr/bin/env node
import { spawnSync } from 'node:child_process'
import { accessSync, constants, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { delimiter, dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { archiveProgram } from './lib/archive.mjs'
import { differences, readLedger } from './lib/ledger.mjs'
import { badLinks, badSource, checkPublic, dropReasons, phrases } from './lib/public.mjs'
import { additions, blocklist, lines, message, scan, scanContacts } from './lib/scan.mjs'

const web = fileURLToPath(new URL('../../../../', import.meta.url))
const skill = '.agents/skills/opportunity-mining'
const method = 'src/data/opportunityMethod.ts'
const dataFile = 'src/data/opportunities.json'
// 来源写在 TS 里的几页，链接也只许白名单里的
const cited = ['src/data/dualTrack.ts', 'src/data/lifeDecisions.ts', 'src/data/toolBlueprints.ts']
const paths = [skill, ...cited, '.claude/skills/opportunity-mining', 'AGENTS.md', 'scripts/opportunity-mining.test.mjs',
  'src/data/opportunit*', 'src/data/onePersonCompany.ts', 'src/pages/Opportunities*', 'src/pages/LifeLab*',
  'src/pages/OnePersonCompany*', 'src/styles/opportunities.css']
const names = '改动的文件名'
// 只在这些和商机有关的文件里找邮箱、手机号；行情数据里到处是十一位数字。
const ours = /opportunit|OnePersonCompany|LifeLab|dualTrack|lifeDecisions|toolBlueprints|siteUpdates|^AGENTS\.md$/i
const now = new Date()
const today = new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
const read = file => readFileSync(file, 'utf8')
const directory = file => statSync(file, { throwIfNoEntry: false })?.isDirectory()
const exists = file => statSync(file, { throwIfNoEntry: false })?.isFile()
const usage = `用法：node .agents/skills/opportunity-mining/scripts/opportunity.mjs
  verify [--bizlode 目录] [--no-fetch]
  find 词 [词…] [--bizlode 目录]
  check [--push | --public] [--bizlode 目录] [--file 路径]
  pack --out 目录 [--bizlode 目录]
  unpack 文件 [--bizlode 目录]`

function parse([command, ...args]) {
  const options = { find: [], verify: ['--no-fetch'], check: ['--public', '--push', '--file'], pack: ['--out'], unpack: [] }
  if (!Object.hasOwn(options, command)) return
  const opts = { command }
  while (args.length) {
    const flag = args.shift()
    if (command === 'find' && !flag.startsWith('-')) {
      if (flag.trim()) (opts.words ??= []).push(flag.trim())
      continue
    }
    if (command === 'unpack' && !flag.startsWith('-') && !opts.archive) {
      opts.archive = flag
      continue
    }
    if (flag !== '--bizlode' && !options[command].includes(flag)) return
    const key = flag.slice(2)
    if (Object.hasOwn(opts, key)) return
    if (['--no-fetch', '--public', '--push'].includes(flag)) opts[key] = true
    else {
      if (!args[0] || args[0].startsWith('-')) return
      opts[key] = args.shift()
    }
  }
  if ((command === 'find' && !opts.words) || (command === 'pack' && !opts.out) || (command === 'unpack' && !opts.archive)
      || (opts.push && (opts.public || opts.file))) return
  return opts
}

function run(cwd, bin, args, timeout = 10000) {
  // 从 Git hook 启动时，不能让调用方的工作区和索引覆盖另一个仓库。
  const env = { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0' }
  for (const key of ['GIT_DIR', 'GIT_COMMON_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_OBJECT_DIRECTORY']) delete env[key]
  return spawnSync(bin, args, {
    cwd, encoding: 'utf8', timeout, killSignal: 'SIGKILL', maxBuffer: 32 * 1024 * 1024,
    env,
  })
}

function git(cwd, ...args) {
  const result = run(cwd, 'git', ['-c', 'core.quotePath=false', ...args])
  return result.status === 0 ? result.stdout : undefined
}

function findBizLode(opts) {
  const override = opts.bizlode || process.env.BIZLODE_DIR
  const common = git(web, 'rev-parse', '--git-common-dir')?.trim()
  const candidates = override ? [override] : [
    ...(common ? [resolve(web, common, '../../BizLode')] : []),
    join(homedir(), 'orca/BizLode'), join(homedir(), 'WorkSpace/BizLode'),
  ]
  for (const candidate of candidates) {
    if (!exists(join(candidate, 'docs/gates.md'))) continue
    const root = realpathSync(candidate)
    const origin = git(root, 'remote', 'get-url', 'origin')?.trim()
    if (/^(?:https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)TurboSnails\/BizLode(?:\.git)?\/?$/i.test(origin)
        && git(root, 'rev-parse', '--show-toplevel')?.trim() === root) return root
  }
}

function onPath(tool) {
  return (process.env.PATH || '').split(delimiter).some(dir => {
    const path = join(dir, tool)
    try {
      accessSync(path, constants.X_OK)
      return exists(path)
    } catch {
      return false
    }
  })
}

function syncIssues(root, label, filters, offline) {
  const notes = []
  const status = git(root, 'status', '--porcelain=v1', '-z', '--no-renames', '--untracked-files=all', '--', ...filters)
  if (status === undefined) notes.push('读不到工作区状态')
  else for (const entry of status.split('\0').filter(Boolean)) notes.push('没提交 ' + entry.slice(3))
  if (!offline && git(root, 'fetch', '--no-recurse-submodules', 'origin') === undefined) {
    notes.push('没连上，远端情况未知，下列提交只对照本地缓存')
  }
  for (const [name, range] of [['没推送', 'origin/main..HEAD'], ['没拉取', 'HEAD..origin/main']]) {
    const log = git(root, 'log', '--format=%h', range, '--', ...filters)
    if (log === undefined) notes.push(`无法对照 origin/main 检查${name}的提交`)
    else if (log.trim()) notes.push(`${name}的提交 ${log.trim().split('\n').join('、')}`)
  }
  return notes.map(note => `${label} ${note}`)
}

function wordsFrom(biz) {
  const file = join(biz, 'private/site-blocklist.txt')
  return exists(file) ? blocklist(read(file)) : []
}

function opensSkills(root, subdir = '') {
  const link = join(root, '.claude/skills', subdir)
  const target = join(root, '.agents/skills', subdir)
  return directory(link) && directory(target) && realpathSync(link) === realpathSync(target)
}

const missing = '找不到有 docs/gates.md 且 origin 为 TurboSnails/BizLode 的仓库，请检查 --bizlode 或运行 git clone https://github.com/TurboSnails/BizLode.git ~/orca/BizLode'

function verify(biz, offline) {
  const problems = []
  const wrong = []
  const notes = []
  const results = []
  const tools = {
    git: '找不到研究仓库，也不能检查同步',
    gh: '不能用 gh 登录或克隆私有仓库',
    python3: '不能检查线索或搬运私有文件',
    claude: '不能用 Claude 做交叉核对',
    codex: '不能用 Codex 做交叉核对',
  }
  const available = Object.keys(tools).filter(onPath)
  results.push('PATH 中有 ' + (available.join('、') || '零个所需工具'))
  for (const [tool, effect] of Object.entries(tools)) {
    if (!available.includes(tool)) {
      const list = ['git', 'python3'].includes(tool) ? problems : notes
      list.push(`缺 ${tool}，${effect}`)
    }
  }
  if (!opensSkills(web, 'opportunity-mining')) notes.push('BusinessWeb 的 .claude/skills/opportunity-mining 未指向入口，Claude 找不到入口')
  if (!biz) problems.push(missing)
  else {
    results.push('BizLode 在 ' + biz)
    if (!opensSkills(biz)) notes.push('BizLode 的 .claude/skills 未指向 .agents/skills，Claude 找不到研究技能')
    if (!directory(join(biz, 'private'))) problems.push('缺 private/，联系人和屏蔽词没有搬来')
    if (!exists(join(biz, 'private/contacts.md'))) notes.push('缺 private/contacts.md，联系人代号对不上真人')
    if (!wordsFrom(biz).length) problems.push('缺 private/site-blocklist.txt 或列表为空，不能发布')
    const script = '.agents/skills/biz-scan/scripts/check_leads.py'
    if (!exists(join(biz, script))) problems.push('缺 check_leads.py，不能检查线索')
    else if (available.includes('python3')) {
      const report = run(biz, 'python3', ['-I', script], 30000)
      const conclusion = report.stdout?.match(/^检查[：:]\s*(?:通过|\d+ 个问题)/m)?.[0]
      results.push('线索' + (conclusion || '检查没有返回结论'))
      if (report.status !== 0) wrong.push('线索检查没过，请在 BizLode 中运行 check_leads.py 看哪几条要改')
    }
  }
  const sync = available.includes('git') ? [
    ...syncIssues(web, 'BusinessWeb', paths, offline),
    ...(biz ? syncIssues(biz, 'BizLode', [], offline) : []),
  ] : ['缺 git，同步情况未知']
  console.log('能不能用 ' + (problems.length ? '还缺关键条件' : wrong.length ? '线索池有错，先改好' : '可以用') + '\n' + results.join('\n'))
  console.log('\n缺什么、影响什么\n' + ([...problems, ...wrong, ...notes].join('\n') || '没有缺项'))
  console.log('\n没同步的' + (offline ? '（--no-fetch 只看本地缓存）' : '') + '\n' + (sync.join('\n') || '未发现差异'))
  return problems.length ? 1 : wrong.length ? 4 : sync.length ? 3 : 0
}

function* skillFiles(dir) {
  for (const item of readdirSync(dir, { withFileTypes: true })) {
    const file = join(dir, item.name)
    if (item.isDirectory()) yield* skillFiles(file)
    else if (item.isFile()) yield file
    else throw Error('skill 里有无法扫描的链接或特殊文件')
  }
}

const strayLinks = rows => rows.filter(row => cited.includes(row.file) && badSource(row.text))
  .map(row => `${row.file}:${row.line} 的来源不在白名单里，或者类型不对`)
const citedFiles = () => cited.filter(path => exists(join(web, path)))

function privacyScan(file, words) {
  const files = new Set([
    file, ...[dataFile, method, 'src/pages/Opportunities.tsx', 'src/data/onePersonCompany.ts',
      'src/pages/OnePersonCompany.tsx', 'src/pages/LifeLab.tsx',
      'docs/superpowers/specs/2026-12-29-opportunity-mining-design.md'].map(path => join(web, path)),
    ...citedFiles().map(path => join(web, path)),
    ...skillFiles(join(web, skill)),
  ])
  const hits = new Set()
  function collect(rows) {
    const list = [...rows]
    for (const hit of [...scan(list, words), ...strayLinks(list)]) hits.add(hit)
    for (const hit of scanContacts(list.filter(row => [message, names].includes(row.file) || ours.test(row.file ?? '')), words)) hits.add(hit)
  }
  function need(...args) {
    const out = git(web, ...args)
    if (out === undefined) throw Error(`无法读取 git ${args[0]}，未完成屏蔽词检查`)
    return out
  }
  // 还没进 Git 的新文件，diff 里看不到。
  const fresh = need('ls-files', '--others', '--exclude-standard', '-z', '--', 'src', 'docs', 'scripts', 'AGENTS.md', '.agents', '.claude')
  for (const path of fresh.split('\0').filter(Boolean)) if (exists(join(web, path))) files.add(join(web, path))
  for (const path of files) collect(lines(relative(web, path), read(path)))
  // 分三层看：工作区、暂存区、每个还没推送的提交。只看最后的差异，会漏掉「先写进去、后来又删掉」的。
  // 合并提交默认不出补丁，remerge 只列合并时另外写进去的内容，不会把远端别人的改动算进来。
  // 改名也要列出全文，不然从别处改名过来的旧内容看不到。
  const patch = ['--no-renames', '--no-ext-diff', '--no-textconv', '--no-color', '--src-prefix=a/', '--dst-prefix=b/', '-U0']
  const unpushed = ['--diff-merges=remerge', 'origin/main..HEAD']
  collect(additions(need('diff', ...patch, '--')))
  collect(additions(need('diff', '--cached', ...patch, 'HEAD', '--')))
  collect(additions(need('log', '-p', '--format=', ...patch, ...unpushed, '--')))
  collect(lines(message, need('log', '--format=%B', 'origin/main..HEAD')))
  const changed = [
    fresh, need('diff', '--name-only', '-z', '--'), need('diff', '--cached', '--name-only', '-z', 'HEAD', '--'),
    need('log', '--name-only', '--format=', '-z', ...unpushed, '--'),
  ].join('\0').split('\0').map(name => name.trim()).filter(Boolean)
  collect(lines(names, [...new Set(changed)].join('\n')))
  // 网站数据的每个版本都还原成网页上的文字再查一遍。
  // 要逐个提交列：带路径的 git log 会跳过「改了又改回去」的分支，那些内容照样会推上去。
  const blob = rev => need('ls-tree', rev, '--', dataFile).split(/\s/)[2]
  const old = new Map()
  for (const id of need('rev-list', 'origin/main..HEAD').split('\n').filter(Boolean)) old.set(blob(id), id.slice(0, 9))
  old.delete(blob('origin/main'))
  old.delete(undefined)
  const texts = [[relative(web, file), read(file)], ['暂存的网站数据', need('show', `:${dataFile}`)],
    ...Array.from(old, ([sha, id]) => [`提交 ${id} 的网站数据`, need('cat-file', 'blob', sha)])]
  for (const [name, raw] of texts) {
    const rows = phrases(raw).map((text, i) => ({ file: name, line: i + 1, text }))
    if (scan(rows, words).length) hits.add(`${name}，还原转义后有屏蔽词`)
    if (scanContacts(rows, words).length) hits.add(`${name}，还原转义后像有邮箱、手机号或社交账号`)
    if (badLinks(raw)) hits.add(`${name}里有不该公开的链接`)
  }
  if ([...hits].some(hit => hit.startsWith('提交 '))) hits.add('推送会带上历史，要把上面那几个提交改掉，再改一次盖不住')
  return [...hits]
}

/** 要对账的是哪几份。推送只会带走已提交的，工作区和暂存区改对了都不算数 */
function versions(push) {
  const show = (rev, path) => git(web, 'show', `${rev}:${path}`)
  const load = (rev, name) => ({ name, raw: show(rev, dataFile) ?? '', method: show(rev, method) ?? '' })
  const head = load('HEAD', '已提交、要推送的那一份')
  if (push) return [head]
  const same = (a, b) => a.raw === b.raw && a.method === b.method
  const list = [{ name: '网站数据', raw: read(join(web, dataFile)), method: read(join(web, method)) }]
  const index = load(':0', '暂存的那一份')
  if (!same(index, head)) list.push(index)
  else if (!same(head, load('origin/main'))) list.push(head)
  return list
}

/** 返回 0、3、4，并把原因打印出来 */
function checkVersion({ name, raw, method: source }, ledger) {
  const reasons = dropReasons(source)
  if (!reasons.size) throw Error(`${name}读不到 DROP_REASONS`)
  let data
  try {
    data = JSON.parse(raw)
  } catch {
    console.error(`${name}不是有效 JSON`)
    return 4
  }
  const errors = checkPublic(data, reasons, today)
  if (errors.length) {
    console.error(`${name}：\n` + errors.join('\n'))
    return 4
  }
  const issues = ledger ? differences(data, ledger) : []
  if (issues.length) console.error(`${name}和 BizLode 没同步\n` + issues.join('\n'))
  return issues.length ? 3 : 0
}

function openLedger(biz) {
  const texts = (folder, pick) => readdirSync(join(biz, folder), { withFileTypes: true }).flatMap(pick).map(path => read(join(biz, folder, path)))
  const cards = texts('opportunities', entry => entry.isDirectory() ? [join(entry.name, 'card.md')] : [])
  const ways = texts('directions', entry => entry.name.endsWith('.md') ? [entry.name] : [])
  return readLedger(...['leads.md', 'leads-archive.md', 'contacts.yaml'].map(path => read(join(biz, path))), cards, ways)
}

function check(opts, biz) {
  const file = opts.file ? resolve(opts.file) : join(web, dataFile)
  const current = () => ({ name: '网站数据', raw: read(file), method: read(join(web, method)) })
  if (opts.public) {
    const code = checkVersion(current())
    const stray = citedFiles().flatMap(path => strayLinks([...lines(path, read(join(web, path)))]))
    if (stray.length) console.error(stray.join('\n'))
    if (!code && !stray.length) console.log('网站公开数据检查通过')
    return stray.length ? 4 : code
  }
  const words = wordsFrom(biz)
  if (!words.length) throw Error('缺 private/site-blocklist.txt 或列表为空，不能发布')
  const leaks = privacyScan(file, words)
  if (leaks.length) console.error(leaks.join('\n'))
  let ledger
  try {
    ledger = openLedger(biz)
  } catch (error) {
    if (error.code) throw error
    console.error(error.message)
    return 4
  }
  const codes = (opts.file ? [current()] : versions(opts.push)).map(version => checkVersion(version, ledger))
  if (leaks.length) codes.push(4)
  const worst = Math.max(...codes)
  if (!worst) console.log(opts.push ? '要推送的那一份与 BizLode 一致，屏蔽词检查通过' : '网站数据与 BizLode 一致，屏蔽词检查通过。推送之前再跑 check --push')
  return worst
}

// 查重：两个文件一起搜，放弃过的写明当时的理由。最后一行是回执，答复里原样贴出来。
function find(words, biz) {
  const seen = []
  const total = new Set()
  const sections = read(join(biz, 'leads.md')).split(/^(?=## )/m)
  const rows = read(join(biz, 'leads-archive.md')).split('\n')
  const has = text => words.some(word => text.toLowerCase().includes(word.toLowerCase()))
  const items = [
    ...sections.map(body => ({ id: body.match(/^## +(L-\d{3,})/)?.[1], text: body, show: body.split('\n', 1)[0].slice(3), where: '线索池' })),
    ...rows.map(row => ({ id: row.match(/^\|\s*(L-\d{3,})\s*\|/)?.[1], text: row, show: row.slice(0, 400), where: '已放弃' })),
  ]
  for (const { id, text, show, where } of items) {
    if (!id) continue
    total.add(id)
    if (!has(text)) continue
    seen.push(id)
    console.log(`[${where}] ${show}\n`)
  }
  console.log(`查重：搜「${words.join('」「')}」，对照 ${total.size} 条，命中 ${seen.length ? seen.join('、') : '0 条'}`)
  return 0
}

function worktrees(repo) {
  const list = git(repo, 'worktree', 'list', '--porcelain', '-z')
  const trees = list?.split('\0').filter(line => line.startsWith('worktree ')).map(line => line.slice(9))
  if (!trees?.length) throw Error('无法核对工作区位置，停止搬运')
  return trees
}

function transfer(opts, biz) {
  // 已经被跟踪的文件，忽略规则管不住，真名会跟着下一次提交进 Git。忽略规则在 archive.mjs 里查。
  if (git(biz, 'ls-files', '--', ':(icase)private') !== '') throw Error('private/ 里有文件已经进了 BizLode 的 Git，先移出来再搬')
  const pack = opts.command === 'pack'
  const args = ['-I', '-c', archiveProgram, opts.command, biz,
    resolve(pack ? join(opts.out, `bizlode-private-${today.replaceAll('-', '')}.tar.gz`) : opts.archive),
    ...worktrees(web), ...(pack ? worktrees(biz) : [])]
  const result = run(web, 'python3', args, 120000)
  if (result.stdout) process.stdout.write(result.stdout)
  if (result.error || !result.stdout) throw Error('无法完成搬运，请检查 python3 和目录权限')
  return result.status
}

function main() {
  const opts = parse(process.argv.slice(2))
  if (!opts) return 2
  if (opts.public) return check(opts)
  const biz = findBizLode(opts)
  if (opts.command === 'verify') return verify(biz, opts['no-fetch'])
  if (!biz) throw Error(missing)
  if (opts.command === 'check') return check(opts, biz)
  if (opts.command === 'find') return find(opts.words, biz)
  return transfer(opts, biz)
}

try {
  process.exitCode = main()
  if (process.exitCode === 2) console.error(usage)
} catch (error) {
  // 系统异常可能包含私有路径；只显示可定位的公开文件名。
  const path = error.path && relative(web, error.path)
  const name = path && !path.startsWith('..') ? path : '所需文件'
  console.error(error.code ? `读不到${name}，请检查路径或权限` : error.message)
  process.exitCode = 1
}

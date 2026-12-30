import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { badLinks, badSource, checkPublic, dropReasons } from '../.agents/skills/opportunity-mining/scripts/lib/public.mjs'
import { countTalks, differences, readLedger } from '../.agents/skills/opportunity-mining/scripts/lib/ledger.mjs'
import { additions, blocklist, scan, scanContacts } from '../.agents/skills/opportunity-mining/scripts/lib/scan.mjs'

const scripts = '.agents/skills/opportunity-mining/scripts'
const dataFile = 'src/data/opportunities.json'
const method = "export const DROP_REASONS = { small: { name: '小', text: '少' }, late: { name: '晚' } } as const"
const day = '2025-02-28'
const source = { kind: 'price', label: '公开报价', url: 'https://moges.cn/test' }
const lead = {
  id: 'L-001', status: 'digging', name: '月牙糖打包', who: '云朵商家', seen: '排队', doubt: '季节',
  go: '下单', stop: '没回音', price: { min: 3, max: 3, per: '包', note: '估算' }, sources: [source],
}
const data = {
  asOf: day, startedOn: '2024-02-29', round: 2, talks: 2,
  counts: { digging: 1, watching: 1, carded: 1, dropped: 1 },
  next: { title: '问问', how: '写信', why: '方便', noReply: '停' },
  active: [lead],
  cards: [{
    id: 'OP-001', status: 'parked', name: '云朵快递', market: 'M1', solution: 'S0',
    who: '云朵商家', found: '季节性', why: ['钱少'], restart: '涨价', sources: [],
  }],
  practice: {
    status: '没开始', what: '卖糖', why: '练习', steps: [{ name: '开店', pass: '开张' }],
    writing: '记录', review: '一周', sources: [],
  },
  droppedPicks: [{ id: 'L-004', name: '星星快递', why: '少', sources: [] }],
  lessons: [{ name: '经验', text: '先问' }], dropped: { 'L-004': 'small' },
}
const leads = `## L-001 糖（2025-02-28，待挖，明天看）
## L-002 星（2025-02-28，观察，等明天）
## L-003 云（2025-02-28，已建卡 OP-001）`
const archive = `## 已放弃
| L-004 | 星星快递 | 少 |
## 扫描记录
| 1 | 2025-02-27 | L-999 |
| 2 | 2025-02-28 | 结束 |`
const card = '---\nid: OP-001\nstatus: parked\nmarket: { level: M1, basis: [EV-001] }\nsolution: { level: S0, basis: [] }\n---\nstatus: killed'
const direction = '---\nid: DIR-01\ncreated: 2024-02-29\n---\n# 方向'
const contacts = `# - replied: true
- type: paid
  replied: true
- type: sent
  replied: true # 回复
- type: talked
  replied: false
  note: replied: true`

// CI 上没有 BizLode，只能查公开这一半；下面其他测试用假数据，这条查真正要上线的那份。
test('仓库里现在这份网站数据通过公开检查', () => {
  const cli = fileURLToPath(new URL(`../${scripts}/opportunity.mjs`, import.meta.url))
  const result = spawnSync(process.execPath, [cli, 'check', '--public'], { encoding: 'utf8' })
  assert.equal(result.status, 0, result.stderr)
})

test('公开数据按类型逐层检查必填项，放弃原因只读指定常量', () => {
  const reasons = dropReasons(method + '\nexport const OTHER = { no: {} } as const')
  assert.deepEqual([...reasons], ['small', 'late'])
  const check = value => checkPublic(value, reasons, day)
  assert.deepEqual(check(data), [])
  for (const change of [
    d => delete d.next.how, d => delete d.practice.steps[0].pass, d => delete d.active[0].price.note,
    d => delete d.cards[0].sources, d => delete d.droppedPicks[0].why, d => delete d.lessons,
    d => { d.active[0].who = ' ' }, d => { d.active[0].status = 'live' },
    d => { d.active[0].id = 'X-001' }, d => { d.active[0].sources[0].kind = 'post' },
    d => { d.cards[0].status = 'live' }, d => { d.cards[0].why = '小' }, d => { d.talks = -1 },
    d => { d.round = 0.1 }, d => { d.counts.watching = '1' }, d => { d.extra = '多余' },
    d => { d.counts.dropped++ }, d => { d.counts.digging-- }, d => delete d.cards[0].restart,
    d => { d.cards[0].market = 'M4' }, d => { d.cards[0].market = ['M1'] }, d => { d.cards[0].why = [] },
    d => { d.practice.steps = [] }, d => { d.active[0].sources[0].kind = 'official' }, d => { d.cards[0].solution = '没接触' },
    d => { d.lessons = Array(5).fill(d.lessons[0]) },
    d => { d.dropped['L-004'] = 'no' }, d => { d.droppedPicks[0].id = 'L-002' },
    d => { d.active[0].id = 'L-004' }, d => { d.droppedPicks.push(d.droppedPicks[0]) },
    d => { d.startedOn = '2023-02-29' }, d => { d.asOf = '2025-03-01' },
    d => { d.startedOn = '2025-2-2' }, d => { d.asOf = '2025-02-30' },
    d => { d.active[0].price.min = 0 }, d => { d.active[0].price.max = -1 },
    d => { d.active[0].price.max = 2 }, d => { d.active[0].price.min = '1' },
  ]) {
    const copy = structuredClone(data)
    change(copy)
    assert.ok(check(copy).length > 0, String(change))
  }
  // 新建、推进、放弃的卡都能上网站；只有搁置的才必须写什么时候重启。
  for (const status of ['candidate', 'interview', 'offer', 'prototype', 'build', 'killed']) {
    const copy = structuredClone(data)
    copy.cards[0].status = status
    delete copy.cards[0].restart
    assert.deepEqual(check(copy), [], status)
  }
  assert.deepEqual(check({ ...data, active: [], cards: [], droppedPicks: [], lessons: [] }), [])
  for (const bad of [null, [], 42, {}, { ...data, active: [null] }]) assert.ok(check(bad).length)
})

test('只许白名单 HTTPS，所有层级的文字都不能夹联系方式、内部代号和标记', () => {
  const check = value => checkPublic(value, dropReasons(method), day)
  for (const url of ['http://moges.cn', 'https://moges.cn.invalid/', 'https://moges.cn@invalid.example',
    'https://x@moges.cn/', 'https://moges.cn:8443', 'https://moges.cn/%50-12', 'javascript:void(0)', 'bad',
    // 网站在名单里，但这一页是个人帖子、问答或个人主页
    'https://juejin.cn/post/7000000000000000000', 'https://juejin.cn/user/1', 'https://juejin.cn/book/1', 'https://ask.dcloud.net.cn/question/1',
    'https://support.google.com/googleplay/android-developer/thread/1', 'https://www.woshipm.com/?p=1',
    'https://m.thepaper.cn/newsDetail_forward_1', 'https://moges.cn/a#someone']) {
    const copy = structuredClone(data)
    copy.practice.sources.push({ ...source, url })
    assert.ok(check(copy).length, url)
  }
  for (const text of ['网页走 HTTP 协议', '安卓 14 起', '优化到 25%']) {
    const copy = structuredClone(data)
    copy.cards[0].why.push(text)
    assert.deepEqual(check(copy), [], text)
  }
  for (const text of ['https://moges.cn', 'OP-001', 'DIR-02', 'L-012', '来自@moon_test', 'unicorn@example.invalid', '13900000000',
    '微信号：moon_test', 'wx:abc123', 'QQ号 000001', 'QQ号码 00 0001', '甲P-12', 'EV-012', 'private/', 'drafts/',
    '`代码`', '<em>词</em>', 'ｐｒｉｖａｔｅ／']) {
    const copy = structuredClone(data)
    copy.cards[0].why.push(text)
    assert.ok(check(copy).length, text)
  }
})

test('写在 TS 里的来源逐行查白名单，连同类型', () => {
  const row = (kind, url) => `      { kind: '${kind}', label: '某报道', url: '${url}' },`
  assert.equal(badSource(row('price', 'https://moges.cn/test')), false)
  assert.equal(badSource("  { name: '某文档', url: 'https://developer.android.com/ai' },"), false)
  assert.equal(badSource('没有链接的一行'), false)
  assert.equal(badSource(row('official', 'https://moges.cn/test')), true)
  assert.equal(badSource(row('report', 'https://juejin.cn/post/7000000000000000000')), true)
  assert.equal(badSource(row('report', 'https://m.thepaper.cn/newsDetail_forward_1')), true)
  assert.equal(badSource('export const LINKS: readonly { name: string; url: string }[] = ['), false)
  for (const line of ['// 普通注释', '//普通注释', '  // 见 docs/video-tools.md']) assert.equal(badSource(line), false, line)
  assert.equal(badSource('// 见 https://juejin.cn/post/7000000000000000000'), true)
  assert.equal(badSource(row('price', 'https://moges.cn/test').replaceAll("'", '"')), false)
  // 看不懂的写法一律不放行
  for (const line of [
    row('official', 'https://moges.cn/test').replaceAll("'", '"'),
    row('price', '//moges.cn/test'), "  { to: '//example.org/post' },", "  { href: 'https://moges.cn/test' },",
    "  { url: 'https://moges.cn/test' },", '  { url: `https://moges.cn/test` },', '  { url: LINK },',
    "  { kind: KIND, url: 'https://moges.cn/test' },", "  { kind: 'price', url: 'https://moges.cn/' + id },",
    "  { kind: 'price', url: 'https:\\/\\/moges.cn/test' },",
    row('price', 'https://moges.cn/a') + row('price', 'https://moges.cn/b'),
    "  kind: 'report',", "  url: 'https://moges.cn/test',", '  { url },', "  { ['url']: LINK },", "const url = 'ht' + 'tps:' + '/' + '/juejin.cn/post/1'",
  ]) assert.equal(badSource(line), true, line)
})

test('账本按记录计接触次数，核对数量、编号、状态、最后扫描轮次和日期', () => {
  assert.equal(countTalks('# - replied: true\n[]'), 0)
  assert.equal(countTalks('- type: paid\n- replied: false\n  type: "paid"\n- type: sent\n  replied:\n  opportunity:   # 留空'), 2)
  assert.throws(() => countTalks('replied: true'))
  for (const empty of ['', '\n', '# 模板\n#- type: sent\n']) assert.throws(() => countTalks(empty), /是空的/)
  assert.throws(() => countTalks('- typo: paid'))
  assert.throws(() => countTalks('- type: sent\n  note:\n    replied: true'), /格式不对/)
  assert.throws(() => countTalks('- type: sent\n  replied: true\n  replied: false'), /两次/)
  assert.throws(() => countTalks('- type: sent\n- date: 2026-01-01'))
  const ledger = readLedger(leads, archive, contacts, [card], ['没有日期', direction, direction.replace('2024-02-29', '2024-03-01')])
  assert.deepEqual(differences(data, ledger), [])
  for (const [patch, expected] of [
    [{ counts: { ...data.counts, watching: 0 } }, /总数.*watching/s],
    [{ counts: { ...data.counts, digging: 2, carded: 0, dropped: 2 } }, /digging.*carded.*dropped/s],
    [{ active: [{ ...lead, status: 'watching' }] }, /L-001/],
    [{ cards: [{ ...data.cards[0], status: 'killed' }] }, /OP-001/],
    [{ cards: [] }, /OP-001/], [{ dropped: { 'L-002': 'late' } }, /L-002.*L-004/s],
    [{ round: 1 }, /round/], [{ asOf: '2025-02-27' }, /asOf/], [{ talks: 3 }, /talks/],
    [{ startedOn: '2024-03-01' }, /startedOn/], [{ cards: [{ ...data.cards[0], market: 'M3' }] }, /OP-001 等级.*M3.*M1/],
  ]) assert.match(differences({ ...data, ...patch }, ledger).join('\n'), expected)
  assert.throws(() => readLedger(leads, archive, contacts, ['status: parked'], [direction]))
  assert.throws(() => readLedger(leads, archive, contacts, [card], []))
  assert.throws(() => readLedger(leads.replace('观察', '未知'), archive, contacts, [card], [direction]))
})

test('diff 只读新增行，准确报告位置并隐去屏蔽词', () => {
  const words = blocklist('# 忽略\n\n月牙糖星人\nZed星云')
  const diff = 'diff --git a/x b/x\n+++ b/x\n@@ -2 +7,2 @@\n-月牙糖星人\n+无\n+Ｚ e D 星　云\n@@ -9 +19 @@\n+月牙糖星人'
  assert.deepEqual(scan(additions(diff), words), ['x:8 第 2 个屏蔽词', 'x:19 第 1 个屏蔽词'])
  const row = text => [{ file: 'a.tsx', line: 1, text }]
  assert.equal(scan(row(`https://moges.cn/${encodeURIComponent('月牙糖星人')}`), words).length, 1)
  assert.equal(scan(row('100% 完成 %E6%9C'), words).length, 0)
  for (const text of ['写信给 moon@星云.invalid', 'a moon@nebula.invalid', '139 0000 0000']) assert.equal(scanContacts(row(text)).length, text.includes('星云') ? 0 : 1, text)
  // 不带花括号的转义固定四位，后面的 99、be 是正文；带花括号的一到六位
  const short = blocklist('a99号')
  for (const text of ['\\u006199号', '\\u{61}99号', '\\x6199号', '&#97;99号', '&#x61;99号', '\\u{000061}99号']) assert.equal(scan(row(text), short).length, 1, text)
  for (const text of ['moon\\u0040bebula.invalid', 'moon&#64;nebula.invalid', '微信 moon_test', '微信号 moon2025',
    'Co-authored-by: Moon <moon@nebula.invalid>']) assert.equal(scanContacts(row(text)).length, 1, text)
  const say = text => scanContacts([{ file: '提交说明', line: 1, text }]).length
  assert.equal(say('Co-authored-by: Moon <moon@nebula.invalid>'), 0)
  assert.equal(say('Co-authored-by: 写信 moon@nebula.invalid 或 <b@nebula.invalid>'), 1)
  for (const text of ['微信 android 端', 'src/icon@2x.png', '微信小程序 2025 年']) assert.deepEqual(scanContacts(row(text)), [], text)
  for (const url of ['https://juejin.cn/post/1', 'https\\u003a//juejin.cn/post/1', 'https:\\/\\/juejin.cn\\/post\\/1']) assert.equal(badLinks(`{"a":"${url}"}`), true, url)
  assert.equal(badLinks('{"a":"https://juejin.cn/post/1","a":"https://moges.cn/x"}'), true)
  assert.equal(badLinks('{"a":"https://moges.cn/x"}'), false)
  for (const text of ['moon\\u0040nebula.invalid', 'ｍｏｏｎ＠nebula.invalid', '１３９００００００００', '微信号：moon_test', 'noreply@anthropic.com.invalid']) assert.equal(scanContacts(row(text)).length, 1, text)
  assert.deepEqual(scanContacts([{ file: '月牙糖星人.tsx', line: 1, text: 'moon@nebula.invalid' }], words), ['文件名已隐藏:1 像邮箱、手机号或社交账号'])
  for (const text of ['git@github.com:a/b', 'noreply@anthropic.com', 'x@example.com', 'react@18.2.0', '约 13900 元']) assert.deepEqual(scanContacts(row(text)), [], text)
  assert.deepEqual(scanContacts([{ file: 'a.test.tsx', line: 1, text: 'moon@nebula.invalid' }]), [])
})

function write(path, body) {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, body)
}

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'opportunity test-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const web = join(root, 'BusinessWeb')
  const biz = join(root, 'BizLode')
  const out = join(root, 'out')
  const env = {
    ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_'))),
    HOME: root, BIZLODE_DIR: '', GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: '/dev/null', GIT_ALLOW_PROTOCOL: 'file', GIT_TERMINAL_PROMPT: '0',
  }
  const git = (cwd, ...args) => execFileSync('git', args, { cwd, env, timeout: 5000, encoding: 'utf8' }).trim()
  const commit = cwd => {
    git(cwd, 'add', '.')
    git(cwd, '-c', 'user.name=Moon', '-c', 'user.email=moon@example.invalid', 'commit', '-qm', 'fixture')
  }
  const cli = (expected, args, override = {}, cwd = web) => {
    const result = spawnSync(process.execPath, [join(cwd, scripts, 'opportunity.mjs'), ...args], {
      cwd, env: { ...env, ...override }, encoding: 'utf8', timeout: 10000,
    })
    const output = result.stdout + result.stderr
    assert.equal(result.status, expected, output)
    return output
  }
  cpSync(fileURLToPath(new URL('../' + scripts, import.meta.url)), join(web, scripts), { recursive: true })
  mkdirSync(join(web, '.claude/skills'), { recursive: true })
  symlinkSync('../../.agents/skills/opportunity-mining', join(web, '.claude/skills/opportunity-mining'))
  write(join(web, dataFile), JSON.stringify(data, null, 2))
  write(join(web, 'src/data/opportunityMethod.ts'), method)
  for (const path of ['src/pages/Opportunities.tsx', 'src/pages/LifeLab.tsx', 'src/pages/OnePersonCompany.tsx',
    'src/data/onePersonCompany.ts', 'docs/superpowers/specs/2026-12-29-opportunity-mining-design.md', 'other']) {
    write(join(web, path), '正常')
  }
  write(join(biz, 'docs/gates.md'), '规则')
  write(join(biz, 'leads.md'), leads)
  write(join(biz, 'leads-archive.md'), archive)
  write(join(biz, 'contacts.yaml'), contacts)
  write(join(biz, 'opportunities/OP-001-moon/card.md'), card)
  write(join(biz, 'directions/DIR-01.md'), direction)
  write(join(biz, '.agents/skills/biz-scan/scripts/check_leads.py'), 'print("检查：通过")')
  mkdirSync(join(biz, '.claude'))
  symlinkSync('../.agents/skills', join(biz, '.claude/skills'))
  write(join(biz, '.gitignore'), 'private/\n')
  write(join(biz, 'private/contacts.md'), '月牙糖星人')
  write(join(biz, 'private/site-blocklist.txt'), '# 示例\n月牙糖星人\nZed星云')
  for (const dir of [web, biz]) {
    git(dir, 'init', '-q', '-b', 'main')
    git(dir, 'remote', 'add', 'origin', dir === biz ? 'git@github.com:TurboSnails/BizLode.git' : 'https://example.invalid/web')
    commit(dir)
    git(dir, 'update-ref', 'refs/remotes/origin/main', 'HEAD')
  }
  return { web, biz, root, out, cli, git, commit }
}

test('用法错误返回 2，公开检查独立，完整检查区分缺失、落后和不合格', t => {
  const { cli, web, root, biz } = fixture(t)
  for (const args of [[], ['bad'], ['pack'], ['unpack'], ['verify', '--file'], ['check', '--file'],
    ['check', '--public', '--public'], ['check', '--push', '--public'], ['check', '--push', '--file', 'x'], ['pack', '--out', '--bizlode']]) {
    assert.match(cli(2, args), /用法/)
  }
  cli(0, ['check', '--public'], { BIZLODE_DIR: web })
  cli(0, ['check'])
  const file = join(root, 'copy.json')
  write(file, JSON.stringify({ ...data, round: 1 }))
  assert.match(cli(3, ['check', '--file', file]), /round.*1.*2/)
  write(file, '{')
  cli(4, ['check', '--public', '--file', file])
  write(file, JSON.stringify({ ...data, talks: -1 }))
  cli(4, ['check', '--file', file])
  rmSync(join(biz, 'private/site-blocklist.txt'))
  assert.match(cli(1, ['check']), /site-blocklist/)
})

test('完整检查扫描固定文件、skill、两个 diff 和自定义数据，命中不回显', t => {
  const { cli, web, commit, root } = fixture(t)
  const file = join(root, 'copy.json')
  const word = 'Ｚ e Ｄ 星 云'
  write(file, JSON.stringify({ ...data, lessons: [{ name: '一', text: word }] }))
  write(join(web, 'committed'), '内容\n' + word)
  commit(web)
  write(join(web, 'other'), '月牙 糖星人')
  const paths = [dataFile, 'src/data/opportunityMethod.ts', 'src/pages/Opportunities.tsx', 'src/pages/LifeLab.tsx',
    'src/pages/OnePersonCompany.tsx', 'src/data/onePersonCompany.ts',
    'docs/superpowers/specs/2026-12-29-opportunity-mining-design.md', '.agents/skills/opportunity-mining/references/abc.md']
  for (const path of paths) write(join(web, path), path.endsWith('Method.ts') ? method + ' // ' + word : word)
  const result = cli(4, ['check', '--file', file])
  for (const path of paths) assert.ok(result.includes(path + ':1'), result)
  assert.match(result, /committed:2 第 2 个屏蔽词/)
  assert.match(result, /other:1 第 1 个屏蔽词/)
  assert.match(result, /copy.json:1/)
  assert.doesNotMatch(result, /星|糖|Zed|Ｚ/i)
})

test('提交前后都查得到：没进 Git 的新文件、暂存的旧版本、提交后又删掉的、提交说明', t => {
  const { cli, web, git, commit } = fixture(t)
  const page = join(web, 'src/pages/Opportunities.test.tsx')
  write(page, '月牙糖星人')
  assert.match(cli(4, ['check']), /Opportunities\.test\.tsx:1/)
  git(web, 'add', page)
  write(page, '干净了')
  assert.match(cli(4, ['check']), /Opportunities\.test\.tsx:1/)
  git(web, 'add', page)
  cli(0, ['check'])

  const dirty = join(web, dataFile)
  const clean = readFileSync(dirty)
  write(dirty, JSON.stringify({ ...data, talks: -1 }))
  git(web, 'add', dirty)
  write(dirty, clean)
  assert.match(cli(4, ['check']), /暂存的那一份/)
  git(web, 'add', dirty)

  write(join(web, 'src/pages/Opportunities.tsx'), '写信 moon@nebula.invalid')
  assert.match(cli(4, ['check']), /Opportunities\.tsx:1 像邮箱/)
  write(join(web, 'src/pages/Opportunities.tsx'), '正常')

  write(page, '月牙糖星人')
  commit(web)
  write(page, '干净了')
  commit(web)
  assert.match(cli(4, ['check']), /Opportunities\.test\.tsx:1/)
  git(web, 'update-ref', 'refs/remotes/origin/main', 'HEAD')
  cli(0, ['check'])
  const say = (...text) => git(web, '-c', 'user.name=Moon', '-c', 'user.email=moon@example.invalid', 'commit', '-qm', ...text, '--allow-empty')
  say('感谢月牙糖星人')
  assert.match(cli(4, ['check']), /提交说明:1/)
  git(web, 'reset', '-q', '--hard', 'origin/main')
  say('写信 moon@nebula.invalid')
  assert.match(cli(4, ['check']), /提交说明:1 像邮箱/)
})

test('合并时写进去的、历史版本里的个人链接、文件名，都查得到', t => {
  const { cli, web, git, commit } = fixture(t)
  const as = ['-c', 'user.name=Moon', '-c', 'user.email=moon@example.invalid']
  git(web, 'checkout', '-q', '-b', 'side')
  write(join(web, 'side'), '旁支')
  commit(web)
  git(web, 'checkout', '-q', 'main')
  git(web, ...as, 'merge', '-q', '--no-ff', '--no-commit', 'side')
  write(join(web, 'src/data/siteUpdates.ts'), '月牙糖星人')
  commit(web)
  assert.match(cli(4, ['check']), /siteUpdates\.ts:1/)
  git(web, 'reset', '-q', '--hard', 'origin/main')

  const file = join(web, dataFile)
  const clean = readFileSync(file)
  write(file, JSON.stringify({ ...data, practice: { ...data.practice, sources: [{ ...source, url: 'https://juejin.cn/post/1' }] } }))
  commit(web)
  write(file, clean)
  commit(web)
  assert.match(cli(4, ['check']), /提交 \w+ 的网站数据里有不该公开的链接/)
  git(web, 'reset', '-q', '--hard', 'origin/main')

  // 分支上加了又删，合回来以后这个文件看不出变化，那两个提交照样会推上去
  git(web, 'checkout', '-q', '-B', 'side')
  write(file, readFileSync(file, 'utf8').replace('https://moges.cn/test', 'https\\u003a//juejin.cn/post/1'))
  commit(web)
  write(file, clean)
  write(join(web, 'side'), '旁支')
  commit(web)
  git(web, 'checkout', '-q', 'main')
  write(join(web, 'main'), '主线')
  commit(web)
  git(web, ...as, 'merge', '-q', '--no-ff', '-m', '合并', 'side')
  assert.equal(git(web, 'log', '--format=%h', 'origin/main..HEAD', '--', dataFile), '')
  for (const args of [['check'], ['check', '--push']]) {
    const merged = cli(4, args)
    assert.match(merged, /提交 \w+ 的网站数据里有不该公开的链接/)
    assert.match(merged, /推送会带上历史/)
  }
  git(web, 'reset', '-q', '--hard', 'origin/main')

  // 换行拆开的词，网页上会连在一起；只有还原 JSON 才看得出来
  write(file, JSON.stringify({ ...data, lessons: [{ name: '经验', text: '月牙\n糖星人' }] }))
  assert.match(cli(4, ['check']), /src\/data\/opportunities\.json，还原转义后有屏蔽词/)
  write(file, clean)

  write(join(web, 'src/pages/moon@nebula.invalid.tsx'), '正常')
  const mail = cli(4, ['check'])
  assert.match(mail, /改动的文件名:1 像邮箱/)
  assert.doesNotMatch(mail, /nebula/)
  rmSync(join(web, 'src/pages/moon@nebula.invalid.tsx'))

  write(join(web, 'src/pages/月牙糖星人.tsx'), '正常')
  const named = cli(4, ['check'])
  assert.match(named, /改动的文件名:1/)
  assert.doesNotMatch(named, /糖/)
  commit(web)
  assert.match(cli(4, ['check']), /改动的文件名:1/)
})

test('蓝图、人生决定、双线发展的来源也查白名单，公开检查和历史提交都拦得住', t => {
  const { cli, web, git, commit } = fixture(t)
  const page = join(web, 'src/data/toolBlueprints.ts')
  write(page, "export const A = { kind: 'price', label: '报价', url: 'https://moges.cn/a' }")
  cli(0, ['check', '--public'])
  cli(0, ['check'])
  write(page, "\nexport const A = { kind: 'report', label: '帖子', url: 'https://juejin.cn/post/7000000000000000000' }")
  for (const args of [['check', '--public'], ['check']]) assert.match(cli(4, args), /toolBlueprints\.ts:2 的来源不在白名单里/)
  commit(web)
  write(page, '干净')
  commit(web)
  cli(0, ['check', '--public'])
  assert.match(cli(4, ['check', '--push']), /toolBlueprints\.ts:2 的来源不在白名单里/)
  git(web, 'reset', '-q', '--hard', 'origin/main')
  cli(0, ['check', '--push'])
  // 旧内容改个名就变成蓝图，也要整份重查
  write(join(web, 'src/data/old.ts'), "export const A = { kind: 'report', label: '帖子', url: 'https://juejin.cn/post/7000000000000000000' }\n".repeat(9))
  commit(web)
  git(web, 'update-ref', 'refs/remotes/origin/main', 'HEAD')
  git(web, 'mv', 'src/data/old.ts', 'src/data/toolBlueprints.ts')
  commit(web)
  git(web, 'mv', 'src/data/toolBlueprints.ts', 'src/data/old.ts')
  commit(web)
  assert.match(cli(4, ['check', '--push']), /toolBlueprints\.ts:1 的来源不在白名单里/)
})

test('会被公开的那一份单独和 BizLode 对账，工作区改对了也不放行', t => {
  const { cli, web, git, commit } = fixture(t)
  const file = join(web, dataFile)
  const clean = readFileSync(file)
  for (const wrong of [{ round: 1 }, { talks: 0 }, { cards: [{ ...data.cards[0], status: 'killed' }] }]) {
    write(file, JSON.stringify({ ...data, ...wrong }))
    git(web, 'add', file)
    write(file, clean)
    assert.match(cli(3, ['check']), /暂存的那一份和 BizLode 没同步/)
  }
  write(file, '')
  git(web, 'add', file)
  write(file, clean)
  assert.match(cli(4, ['check']), /暂存的那一份不是有效 JSON/)
  write(file, JSON.stringify({ ...data, talks: 0 }))
  commit(web)
  write(file, clean)
  assert.match(cli(3, ['check']), /已提交、要推送的那一份/)
  // 改对了但还没提交：可以提交，不可以推送
  git(web, 'add', file)
  assert.match(cli(0, ['check']), /推送之前再跑 check --push/)
  assert.match(cli(3, ['check', '--push']), /已提交、要推送的那一份和 BizLode 没同步/)
  commit(web)
  cli(0, ['check'])
  cli(0, ['check', '--push'])
  // 反过来，已提交的是对的，手上正改着别的，不耽误推送
  write(file, JSON.stringify({ ...data, talks: 0 }))
  cli(3, ['check'])
  cli(0, ['check', '--push'])
})

test('find 同时搜线索池和已放弃，给出理由和回执', t => {
  const { cli } = fixture(t)
  const hit = cli(0, ['find', '星', 'ABC'])
  assert.match(hit, /\[线索池\] L-002 星/)
  assert.match(hit, /\[已放弃\] \| L-004 \| 星星快递 \| 少/)
  assert.match(hit, /查重：搜「星」「ABC」，对照 4 条，命中 L-002、L-004\n$/)
  assert.match(cli(0, ['find', '结束']), /命中 0 条/)
  assert.match(cli(2, ['find']), /用法/)
  assert.match(cli(1, ['find', '星', '--bizlode', '/nowhere']), /找不到/)
})

test('verify 能从 worktree 找到主检出同级仓库，筛路径，区分离线和未同步', t => {
  const { cli, root, web, biz, git, commit } = fixture(t)
  const verify = ['verify', '--no-fetch']
  const worktree = join(root, 'nested', 'wt')
  git(web, 'worktree', 'add', '-q', '--detach', worktree)
  assert.match(cli(0, verify, {}, worktree), /检查：通过/)
  const bin = join(root, 'bin')
  mkdirSync(bin)
  const gitPath = process.env.PATH.split(delimiter).map(p => join(p, 'git')).find(existsSync)
  symlinkSync(gitPath, join(bin, 'git'))
  const limited = cli(1, verify, { PATH: bin })
  assert.match(limited, /缺 python3/)
  assert.match(limited, /缺 gh/)
  assert.match(limited, /缺 claude.*交叉核对/)
  assert.match(limited, /缺 codex.*交叉核对/)
  assert.match(cli(3, ['verify']), /没连上，远端情况未知/)
  git(biz, 'remote', 'set-url', 'origin', 'https://github.com/TurboSnails/BizLode')
  write(join(web, 'unrelated'), '忽略')
  commit(web)
  write(join(web, 'unrelated'), '忽略2')
  const checker = join(biz, '.agents/skills/biz-scan/scripts/check_leads.py')
  write(checker, 'print("检查：2 个问题")\nraise SystemExit(1)')
  assert.match(cli(4, verify, { BIZLODE_DIR: biz }), /线索池有错.*2 个问题.*线索检查没过/s)
  write(checker, 'print("检查：通过")')
  write(join(web, 'src/data/onePersonCompany.ts'), '改了')
  assert.match(cli(3, verify, { BIZLODE_DIR: biz }), /没提交 src\/data\/onePersonCompany\.ts/)
  write(join(web, 'src/data/onePersonCompany.ts'), '正常')
  assert.doesNotMatch(cli(0, verify, { BIZLODE_DIR: biz }), /unrelated/)
  write(join(web, dataFile), '变了')
  commit(web)
  write(join(web, 'src/pages/Opportunities.test.tsx'), '新')
  const prev = git(biz, 'rev-parse', 'HEAD')
  write(join(biz, 'changes'), '更新')
  commit(biz)
  git(biz, 'update-ref', 'refs/remotes/origin/main', 'HEAD')
  git(biz, 'checkout', '-q', '--detach', prev)
  write(join(biz, 'notes'), '新')
  const result = cli(3, [...verify, '--bizlode', biz], { BIZLODE_DIR: web })
  assert.match(result, /BusinessWeb 没提交 src\/pages\/Opportunities.test.tsx/)
  assert.doesNotMatch(result, /unrelated/)
  assert.match(result, /BusinessWeb 没推送/)
  assert.match(result, /BizLode 没拉取/)
  assert.match(result, /BizLode 没提交 notes/)
  rmSync(join(biz, 'private'), { recursive: true })
  unlinkSync(join(biz, '.claude/skills'))
  symlinkSync('../docs', join(biz, '.claude/skills'))
  const missing = cli(1, verify)
  assert.match(missing, /private\/contacts.md/)
  assert.match(missing, /site-blocklist/)
  assert.match(missing, /\.claude\/skills/)
  assert.match(missing, /没拉取/)
  assert.match(cli(1, verify, { PATH: root }), /缺 git.*缺 python3/s)
  git(biz, 'remote', 'set-url', 'origin', 'https://github.com/TurboSnails/BizLode.fake')
  assert.match(cli(1, verify), /git clone/)
})

function pack(fx) {
  const { cli, out } = fx
  assert.match(cli(0, ['pack', '--out', out]), /真名.*隔空投送.*U 盘.*网盘.*聊天软件.*删掉/)
  const [file] = readdirSync(out)
  assert.match(file, /^bizlode-private-\d{8}\.tar\.gz$/)
  const path = join(out, file)
  assert.equal(statSync(path).mode & 0o777, 0o600)
  return path
}

test('pack 拒绝仓库、其他工作区及软链，包不覆盖，unpack 按清单恢复并跳过相同文件', t => {
  const fx = fixture(t)
  const { cli, web, biz, root, out, git } = fx
  const other = join(root, 'other')
  git(biz, 'worktree', 'add', '-q', '--detach', other)
  symlinkSync(web, join(root, 'link'))
  for (const dir of [web, biz, other, join(root, 'link')]) {
    cli(2, ['pack', '--out', join(dir, 'missing', 'sub')])
    assert.equal(existsSync(join(dir, 'missing')), false)
  }
  write(join(biz, 'private/子目录/a.bin'), Buffer.from([0, 255, 10]))
  const file = pack(fx)
  const bytes = readFileSync(file)
  cli(4, ['pack', '--out', out])
  assert.deepEqual(readFileSync(file), bytes)
  rmSync(join(biz, 'private'), { recursive: true })
  cli(0, ['unpack', file])
  assert.equal(readFileSync(join(biz, 'private/contacts.md'), 'utf8'), '月牙糖星人')
  assert.deepEqual(readFileSync(join(biz, 'private/子目录/a.bin')), Buffer.from([0, 255, 10]))
  assert.match(cli(0, ['unpack', file]), /跳过相同文件 3/)
})

test('读不了的目录让打包失败；公开仓库里的、没被忽略的 private/ 都不许搬', { skip: process.getuid?.() === 0 }, t => {
  const fx = fixture(t)
  const { cli, web, biz, root, out } = fx
  const locked = join(biz, 'private/锁住')
  write(join(locked, 'a.md'), '云')
  chmodSync(locked, 0)
  t.after(() => existsSync(locked) && chmodSync(locked, 0o700))
  cli(4, ['pack', '--out', out])
  assert.deepEqual(existsSync(out) ? readdirSync(out) : [], [])
  chmodSync(locked, 0o700)
  const file = pack(fx)

  const nested = join(web, 'BizLode')
  cpSync(biz, nested, { recursive: true, verbatimSymlinks: true })
  rmSync(join(nested, 'private'), { recursive: true })
  assert.match(cli(2, ['unpack', file, '--bizlode', nested]), /公开仓库/)
  assert.equal(existsSync(join(nested, 'private')), false)

  // 只忽略里面的文件，不忽略目录本身：根目录或包里自带的规则都能把文件重新放出来
  const packed = join(biz, 'private/.gitignore')
  write(packed, '!contacts.md\n')
  const loose = pack({ cli, out: join(root, 'loose') })
  rmSync(join(biz, 'private'), { recursive: true })
  for (const rules of ['private/*\n', 'private/*\n!private/contacts.md\n', '']) {
    write(join(biz, '.gitignore'), rules)
    assert.match(cli(1, ['unpack', loose]), /没有挡住整个 private/, rules)
    assert.equal(existsSync(join(biz, 'private')), false)
  }
  write(join(biz, '.gitignore'), 'private/\n')
  cli(0, ['unpack', loose])
  assert.equal(fx.git(biz, 'ls-files', '--others', '--exclude-standard', '--', 'private'), '')
  const temp = join(web, 'temp')
  mkdirSync(temp)
  assert.match(cli(2, ['unpack', file], { TMPDIR: temp }), /临时目录在公开仓库里/)
  assert.deepEqual(readdirSync(temp), [])
  const tree = join(biz, 'private/网站')
  fx.git(web, 'worktree', 'add', '-q', '--detach', tree)
  assert.match(cli(2, ['unpack', file]), /套在一起/)
  fx.git(web, 'worktree', 'remove', '--force', tree)
  // Mac 默认不分大小写，换个拼写还是同一个目录
  if (existsSync(join(biz, 'PRIVATE'))) {
    const alias = join(biz, 'PRIVATE/子目录')
    fx.git(web, 'worktree', 'add', '-q', '--detach', alias)
    const before = readdirSync(alias)
    assert.match(cli(2, ['unpack', file]), /套在一起/)
    assert.deepEqual(readdirSync(alias), before)
    fx.git(web, 'worktree', 'remove', '--force', alias)
  }

  write(join(biz, '.gitignore'), '')
  assert.match(cli(1, ['pack', '--out', join(root, 'out2')]), /没有挡住整个 private/)
  fx.git(biz, 'add', 'private/contacts.md')
  write(join(biz, '.gitignore'), 'private/\n')
  assert.match(cli(1, ['pack', '--out', join(root, 'out2')]), /已经进了 BizLode 的 Git/)
  assert.match(cli(1, ['unpack', file]), /已经进了 BizLode 的 Git/)
})

test('unpack 篡改一个字节、清单不符或含危险条目均不写入，任何已有冲突整包停下', t => {
  const fx = fixture(t)
  const { cli, root, biz } = fx
  const file = pack(fx)
  const existing = join(biz, 'private/site-blocklist.txt')
  const absent = join(biz, 'private/contacts.md')
  rmSync(absent)
  write(existing, '不同')
  assert.match(cli(4, ['unpack', file]), /site-blocklist.txt/)
  assert.equal(readFileSync(existing, 'utf8'), '不同')
  assert.equal(existsSync(absent), false)
  rmSync(existing)
  symlinkSync(join(root, 'should-not-exist'), existing)
  cli(4, ['unpack', file])
  assert.equal(existsSync(absent), false)
  unlinkSync(existing)
  const corrupt = join(root, 'bad.tar.gz')
  const bytes = readFileSync(file)
  // 改 gzip 末尾的校验码：正文里有少数字节翻了也解得出一样的内容，那样测试会时灵时不灵。
  bytes[bytes.length - 8] ^= 1
  write(corrupt, bytes)
  cli(4, ['unpack', corrupt])
  assert.equal(existsSync(absent), false)
  for (const mode of ['hash', 'absolute', 'traversal', 'link', 'hardlink']) {
    execFileSync('python3', ['-I', '-c', `
import io, sys, tarfile
source, target, mode = sys.argv[1:]
with tarfile.open(source) as before, tarfile.open(target, 'w:gz') as after:
    for item in before:
        body = before.extractfile(item).read()
        if item.name.endswith('contacts.md'):
            if mode == 'hash': body = b'X' + body[1:]
            if mode == 'absolute': item.name = target + '.leak'
            if mode == 'traversal': item.name = 'private/../escape'
            if mode in ('link', 'hardlink'):
                item.type = tarfile.SYMTYPE if mode == 'link' else tarfile.LNKTYPE
                item.linkname = target
                item.size = 0
        after.addfile(item, io.BytesIO(body))
`, file, corrupt, mode], { timeout: 5000 })
    const result = cli(4, ['unpack', corrupt])
    assert.match(result, mode === 'hash' ? /SHA-256/ : /不安全路径/)
    assert.deepEqual(readdirSync(join(biz, 'private')), [])
    assert.equal(existsSync(corrupt + '.leak'), false)
  }
})

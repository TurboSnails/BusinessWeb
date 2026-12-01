// 数据工作流提交前的「部署预算」闸门：暂存区里的改动如果只是生成时间戳（generatedAt、fetchedAt 等）在变，就不提交。
// 为什么：每次推 main 都触发一次 Vercel 部署（被 Ignored Build Step 取消的也算额度，Hobby 每天 100 次），
// 2026-11-27 至 12-01 机器人数据提交里约 14% 只改了时间戳（cn-market、jixing、market-mood 最多）。规则与预算见 docs/data-maintenance.md「部署预算」。
//
// 心跳：只改时间戳时，若旧时间戳已超过 --heartbeat-hours（默认 20 小时）仍提交一次，
// 让依赖 generatedAt / fetchedAt 判「N 天未更新」的页面与巡检（财报前瞻 sources[].fetchedAt 3 天阈值）不会误报。
//
// 用法（在 git add 之后）：
//   gate=0; node scripts/data-commit-gate.mjs || gate=$?
//   if [ "$gate" = 10 ]; then git reset -q; echo "changed=false" >> "$GITHUB_OUTPUT"; exit 0; fi
// 退出码：0 提交（有实质变化、心跳到期或无法判断）；10 跳过（只有时间戳变化且心跳未到期）；其他 = 脚本出错，按提交处理（宁可多部署，不丢数据）。
import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export const VOLATILE_KEYS = new Set(['generatedAt', 'updatedAt', 'fetchedAt', 'checkedAt', 'capturedAt'])
export const SKIP_EXIT = 10

/** 两个已解析的 JSON 值之间的差异：返回 { meaningful, stamps: [[old, new]] }。只在 VOLATILE_KEYS 键上的字符串变化算时间戳。 */
export function diffJson(a, b, out = { meaningful: false, stamps: [] }, key = null) {
  if (out.meaningful) return out
  const isObj = v => v !== null && typeof v === 'object'
  if (!isObj(a) || !isObj(b) || Array.isArray(a) !== Array.isArray(b)) {
    if (JSON.stringify(a) === JSON.stringify(b)) return out
    if (key !== null && VOLATILE_KEYS.has(key) && typeof a === 'string' && typeof b === 'string') out.stamps.push([a, b])
    else out.meaningful = true
    return out
  }
  if (Array.isArray(a)) {
    if (a.length !== b.length) { out.meaningful = true; return out }
    for (let i = 0; i < a.length && !out.meaningful; i++) diffJson(a[i], b[i], out, null)
    return out
  }
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (out.meaningful) break
    if (!(k in a) || !(k in b)) { out.meaningful = true; break }
    diffJson(a[k], b[k], out, k)
  }
  return out
}

/**
 * changes: [{ path, status, before, after }]（status 取 git diff --name-status 的首字母；before/after 为文本，取不到为 null）。
 * 返回 { commit: boolean, reason }。
 */
export function judgeStaged(changes, { now = Date.now(), heartbeatHours = 20 } = {}) {
  if (!changes.length) return { commit: false, reason: '暂存区没有改动' }
  const stamps = []
  for (const c of changes) {
    if (c.status !== 'M') return { commit: true, reason: `${c.path} 新增/删除/改名（${c.status}）` }
    if (!c.path.endsWith('.json')) return { commit: true, reason: `${c.path} 不是 JSON` }
    let before, after
    try { before = JSON.parse(c.before); after = JSON.parse(c.after) } catch { return { commit: true, reason: `${c.path} 解析失败` } }
    const d = diffJson(before, after)
    if (d.meaningful) return { commit: true, reason: `${c.path} 有实质变化` }
    stamps.push(...d.stamps)
  }
  if (!stamps.length) return { commit: true, reason: '文本有变化但 JSON 内容相同（格式变化），照常提交' }
  const limit = heartbeatHours * 3_600_000
  for (const [old] of stamps) {
    const t = Date.parse(old)
    if (Number.isNaN(t)) return { commit: true, reason: `旧时间戳 ${old} 无法解析` }
    if (now - t >= limit) return { commit: true, reason: `只改时间戳，但旧时间戳 ${old} 已超过 ${heartbeatHours} 小时（心跳提交）` }
  }
  return { commit: false, reason: `只改了 ${stamps.length} 处时间戳（${[...VOLATILE_KEYS].join('/')}），且都在 ${heartbeatHours} 小时内，跳过提交` }
}

const git = (args, cwd) => execFileSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 1 << 30, stdio: ['ignore', 'pipe', 'ignore'] })
const tryGit = (args, cwd) => { try { return git(args, cwd) } catch { return null } }

/** 读暂存区相对 HEAD 的改动 */
export function readStaged(cwd = process.cwd()) {
  const lines = git(['diff', '--cached', '--name-status', '--no-renames', '-z'], cwd).split('\0').filter(Boolean)
  const out = []
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const status = lines[i][0], path = lines[i + 1]
    out.push({ path, status, before: status === 'A' ? null : tryGit(['show', `HEAD:${path}`], cwd), after: status === 'D' ? null : tryGit(['show', `:${path}`], cwd) })
  }
  return out
}

function main() {
  const argv = process.argv.slice(2)
  const opt = name => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : undefined }
  const heartbeatHours = Number(opt('--heartbeat-hours') ?? 20)
  const now = opt('--now') ? Date.parse(opt('--now')) : Date.now()
  const result = judgeStaged(readStaged(), { now, heartbeatHours })
  console.log(`data-commit-gate: ${result.commit ? '提交' : '跳过'} —— ${result.reason}`)
  process.exit(result.commit ? 0 : SKIP_EXIT)
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main()

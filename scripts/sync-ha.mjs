// Keep user customizations in the shared hub. Only link the HA command surface.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { sync } from '../.agents/skills/sync-skills/scripts/sync-skills.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const source = path.join(root, '.agents/skills')
const hub = path.join(os.homedir(), '.agents/skills')
const rows = JSON.parse(fs.readFileSync(path.join(root, 'src/data/haSkills.json'), 'utf8')).filter(r => !r.local)
const args = process.argv.slice(2)
if (args.some(a => a !== '--apply' && a !== '--update-commands')) {
  throw new Error('Usage: npm run skills:sync -- [--apply] [--update-commands]')
}
execFileSync('python3', ['-I', path.join(root, 'scripts/ha-skills.py')], { stdio: 'inherit' })
const apply = args.includes('--apply')
const aliases = ['ha', ...rows.map(r => r.command)]
const jobs = [
  { from: source, only: rows.map(r => r.source), noLink: true },
  { from: path.join(root, 'agent-skills/skills'), only: ['grilling', 'tdd', 'setup-matt-pocock-skills'], noLink: true },
  { from: source, only: aliases, allInstalled: true },
]
const errors = []
function matchesSkill(entry, name) {
  const file = path.join(entry, 'SKILL.md')
  if (!fs.lstatSync(file, { throwIfNoEntry: false })?.isFile()) return false
  const header = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(fs.readFileSync(file, 'utf8'))?.[1]
  return header?.match(/^name:[ \t]*['"]?([a-z0-9-]+)['"]?[ \t]*\r?$/m)?.[1] === name
}
for (const job of jobs) {
  for (const name of job.only) {
    if (!matchesSkill(path.join(job.from, name), name)) throw new Error(`HA 依赖不匹配 ${name}`)
    const entry = path.join(hub, name)
    const st = fs.lstatSync(entry, { throwIfNoEntry: false })
    if (st && (!st.isDirectory() || !matchesSkill(entry, name))) errors.push(entry)
  }
  if (errors.length) break
  const r = sync(job)
  if (r.added.length + r.unchanged.length + r.updated.length !== job.only.length) {
    throw new Error('HA 依赖不完整，请先检查技能目录')
  }
  if (job.noLink) {
    if (r.updated.length) {
      console.log('保留已有本机版本', r.updated.join(', '))
      const from = job.from === source ? '' : ' --from agent-skills/skills'
      console.log(`单独升级可先预览：node .agents/skills/sync-skills/scripts/sync-skills.mjs${from} --only ${r.updated[0]} --no-link`)
    }
    // An empty --only means *all* in the general-purpose sync command.
    job.only = r.added
  } else {
    errors.push(...r.conflicts)
    if (r.updated.length && !args.includes('--update-commands')) {
      errors.push(...r.updated.map(n => path.join(hub, n)))
      console.log('快捷命令有差异。核对后可用 --update-commands 备份并更新这些命令。')
    }
    console.log(`目标目录 ${r.agentDirs.length} 个，新增链接 ${r.linked.length}，已连接 ${r.linkOk.length}`)
    console.log('更新命令', r.updated.join(', ') || '无')
  }
  if (r.added.length) console.log('新增', r.added.join(', '))
}
if (errors.length) throw new Error('以下路径有冲突，没有写入\n' + errors.join('\n'))
if (apply) {
  for (const job of jobs) {
    if (!job.only.length) continue
    const result = sync({ ...job, apply: true })
    if (result.backup) console.log('旧命令已备份至', result.backup)
    if (result.conflicts.length) throw new Error(result.conflicts.join('\n'))
  }
  const check = sync(jobs[2])
  if (check.updated.length || check.added.length || check.conflicts.length || check.linked.length) {
    throw new Error('分发复查失败，请重新预览')
  }
  console.log(`复查通过，${check.linkOk.length} 个快捷命令链接均指向中心库`)
} else {
  console.log('仅预览。加 --apply 执行。')
}

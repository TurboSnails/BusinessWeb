// 只能在定时器新建的临时工作树中采集。采集状态只留在本机，不进入公开数据。
import { spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const jobs = [
  { id: 'cycle', script: 'market-cycle-local-szse', label: '深交所成交额与融资占比', paths: ['public/data/market-cycle-auto.json', 'public/data/market-cycle-report.json'] },
  { id: 'ths', script: 'ths-etf', label: 'ETF 资金深交所份额', paths: ['public/data/ths-tab-etf.json', 'data-raw/ths-tab-etf'] },
  { id: 'ratings', script: 'us-analyst-ratings', label: '美股评级变动', paths: ['public/data/us-analyst-ratings.json'] },
  { id: 'silver', script: 'silver-physical', label: '白银实物市场', paths: ['public/data/silver-physical.json'] },
]

function read(path) {
  try { return JSON.parse(readFileSync(path, 'utf8')) } catch { return null }
}

// 深交所只负责四个源，其他源沿用的告警不能算作本次失败。
export function grade(id, exit, file, previous) {
  if (exit !== 0 || !/^\d{4}-\d{2}-\d{2}$/.test(file?.asOf) || (previous && file.asOf < previous)) return 'failed'
  if (!['complete', 'partial'].includes(file.status) || !Number.isFinite(Date.parse(file.asOf))
      || new Date(file.asOf).toISOString().slice(0, 10) !== file.asOf) return 'failed'
  if (id === 'cycle') {
    if (!Array.isArray(file.issues)) return 'failed'
    return file.issues.some(i => /^(cn-funding|cn-turnover|margin|szse-etf):/.test(i)) ? 'partial' : 'ok'
  }
  if (id === 'ths' && (file.exchanges?.szse?.status !== 'ok' || file.exchanges.szse.source !== 'szse')) return 'partial'
  return file.status === 'partial' ? 'partial' : 'ok'
}

function run(cmd, args, options = {}) {
  const result = spawnSync(cmd, args, { stdio: 'inherit', ...options })
  if (result.error) throw result.error
  return result.status ?? 1
}

function git(...args) {
  if (run('git', args)) throw new Error('git ' + args[0] + ' 未成功')
}

export function collect(job, prior, { sample, stage, sleep }) {
  let best
  for (let attempt = 1; attempt <= 2; attempt++) {
    const { code, file } = sample(job)
    const status = grade(job.id, code, file, best?.asOf ?? prior)
    if (status !== 'failed') {
      stage(job)
      best = { status, asOf: file.asOf }
    }
    if (status === 'ok' || attempt === 2) {
      return { ...(best ?? { status: 'failed', asOf: prior ?? null }), attempts: attempt }
    }
    sleep()
  }
}

export function record(state, id, result, previous) {
  const failures = result.status === 'ok' ? 0 : (previous?.sources?.[id]?.failures ?? 0) + 1
  state.sources[id] = { ...result, failures }
  return failures
}

function store(path, data) {
  mkdirSync(dirname(path), { recursive: true })
  const temp = path + '.' + process.pid + '.tmp'
  writeFileSync(temp, JSON.stringify(data, null, 2) + '\n', { mode: 0o600 })
  renameSync(temp, path)
}

export function publish(send, rebase) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    if (send()) return 'pushed'
    if (attempt < 3 && !rebase()) break
  }
  throw new Error('推送未成功，未强制覆盖远端')
}

// 只在本次运行的临时工作树内清理本任务的白名单路径，避免失败时生成的存档污染重试。
function restoreJob(job, resetIndex = false) {
  git('restore', ...(resetIndex ? ['--staged'] : []), '--worktree', '--', ...job.paths)
  git('clean', '-qfdx', '--', ...job.paths)
}

const identity = ['-c', 'user.name=szse-local-bot', '-c', 'user.email=szse-local-bot@users.noreply.github.com']

function main(path) {
  if (!path || process.cwd() !== process.env.SZSE_TEMP_TREE || !/\/refresh\.[a-z0-9]+\/tree$/i.test(process.cwd())) throw new Error('必须由本机定时脚本在临时工作树启动')
  const previous = read(path)
  const state = { startedAt: new Date().toISOString(), sources: {}, publication: 'pending' }
  let degraded = false
  try {
    for (const job of jobs) {
      const original = read(job.paths[0])
      try {
        const result = collect(job, original?.asOf, {
          sample: () => {
            let code
            try {
              code = run(process.execPath, ['scripts/' + job.script + '.mjs'], {
                env: { ...process.env, ANALYST_RATINGS_EMPTY_OK: '0' }, timeout: 900_000,
              })
            } catch (error) {
              console.error(job.label, error.code ?? '采集进程失败')
              code = 1
            }
            const file = read(job.paths[0])
            if (file?.asOf === original?.asOf && grade(job.id, 0, original) === 'ok'
              && grade(job.id, code, file) === 'partial') code = 1
            return { code, file }
          },
          stage: () => git('add', '--', ...job.paths),
          sleep: () => {
            restoreJob(job)
            run('sleep', ['5'])
          },
        })
        // 第二次重试失败时，仅保留第一次已暂存的有效结果。工作树是本次运行的专用副本。
        restoreJob(job)
        const failures = record(state, job.id, result, previous)
        if (failures) degraded = true
        console.log(`${failures >= 2 ? '连续异常！' : ''}${job.label} ${result.status} · 观测 ${result.asOf ?? '缺失'} · 尝试 ${result.attempts} 次 · 连续异常 ${failures} 次`)
        const diff = run('git', ['diff', '--cached', '--quiet'])
        if (diff === 1) git(...identity,
          'commit', '-q', '-m', `data(${job.id}): ${job.label}本机刷新 ${result.asOf}`)
        else if (diff !== 0) throw new Error('无法检查暂存区')
      } catch (error) {
        console.error(job.label, error.message)
        degraded = true
        record(state, job.id, { status: 'failed', asOf: original?.asOf ?? null }, previous)
        restoreJob(job, true)
      }
    }
    const diff = run('git', ['diff', '--quiet', 'origin/main', 'HEAD'])
    if (diff > 1) throw new Error('无法检查本机提交')
    state.publication = !diff ? 'unchanged' : publish(
      () => !run('git', ['push', '-q', 'origin', 'HEAD:main']),
      () => {
        git('fetch', '-q', 'origin', 'main')
        if (!run('git', [...identity, 'rebase', '-q', 'origin/main'])) return true
        run('git', ['rebase', '--abort'])
        return false
      },
    )
    console.log('发布状态：' + state.publication)
    if (degraded) process.exitCode = 2
  } finally {
    if (state.publication === 'pending') state.publication = 'failed'
    state.completedAt = new Date().toISOString()
    store(path, state)
  }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) main(process.argv[2])

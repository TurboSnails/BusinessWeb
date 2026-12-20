// 发布文件与状态作为一代提交（复审第 6 条）：us-fundamentals.json、us-securities.json、edgar-state.json 三个文件
// 必须同代。单个文件改名是原子的，三个文件一起不是，所以：
//  1. 新内容先写 <文件>.next；
//  2. 现有文件先复制到独立临时路径 <文件>.prev.tmp，写完后原子改名为 <文件>.prev（原来不存在的写空标记 <文件>.new）——
//     .prev 一旦存在就是完整备份；备份半写时出错或进程被杀，留下的只是 .prev.tmp，回滚时直接删掉，不会被当成备份
//     改名回正式文件（复审第 2 轮）。全部备份就绪后才开始替换正式文件；
//  3. 依次改名 .next → 正式文件，状态文件最后改名——它是这一代的提交点（状态里记着两份数据的摘要）；
//  4. 全部成功后删 .prev / .new。
// 第 3 步抛错：立即用 .prev 回滚到上一代。进程在中途被杀：下次启动 recoverGeneration 看提交点——状态已改名
// （它的 .next 不在、.prev / .new 在）就保留新一代并清理；否则回滚到上一代。启动后再用 generationProblems 核对
// 两份数据的摘要与状态记录的一致，遇到混代就停止（不读、不发布）。
import * as nodeFs from 'node:fs'
import { dirname } from 'node:path'
import { sha256 } from './daily-index.mjs'

const NEXT = '.next', PREV = '.prev', PREV_TMP = '.prev.tmp', NEW = '.new'

function rollback(files, fs) {
  for (const f of files) {
    fs.rmSync(f + PREV_TMP, { force: true })
    if (fs.existsSync(f + PREV)) fs.renameSync(f + PREV, f)
    else if (fs.existsSync(f + NEW)) { fs.rmSync(f, { force: true }); fs.rmSync(f + NEW, { force: true }) }
    fs.rmSync(f + NEXT, { force: true })
  }
}

/**
 * 提交一代：items = [{ file, text }]，最后一项是提交点（状态文件）。返回改动的文件。
 * 改名中途失败时回滚到上一代再抛错。
 */
export function commitGeneration(items, { fs = nodeFs } = {}) {
  if (!items.length) return []
  const files = items.map(i => i.file)
  try {
    for (const { file, text } of items) { fs.mkdirSync(dirname(file), { recursive: true }); fs.writeFileSync(file + NEXT, text) }
    for (const f of files) {
      if (fs.existsSync(f)) { fs.copyFileSync(f, f + PREV_TMP); fs.renameSync(f + PREV_TMP, f + PREV) }
      else fs.writeFileSync(f + NEW, '')
    }
    for (const f of files) fs.renameSync(f + NEXT, f)
  } catch (e) {
    rollback(files, fs)
    throw e
  }
  for (const f of files) { fs.rmSync(f + PREV, { force: true }); fs.rmSync(f + NEW, { force: true }) }
  return files
}

/**
 * 启动时处理上次中断的提交。files：[财报, 证券, 状态]（状态最后，是提交点）。
 * 返回 'clean'（没有中断痕迹）、'completed'（提交点已过：保留新一代、清理）、'rolled-back'（回到上一代）。
 */
export function recoverGeneration(files, { fs = nodeFs } = {}) {
  const marks = f => [PREV, PREV_TMP, NEXT, NEW].some(x => fs.existsSync(f + x))
  if (!files.some(marks)) return 'clean'
  const point = files.at(-1)
  const committed = !fs.existsSync(point + NEXT) && (fs.existsSync(point + PREV) || fs.existsSync(point + NEW))
  if (committed) {
    for (const f of files) for (const x of [PREV, PREV_TMP, NEW, NEXT]) fs.rmSync(f + x, { force: true })
    return 'completed'
  }
  rollback(files, fs)
  return 'rolled-back'
}

/** 两份发布文件在磁盘上的摘要（写进状态 published，下一次启动核对） */
export const publishedDigest = (fundamentalsText, securitiesText) => ({ fundamentals: sha256(fundamentalsText), securities: sha256(securitiesText) })

/**
 * 核对两份数据与状态同代。状态有 published 摘要时逐字节核对；旧状态没有摘要时核对两份数据的 edgarCutoff 都等于水位。
 * 冷启动未完成（没有水位或 coldStart 在进行）时不核对（不读上一版数据）。返回问题列表，空 = 同代。
 */
export function generationProblems(state, fundamentalsText, securitiesText) {
  if (!state?.watermark || state.coldStart) return []
  if (fundamentalsText == null || securitiesText == null) return ['状态有水位，但发布文件缺失（混代）']
  const problems = []
  if (state.published) {
    const got = publishedDigest(fundamentalsText, securitiesText)
    if (got.fundamentals !== state.published.fundamentals) problems.push('us-fundamentals.json 与状态记录的摘要不同（混代）')
    if (got.securities !== state.published.securities) problems.push('us-securities.json 与状态记录的摘要不同（混代）')
    return problems
  }
  const cutoff = t => { try { return JSON.parse(t)?.edgarCutoff ?? null } catch { return null } }
  const [a, b] = [cutoff(fundamentalsText), cutoff(securitiesText)]
  if (a !== state.watermark || b !== state.watermark) problems.push(`截止日不一致：财报 ${a}、证券 ${b}、状态水位 ${state.watermark}（混代）`)
  return problems
}

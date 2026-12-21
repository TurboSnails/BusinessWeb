// 第二批 D（l110、l152、l087）的写出小函数：先把全部候选文件写进临时目录、量好 gzip，任何一个超限就整批不写；通过后再写真正的目录。
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { writeKlineFile } from './lib/envelope.mjs'

export const GZIP_LIMIT = 100 * 1024

/**
 * @param {Array<{rel:string, payload:object, opts?:object}>} items
 * @param {{dir:string, limit?:number, beforeWrite?:()=>void}} o
 * @returns 写出的文件结果（同 writeKlineFile）
 */
export function stageAndWrite(items, { dir, limit = GZIP_LIMIT, beforeWrite } ) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kline-stage-'))
  try {
    const staged = items.map(it => writeKlineFile(it.rel, it.payload, { ...(it.opts ?? {}), dir: tmp }))
    const over = staged.filter(s => s.gzip > limit)
    if (over.length) throw new Error(`gzip 超过 ${limit} B，整批不写：${over.map(s => `${s.rel} ${s.gzip}`).join('、')}`)
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true })
  }
  beforeWrite?.()
  return items.map(it => writeKlineFile(it.rel, it.payload, { ...(it.opts ?? {}), dir }))
}

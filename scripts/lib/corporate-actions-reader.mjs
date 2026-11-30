// 公司行动表的脚本侧读取器：按证券主键读取，旧 market:code 通过 security-id 统一转换。
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { readDataset } from './dataset-envelope.mjs'
import { securityId } from './security-id.mjs'

export * from './corporate-actions.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
export const CORPORATE_ACTIONS_FILE = join(ROOT, 'public/data/corporate-actions.json')

export function readCorporateActions(file = CORPORATE_ACTIONS_FILE) {
  const { meta, data } = readDataset(file)
  if (!data?.securities || !data?.coverage) throw new Error(`${file} 不是公司行动表`)
  return { ...data, meta }
}

export function corporateActionFor(table, instrument) {
  const id = securityId(instrument)
  return id ? table?.securities?.[id] ?? null : null
}

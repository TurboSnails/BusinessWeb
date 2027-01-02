// 测试按生产解析器读取仓库原文，不依赖本机上次生成的列表。
import { existsSync, readFileSync } from 'node:fs'
// @ts-expect-error Node 登记解析器无声明文件
import { buildRegistry } from '../../../scripts/lib/research-registry.mjs'
import { auditedSource } from './nature-audit'
import type { RegistryList } from './useRegistry'

const read = (name: string) => readFileSync('docs/research/' + name, 'utf8')
const { rows, warnings } = buildRegistry(read('LEDGER.md'), read('short-term-studies.csv'), { fileExists: existsSync })
export const realRegistry: RegistryList = { ...auditedSource, status: warnings.length ? 'partial' : 'complete', rows }

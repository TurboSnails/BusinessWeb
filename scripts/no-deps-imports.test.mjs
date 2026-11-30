// 数据工作流（如 dcf-prefill.yml）不跑 npm ci，脚本直接用 Node 加载 src/ 下的 .ts 模块。
// 这些模块顺着静态 import 链只能引 node: 内置模块和相对路径，引到 npm 包（如 zod）会在工作流里 ERR_MODULE_NOT_FOUND。
// 2026-12-01：autoDcf.ts 静态引入依赖 zod 的 datasetEnvelope.ts，DCF 预填工作流因此失败。
import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')

/** 去掉注释后找静态 import / export from（不含 import type 与动态 import()） */
function staticSpecifiers(source) {
  const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1')
  const out = []
  for (const m of code.matchAll(/^\s*(import|export)\s+(?!type\b)[^'"]*?from\s*['"]([^'"]+)['"]|^\s*import\s*['"]([^'"]+)['"]/gm)) out.push(m[2] ?? m[3])
  return out
}

function resolveRelative(from, spec) {
  const base = resolve(dirname(from), spec)
  for (const p of [base, `${base}.ts`, `${base}.mjs`, `${base}.js`, base.replace(/\.js$/, '.ts')]) if (existsSync(p) && !p.endsWith('/')) return p
  return null
}

/** 返回静态 import 链里第一个 npm 包（带路径），没有则 null */
function firstBarePackage(entry, seen = new Set(), chain = []) {
  if (seen.has(entry)) return null
  seen.add(entry)
  for (const spec of staticSpecifiers(readFileSync(entry, 'utf8'))) {
    if (spec.startsWith('node:')) continue
    if (!spec.startsWith('.')) return [...chain, entry, spec].map(p => p.replace(`${ROOT}/`, '')).join(' → ')
    const next = resolveRelative(entry, spec)
    if (next && /\.(ts|mjs|js)$/.test(next)) {
      const hit = firstBarePackage(next, seen, [...chain, entry])
      if (hit) return hit
    }
  }
  return null
}

/** scripts/ 里直接加载的 src/*.ts 模块 */
function srcModulesLoadedByScripts() {
  const dirs = [join(ROOT, 'scripts'), join(ROOT, 'scripts/lib')]
  const mods = new Set()
  for (const dir of dirs) for (const f of readdirSync(dir)) {
    if (!f.endsWith('.mjs') || f.includes('.test.')) continue
    const file = join(dir, f)
    for (const m of readFileSync(file, 'utf8').matchAll(/['"]((?:\.\.\/)+src\/[^'"]+\.ts)['"]/g)) mods.add(resolve(dir, m[1]))
  }
  return [...mods].filter(existsSync)
}

test('脚本直接加载的 src 模块，静态 import 链不引 npm 包（数据工作流不装依赖）', () => {
  const mods = srcModulesLoadedByScripts()
  assert.ok(mods.some(m => m.endsWith('src/features/dcf/autoDcf.ts')), '应能找到 dcf-prefill 加载的 autoDcf.ts')
  const problems = mods.map(m => firstBarePackage(m)).filter(Boolean)
  assert.deepEqual(problems, [])
})

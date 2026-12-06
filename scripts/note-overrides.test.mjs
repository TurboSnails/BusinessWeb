// src/data/noteOverrides.json 是三个专题笔记覆盖来源的派生表：改了来源没重跑脚本时这里失败。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

test('noteOverrides.json 与港股 / ADR 估值层、主题研究 notes.py 一致', () => {
  const r = spawnSync('python3', ['scripts/build-note-overrides.py', '--check'], { cwd: ROOT, encoding: 'utf8' })
  assert.equal(r.status, 0, r.stderr || r.stdout)
})

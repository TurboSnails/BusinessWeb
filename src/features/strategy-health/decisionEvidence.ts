import { obj } from '../strategy-lab/monitor/shadowChecks'

// 对照生产计算的全部字段。允许追加说明，不依赖 JSON 键顺序，浮点数只容忍跨引擎舍入误差。
export function sameEvidence(actual: unknown, expected: unknown): boolean {
  if (Array.isArray(expected)) {
    return Array.isArray(actual) && actual.length === expected.length &&
      expected.every((value, index) => sameEvidence(actual[index], value))
  }
  if (expected !== null && typeof expected === 'object') {
    const data = obj(actual)
    return !!data && Object.entries(expected).every(([key, value]) =>
      Object.hasOwn(data, key) && sameEvidence(data[key], value))
  }
  if (typeof expected === 'number') {
    return typeof actual === 'number' && Number.isFinite(actual) && Number.isFinite(expected) &&
      Math.abs(actual - expected) <= Number.EPSILON * 8 * Math.max(1, Math.abs(expected))
  }
  return actual === expected
}

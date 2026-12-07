// A+H 股里 H 股的港股简称（港交所中文简称，取自腾讯港股行情第 2 项，例如 00177「江苏宁沪高速公路」、02202「万科企业」）。
// 同花顺 A/H 溢价表只有 A 股简称，证券主数据给不在研究池的 H 股起名时用这里；文件由 scripts/ths-hk-names.mjs 维护。

export const HK_NAMES_FILE = 'data-raw/ths-tab-hk-names.json'
export const HK_NAMES_SOURCE = { id: 'tencent-qt-hk', url: 'https://qt.gtimg.cn/q=r_hk00177', field: '第 2 项（港股中文简称）' }

/** 腾讯行情 v_r_hkXXXXX="100~名称~代码~..." → Map(代码 → 名称)；名称空、代码对不上的跳过 */
export function parseHkNames(text) {
  const out = new Map()
  for (const m of String(text).matchAll(/v_r_hk(\d{5})="([^"]*)"/g)) {
    const f = m[2].split('~')
    const name = String(f[1] ?? '').trim()
    if (f[2] === m[1] && name) out.set(m[1], name)
  }
  return out
}

/** A/H 溢价表里的 H 股代码（去重、升序） */
export function ahHCodes(thsTabHk) {
  const rows = thsTabHk?.ah?.rows ?? []
  return [...new Set(rows.map(r => String(r?.hCode ?? '')).filter(c => /^\d{5}$/.test(c)))].sort()
}

/**
 * 合并：fetched 里有的覆盖旧名（港股改名时跟着改），fetchedAt 只在名称变化或新增时更新；其余原样保留。
 * 返回 { names, changed }，names 按代码排序。
 */
export function mergeHkNames(previous, fetched, fetchedAt) {
  const names = { ...(previous ?? {}) }
  let changed = false
  for (const [code, name] of fetched) {
    if (names[code]?.name === name) continue
    names[code] = { name, fetchedAt }
    changed = true
  }
  return { names: Object.fromEntries(Object.entries(names).sort(([a], [b]) => (a < b ? -1 : 1))), changed }
}

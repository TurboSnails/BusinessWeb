import type { SiteTextShard } from './types'

// 每份正文用 8 KiB 记录出现过的相邻字符对。位置冲突只会多读文件，最终匹配仍由 searchText 判断。
export const FILTER_BYTES = 8192
function position(text: string, i: number): number {
  return (text.charCodeAt(i - 1) * 49789 + text.charCodeAt(i) * 40543) & 0xffff
}

/** 仅在构建时调用。正文和小节标题分别归一化，与 prepareShard 的检索范围一致。 */
export function buildTextFilter(shard: SiteTextShard): Uint8Array {
  const bits = new Uint8Array(FILTER_BYTES)
  for (const chunk of shard.chunks) {
    for (const text of [chunk.x.toLowerCase(), (chunk.h ?? '').toLowerCase()]) {
      for (let i = 1; i < text.length; i++) {
        const p = position(text, i)
        bits[p >> 3] |= 1 << (p & 7)
      }
    }
  }
  return bits
}

/** 每个词都要能命中。单字不筛，绝不跨词拼接。相同的选择串让换词时能沿用进行中的下载。 */
export function selectTextShards(filters: string[], terms: string[]): string {
  const positions: number[] = []
  for (const term of terms) {
    for (let i = 1; i < term.length; i++) positions.push(position(term, i))
  }
  return filters.map(bits => positions.every(p => bits.charCodeAt(p >> 3) & (1 << (p & 7))) ? '1' : '0').join('')
}

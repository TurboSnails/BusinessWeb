// 公司库最上面那句大白话：值得先看的有几家、其中几家的结论还没算进最新财报。只数已有的评级和日期，不改评级。
import type { PlainRow } from '../../components/PlainCard'

export interface LibraryItem { rating: string; kind: 'stale' | 'unknown' | 'ok' }

const GROUPS = [
  { id: '优先关注', label: '值得先看（优先关注）' },
  { id: '条件关注', label: '等条件到了再看（条件关注）' },
] as const

function word(items: LibraryItem[]): string {
  if (!items.length) return '没有'
  const stale = items.filter(i => i.kind === 'stale').length
  const unknown = items.filter(i => i.kind === 'unknown').length
  const parts = [stale && `${stale} 家结论旧了`, unknown && `${unknown} 家分不清新旧`].filter(Boolean)
  return `${items.length} 家${parts.length ? `，${parts.join('、')}` : '，结论都算进了最新财报'}`
}

export function libraryPlain(items: LibraryItem[]): { title: string; action: string; rows: PlainRow[]; tone: 'mid' | 'bad' } {
  const top = items.filter(i => i.rating === GROUPS[0].id)
  const stale = top.filter(i => i.kind === 'stale').length
  const title = !top.length ? '现在没有一家值得优先看'
    : `值得先看的有 ${top.length} 家${stale === top.length ? '，但结论都是出新财报以前写的' : stale ? `，其中 ${stale} 家的结论是出新财报以前写的` : ''}`
  return {
    title,
    action: '只当名单看，不要照着买。想买哪家，先点进去看最新财报。',
    rows: GROUPS.map(g => {
      const list = items.filter(i => i.rating === g.id)
      return { id: g.id, label: g.label, word: word(list), tone: list.some(i => i.kind === 'stale') ? 'bad' : list.length ? 'mid' : 'missing' }
    }),
    tone: stale ? 'bad' : 'mid',
  }
}

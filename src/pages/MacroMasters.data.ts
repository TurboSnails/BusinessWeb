export type MastersView = 'all' | 'top'

export const MASTER_VIEWS: { id: MastersView; label: string }[] = [
  { id: 'all', label: '九位全览' },
  { id: 'top', label: '六位精简版' },
]

import lists from './csi-members.json'

export const CSI500_ASOF = lists.asOf
export const CSI500_CONSTITUENTS = lists.csi500.rows.map(([code, name]) => ({
  ticker: (code.startsWith('6') ? 'SSE:' : 'SZSE:') + code,
  name,
}))

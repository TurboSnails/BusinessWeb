import type { Market } from './types'

let model: Promise<typeof import('./model')> | undefined

/** 快速切换市场时共享分包请求，只为仍选中的市场取数。 */
export async function loadMarketBoards(market: Market | 'global', day: string, signal: AbortSignal, fresh = false) {
  model ??= import('./model').catch(error => {
    model = undefined
    throw error
  })
  const { loadBoards } = await model
  if (signal.aborted) throw new DOMException('Aborted', 'AbortError')
  return loadBoards(market, day, signal, fresh)
}

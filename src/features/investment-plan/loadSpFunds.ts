import type { LoadDataJsonOptions } from '../../utils/dataJson'
import { loadDataSlice } from '../../utils/dataSlice'

/** 只显示标普 500 溢价的入口共享同一份最新读数。 */
export function loadSpFunds(options: LoadDataJsonOptions) {
  return loadDataSlice('qdii-sp500-latest.json', 'qdii-funds.json', body => Array.isArray(body.funds), options)
}

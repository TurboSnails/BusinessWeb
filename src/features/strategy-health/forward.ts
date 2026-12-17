import type { PathResult } from './paths'

/** 无可比区间时区分正常等待、制度限制和数据异常。月收益标到归属月末。 */
export type Forward = PathResult & {
  cadence: 'daily' | 'monthly' | 'event'
  basis: string
  choices?: {label:string;benchmark?:string;points:PathResult['points']}[]
  reference?: boolean
  mode: 'ready' | 'waiting' | 'restricted' | 'invalid'
}

export function empty(mode:'restricted'|'waiting'|'invalid', basis:string, benchmark:string, error:string, note='', cadence:Forward['cadence']='monthly'):Forward {
  return {mode,basis,benchmark,error,note,cadence,points:[],waiting:mode==='waiting'}
}

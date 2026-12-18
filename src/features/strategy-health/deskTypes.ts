export type HealthView='review'|'behind'|'recovery'|'data'|'paired'|'reference'|'waiting'|'restricted'
export type HealthFocus={
  id:string; name:string; reason:'failed'|'due'|'data'|'behind'|'recovery'
  /** 复核、判定或净值的日期。数据问题可能没有日期。 */
  date:string|null; days:number|null; value:number|null
}
export type HealthSnapshot={
  version:1; generatedAt:string; total:number; fresh:number; failed:number
  /** 兼容旧发布包。null 表示没有可判断的正式净值。 */
  alerts?:number|null
  counts:Record<HealthView, number|null>
  /** 最多三条。落后为累计收益差小数，回撤为当前回撤小数，均为负值，days 按自然日。 */
  focus:HealthFocus[]
}

// 开盘啦几个数据页最上面卡片与折叠块的说法。只换单位和日期写法，不参与计算。

export { monthDay as cnDay } from '../../utils/monthDay'

/** 金额（元），不带正负号 */
export const yuan = (x: number): string => {
  const a = Math.abs(x)
  return a >= 1e12 ? `${(a / 1e12).toFixed(2)} 万亿元` : a >= 1e8 ? `${(a / 1e8).toFixed(2)} 亿元` : `${Math.round(a / 1e4)} 万元`
}

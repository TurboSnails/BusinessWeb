/** 在去掉交易所前后缀之前检查其与证券代码是否一致。 */
export function cnCode(symbol: string): string | null {
  const match = /^(?:(SH|SZ|BJ)(\d{6})|(\d{6})(?:\.(SS|SH|SZ|BJ))?)$/.exec(symbol.normalize('NFKC').trim().toUpperCase())
  if (!match) return null
  const code = match[2] ?? match[3]
  const venue = match[1] ?? match[4]
  if (!venue) return code
  const prefix = venue === 'SZ' ? /^[013]/ : venue === 'BJ' ? /^(4|8|92)/ : /^[56]/
  return prefix.test(code) ? code : null
}

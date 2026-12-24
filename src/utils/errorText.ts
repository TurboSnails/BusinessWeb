/** 浏览器自带的英文报错换成一句中文；已经是中文的、认不出的原样返回。只用于显示，不用来判断错误种类 */
export function plainErrorText(message: string): string {
  if (/Failed to fetch|NetworkError|Load failed|Network request failed|network connection was lost/i.test(message)) return '网络没连上'
  if (/Unexpected (token|end|identifier|non-whitespace)|not valid JSON|JSON\.parse|JSON Parse error|did not match the expected pattern/i.test(message)) return '收到的数据格式不对'
  if (/aborted|timed? ?out/i.test(message)) return '等太久了，没有收到'
  return message
}

export const errorText = (error: unknown, fallback = '网络错误'): string => (error instanceof Error && error.message ? plainErrorText(error.message) : fallback)

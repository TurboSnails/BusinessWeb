// 获取周几
export const getWeekday = (dateStr: string): string => {
  const days = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']
  const date = new Date(dateStr)
  return days[/^\d{4}-\d{2}-\d{2}$/.test(dateStr) ? date.getUTCDay() : date.getDay()]
}

// 获取今天的日期字符串 YYYY-MM-DD
export const getToday = (): string => {
  return new Date().toISOString().split('T')[0]
}


/** 本地日期 YYYY-MM-DD（按浏览器时区；getToday 是 UTC，两者在跨日时段不同） */
export const localDay = (date = new Date()): string => date.toLocaleDateString('en-CA')

/** 本机装没装其中任何一种字体：写上字体名后，字母宽度和兜底字体不一样就是装了 */
export function hasFont(...names: string[]): boolean {
  const pen = document.createElement('canvas').getContext('2d')
  if (!pen) return false
  const width = (font: string): number => {
    pen.font = `40px ${font}`
    return pen.measureText('mwi1Qg').width
  }
  return names.some(name => ['monospace', 'sans-serif'].some(base => width(`"${name}", ${base}`) !== width(base)))
}

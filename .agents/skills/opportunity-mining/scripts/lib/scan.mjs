const fold = text => text.normalize('NFKC').toLowerCase().replace(/[\s\p{Cf}]+/gu, '')

export function blocklist(source) {
  return source.split(/\r?\n/).map(fold).filter(word => word && !word.startsWith('#'))
}

export function* lines(file, content) {
  let line = 0
  for (const text of content.split('\n')) yield { file, line: ++line, text }
}

// git diff -U0：只看新版本的行，行号取自每段的 + 范围。
export function* additions(diff) {
  let file
  let line
  for (const row of diff.split('\n')) {
    if (row.startsWith('diff --git ')) {
      file = undefined
      line = undefined
    } else if (line === undefined && row.startsWith('+++ ')) {
      const name = row.slice(4).trimEnd()
      file = name.startsWith('"') ? JSON.parse(name) : name
    } else if (row.startsWith('@@ ')) {
      line = Number(row.match(/\+(\d+)/)[1])
    } else if (line !== undefined && row.startsWith('+')) {
      yield { file: file?.replace(/^b\//, ''), line: line++, text: row.slice(1) }
    } else if (row.startsWith(' ')) line++
  }
}

// 代码和 JSON 里的转义、HTML 实体、网址里的百分号编码，在网页上都会还原成原来的字。
// 不带花括号的 \u 固定四位，后面的字母数字是正文。
const escapes = /\\u\{([0-9a-f]{1,6})\}|\\u([0-9a-f]{4})|\\x([0-9a-f]{2})|&#x([0-9a-f]{1,6});|&#(\d{1,7});/gi
const unescaped = text => text.replace(escapes, (all, ...found) => {
  const decimal = found[4]
  const code = decimal ? Number(decimal) : parseInt(found.slice(0, 4).find(Boolean), 16)
  return code <= 0x10ffff ? String.fromCodePoint(code) : all
})

function decoded(text) {
  const plain = unescaped(text)
  const url = plain.replace(/(?:%[0-9a-f]{2})+/gi, code => {
    try {
      return decodeURIComponent(code)
    } catch {
      return code
    }
  })
  return fold(plain) + '\n' + fold(url)
}

// 允许出现的地址要整个相同，不能只对上开头。
const allowed = /^(?:git@github\.com|noreply@anthropic\.com|[^@]+@example\.(?:com|org|net))$/i
const contacts = [
  /(?<!\d)1[3-9](?:[- ]?\d){9}(?!\d)/,
  /(?:微[信芯]|weixin|wechat|(?<![a-z])[wv]x|v信|加V)\s*(?:号(?:码)?|ID)?\s*[:=是-]\s*[a-z0-9_-]{5,}/i,
  // 只用空格隔开时，要带数字或下划线才算账号，免得「微信 android」也报
  /(?:微[信芯]|weixin|wechat|(?<![a-z])[wv]x|v信|加V)\s*(?:号(?:码)?|ID)?\s+(?=[a-z_-]*[\d_])[a-z0-9_-]{5,}/i,
  /Q\s*Q\s*(?:号(?:码)?|群)?\s*[:=是]?\s*\d(?:[ -]?\d){4,}/i,
]

function hasContact(text) {
  const plain = unescaped(text).normalize('NFKC').replace(/\p{Cf}/gu, '')
  const mails = plain.match(/[\w.+-]+@[\w-]+(?:\.[a-z][\w-]*)+/gi) ?? []
  return mails.some(mail => !allowed.test(mail) && !/@\dx\.\w+$/.test(mail)) || contacts.some(pattern => pattern.test(plain))
}

/** 报位置用：文件名自己带着屏蔽词时，不能原样打印 */
const label = (file, words) => (file && !words.some(word => decoded(file).includes(word)) ? file : '文件名已隐藏')

export const message = '提交说明'
const signed = ({ file, text }) => file === message && /^co-authored-by: [^<>@]+ <[^<>\s]+>$/i.test(text)

/** 文案和提交说明里不该有的邮箱、手机号和社交账号；测试文件里的反例不算 */
export function scanContacts(rows, words = []) {
  return rows.filter(row => !/\.test\.\w+$/.test(row.file ?? '') && !signed(row) && hasContact(row.text))
    .map(({ file, line }) => `${label(file, words)}:${line} 像邮箱、手机号或社交账号`)
}

export function scan(rows, words) {
  const hits = []
  for (const { file, line, text } of rows) {
    const value = decoded(text)
    words.forEach((word, i) => {
      if (value.includes(word)) hits.push(`${label(file, words)}:${line} 第 ${i + 1} 个屏蔽词`)
    })
  }
  return hits
}

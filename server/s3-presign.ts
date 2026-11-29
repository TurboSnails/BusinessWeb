// AWS Signature V4 预签名 URL（查询参数鉴权）。用于 Cloudflare R2 等 S3 兼容存储，不依赖 AWS SDK。
// 规范：https://docs.aws.amazon.com/AmazonS3/latest/API/sigv4-query-string-auth.html
import { createHash, createHmac } from 'node:crypto'

export interface PresignInput {
  method: 'GET' | 'PUT' | 'HEAD' | 'DELETE'
  host: string
  /** 以 / 开头的对象路径，例如 /bucket/blog/2026/11/x.png（未编码） */
  path: string
  region: string
  service?: string
  accessKeyId: string
  secretAccessKey: string
  date: Date
  expiresSeconds: number
  /** 需要签名的额外请求头（客户端必须原样发送），例如 content-type */
  headers?: Record<string, string>
}

/** RFC 3986 编码：encodeURIComponent 之外再编码 !'()* */
const encode = (value: string) => encodeURIComponent(value).replace(/[!'()*]/g, c => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)
const sha256 = (value: string) => createHash('sha256').update(value, 'utf8').digest('hex')
const hmac = (key: Buffer | string, value: string) => createHmac('sha256', key).update(value, 'utf8').digest()

export function presignUrl(input: PresignInput): string {
  const service = input.service ?? 's3'
  const stamp = input.date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')
  const day = stamp.slice(0, 8)
  const scope = `${day}/${input.region}/${service}/aws4_request`
  const headers: Record<string, string> = { host: input.host }
  for (const [name, value] of Object.entries(input.headers ?? {})) headers[name.toLowerCase()] = value.trim()
  const names = Object.keys(headers).sort()
  const signedHeaders = names.join(';')

  const query: Record<string, string> = {
    'X-Amz-Algorithm': 'AWS4-HMAC-SHA256',
    'X-Amz-Credential': `${input.accessKeyId}/${scope}`,
    'X-Amz-Date': stamp,
    'X-Amz-Expires': String(input.expiresSeconds),
    'X-Amz-SignedHeaders': signedHeaders,
  }
  const canonicalQuery = Object.keys(query).sort().map(key => `${encode(key)}=${encode(query[key])}`).join('&')
  const canonicalPath = input.path.split('/').map(encode).join('/')
  const canonicalRequest = [
    input.method, canonicalPath, canonicalQuery,
    names.map(name => `${name}:${headers[name]}\n`).join(''), signedHeaders, 'UNSIGNED-PAYLOAD',
  ].join('\n')
  const stringToSign = ['AWS4-HMAC-SHA256', stamp, scope, sha256(canonicalRequest)].join('\n')
  const key = hmac(hmac(hmac(hmac(`AWS4${input.secretAccessKey}`, day), input.region), service), 'aws4_request')
  const signature = createHmac('sha256', key).update(stringToSign, 'utf8').digest('hex')
  return `https://${input.host}${canonicalPath}?${canonicalQuery}&X-Amz-Signature=${signature}`
}

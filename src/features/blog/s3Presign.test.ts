import { describe, expect, it } from 'vitest'
import { presignUrl } from '../../../server/s3-presign'

describe('presignUrl (AWS SigV4 query auth)', () => {
  // AWS 官方文档样例：https://docs.aws.amazon.com/AmazonS3/latest/API/sigv4-query-string-auth.html
  it('matches the AWS documentation example signature', () => {
    const url = presignUrl({
      method: 'GET', host: 'examplebucket.s3.amazonaws.com', path: '/test.txt', region: 'us-east-1',
      accessKeyId: 'AKIAIOSFODNN7EXAMPLE', secretAccessKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
      date: new Date('2013-05-24T00:00:00Z'), expiresSeconds: 86400,
    })
    expect(url).toBe('https://examplebucket.s3.amazonaws.com/test.txt?X-Amz-Algorithm=AWS4-HMAC-SHA256'
      + '&X-Amz-Credential=AKIAIOSFODNN7EXAMPLE%2F20130524%2Fus-east-1%2Fs3%2Faws4_request&X-Amz-Date=20130524T000000Z'
      + '&X-Amz-Expires=86400&X-Amz-SignedHeaders=host&X-Amz-Signature=aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404')
  })

  it('signs extra headers in sorted order and changes the signature when they change', () => {
    const base = {
      method: 'PUT' as const, host: 'acct.r2.cloudflarestorage.com', path: '/bucket/blog/2026/11/a b.png', region: 'auto',
      accessKeyId: 'id', secretAccessKey: 'secret', date: new Date('2026-11-29T08:00:00Z'), expiresSeconds: 600,
    }
    const png = presignUrl({ ...base, headers: { 'Content-Type': 'image/png', 'Cache-Control': 'public' } })
    const jpg = presignUrl({ ...base, headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'public' } })
    expect(png).toContain('/bucket/blog/2026/11/a%20b.png?')
    expect(png).toContain('X-Amz-SignedHeaders=cache-control%3Bcontent-type%3Bhost')
    expect(png.split('X-Amz-Signature=')[1]).not.toBe(jpg.split('X-Amz-Signature=')[1])
  })
})

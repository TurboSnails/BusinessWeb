// L-061 独立第二实现：通用工具（Node.js，无第三方依赖）。
// 内容：最小 xlsx 读取（zip + XML）、numpy SeedSequence/PCG64/integers 移植、对称矩阵 Jacobi 特征分解、统计量。
import { inflateRawSync } from 'node:zlib'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'

export const sha256 = path => createHash('sha256').update(readFileSync(path)).digest('hex')

// ---------------------------------------------------------------- 月份
export const ym2n = s => { const [y, m] = s.split('-').map(Number); return y * 12 + m - 1 }
export const n2ym = n => `${String(Math.floor(n / 12)).padStart(4, '0')}-${String((n % 12) + 1).padStart(2, '0')}`
export const addM = (s, k) => n2ym(ym2n(s) + k)
export const monthRange = (a, b) => { const out = []; for (let n = ym2n(a); n <= ym2n(b); n++) out.push(n2ym(n)); return out }

// ---------------------------------------------------------------- 最小 xlsx 读取
function unzip(buf) {
  // 从尾部找 End Of Central Directory
  let eocd = -1
  for (let i = buf.length - 22; i >= 0; i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break }
  if (eocd < 0) throw new Error('zip: 无 EOCD')
  const n = buf.readUInt16LE(eocd + 10); let p = buf.readUInt32LE(eocd + 16)
  const files = new Map()
  for (let k = 0; k < n; k++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error('zip: 中央目录损坏')
    const method = buf.readUInt16LE(p + 10); const csize = buf.readUInt32LE(p + 20)
    const nl = buf.readUInt16LE(p + 28); const el = buf.readUInt16LE(p + 30); const cl = buf.readUInt16LE(p + 32)
    const lho = buf.readUInt32LE(p + 42); const name = buf.toString('utf8', p + 46, p + 46 + nl)
    const lnl = buf.readUInt16LE(lho + 26); const lel = buf.readUInt16LE(lho + 28)
    const data = buf.subarray(lho + 30 + lnl + lel, lho + 30 + lnl + lel + csize)
    files.set(name, () => (method === 0 ? data : inflateRawSync(data)).toString('utf8'))
    p += 46 + nl + el + cl
  }
  return files
}
const xmlUnescape = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&')
const colIdx = ref => { const L = ref.match(/^[A-Z]+/)[0]; let n = 0; for (const ch of L) n = n * 26 + ch.charCodeAt(0) - 64; return n - 1 }

/** 读取工作簿第一张工作表（按 workbook.xml 中的顺序），返回行数组；数字为 number，字符串为 string，空为 null。 */
export function readFirstSheet(path) {
  const z = unzip(readFileSync(path))
  const wb = z.get('xl/workbook.xml')()
  const firstRid = wb.match(/<sheet [^>]*r:id="([^"]+)"/)[1]
  const rels = z.get('xl/_rels/workbook.xml.rels')()
  const relTag = [...rels.matchAll(/<Relationship [^>]*>/g)].map(m => m[0]).find(t => t.includes(`Id="${firstRid}"`))
  let target = relTag.match(/Target="([^"]+)"/)[1]
  target = target.startsWith('/') ? target.slice(1) : `xl/${target}`
  const ss = z.has('xl/sharedStrings.xml')
    ? [...z.get('xl/sharedStrings.xml')().matchAll(/<si>([\s\S]*?)<\/si>/g)].map(m => xmlUnescape([...m[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map(x => x[1]).join('')))
    : []
  const sheet = z.get(target)()
  const rows = []
  for (const rm of sheet.matchAll(/<row [^>]*>([\s\S]*?)<\/row>/g)) {
    const row = []
    for (const cm of rm[1].matchAll(/<c ([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = cm[1]; const body = cm[2] ?? ''
      const ref = attrs.match(/r="([A-Z]+\d+)"/)[1]; const t = (attrs.match(/ t="([^"]+)"/) || [])[1]
      const v = (body.match(/<v>([\s\S]*?)<\/v>/) || [])[1]
      let val = null
      if (t === 's') val = ss[Number(v)]
      else if (t === 'inlineStr') val = xmlUnescape((body.match(/<t[^>]*>([\s\S]*?)<\/t>/) || [])[1] ?? '')
      else if (t === 'str') val = v == null ? null : xmlUnescape(v)
      else if (t === 'b') val = v === '1'
      else if (t === 'e') val = null
      else if (v != null) val = Number(v)
      row[colIdx(ref)] = val
    }
    rows.push(Array.from(row, x => (x === undefined ? null : x)))
  }
  return rows
}
/** Excel 序列日（1900 体系）→ 'YYYY-MM' */
export function excelSerialToYm(x) {
  const ms = Date.UTC(1899, 11, 30) + Math.round(x * 86400000)
  const d = new Date(ms)
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
}

// ---------------------------------------------------------------- numpy SeedSequence + PCG64 + Generator.integers 移植
const M32 = 0xffffffffn
const U32 = x => x >>> 0
const mul32 = (a, b) => Math.imul(a, b) >>> 0
const INIT_A = 0x43b0d7e5, MULT_A = 0x931e8875, INIT_B = 0x8b51f9dd, MULT_B = 0x58f38ded
const MIX_MULT_L = 0xca01f9dd, MIX_MULT_R = 0x4973f715

function seedSequenceState(entropyInt, nWords64) {
  // entropy -> uint32 数组（小端分词）
  let e = BigInt(entropyInt); const ent = []
  if (e === 0n) ent.push(0)
  while (e > 0n) { ent.push(Number(e & M32)); e >>= 32n }
  const pool = new Array(4).fill(0)
  let hc = INIT_A
  const hashmix = v => { v = U32(v ^ hc); hc = mul32(hc, MULT_A); v = mul32(v, hc); v = U32(v ^ (v >>> 16)); return v }
  const mix = (x, y) => { let r = U32(mul32(MIX_MULT_L, x) - mul32(MIX_MULT_R, y)); r = U32(r ^ (r >>> 16)); return r }
  for (let i = 0; i < 4; i++) pool[i] = hashmix(i < ent.length ? ent[i] : 0)
  for (let s = 0; s < 4; s++) for (let d = 0; d < 4; d++) if (s !== d) pool[d] = mix(pool[d], hashmix(pool[s]))
  for (let s = 4; s < ent.length; s++) for (let d = 0; d < 4; d++) pool[d] = mix(pool[d], hashmix(ent[s]))
  const n32 = nWords64 * 2; const st = []
  let hb = INIT_B
  for (let i = 0; i < n32; i++) {
    let v = pool[i % 4]
    v = U32(v ^ hb); hb = mul32(hb, MULT_B); v = mul32(v, hb); v = U32(v ^ (v >>> 16))
    st.push(v)
  }
  const out = []
  for (let i = 0; i < nWords64; i++) out.push((BigInt(st[2 * i + 1]) << 32n) | BigInt(st[2 * i]))
  return out
}

const M128 = (1n << 128n) - 1n
const M64 = (1n << 64n) - 1n
const PCG_MULT = 0x2360ED051FC65DA44385DF649FCCF645n

export class PCG64Generator {
  constructor(seed) {
    const v = seedSequenceState(seed, 4)
    const initstate = (v[0] << 64n) | v[1]
    const initseq = (v[2] << 64n) | v[3]
    this.inc = ((initseq << 1n) | 1n) & M128
    this.state = 0n
    this.step(); this.state = (this.state + initstate) & M128; this.step()
    this.hasU32 = false; this.u32 = 0
  }
  step() { this.state = (this.state * PCG_MULT + this.inc) & M128 }
  next64() {
    this.step()
    const s = this.state
    const x = ((s >> 64n) ^ s) & M64
    const rot = Number(s >> 122n)
    return ((x >> BigInt(rot)) | (x << BigInt((64 - rot) & 63))) & M64
  }
  next32() {
    if (this.hasU32) { this.hasU32 = false; return this.u32 }
    const n = this.next64()
    this.hasU32 = true; this.u32 = Number(n >> 32n)
    return Number(n & M32)
  }
  /** Generator.integers(0, high, size)（int64，endpoint=False）：high−1 ≤ 2^32−2 时 numpy 走 32 位 Lemire 有界算法 */
  integers(high, size) {
    const rng = high - 1
    if (rng < 0 || rng >= 0xffffffff) throw new Error('integers: 仅实现 32 位范围')
    const out = new Array(size)
    if (rng === 0) { out.fill(0); return out }
    const excl = BigInt(rng + 1)
    for (let i = 0; i < size; i++) {
      let m = BigInt(this.next32()) * excl
      let left = Number(m & M32)
      if (left < rng + 1) {
        const thr = (0xffffffff - rng) % (rng + 1)
        while (left < thr) { m = BigInt(this.next32()) * excl; left = Number(m & M32) }
      }
      out[i] = Number(m >> 32n)
    }
    return out
  }
}

// ---------------------------------------------------------------- 线性代数（小矩阵）
export const eye = k => Array.from({ length: k }, (_, i) => Array.from({ length: k }, (_, j) => (i === j ? 1 : 0)))
export const matmul = (A, B) => A.map(r => B[0].map((_, j) => r.reduce((s, x, k) => s + x * B[k][j], 0)))
export const transpose = A => A[0].map((_, j) => A.map(r => r[j]))
export const diagM = v => v.map((x, i) => v.map((_, j) => (i === j ? x : 0)))

/** 对称矩阵循环 Jacobi：返回 {values, vectors}（vectors 的列为特征向量） */
export function jacobiEig(S) {
  const k = S.length; const A = S.map(r => r.slice()); const V = eye(k)
  for (let sweep = 0; sweep < 100; sweep++) {
    let off = 0; for (let i = 0; i < k; i++) for (let j = i + 1; j < k; j++) off += A[i][j] * A[i][j]
    if (off === 0) break
    let scale = 0; for (let i = 0; i < k; i++) scale += A[i][i] * A[i][i]
    if (off < 1e-34 * scale && sweep > 0) break
    for (let p = 0; p < k; p++) for (let q = p + 1; q < k; q++) {
      if (A[p][q] === 0) continue
      const theta = (A[q][q] - A[p][p]) / (2 * A[p][q])
      const t = Math.sign(theta || 1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1))
      const c = 1 / Math.sqrt(t * t + 1); const s = t * c
      for (let r = 0; r < k; r++) { const arp = A[r][p], arq = A[r][q]; A[r][p] = c * arp - s * arq; A[r][q] = s * arp + c * arq }
      for (let r = 0; r < k; r++) { const apr = A[p][r], aqr = A[q][r]; A[p][r] = c * apr - s * aqr; A[q][r] = s * apr + c * aqr }
      for (let r = 0; r < k; r++) { const vrp = V[r][p], vrq = V[r][q]; V[r][p] = c * vrp - s * vrq; V[r][q] = s * vrp + c * vrq }
    }
  }
  return { values: A.map((r, i) => r[i]), vectors: V }
}
export function symFn(S, f) {
  const { values, vectors } = jacobiEig(S)
  return matmul(matmul(vectors, diagM(values.map(f))), transpose(vectors))
}
export const symSqrt = S => symFn(S, x => Math.sqrt(x))
export const symInv = S => symFn(S, x => 1 / x)
export function genInv(A) {
  const k = A.length; const M = A.map((r, i) => [...r, ...eye(k)[i]])
  for (let c = 0; c < k; c++) {
    let p = c; for (let r = c + 1; r < k; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r
    ;[M[c], M[p]] = [M[p], M[c]]
    const piv = M[c][c]; for (let j = 0; j < 2 * k; j++) M[c][j] /= piv
    for (let r = 0; r < k; r++) if (r !== c) { const f = M[r][c]; if (f !== 0) for (let j = 0; j < 2 * k; j++) M[r][j] -= f * M[c][j] }
  }
  return M.map(r => r.slice(k))
}

// ---------------------------------------------------------------- 统计
export const mean = xs => xs.reduce((s, x) => s + x, 0) / xs.length
export function sdSample(xs) { const m = mean(xs); return Math.sqrt(xs.reduce((s, x) => s + (x - m) ** 2, 0) / (xs.length - 1)) }
export function pearson(x, y) {
  const n = x.length; const mx = mean(x), my = mean(y)
  let sxy = 0, sxx = 0, syy = 0
  for (let i = 0; i < n; i++) { const a = x[i] - mx, b = y[i] - my; sxy += a * b; sxx += a * a; syy += b * b }
  return sxy / Math.sqrt(sxx * syy)
}
/** 列为变量的相关矩阵（同 numpy.corrcoef(rowvar=False) 的数学定义） */
export function corrMatrix(cols) {
  const k = cols.length
  const C = Array.from({ length: k }, () => new Array(k).fill(1))
  for (let i = 0; i < k; i++) for (let j = i + 1; j < k; j++) { const r = Math.max(-1, Math.min(1, pearson(cols[i], cols[j]))); C[i][j] = r; C[j][i] = r }
  return C
}
export function cagr(rs) { let v = 1; for (const r of rs) v *= 1 + r; return v ** (12 / rs.length) - 1 }
export function cum(rs) { let v = 1; for (const r of rs) v *= 1 + r; return v - 1 }
/** 净值从 1 起（起点计入峰值），min(净值/历史最高 − 1) */
export function maxDD(rs) { let v = 1, pk = 1, dd = 0; for (const r of rs) { v *= 1 + r; if (v > pk) pk = v; const d = v / pk - 1; if (d < dd) dd = d } return dd }
export function maxDDNav(navs) { let pk = 1, dd = 0; for (const v of navs) { if (v > pk) pk = v; const d = v / pk - 1; if (d < dd) dd = d } return dd }
/** numpy.percentile 默认线性插值 */
export function percentile(xs, q) {
  const s = xs.slice().sort((a, b) => a - b); const p = (s.length - 1) * q / 100
  const lo = Math.floor(p), hi = Math.ceil(p)
  return s[lo] + (s[hi] - s[lo]) * (p - lo)
}

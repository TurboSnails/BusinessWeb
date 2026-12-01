// 极简 .xls（BIFF8，OLE 复合文档）读取：只取每个工作表的数值与字符串单元格，不处理公式求值、合并单元格与样式。
// 用途：ICI 每周货币基金规模（mm_summary_data_YYYY.xls）。只用 Node 内置模块（数据工作流不跑 npm ci）。
// 参考：[MS-CFB] 复合文件二进制格式、[MS-XLS] 2.4 记录（BOF 0x0809、BOUNDSHEET 0x0085、SST 0x00FC、CONTINUE 0x003C、
// LABELSST 0x00FD、LABEL 0x0204、NUMBER 0x0203、RK 0x027E、MULRK 0x00BD、FORMULA 0x0006、EOF 0x000A）。

const ENDOFCHAIN = 0xfffffffe
const FREESECT = 0xffffffff

/** 复合文档 → 指定名字的流（Buffer）；找不到返回 null */
function readCfbStream(buf, names) {
  if (buf.length < 512 || buf.readUInt32LE(0) !== 0xe011cfd0 || buf.readUInt32LE(4) !== 0xe11ab1a1) throw new Error('不是 OLE 复合文档（.xls）')
  const sectorSize = 1 << buf.readUInt16LE(0x1e)
  const miniSize = 1 << buf.readUInt16LE(0x20)
  const firstDir = buf.readUInt32LE(0x30)
  const miniCutoff = buf.readUInt32LE(0x38)
  const firstMiniFat = buf.readUInt32LE(0x3c)
  let difatSector = buf.readUInt32LE(0x44)
  const sectorOffset = s => (s + 1) * sectorSize
  // DIFAT：头部 109 个 + 后续 DIFAT 扇区
  const fatSectors = []
  for (let i = 0; i < 109; i += 1) {
    const s = buf.readUInt32LE(0x4c + i * 4)
    if (s !== FREESECT && s !== ENDOFCHAIN) fatSectors.push(s)
  }
  let guard = 0
  while (difatSector !== ENDOFCHAIN && difatSector !== FREESECT && guard++ < 10_000) {
    const off = sectorOffset(difatSector)
    const per = sectorSize / 4 - 1
    for (let i = 0; i < per; i += 1) {
      const s = buf.readUInt32LE(off + i * 4)
      if (s !== FREESECT && s !== ENDOFCHAIN) fatSectors.push(s)
    }
    difatSector = buf.readUInt32LE(off + per * 4)
  }
  const fat = []
  for (const s of fatSectors) {
    const off = sectorOffset(s)
    for (let i = 0; i < sectorSize / 4; i += 1) fat.push(buf.readUInt32LE(off + i * 4))
  }
  const chain = start => {
    const out = []
    let s = start
    let n = 0
    while (s !== ENDOFCHAIN && s !== FREESECT && s < fat.length && n++ < 1_000_000) { out.push(s); s = fat[s] }
    return out
  }
  const readChain = (start, size) => {
    const parts = chain(start).map(s => buf.subarray(sectorOffset(s), sectorOffset(s) + sectorSize))
    return Buffer.concat(parts).subarray(0, size)
  }
  const dirBuf = Buffer.concat(chain(firstDir).map(s => buf.subarray(sectorOffset(s), sectorOffset(s) + sectorSize)))
  const entries = []
  for (let off = 0; off + 128 <= dirBuf.length; off += 128) {
    const nameLen = dirBuf.readUInt16LE(off + 0x40)
    const type = dirBuf.readUInt8(off + 0x42)
    if (!type) continue
    const name = dirBuf.subarray(off, off + Math.max(0, nameLen - 2)).toString('utf16le')
    entries.push({ name, type, start: dirBuf.readUInt32LE(off + 0x74), size: dirBuf.readUInt32LE(off + 0x78) })
  }
  const root = entries.find(e => e.type === 5)
  const target = entries.find(e => e.type === 2 && names.includes(e.name))
  if (!target) return null
  if (target.size >= miniCutoff || !root) return readChain(target.start, target.size)
  // 小流：在根条目的 mini stream 里，按 miniFAT 链读
  const miniStream = readChain(root.start, root.size)
  const miniFat = []
  for (const s of chain(firstMiniFat)) {
    const off = sectorOffset(s)
    for (let i = 0; i < sectorSize / 4; i += 1) miniFat.push(buf.readUInt32LE(off + i * 4))
  }
  const parts = []
  let s = target.start
  let n = 0
  while (s !== ENDOFCHAIN && s !== FREESECT && n++ < 1_000_000) {
    parts.push(miniStream.subarray(s * miniSize, (s + 1) * miniSize))
    s = miniFat[s]
  }
  return Buffer.concat(parts).subarray(0, target.size)
}

/** RK 数值编码 → number */
function decodeRk(rk) {
  let v
  if (rk & 0x02) v = rk >> 2
  else {
    const b = Buffer.alloc(8)
    b.writeUInt32LE(rk & 0xfffffffc, 4)
    v = b.readDoubleLE(0)
  }
  return rk & 0x01 ? v / 100 : v
}

/** 共享字符串表：SST 记录与其后的 CONTINUE 记录拼起来读；字符跨记录边界时，新记录开头有 1 字节编码标志 */
function parseSst(segments) {
  const data = Buffer.concat(segments)
  const bounds = []
  let acc = 0
  for (const s of segments) { acc += s.length; bounds.push(acc) }
  let pos = 8
  const unique = data.readUInt32LE(4)
  const nextBound = p => bounds.find(b => b > p) ?? Infinity
  const out = []
  for (let k = 0; k < unique && pos < data.length; k += 1) {
    const cch = data.readUInt16LE(pos)
    let flags = data.readUInt8(pos + 2)
    pos += 3
    let runs = 0
    let ext = 0
    if (flags & 0x08) { runs = data.readUInt16LE(pos); pos += 2 }
    if (flags & 0x04) { ext = data.readUInt32LE(pos); pos += 4 }
    let str = ''
    let left = cch
    while (left > 0) {
      const wide = flags & 0x01
      const end = nextBound(pos)
      const can = Math.min(left, Math.floor((end - pos) / (wide ? 2 : 1)))
      str += wide ? data.subarray(pos, pos + can * 2).toString('utf16le') : data.subarray(pos, pos + can).toString('latin1')
      pos += can * (wide ? 2 : 1)
      left -= can
      if (left > 0) { flags = data.readUInt8(pos); pos += 1 }
    }
    pos += runs * 4 + ext
    out.push(str)
  }
  return out
}

/** XLUnicodeString（LABEL / BOUNDSHEET 名字）：cch 宽度 lenBytes */
function readXlString(b, off, lenBytes) {
  const cch = lenBytes === 1 ? b.readUInt8(off) : b.readUInt16LE(off)
  const flags = b.readUInt8(off + lenBytes)
  const start = off + lenBytes + 1
  return flags & 0x01 ? b.subarray(start, start + cch * 2).toString('utf16le') : b.subarray(start, start + cch).toString('latin1')
}

/**
 * .xls Buffer → [{ name, rows: (string|number|null)[][] }]（按工作表顺序）。
 * 日期单元格是 Excel 序列号（1900 系统），用 excelSerialToIso 换算。
 */
export function readXls(buf) {
  const wb = readCfbStream(Buffer.from(buf), ['Workbook', 'Book'])
  if (!wb) throw new Error('.xls 里没有 Workbook 流')
  const records = []
  for (let pos = 0; pos + 4 <= wb.length;) {
    const type = wb.readUInt16LE(pos)
    const len = wb.readUInt16LE(pos + 2)
    records.push({ type, offset: pos, data: wb.subarray(pos + 4, pos + 4 + len) })
    pos += 4 + len
  }
  let sst = []
  const sheetsMeta = []
  for (let i = 0; i < records.length; i += 1) {
    const r = records[i]
    if (r.type === 0x0085) sheetsMeta.push({ pos: r.data.readUInt32LE(0), name: readXlString(r.data, 6, 1) })
    if (r.type === 0x00fc) {
      const segs = [r.data]
      while (records[i + 1]?.type === 0x003c) { i += 1; segs.push(records[i].data) }
      sst = parseSst(segs)
    }
  }
  const byOffset = new Map(records.map((r, i) => [r.offset, i]))
  return sheetsMeta.map(({ pos, name }) => {
    const rows = []
    const set = (row, col, v) => {
      while (rows.length <= row) rows.push([])
      const line = rows[row]
      while (line.length <= col) line.push(null)
      line[col] = v
    }
    const startIdx = byOffset.get(pos)
    if (startIdx === undefined) return { name, rows }
    for (let i = startIdx + 1; i < records.length; i += 1) {
      const { type, data } = records[i]
      if (type === 0x000a) break
      if (type === 0x00fd) set(data.readUInt16LE(0), data.readUInt16LE(2), sst[data.readUInt32LE(6)] ?? null)
      else if (type === 0x0203) set(data.readUInt16LE(0), data.readUInt16LE(2), data.readDoubleLE(6))
      else if (type === 0x027e) set(data.readUInt16LE(0), data.readUInt16LE(2), decodeRk(data.readUInt32LE(6)))
      else if (type === 0x00bd) {
        const row = data.readUInt16LE(0)
        const first = data.readUInt16LE(2)
        const n = (data.length - 6) / 6
        for (let k = 0; k < n; k += 1) set(row, first + k, decodeRk(data.readUInt32LE(4 + k * 6 + 2)))
      } else if (type === 0x0006) {
        // 公式：只取缓存的数值结果（字节 6–7 为 0xFFFF 时是字符串 / 布尔 / 错误，跳过）
        if (data.readUInt16LE(12) !== 0xffff) set(data.readUInt16LE(0), data.readUInt16LE(2), data.readDoubleLE(6))
      } else if (type === 0x0204) set(data.readUInt16LE(0), data.readUInt16LE(2), readXlString(data, 6, 2))
    }
    return { name, rows }
  })
}

/** Excel 1900 系统序列号 → YYYY-MM-DD（序列号 > 60 时已含 1900-02-29 的历史错误） */
export function excelSerialToIso(serial) {
  if (!Number.isFinite(serial)) return null
  const ms = Date.UTC(1899, 11, 30) + Math.round(serial) * 864e5
  return new Date(ms).toISOString().slice(0, 10)
}

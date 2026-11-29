// 上传前在浏览器里压缩：长边缩到 MAX_EDGE、转 WebP。只在确实变小时替换原图。
// GIF（可能是动图）原样上传；浏览器不支持 createImageBitmap / canvas 编码时也原样上传。
export const MAX_EDGE = 1920
const QUALITY = 0.85
/** 小于这个体积且尺寸不超标的图不处理，避免无谓的有损重编码 */
const SMALL_ENOUGH = 300 * 1024

export async function compressImage(file: File): Promise<File> {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) return file
  if (typeof createImageBitmap !== 'function' || typeof document === 'undefined') return file
  let bitmap: ImageBitmap
  try { bitmap = await createImageBitmap(file) } catch { return file }
  try {
    const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height))
    if (scale === 1 && file.size <= SMALL_ENOUGH) return file
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(bitmap.width * scale))
    canvas.height = Math.max(1, Math.round(bitmap.height * scale))
    const context = canvas.getContext('2d')
    if (!context) return file
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/webp', QUALITY))
    // 部分浏览器不支持 WebP 编码会退回 PNG：不是 WebP 或没变小就用原图
    if (!blob || blob.type !== 'image/webp' || blob.size >= file.size) return file
    return new File([blob], file.name.replace(/\.[^.]+$/, '') + '.webp', { type: 'image/webp', lastModified: file.lastModified })
  } finally {
    bitmap.close()
  }
}

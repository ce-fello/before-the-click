export type ImageSize = { width: number; height: number }
const invalid = () =>
  new Error('Изображение не открывается. Файл может быть повреждён. Выберите другое фото.')
export function imageDimensions(bytes: Uint8Array, type: string): ImageSize {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let size: ImageSize | undefined
  if (type === 'image/png') {
    if (
      bytes.length < 33 ||
      ![137, 80, 78, 71, 13, 10, 26, 10].every((b, i) => bytes[i] === b) ||
      view.getUint32(8) !== 13 ||
      view.getUint32(12) !== 0x49484452
    )
      throw invalid()
    size = { width: view.getUint32(16), height: view.getUint32(20) }
  } else if (type === 'image/jpeg') {
    if (bytes.length < 4 || bytes[0] !== 255 || bytes[1] !== 216) throw invalid()
    let i = 2
    while (i < bytes.length) {
      if (bytes[i++] !== 255) throw invalid()
      while (bytes[i] === 255) i++
      const marker = bytes[i++]
      if (marker === 0xd9 || marker === 0xda) break
      if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue
      if (i + 2 > bytes.length) throw invalid()
      const length = view.getUint16(i)
      if (length < 2 || i + length > bytes.length) throw invalid()
      if (
        [0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(
          marker,
        )
      ) {
        if (length < 8) throw invalid()
        size = { width: view.getUint16(i + 5), height: view.getUint16(i + 3) }
        break
      }
      i += length
    }
  }
  if (!size || size.width < 1 || size.height < 1) throw invalid()
  if (size.width * size.height > 16_000_000)
    throw new Error(
      'Изображение больше 16 мегапикселей. Уменьшите его или обрежьте область вокруг QR.',
    )
  return size
}
export function workingSize(width: number, height: number): ImageSize {
  const scale = Math.min(1, 2048 / Math.max(width, height))
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  }
}

import { imageDimensions, workingSize } from './image-header.ts'
import { createQRDecoder } from './qr-decoder.ts'
import { cropPixels, fullCrop, type CropRect } from './crop.ts'

export async function loadQRImage(file: File, signal?: AbortSignal): Promise<ImageBitmap> {
  if (file.size > 5 * 1024 * 1024)
    throw new Error('Файл больше 5 МБ. Сохраните уменьшенную копию и попробуйте снова.')
  if (!['image/png', 'image/jpeg'].includes(file.type))
    throw new Error('Нужен PNG или JPEG. Сохраните снимок в одном из этих форматов.')
  signal?.throwIfAborted()
  const header = imageDimensions(new Uint8Array(await file.arrayBuffer()), file.type)
  signal?.throwIfAborted()
  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(file)
  } catch {
    throw new Error('Изображение не открывается. Файл может быть повреждён. Выберите другое фото.')
  }
  if (signal?.aborted) {
    bitmap.close()
    signal.throwIfAborted()
  }
  if (
    bitmap.width * bitmap.height > 16_000_000 ||
    !(
      (bitmap.width === header.width && bitmap.height === header.height) ||
      (bitmap.width === header.height && bitmap.height === header.width)
    )
  ) {
    bitmap.close()
    throw new Error(
      'Изображение больше 16 мегапикселей. Уменьшите его или обрежьте область вокруг QR.',
    )
  }
  return bitmap
}
export async function decodeQRBitmap(
  bitmap: ImageBitmap,
  crop: CropRect = fullCrop,
  signal?: AbortSignal,
): Promise<string> {
  const area = cropPixels(crop, bitmap.width, bitmap.height)
  const canvas = document.createElement('canvas')
  const size = workingSize(area.width, area.height)
  canvas.width = size.width
  canvas.height = size.height
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) throw new Error('Браузер не смог прочитать изображение. Попробуйте другой браузер.')
  try {
    signal?.throwIfAborted()
    context.fillStyle = '#ffffff'
    context.fillRect(0, 0, size.width, size.height)
    context.drawImage(
      bitmap,
      area.x,
      area.y,
      area.width,
      area.height,
      0,
      0,
      size.width,
      size.height,
    )
    const text = await decodeFrame(context.getImageData(0, 0, size.width, size.height), signal)
    if (text === null)
      throw new Error('QR не найден. Выделите область вокруг кода или выберите более чёткое фото.')
    return validateQRLink(text)
  } finally {
    canvas.width = 0
    canvas.height = 0
  }
}
export function validateQRLink(text: string): string {
  if (!/^https?:\/\//i.test(text))
    throw new Error(
      'В QR нет веб-ссылки. Это может быть текст, контакт или настройка Wi-Fi. Нужен код с адресом HTTP или HTTPS.',
    )
  if (new TextEncoder().encode(text).length > 4096)
    throw new Error('Ссылка из QR слишком длинная. Максимум 4096 байт.')
  return text
}
export async function decodeFrame(pixels: ImageData, signal?: AbortSignal): Promise<string | null> {
  const decoder = createQRDecoder()
  try {
    return await decoder.read(pixels, signal)
  } finally {
    decoder.close()
  }
}

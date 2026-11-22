export type CropRect = { x: number; y: number; width: number; height: number }
export const fullCrop: CropRect = { x: 0, y: 0, width: 1, height: 1 }
export function cropFromPoints(
  start: { x: number; y: number },
  end: { x: number; y: number },
): CropRect {
  const clamp = (n: number) => Math.max(0, Math.min(1, n))
  const x = clamp(Math.min(start.x, end.x)),
    y = clamp(Math.min(start.y, end.y))
  return {
    x,
    y,
    width: clamp(Math.max(start.x, end.x)) - x,
    height: clamp(Math.max(start.y, end.y)) - y,
  }
}
export function cropPixels(crop: CropRect, width: number, height: number) {
  const values = [crop.x, crop.y, crop.width, crop.height]
  if (
    values.some((n) => !Number.isFinite(n)) ||
    crop.x < 0 ||
    crop.y < 0 ||
    crop.width <= 0 ||
    crop.height <= 0 ||
    crop.x + crop.width > 1.00001 ||
    crop.y + crop.height > 1.00001
  )
    throw new Error('Выделите область внутри изображения.')
  const x = Math.floor(crop.x * width),
    y = Math.floor(crop.y * height)
  const right = Math.min(width, Math.ceil((crop.x + crop.width) * width)),
    bottom = Math.min(height, Math.ceil((crop.y + crop.height) * height))
  if (right - x < 24 || bottom - y < 24)
    throw new Error('Область слишком маленькая. Выделите QR целиком с небольшим полем вокруг.')
  return { x, y, width: right - x, height: bottom - y }
}

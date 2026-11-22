import jsQR from 'jsqr'
self.onmessage = (
  event: MessageEvent<{ pixels: Uint8ClampedArray; width: number; height: number }>,
) => {
  try {
    const { pixels, width, height } = event.data
    const qr = jsQR(pixels, width, height)
    self.postMessage({ text: qr?.data ?? null })
  } catch {
    self.postMessage({ error: 'Не удалось распознать изображение. Попробуйте другое фото.' })
  }
}

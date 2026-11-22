import { afterEach, expect, it, vi } from 'vitest'
import { createCanvas, loadImage } from '@napi-rs/canvas'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import jsQR from 'jsqr'
import { decodeQRBitmap, loadQRImage } from '../src/lib/qr'
import { imageDimensions, workingSize } from '../src/lib/image-header'

const frameSizes: number[] = []
function realCanvasAndDecoder() {
  const original = document.createElement.bind(document)
  vi.spyOn(document, 'createElement').mockImplementation(((
    name: string,
    options?: ElementCreationOptions,
  ) =>
    name === 'canvas'
      ? createCanvas(1, 1)
      : original(name, options)) as typeof document.createElement)
  vi.stubGlobal(
    'Worker',
    class {
      onmessage?: (event: { data: { text: string | null } }) => void
      onerror = null
      postMessage(frame: { pixels: Uint8ClampedArray; width: number; height: number }) {
        frameSizes.push(Math.max(frame.width, frame.height))
        queueMicrotask(() =>
          this.onmessage?.({
            data: { text: jsQR(frame.pixels, frame.width, frame.height)?.data ?? null },
          }),
        )
      }
      terminate() {}
    },
  )
}
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  frameSizes.length = 0
})
it('rejects an image without a QR code', async () => {
  realCanvasAndDecoder()
  const bitmap = createCanvas(256, 256)
  const ctx = bitmap.getContext('2d')
  ctx.fillStyle = 'white'
  ctx.fillRect(0, 0, 256, 256)
  await expect(decodeQRBitmap(bitmap as unknown as ImageBitmap)).rejects.toThrow('QR не найден')
})
for (const fixture of ['transparent-qr.png', 'plain.png', 'lookalike.jpg']) {
  it(`decodes actual ${fixture} through Canvas and jsQR`, async () => {
    realCanvasAndDecoder()
    const bitmap = await loadImage(resolve('tests/fixtures', fixture))
    expect(await decodeQRBitmap(bitmap as unknown as ImageBitmap)).toBe(
      fixture === 'lookalike.jpg' ? 'https://sberbаnk.example' : 'https://example.com',
    )
  })
}
it('keeps cropped transparent QR readable', async () => {
  realCanvasAndDecoder()
  const source = await loadImage(resolve('tests/fixtures/transparent-qr.png'))
  const bitmap = createCanvas(source.width * 2, source.height)
  bitmap.getContext('2d').drawImage(source, source.width, 0)
  expect(
    await decodeQRBitmap(bitmap as unknown as ImageBitmap, { x: 0.5, y: 0, width: 0.5, height: 1 }),
  ).toBe('https://example.com')
})
it('bounds the working frame and releases its canvas after decoding', async () => {
  realCanvasAndDecoder()
  const source = await loadImage(resolve('tests/fixtures/plain.png'))
  const large = createCanvas(4096, 4096)
  const ctx = large.getContext('2d')
  ctx.imageSmoothingEnabled = false
  ctx.drawImage(source, 0, 0, 4096, 4096)
  expect(await decodeQRBitmap(large as unknown as ImageBitmap)).toBe('https://example.com')
  expect(frameSizes).toEqual([2048])
  expect(workingSize(10000, 2000)).toEqual({ width: 2048, height: 410 })
})
it('checks real PNG and JPEG headers before allocating a bitmap', async () => {
  for (const name of ['transparent-qr.png', 'lookalike.jpg']) {
    const bytes = await readFile(resolve('tests/fixtures', name))
    const size = imageDimensions(bytes, name.endsWith('.jpg') ? 'image/jpeg' : 'image/png')
    expect(size.width).toBeGreaterThan(100)
    expect(size.height).toBeGreaterThan(100)
  }
  const bytes = new Uint8Array(await readFile(resolve('tests/fixtures/plain.png')))
  new DataView(bytes.buffer).setUint32(16, 100000)
  const decode = vi.fn()
  vi.stubGlobal('createImageBitmap', decode)
  const fake = {
    size: bytes.length,
    type: 'image/png',
    arrayBuffer: async () => bytes.buffer,
  } as File
  await expect(loadQRImage(fake)).rejects.toThrow('16 мегапикселей')
  expect(decode).not.toHaveBeenCalled()
})
it('rejects truncated or malformed headers and cancellation before bitmap decoding', async () => {
  for (const bytes of [new Uint8Array(), new Uint8Array([255, 216, 255, 224, 0, 99])])
    expect(() => imageDimensions(bytes, 'image/jpeg')).toThrow()
  const decode = vi.fn()
  vi.stubGlobal('createImageBitmap', decode)
  const c = new AbortController()
  c.abort()
  await expect(loadQRImage({ size: 10, type: 'image/png' } as File, c.signal)).rejects.toThrow()
  expect(decode).not.toHaveBeenCalled()
})

it('releases a bitmap that arrives after photo cancellation', async () => {
  const bytes = await readFile(resolve('tests/fixtures/plain.png'))
  let finish!: (image: ImageBitmap) => void
  const decode = vi.fn(
    () =>
      new Promise<ImageBitmap>((done) => {
        finish = done
      }),
  )
  vi.stubGlobal('createImageBitmap', decode)
  const c = new AbortController()
  const pending = loadQRImage(
    {
      size: bytes.length,
      type: 'image/png',
      arrayBuffer: async () =>
        bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
    } as File,
    c.signal,
  )
  await vi.waitFor(() => expect(decode).toHaveBeenCalledOnce())
  c.abort()
  const close = vi.fn()
  finish({ width: 264, height: 264, close } as unknown as ImageBitmap)
  await expect(pending).rejects.toThrow()
  expect(close).toHaveBeenCalledOnce()
})

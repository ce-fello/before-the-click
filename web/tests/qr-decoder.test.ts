import { afterEach, expect, it, vi } from 'vitest'
import { createQRDecoder } from '../src/lib/qr-decoder'
import { cropFromPoints, cropPixels } from '../src/lib/crop'

afterEach(() => vi.useRealTimers())
function fixture() {
  const worker = {
    onmessage: null as Worker['onmessage'],
    onerror: null as Worker['onerror'],
    postMessage: vi.fn(),
    terminate: vi.fn(),
  }
  const factory = vi.fn(() => worker)
  const pixels = () => ({ data: new Uint8ClampedArray(16), width: 2, height: 2 }) as ImageData
  const answer = (text: string | null) =>
    worker.onmessage?.call({} as Worker, { data: { text } } as MessageEvent)
  return { worker, factory, pixels, answer }
}
it('reuses one worker across frames and terminates it once', async () => {
  const f = fixture(),
    reader = createQRDecoder(f.factory)
  const first = reader.read(f.pixels())
  f.answer(null)
  expect(await first).toBeNull()
  const second = reader.read(f.pixels())
  f.answer('https://example.com')
  expect(await second).toBe('https://example.com')
  expect(f.factory).toHaveBeenCalledTimes(1)
  reader.close()
  reader.close()
  expect(f.worker.terminate).toHaveBeenCalledTimes(1)
})
it('aborts pending decoding and ignores a late frame', async () => {
  const f = fixture(),
    reader = createQRDecoder(f.factory),
    controller = new AbortController()
  const pending = reader.read(f.pixels(), controller.signal)
  const rejected = expect(pending).rejects.toMatchObject({ name: 'AbortError' })
  controller.abort()
  f.answer('https://old.example')
  await rejected
  expect(f.worker.terminate).toHaveBeenCalledTimes(1)
  await expect(reader.read(f.pixels())).rejects.toMatchObject({ name: 'AbortError' })
})
it('rejects overlapping frames without dropping the first one', async () => {
  const f = fixture(),
    reader = createQRDecoder(f.factory)
  const pending = reader.read(f.pixels())
  await expect(reader.read(f.pixels())).rejects.toThrow('текущего кадра')
  f.answer(null)
  await pending
  reader.close()
})
it('terminates a worker that exceeds its deadline', async () => {
  vi.useFakeTimers()
  const f = fixture(),
    reader = createQRDecoder(f.factory, 20)
  const pending = reader.read(f.pixels())
  const rejected = expect(pending).rejects.toThrow('слишком много времени')
  await vi.advanceTimersByTimeAsync(21)
  await rejected
  expect(f.worker.terminate).toHaveBeenCalledTimes(1)
})
it('cleans up after a postMessage failure', async () => {
  const f = fixture()
  f.worker.postMessage.mockImplementation(() => {
    throw Error('transfer failed')
  })
  const reader = createQRDecoder(f.factory)
  await expect(reader.read(f.pixels())).rejects.toThrow('transfer failed')
  expect(f.worker.terminate).toHaveBeenCalledTimes(1)
})
it('crop handles reversed drag directions and clamps to image bounds', () => {
  expect(cropFromPoints({ x: 0.8, y: 0.9 }, { x: 0.2, y: 0.1 })).toEqual({
    x: 0.2,
    y: 0.1,
    width: 0.6000000000000001,
    height: 0.8,
  })
  expect(cropFromPoints({ x: -1, y: -1 }, { x: 2, y: 2 })).toEqual({
    x: 0,
    y: 0,
    width: 1,
    height: 1,
  })
  expect(cropPixels({ x: 0.25, y: 0.2, width: 0.5, height: 0.6 }, 1000, 500)).toEqual({
    x: 250,
    y: 100,
    width: 500,
    height: 300,
  })
})
it('rejects crop coordinates outside the image and tiny areas', () => {
  for (const crop of [
    { x: NaN, y: 0, width: 1, height: 1 },
    { x: 0.8, y: 0, width: 0.4, height: 1 },
    { x: 0, y: 0, width: 0.01, height: 0.01 },
  ])
    expect(() => cropPixels(crop, 1000, 500)).toThrow()
})

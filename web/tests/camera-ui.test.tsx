import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { CameraScanner } from '../src/components/CameraScanner'

const readers = vi.hoisted(
  () => [] as { read: ReturnType<typeof vi.fn>; close: ReturnType<typeof vi.fn> }[],
)
vi.mock('../src/lib/qr-decoder', () => ({
  createQRDecoder: () => {
    const reader = { read: vi.fn(async () => null), close: vi.fn() }
    readers.push(reader)
    return reader
  },
}))
function stream(id: string, torch: boolean) {
  let enabled = false
  const track = {
    stop: vi.fn(),
    getSettings: () => ({ deviceId: id, torch: enabled }),
    getCapabilities: () => ({ torch }),
    applyConstraints: vi.fn(async (value: any) => {
      enabled = value.advanced[0].torch
    }),
  }
  return {
    track,
    value: { getTracks: () => [track], getVideoTracks: () => [track] } as unknown as MediaStream,
  }
}
let back: ReturnType<typeof stream>,
  front: ReturnType<typeof stream>,
  getUserMedia: ReturnType<typeof vi.fn>
beforeEach(() => {
  readers.length = 0
  back = stream('back', true)
  front = stream('front', false)
  getUserMedia = vi.fn(async (constraints: any) =>
    constraints.video.deviceId?.exact === 'front' ? front.value : back.value,
  )
  vi.stubGlobal('isSecureContext', true)
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: {
      getUserMedia,
      enumerateDevices: vi.fn(async () => [
        { kind: 'videoinput', deviceId: 'back', label: 'Задняя камера' },
        { kind: 'videoinput', deviceId: 'front', label: 'Передняя камера' },
      ]),
    },
  })
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue()
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {})
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    drawImage: vi.fn(),
    getImageData: () => ({ width: 2, height: 2, data: new Uint8ClampedArray(16) }),
  } as unknown as CanvasRenderingContext2D)
  Object.defineProperty(HTMLVideoElement.prototype, 'readyState', {
    configurable: true,
    get: () => 2,
  })
  Object.defineProperty(HTMLVideoElement.prototype, 'videoWidth', {
    configurable: true,
    get: () => 1280,
  })
  Object.defineProperty(HTMLVideoElement.prototype, 'videoHeight', {
    configurable: true,
    get: () => 720,
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})
const props = () => ({ onStart: vi.fn(), onRead: vi.fn(), onError: vi.fn(), onChooseFile: vi.fn() })

it('requests rear video without audio and offers supported controls', async () => {
  const p = props()
  render(<CameraScanner {...p} />)
  expect(getUserMedia).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Включить камеру' }))
  await screen.findByRole('combobox', { name: 'Выбор камеры' })
  expect(getUserMedia.mock.calls[0][0]).toMatchObject({
    audio: false,
    video: { facingMode: { ideal: 'environment' } },
  })
  fireEvent.click(screen.getByRole('button', { name: 'Включить фонарик' }))
  await screen.findByRole('button', { name: 'Выключить фонарик' })
  expect(back.track.applyConstraints).toHaveBeenCalledWith({ advanced: [{ torch: true }] })
  fireEvent.click(screen.getByRole('button', { name: 'Выключить камеру' }))
  expect(back.track.stop).toHaveBeenCalledTimes(1)
  expect(readers[0].close).toHaveBeenCalledTimes(1)
})
it('switches devices only after releasing the previous stream', async () => {
  const p = props()
  render(<CameraScanner {...p} />)
  fireEvent.click(screen.getByRole('button', { name: 'Включить камеру' }))
  const select = await screen.findByRole('combobox', { name: 'Выбор камеры' })
  fireEvent.change(select, { target: { value: 'front' } })
  await waitFor(() => expect(getUserMedia).toHaveBeenCalledTimes(2))
  expect(back.track.stop).toHaveBeenCalledTimes(1)
  expect(getUserMedia.mock.calls[1][0].video.deviceId).toEqual({ exact: 'front' })
  expect(screen.queryByRole('button', { name: 'Включить фонарик' })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Выбрать фото вместо камеры' }))
  expect(front.track.stop).toHaveBeenCalledTimes(1)
  expect(p.onChooseFile).toHaveBeenCalledTimes(1)
})
it('stops after a decoded frame without opening or submitting the URL', async () => {
  const p = props()
  render(<CameraScanner {...p} />)
  fireEvent.click(screen.getByRole('button', { name: 'Включить камеру' }))
  await waitFor(() => expect(readers).toHaveLength(1))
  readers[0].read.mockResolvedValue('https://example.com')
  await waitFor(() => expect(p.onRead).toHaveBeenCalledWith('https://example.com'))
  expect(back.track.stop).toHaveBeenCalledTimes(1)
  expect(readers[0].close).toHaveBeenCalledTimes(1)
  expect(screen.getByRole('button', { name: 'Включить камеру' })).toBeTruthy()
})
it('releases the camera when the page is hidden or unmounted', async () => {
  const p = props()
  const view = render(<CameraScanner {...p} />)
  fireEvent.click(screen.getByRole('button', { name: 'Включить камеру' }))
  await screen.findByRole('combobox', { name: 'Выбор камеры' })
  Object.defineProperty(document, 'hidden', { configurable: true, value: true })
  fireEvent(document, new Event('visibilitychange'))
  expect(back.track.stop).toHaveBeenCalledTimes(1)
  view.unmount()
  expect(back.track.stop).toHaveBeenCalledTimes(1)
  Object.defineProperty(document, 'hidden', { configurable: true, value: false })
})
it('reports denied access and leaves the file fallback usable', async () => {
  getUserMedia.mockRejectedValue(new DOMException('Denied', 'NotAllowedError'))
  const p = props()
  render(<CameraScanner {...p} />)
  fireEvent.click(screen.getByRole('button', { name: 'Включить камеру' }))
  await waitFor(() => expect(p.onError).toHaveBeenCalledWith(expect.stringContaining('Разрешите')))
  fireEvent.click(screen.getByRole('button', { name: 'Выбрать фото вместо камеры' }))
  expect(p.onChooseFile).toHaveBeenCalledTimes(1)
})
it('does not request access over an insecure connection', () => {
  vi.stubGlobal('isSecureContext', false)
  const p = props()
  render(<CameraScanner {...p} />)
  fireEvent.click(screen.getByRole('button', { name: 'Включить камеру' }))
  expect(getUserMedia).not.toHaveBeenCalled()
  expect(p.onError).toHaveBeenCalledWith(expect.stringContaining('HTTPS'))
})
it('handles a rejected torch command without losing the active scanner', async () => {
  back.track.applyConstraints.mockRejectedValue(Error('not supported now'))
  const p = props()
  render(<CameraScanner {...p} />)
  fireEvent.click(screen.getByRole('button', { name: 'Включить камеру' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Включить фонарик' }))
  expect((await screen.findByRole('alert')).textContent).toContain('фонарик')
  expect(back.track.stop).not.toHaveBeenCalled()
})

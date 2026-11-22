import { test } from 'node:test'
import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'
import { startCameraSession, cameraError } from '../src/lib/camera-session.ts'
import { validateQRLink } from '../src/lib/qr.ts'
import jsQR from 'jsqr'
import QRCode from 'qrcode'

function setup(overrides = {}) {
  const state = { stopped: 0, detached: 0, ready: 0, read: [], errors: [], decodes: 0 }
  const stream = {
    getTracks: () => [
      {
        stop() {
          state.stopped++
        },
      },
    ],
  }
  const options = {
    requestStream: async () => stream,
    attach: async () => {},
    detach: () => state.detached++,
    capture: () => ({}),
    decode: async () => {
      state.decodes++
      return null
    },
    onReady: () => state.ready++,
    onRead: (text) => state.read.push(text),
    onError: (error) => state.errors.push(error),
    ...overrides,
  }
  return { state, stream, options }
}
test('cancel before permission: late stream is stopped, never attached', async () => {
  let grant
  let attached = 0
  const f = setup({
    requestStream: () => new Promise((r) => (grant = r)),
    attach: async () => {
      attached++
    },
  })
  const stop = startCameraSession(f.options)
  await delay(0)
  stop()
  stop()
  grant(f.stream)
  await delay(0)
  assert.equal(f.state.stopped, 1)
  assert.equal(attached, 0)
  assert.deepEqual(f.state.read, [])
  assert.equal(f.state.detached, 1)
})
test('QR from a synthetic camera frame is read once and stops tracks', async () => {
  const text = 'https://sberbаnk.example'
  const qr = QRCode.create(text)
  const scale = 6,
    margin = 4,
    size = (qr.modules.size + margin * 2) * scale
  const pixels = new Uint8ClampedArray(size * size * 4).fill(255)
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const mx = Math.floor(x / scale) - margin,
        my = Math.floor(y / scale) - margin
      if (
        mx >= 0 &&
        my >= 0 &&
        mx < qr.modules.size &&
        my < qr.modules.size &&
        qr.modules.get(my, mx)
      ) {
        const i = (y * size + x) * 4
        pixels[i] = pixels[i + 1] = pixels[i + 2] = 0
      }
    }
  const f = setup({
    capture: () => pixels,
    decode: async (frame) => jsQR(frame, size, size)?.data ?? null,
  })
  const stop = startCameraSession(f.options)
  await delay(0)
  stop()
  assert.deepEqual(f.state.read, [text])
  assert.equal(f.state.stopped, 1)
  assert.equal(f.state.detached, 1)
})
test('cancel during decoding discards the result and aborts worker signal', async () => {
  let resolve
  let signal
  const f = setup({
    decode: (_, s) => {
      signal = s
      return new Promise((r) => (resolve = r))
    },
  })
  const stop = startCameraSession(f.options)
  await delay(0)
  stop()
  resolve('https://example.com')
  await delay(0)
  assert.equal(signal.aborted, true)
  assert.equal(f.state.stopped, 1)
  assert.deepEqual(f.state.read, [])
})
test('cancel while video play is pending does not restart scanning', async () => {
  let played
  const f = setup({ attach: () => new Promise((r) => (played = r)) })
  const stop = startCameraSession(f.options)
  await delay(0)
  stop()
  played()
  await delay(0)
  assert.equal(f.state.stopped, 1)
  assert.equal(f.state.decodes, 0)
  assert.equal(f.state.ready, 0)
})
test('permission denial becomes an actionable error', async () => {
  const error = new DOMException('Denied', 'NotAllowedError')
  const f = setup({
    requestStream: async () => {
      throw error
    },
  })
  startCameraSession(f.options)
  await delay(0)
  assert.deepEqual(f.state.errors, [error])
  assert.match(cameraError(error), /Разрешите/)
  assert.equal(f.state.detached, 1)
})
test('decoder failure releases camera', async () => {
  const f = setup({
    decode: async () => {
      throw Error('worker failed')
    },
  })
  startCameraSession(f.options)
  await delay(0)
  assert.equal(f.state.stopped, 1)
  assert.equal(f.state.errors.length, 1)
})
test('scan deadline stops an empty stream', async () => {
  const f = setup({ timeoutMs: 10 })
  startCameraSession(f.options)
  await delay(30)
  assert.equal(f.state.stopped, 1)
  assert.equal(f.state.errors.length, 1)
  assert.deepEqual(f.state.read, [])
})
test('only bounded HTTP links from QR can be submitted', () => {
  assert.equal(validateQRLink('https://example.com'), 'https://example.com')
  for (const s of ['WIFI:T:WPA;', 'javascript:alert(1)', 'https://example.com/' + 'а'.repeat(3000)])
    assert.throws(() => validateQRLink(s))
})

test('permission deadline has its own error and closes late streams', async () => {
  let grant
  const f = setup({ permissionTimeoutMs: 10, requestStream: () => new Promise((r) => (grant = r)) })
  startCameraSession(f.options)
  await delay(30)
  assert.match(f.state.errors[0].message, /Разрешение/)
  assert.doesNotMatch(f.state.errors[0].message, /Код пока не найден/)
  grant(f.stream)
  await delay(0)
  assert.equal(f.state.stopped, 1)
  assert.equal(f.state.ready, 0)
})
test('scan deadline starts only after video is ready', async () => {
  let played
  const phases = []
  const f = setup({
    timeoutMs: 10,
    startTimeoutMs: 100,
    attach: () => new Promise((r) => (played = r)),
    onPhase: (p) => phases.push(p),
  })
  startCameraSession(f.options)
  await delay(30)
  assert.equal(f.state.errors.length, 0)
  played()
  await delay(30)
  assert.match(f.state.errors[0].message, /Код пока не найден/)
  assert.deepEqual(phases, ['asking', 'starting', 'scanning'])
  assert.equal(f.state.stopped, 1)
})
test('video start timeout stops tracks and explains the right phase', async () => {
  const f = setup({ startTimeoutMs: 10, attach: () => new Promise(() => {}) })
  startCameraSession(f.options)
  await delay(30)
  assert.match(f.state.errors[0].message, /не начала показывать/)
  assert.equal(f.state.stopped, 1)
})
test('synchronous permission failures also release session resources', async () => {
  let closed = 0
  const f = setup({
    requestStream: () => {
      throw Error('unavailable')
    },
    onStop: () => closed++,
  })
  startCameraSession(f.options)
  await delay(0)
  assert.equal(closed, 1)
  assert.equal(f.state.errors.length, 1)
})

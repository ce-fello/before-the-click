type Stream = { getTracks(): { stop(): void }[] }
export type CameraPhase = 'asking' | 'starting' | 'scanning'
export type CameraSessionOptions<T extends Stream, F> = {
  requestStream(): Promise<T>
  attach(stream: T): Promise<void>
  detach(): void
  capture(): F | null
  decode(frame: F, signal: AbortSignal): Promise<string | null>
  onReady(stream: T): void
  onPhase?(phase: CameraPhase): void
  onStop?(): void
  onRead(text: string): void
  onError(error: unknown): void
  timeoutMs?: number
  permissionTimeoutMs?: number
  startTimeoutMs?: number
}

export function startCameraSession<T extends Stream, F>(
  options: CameraSessionOptions<T, F>,
): () => void {
  const controller = new AbortController()
  let stream: T | undefined
  let nextFrameTimer: ReturnType<typeof setTimeout> | undefined
  let deadlineTimer: ReturnType<typeof setTimeout> | undefined
  function setDeadline(timeoutMs: number, message: string) {
    clearTimeout(deadlineTimer)
    deadlineTimer = setTimeout(() => fail(new Error(message)), timeoutMs)
  }
  function stop() {
    if (controller.signal.aborted) return
    controller.abort()
    clearTimeout(deadlineTimer)
    clearTimeout(nextFrameTimer)
    stream?.getTracks().forEach((track) => track.stop())
    options.detach()
    options.onStop?.()
  }
  function fail(error: unknown) {
    if (!controller.signal.aborted) {
      stop()
      options.onError(error)
    }
  }
  async function scan() {
    if (controller.signal.aborted) return
    try {
      const frame = options.capture()
      const text = frame === null ? null : await options.decode(frame, controller.signal)
      if (controller.signal.aborted) return
      if (text !== null) {
        stop()
        options.onRead(text)
        return
      }
      nextFrameTimer = setTimeout(() => void scan(), 250)
    } catch (error) {
      fail(error)
    }
  }
  options.onPhase?.('asking')
  setDeadline(
    options.permissionTimeoutMs ?? 30000,
    'Разрешение на камеру не получено. Разрешите доступ в браузере и включите камеру снова или выберите фото.',
  )
  // Микрозадача перехватывает и синхронный отказ браузера при запросе камеры.
  Promise.resolve()
    .then(() => {
      if (controller.signal.aborted) return
      return options.requestStream()
    })
    .then(async (acquired) => {
      if (!acquired) return
      if (controller.signal.aborted) {
        acquired.getTracks().forEach((track) => track.stop())
        return
      }
      stream = acquired
      options.onPhase?.('starting')
      setDeadline(
        options.startTimeoutMs ?? 10000,
        'Камера не начала показывать изображение. Закройте другие приложения с камерой и попробуйте снова.',
      )
      try {
        await options.attach(acquired)
        if (controller.signal.aborted) return
        options.onPhase?.('scanning')
        options.onReady(acquired)
        setDeadline(
          options.timeoutMs ?? 60000,
          'Код пока не найден. Поднесите его ближе, добавьте света или выберите фото.',
        )
        await scan()
      } catch (error) {
        fail(error)
      }
    })
    .catch(fail)
  return stop
}

export function cameraError(error: unknown): string {
  const name =
    error && typeof error === 'object' && 'name' in error && typeof error.name === 'string'
      ? error.name
      : ''
  switch (name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return 'Нет доступа к камере. Разрешите его в настройках сайта или выберите фото QR.'
    case 'NotFoundError':
    case 'OverconstrainedError':
      return 'Эта камера недоступна. Выберите другую камеру или фото QR.'
    case 'NotReadableError':
    case 'AbortError':
      return 'Камера недоступна или занята другим приложением. Закройте его и попробуйте ещё раз.'
    default:
      return error instanceof Error
        ? error.message
        : 'Не удалось включить камеру. Можно выбрать фото QR.'
  }
}

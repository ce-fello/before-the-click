type WorkerPort = Pick<Worker, 'postMessage' | 'terminate' | 'onmessage' | 'onerror'>
export interface QRDecoder {
  read(pixels: ImageData, signal?: AbortSignal): Promise<string | null>
  close(): void
}

export function createQRDecoder(
  factory: () => WorkerPort = () =>
    new Worker(new URL('./qr.worker.ts', import.meta.url), { type: 'module' }),
  timeoutMs = 8000,
): QRDecoder {
  let worker: WorkerPort | undefined
  let closed = false
  let pending:
    | {
        resolve: (text: string | null) => void
        reject: (error: unknown) => void
        cleanup: () => void
      }
    | undefined
  function close(error: unknown = new DOMException('Распознавание остановлено', 'AbortError')) {
    if (closed) return
    closed = true
    worker?.terminate()
    worker = undefined
    const request = pending
    pending = undefined
    request?.cleanup()
    request?.reject(error)
  }
  return {
    close,
    read(pixels, signal) {
      if (closed || signal?.aborted)
        return Promise.reject(new DOMException('Распознавание остановлено', 'AbortError'))
      if (pending) return Promise.reject(new Error('Дождитесь завершения текущего кадра.'))
      return new Promise((resolve, reject) => {
        try {
          if (!worker) {
            worker = factory()
            worker.onmessage = (event: MessageEvent<{ text?: string | null; error?: string }>) => {
              if (!pending) return
              if (event.data.error) {
                close(new Error(event.data.error))
                return
              }
              const request = pending
              pending = undefined
              request.cleanup()
              request.resolve(event.data.text ?? null)
            }
            worker.onerror = () =>
              close(new Error('Не удалось распознать изображение. Попробуйте другое фото.'))
          }
          const abort = () => close()
          const timer = setTimeout(
            () =>
              close(
                new Error(
                  'Распознавание заняло слишком много времени. Выделите область QR или поднесите его ближе.',
                ),
              ),
            timeoutMs,
          )
          pending = {
            resolve,
            reject,
            cleanup: () => {
              clearTimeout(timer)
              signal?.removeEventListener('abort', abort)
            },
          }
          signal?.addEventListener('abort', abort, { once: true })
          worker.postMessage({ pixels: pixels.data, width: pixels.width, height: pixels.height }, [
            pixels.data.buffer,
          ])
        } catch (error) {
          if (pending) close(error)
          else {
            close()
            reject(error)
          }
        }
      })
    },
  }
}

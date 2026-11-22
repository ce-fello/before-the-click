import { useEffect, useRef, useState } from 'react'
import { loadQRImage, decodeQRBitmap } from '../lib/qr'
import type { CropRect } from '../lib/crop'
import type { InputAction } from '../lib/input-state'
export function usePhotoDecode(
  dispatch: (action: InputAction) => void,
  setError: (message: string) => void,
) {
  const active = useRef<AbortController | null>(null)
  const [reading, setReading] = useState(false)
  useEffect(() => () => active.current?.abort(), [])
  async function read(file: File, crop?: CropRect) {
    if (active.current) return
    const controller = new AbortController()
    active.current = controller
    dispatch({ type: 'photoStart' })
    setReading(true)
    try {
      const bitmap = await loadQRImage(file, controller.signal)
      try {
        if (controller.signal.aborted) return
        dispatch({ type: 'photoReady', file })
        const url = await decodeQRBitmap(bitmap, crop, controller.signal)
        if (!controller.signal.aborted) dispatch({ type: 'decoded', url, fileName: file.name })
      } finally {
        bitmap.close()
      }
    } catch (error) {
      if (!controller.signal.aborted)
        setError(
          error instanceof Error ? error.message : 'Не удалось прочитать QR. Выберите другое фото.',
        )
    } finally {
      if (active.current === controller) {
        active.current = null
        setReading(false)
      }
    }
  }
  function cancel() {
    active.current?.abort()
    active.current = null
    setReading(false)
    setError('Распознавание остановлено. Можно выбрать другое фото.')
  }
  return { reading, read, cancel }
}

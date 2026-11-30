import { useEffect, useRef, useState } from 'react'
import { compareSticker, readPoint, type TrustedQR } from '../lib/registry'
import type { Result } from '../lib/types'
const ANALYSIS_TIMEOUT_MS = 16000

export type ErrorField = 'url' | 'expected' | null
export function useAnalysis() {
  const [result, setResult] = useState<Result | null>(null)
  const [sticker, setSticker] = useState<Result['sticker']>()
  const [error, setErrorText] = useState('')
  const [errorField, setErrorField] = useState<ErrorField>(null)
  const [checking, setChecking] = useState(false)
  const active = useRef<AbortController | null>(null)
  useEffect(() => () => active.current?.abort(), [])
  function setError(message: string, field: ErrorField = null) {
    setErrorText(message)
    setErrorField(field)
  }
  function reset() {
    setResult(null)
    setSticker(undefined)
    setError('')
  }
  async function analyze(
    input: {
      url: string
      expected_domain: string
      follow_redirects: boolean
    },
    point: TrustedQR | null = null,
  ) {
    if (active.current) return
    reset()
    setChecking(true)
    const controller = new AbortController()
    active.current = controller
    const timer = setTimeout(() => controller.abort(), ANALYSIS_TIMEOUT_MS)
    try {
      let sticker: Result['sticker']
      if (point) {
        const saved = await readPoint(point.place)
        if (!saved || saved.address !== point.address)
          throw Error('Запись реестра изменилась. Обновите страницу и выберите место заново.')
        try {
          sticker = compareSticker(saved, input.url)
        } catch (e) {
          throw Error(
            `Возможна подмена QR. Адрес наклейки нельзя подтвердить по реестру. ${e instanceof Error ? e.message : ''}`,
          )
        }
        controller.signal.throwIfAborted()
        setSticker(sticker)
        input = { ...input, expected_domain: new URL(saved.address).hostname }
      }
      controller.signal.throwIfAborted()
      const response = await fetch('/api/v1/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
        signal: controller.signal,
      })
      if (!response.headers.get('Content-Type')?.includes('application/json'))
        throw Error('Сервис временно недоступен. Попробуйте ещё раз чуть позже.')
      const data = await response.json()
      if (controller.signal.aborted) return
      if (!response.ok) {
        setError(
          data.error || 'Проверка недоступна. Попробуйте ещё раз.',
          data.field === 'url' || data.field === 'expected' ? data.field : null,
        )
        return
      }
      setResult({ ...data, sticker })
    } catch (error) {
      setError(analysisErrorMessage(error, controller.signal.aborted))
    } finally {
      clearTimeout(timer)
      active.current = null
      setChecking(false)
    }
  }
  return {
    result,
    sticker,
    error,
    errorField,
    checking,
    analyze,
    reset,
    setError,
    cancel: () => active.current?.abort(),
  }
}

function analysisErrorMessage(error: unknown, aborted: boolean): string {
  if (aborted) return 'Проверка остановлена или время ожидания истекло. Можно попробовать снова.'
  if (error instanceof TypeError)
    return 'Не удалось связаться с сервисом. Проверьте подключение и попробуйте снова.'
  if (error instanceof Error) return error.message
  return 'Не удалось проверить адрес. Попробуйте снова.'
}

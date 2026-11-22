import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { cropFromPoints, fullCrop, type CropRect } from '../lib/crop'
import { loadQRImage } from '../lib/qr'

export function CropEditor({
  file,
  onApply,
  onCancel,
}: {
  file: File
  onApply: (crop: CropRect) => void
  onCancel: () => void
}) {
  const [preview, setPreview] = useState('')
  const [width, setWidth] = useState(520)
  const [crop, setCrop] = useState<CropRect>(fullCrop)
  const [error, setError] = useState('')
  const anchor = useRef<{ x: number; y: number } | null>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    let disposed = false
    let objectURL = ''
    void loadQRImage(file)
      .then((bitmap) => {
        if (!disposed) {
          objectURL = URL.createObjectURL(file)
          setPreview(objectURL)
          setWidth(Math.min(520, (420 * bitmap.width) / bitmap.height))
          heading.current?.focus()
        }
        bitmap.close()
      })
      .catch((error) => {
        if (!disposed) setError(error instanceof Error ? error.message : 'Не удалось открыть фото.')
      })
    return () => {
      disposed = true
      if (objectURL) URL.revokeObjectURL(objectURL)
    }
  }, [file])
  function point(event: PointerEvent<HTMLDivElement>) {
    const box = event.currentTarget.getBoundingClientRect()
    return { x: (event.clientX - box.left) / box.width, y: (event.clientY - box.top) / box.height }
  }
  function adjust(edge: 'left' | 'right' | 'top' | 'bottom', value: number) {
    const fraction = value / 100
    setCrop((previous) => {
      const right = previous.x + previous.width,
        bottom = previous.y + previous.height
      if (edge === 'left') {
        const x = Math.min(fraction, right - 0.05)
        return { ...previous, x, width: right - x }
      }
      if (edge === 'right') return { ...previous, width: Math.max(0.05, 1 - fraction - previous.x) }
      if (edge === 'top') {
        const y = Math.min(fraction, bottom - 0.05)
        return { ...previous, y, height: bottom - y }
      }
      return { ...previous, height: Math.max(0.05, 1 - fraction - previous.y) }
    })
  }
  function maximumMargin(edge: 'left' | 'right' | 'top' | 'bottom') {
    const limits = {
      left: crop.x + crop.width - 0.05,
      right: 1 - crop.x - 0.05,
      top: crop.y + crop.height - 0.05,
      bottom: 1 - crop.y - 0.05,
    }
    return Math.floor(limits[edge] * 100)
  }
  const margins = [
    ['left', 'Слева', crop.x],
    ['right', 'Справа', 1 - crop.x - crop.width],
    ['top', 'Сверху', crop.y],
    ['bottom', 'Снизу', 1 - crop.y - crop.height],
  ] as const
  return (
    <section className="crop-editor" aria-label="Выделение QR на фото">
      <h3 tabIndex={-1} ref={heading}>
        Выделите QR целиком
      </h3>
      <p>
        Проведите по фото от одного угла к другому. Оставьте немного свободного места вокруг кода.
      </p>
      {preview && (
        <div
          className="crop-surface"
          style={{ width, maxWidth: '100%' }}
          onPointerDown={(event) => {
            if (event.button !== 0 || event.isPrimary === false) return
            anchor.current = point(event)
            event.currentTarget.setPointerCapture(event.pointerId)
          }}
          onPointerMove={(event) => {
            if (anchor.current) setCrop(cropFromPoints(anchor.current, point(event)))
          }}
          onPointerUp={(event) => {
            if (anchor.current) {
              const next = cropFromPoints(anchor.current, point(event))
              if (next.width >= 0.05 && next.height >= 0.05) setCrop(next)
              else setCrop(fullCrop)
            }
            anchor.current = null
          }}
          onPointerCancel={() => {
            anchor.current = null
            setCrop(fullCrop)
          }}
        >
          <img src={preview} alt="Фото с QR для выделения области" draggable={false} />
          <div
            className="crop-outline"
            style={{
              left: `${crop.x * 100}%`,
              top: `${crop.y * 100}%`,
              width: `${crop.width * 100}%`,
              height: `${crop.height * 100}%`,
            }}
          />
        </div>
      )}
      <details className="crop-keyboard">
        <summary>Настроить границы ползунками</summary>
        <div>
          {margins.map(([edge, label, value]) => (
            <label key={edge}>
              {label} · {Math.round(value * 100)}%
              <input
                type="range"
                aria-label={`Отступ ${label.toLowerCase()}`}
                min="0"
                max={maximumMargin(edge)}
                value={Math.round(value * 100)}
                onChange={(event) => adjust(edge, Number(event.target.value))}
              />
            </label>
          ))}
        </div>
      </details>
      {error && <p role="alert">{error}</p>}
      <div className="crop-actions">
        <button
          type="button"
          className="primary"
          disabled={!preview || crop.width < 0.05 || crop.height < 0.05}
          onClick={() => onApply(crop)}
        >
          Считать выделенный QR
        </button>
        <button type="button" className="secondary" onClick={() => setCrop(fullCrop)}>
          Всё фото
        </button>
        <button type="button" className="text-action" onClick={onCancel}>
          Отмена обрезки
        </button>
      </div>
      <small>Исходный файл не изменяется и никуда не отправляется.</small>
    </section>
  )
}

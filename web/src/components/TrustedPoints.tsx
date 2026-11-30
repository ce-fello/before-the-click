import { useEffect, useState, type FormEvent } from 'react'
import { listPoints, registerPoint, removePoint, webAddress, type TrustedQR } from '../lib/registry'
import { decodeQRBitmap, loadQRImage } from '../lib/qr'

type Props = {
  point: TrustedQR | null
  onSelect: (point: TrustedQR | null) => void
  disabled: boolean
}

export function TrustedPoints({ point, onSelect, disabled }: Props) {
  const [points, setPoints] = useState<TrustedQR[]>([])
  const [editing, setEditing] = useState(false)
  const [working, setWorking] = useState(false)
  const [place, setPlace] = useState('')
  const [address, setAddress] = useState('')
  const [error, setError] = useState('')
  const [ready, setReady] = useState(false)

  useEffect(() => {
    let current = true
    listPoints()
      .then((rows) => {
        if (!current) return
        setPoints(rows)
        setEditing(!rows.length)
        setReady(true)
      })
      .catch(() => {
        if (current)
          setError('Браузер не открыл локальный реестр. Разрешите хранение данных сайта.')
      })
    return () => {
      current = false
    }
  }, [])

  async function save(event: FormEvent) {
    event.preventDefault()
    setError('')
    const entry = { place: place.trim(), address: address.trim() }
    if (!entry.place) {
      setError('Укажите место размещения QR-кода.')
      return
    }
    setWorking(true)
    try {
      webAddress(entry.address)
      await registerPoint(entry)
      setPoints(await listPoints())
      setEditing(false)
      setPlace('')
      setAddress('')
      onSelect(entry)
    } catch (e) {
      setError(
        e instanceof DOMException
          ? e.name === 'ConstraintError'
            ? 'Такое место уже зарегистрировано.'
            : 'Браузер не сохранил запись.'
          : e instanceof Error
            ? e.message
            : 'Не удалось сохранить запись.',
      )
    } finally {
      setWorking(false)
    }
  }
  async function readOriginal(file: File) {
    setWorking(true)
    setAddress('')
    setError('')
    try {
      const bitmap = await loadQRImage(file)
      try {
        setAddress(await decodeQRBitmap(bitmap))
      } finally {
        bitmap.close()
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не удалось прочитать оригинал.')
    } finally {
      setWorking(false)
    }
  }
  async function forget() {
    if (
      !point ||
      !window.confirm(`Удалить доверенный QR для места «${point.place}» из этого браузера?`)
    )
      return
    setWorking(true)
    setError('')
    try {
      await removePoint(point.place)
      const rows = await listPoints()
      setPoints(rows)
      onSelect(null)
      setEditing(!rows.length)
    } catch {
      setError('Не удалось удалить запись.')
    } finally {
      setWorking(false)
    }
  }
  return (
    <fieldset className="registry-fields" disabled={disabled || working || !ready}>
      <legend>Доверенный QR-код</legend>
      {points.length > 0 && (
        <>
          <label htmlFor="point">Место размещения</label>
          <select
            id="point"
            value={point?.place ?? ''}
            onChange={(e) => {
              setError('')
              onSelect(points.find((p) => p.place === e.target.value) ?? null)
            }}
          >
            <option value="">Выберите место</option>
            {points.map((row) => (
              <option key={row.place}>{row.place}</option>
            ))}
          </select>
          {point && (
            <p className="expected-preview">
              <bdi dir="ltr">{point.address}</bdi>
            </p>
          )}
          <div className="registry-actions">
            <button
              type="button"
              className="text-action"
              onClick={() => {
                setEditing(!editing)
                setError('')
              }}
            >
              {editing ? 'Закрыть регистрацию' : 'Зарегистрировать ещё один QR'}
            </button>
            {point && (
              <button className="text-action" type="button" onClick={forget}>
                Удалить запись
              </button>
            )}
          </div>
        </>
      )}
      {editing && (
        <form className="expected-field register-form" onSubmit={save}>
          <label htmlFor="new-place">Название места</label>
          <input
            id="new-place"
            required
            maxLength={100}
            value={place}
            onChange={(e) => setPlace(e.target.value)}
            placeholder="Например, кафе · стол 4"
          />
          <label htmlFor="official">Официальный адрес</label>
          <input
            id="official"
            type="url"
            required
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            placeholder="https://cafe.example/menu"
          />
          <label className="original-picker">
            Считать адрес из оригинала QR
            <input
              type="file"
              accept="image/png,image/jpeg"
              onChange={(e) => {
                const file = e.target.files?.[0]
                e.target.value = ''
                if (file) void readOriginal(file)
              }}
            />
          </label>
          <p className="field-hint">
            Возьмите адрес или исходный QR у владельца заведения. Сверьте адрес перед сохранением.
          </p>
          <button className="secondary" type="submit">
            {working ? 'Обрабатываем…' : 'Зарегистрировать QR'}
          </button>
        </form>
      )}
      {error && (
        <p role="alert" className="error-box">
          {error}
        </p>
      )}
      <p className="field-hint">Места и официальные адреса хранятся в этом браузере.</p>
    </fieldset>
  )
}

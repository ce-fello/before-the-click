import { ScanIcon } from './components/ScanIcon'
import {
  SiteHeader,
  Introduction,
  HowItWorks,
  Limitations,
  FrequentlyAskedQuestions,
  SiteFooter,
} from './components/PageContent'
import { EmptyResult } from './components/EmptyResult'
import { ExampleList } from './components/ExampleList'
import { useEffect, useRef, useState, useReducer, type FormEvent } from 'react'
import { inputReducer, initialInput, type InputMode } from './lib/input-state'
import { useAnalysis } from './hooks/useAnalysis'
import { usePhotoDecode } from './hooks/usePhotoDecode'
import { CropEditor } from './components/CropEditor'
import type { CropRect } from './lib/crop'
import { expectedDomainPreview } from './lib/expected'
import type { Example } from './lib/types'
import { CameraScanner } from './components/CameraScanner'
import { ResultCard } from './components/ResultCard'

const inputModes: { mode: InputMode; label: string }[] = [
  { mode: 'url', label: 'Ссылка' },
  { mode: 'qr', label: 'Фото QR' },
  { mode: 'camera', label: 'Камера' },
]

export function App() {
  const [input, dispatch] = useReducer(inputReducer, initialInput)
  const { tab, url, follow, expected, photo, cropping, fileName } = input
  const { result, error, errorField, checking, analyze, reset, setError, cancel } = useAnalysis()
  const photoDecode = usePhotoDecode(dispatch, setError)
  const busy = photoDecode.reading ? 'qr' : checking ? 'check' : null
  const [examples, setExamples] = useState<Example[]>([])
  const [dragging, setDragging] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)
  const resultRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const controller = new AbortController()
    fetch('/api/v1/examples', { signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw Error()
        return response.json()
      })
      .then(setExamples)
      .catch(() => {})
    return () => {
      controller.abort()
    }
  }, [])
  useEffect(() => {
    if (result) requestAnimationFrame(() => resultRef.current?.focus())
  }, [result])
  async function check(event: FormEvent) {
    event.preventDefault()
    if (cropping || busy) return
    if (!url.trim()) {
      setError('Вставьте ссылку или выберите фото QR.', 'url')
      return
    }
    await analyze({ url, follow_redirects: follow, expected_domain: expected })
  }
  function readQR(file?: File, crop?: CropRect) {
    if (!file || busy) return
    reset()
    void photoDecode.read(file, crop)
  }
  function changeMode(next: InputMode) {
    if (busy || next === tab) return
    reset()
    dispatch({ type: 'mode', tab: next })
  }
  function chooseExample(example: Example) {
    if (busy) return
    reset()
    dispatch({ type: 'example', example })
    requestAnimationFrame(() => document.getElementById('url')?.focus())
  }
  return (
    <div
      className="app-shell"
      onPaste={(event) => {
        const files = Array.from(event.clipboardData.files)
        if (files.length === 0) return
        event.preventDefault()
        if (busy) return
        if (files.length !== 1) {
          reset()
          setError('Вставьте одно изображение с QR.')
          return
        }
        void readQR(files[0])
      }}
    >
      <SiteHeader />
      <main>
        <Introduction />
        <div className="workspace" id="check">
          <section className="input-card" aria-label="Ввод для проверки">
            <div className="card-caption">
              <span className="step-number">01</span>
              <h2>Что проверим?</h2>
            </div>
            <div className="tabs" role="group" aria-label="Способ ввода">
              {inputModes.map(({ mode, label }) => (
                <button
                  key={mode}
                  type="button"
                  aria-pressed={tab === mode}
                  className={tab === mode ? 'selected' : ''}
                  disabled={!!busy}
                  onClick={() => changeMode(mode)}
                >
                  {label}
                </button>
              ))}
            </div>
            <form onSubmit={check} noValidate>
              {tab === 'camera' && !busy && (
                <CameraScanner
                  onChooseFile={() => {
                    changeMode('qr')
                    requestAnimationFrame(() => document.getElementById('photo-picker')?.focus())
                  }}
                  onStart={() => {
                    reset()
                    dispatch({ type: 'cameraStart' })
                  }}
                  onRead={(text) => {
                    reset()
                    dispatch({ type: 'decoded', url: text, fileName: 'QR с камеры' })
                  }}
                  onError={(message) => {
                    dispatch({ type: 'cameraStart' })
                    reset()
                    setError(message)
                  }}
                />
              )}
              {tab === 'camera' && fileName && (
                <p className="file-success" role="status">
                  ✓ QR распознан. Проверьте адрес ниже.
                </p>
              )}
              {tab === 'qr' && (
                <>
                  {!cropping && (
                    <button
                      id="photo-picker"
                      type="button"
                      className={`drop-zone ${dragging ? 'dragging' : ''}`}
                      disabled={!!busy}
                      onClick={() => fileInput.current?.click()}
                      onDragOver={(e) => {
                        e.preventDefault()
                        if (!busy) setDragging(true)
                      }}
                      onDragLeave={() => setDragging(false)}
                      onDrop={(e) => {
                        e.preventDefault()
                        setDragging(false)
                        if (e.dataTransfer.files.length !== 1) {
                          reset()
                          setError('Выберите одно изображение с одним QR-кодом.')
                          return
                        }
                        void readQR(e.dataTransfer.files[0])
                      }}
                    >
                      <ScanIcon />
                      <strong>
                        {busy === 'qr'
                          ? 'Распознаём QR…'
                          : fileName
                            ? 'Выбрать другое фото'
                            : 'Перетащите фото сюда'}
                      </strong>
                      <span>или нажмите, чтобы выбрать файл</span>
                      <small>PNG или JPEG · до 5 МБ · один QR</small>
                    </button>
                  )}
                  <input
                    className="visually-hidden"
                    tabIndex={-1}
                    ref={fileInput}
                    type="file"
                    accept="image/png,image/jpeg"
                    aria-label="Файл QR-кода"
                    disabled={!!busy}
                    onChange={(e) => {
                      void readQR(e.target.files?.[0])
                      e.target.value = ''
                    }}
                  />
                  {fileName && !cropping && (
                    <p className="file-success">
                      ✓ Распознано: <span>{fileName}</span>
                    </p>
                  )}
                  {photo &&
                    !busy &&
                    (cropping ? (
                      <CropEditor
                        file={photo}
                        onApply={(crop) => void readQR(photo, crop)}
                        onCancel={() => {
                          dispatch({ type: 'crop', open: false })
                          reset()
                        }}
                      />
                    ) : (
                      <button
                        type="button"
                        className="text-action crop-trigger"
                        onClick={() => {
                          dispatch({ type: 'crop', open: true })
                          reset()
                        }}
                      >
                        Выделить область QR на фото
                      </button>
                    ))}
                  {!cropping && (
                    <p className="field-hint paste-hint">
                      Скриншот можно вставить сюда через Ctrl+V или ⌘V.
                    </p>
                  )}
                </>
              )}
              <label htmlFor="url">{tab !== 'url' ? 'Распознанная ссылка' : 'Адрес сайта'}</label>
              <textarea
                id="url"
                value={url}
                onChange={(e) => {
                  dispatch({ type: 'url', value: e.target.value })
                  reset()
                }}
                placeholder={
                  tab !== 'url'
                    ? 'Здесь появится адрес из QR'
                    : 'Вставьте ссылку, например https://example.com'
                }
                disabled={!!busy || cropping || (tab !== 'url' && !fileName)}
                spellCheck={false}
                autoCapitalize="none"
                autoCorrect="off"
                aria-invalid={errorField === 'url'}
                aria-describedby={errorField === 'url' ? 'input-hint form-error' : 'input-hint'}
              />
              <p id="input-hint" className="field-hint">
                {tab !== 'url'
                  ? 'Проверьте распознанный адрес перед отправкой. Изображение остаётся в браузере.'
                  : 'Сайт не откроется в вашем браузере.'}
              </p>
              <div className="expected-field">
                <label htmlFor="expected">
                  Какой сайт вы ожидали? <span>Необязательно</span>
                </label>
                <input
                  id="expected"
                  value={expected}
                  disabled={!!busy}
                  onChange={(e) => {
                    dispatch({ type: 'expected', value: e.target.value })
                    reset()
                  }}
                  placeholder="Например, example.com"
                  spellCheck={false}
                  autoCapitalize="none"
                  autoCorrect="off"
                  aria-invalid={errorField === 'expected'}
                  aria-describedby={
                    errorField === 'expected' ? 'expected-hint form-error' : 'expected-hint'
                  }
                />
                <p className="field-hint" id="expected-hint">
                  Домен или ссылка из доверенного источника.
                </p>
                {expectedDomainPreview(expected) && (
                  <p className="expected-preview" aria-live="polite">
                    Сравним с <bdi dir="ltr">{expectedDomainPreview(expected)}</bdi>
                  </p>
                )}
              </div>
              <label className="network-option">
                <input
                  type="checkbox"
                  checked={follow}
                  disabled={!!busy}
                  onChange={(e) => {
                    dispatch({ type: 'follow', value: e.target.checked })
                    reset()
                  }}
                />
                <span>
                  Проследить переадресации
                  <small>
                    Сайт получит полный URL. Запрос может активировать одноразовую ссылку.
                    Отключите, чтобы проверить только написание.
                  </small>
                </span>
              </label>
              {error && (
                <div className="error-box" id="form-error" role="alert">
                  <strong>Не получилось проверить</strong>
                  <p>{error}</p>
                </div>
              )}
              <button className="primary" disabled={!!busy || cropping || !url.trim()}>
                {busy === 'qr'
                  ? 'Распознаём изображение…'
                  : busy === 'check'
                    ? 'Проверяем адрес…'
                    : 'Проверить адрес'}
                <span aria-hidden="true">↗</span>
              </button>
              {busy === 'qr' && (
                <button type="button" className="cancel" onClick={photoDecode.cancel}>
                  Остановить распознавание
                </button>
              )}
              {busy === 'check' && (
                <button type="button" className="cancel" onClick={cancel}>
                  Остановить проверку
                </button>
              )}
              <p className="privacy-note">
                <span aria-hidden="true">◇</span> Ссылки не сохраняются. Фото остаётся в браузере.
              </p>
            </form>
          </section>
          <div
            ref={resultRef}
            tabIndex={-1}
            className="result-region"
            aria-live="polite"
            aria-busy={!!busy}
          >
            {result ? (
              <ResultCard
                result={result}
                onAgain={() => {
                  reset()
                  dispatch({ type: 'again' })
                  requestAnimationFrame(() => document.getElementById('url')?.focus())
                }}
              />
            ) : (
              <EmptyResult busy={busy} />
            )}
          </div>
        </div>
        <ExampleList examples={examples} disabled={!!busy} onChoose={chooseExample} />
        <HowItWorks />
        <Limitations />
        <FrequentlyAskedQuestions />
      </main>
      <SiteFooter />
    </div>
  )
}

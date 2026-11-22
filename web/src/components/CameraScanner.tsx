import { useEffect, useRef, useState } from 'react'
import { cameraError, startCameraSession, type CameraPhase } from '../lib/camera-session'
import { createQRDecoder } from '../lib/qr-decoder'
import { validateQRLink } from '../lib/qr'
import { setTorch, supportsTorch, videoConstraints } from '../lib/camera-controls'

type Props = {
  onStart: () => void
  onRead: (text: string) => void
  onError: (message: string) => void
  onChooseFile?: () => void
}

export function CameraScanner({ onStart, onRead, onError, onChooseFile }: Props) {
  const video = useRef<HTMLVideoElement>(null)
  const stopRef = useRef<(() => void) | null>(null)
  const trackRef = useRef<MediaStreamTrack | null>(null)
  const generation = useRef(0)
  const [phase, setPhase] = useState<CameraPhase | 'off'>('off')
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([])
  const [selected, setSelected] = useState('')
  const [torchAvailable, setTorchAvailable] = useState(false)
  const [torchOn, setTorchOn] = useState(false)
  const [torchBusy, setTorchBusy] = useState(false)
  const [controlError, setControlError] = useState('')
  function stop() {
    stopRef.current?.()
    stopRef.current = null
    generation.current++
    trackRef.current = null
    setPhase('off')
    setTorchOn(false)
    setTorchAvailable(false)
    setTorchBusy(false)
  }
  useEffect(() => {
    const hidden = () => {
      if (document.hidden) stop()
    }
    const leave = () => stop()
    document.addEventListener('visibilitychange', hidden)
    window.addEventListener('pagehide', leave)
    return () => {
      stopRef.current?.()
      generation.current++
      document.removeEventListener('visibilitychange', hidden)
      window.removeEventListener('pagehide', leave)
    }
  }, [])
  function start(deviceId?: string) {
    stop()
    onStart()
    setControlError('')
    if (!window.isSecureContext) {
      onError(
        'Камере нужно соединение HTTPS. Откройте защищённый адрес сайта или выберите фото QR.',
      )
      return
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      onError(
        'Этот браузер не поддерживает камеру. Попробуйте Safari или Chrome либо выберите фото.',
      )
      return
    }
    const sessionId = ++generation.current
    const decoder = createQRDecoder()
    const canvas = document.createElement('canvas')
    const context = canvas.getContext('2d', { willReadFrequently: true })
    if (!context) {
      decoder.close()
      onError('Не удалось прочитать кадр. Выберите фото QR.')
      return
    }
    stopRef.current = startCameraSession({
      requestStream: () => navigator.mediaDevices.getUserMedia(videoConstraints(deviceId)),
      attach: async (stream) => {
        if (!video.current) throw new Error('Откройте камеру снова.')
        video.current.srcObject = stream
        trackRef.current = stream.getVideoTracks()[0] ?? null
        await video.current.play()
      },
      detach: () => {
        if (video.current) {
          video.current.pause()
          video.current.srcObject = null
        }
        trackRef.current = null
      },
      capture: () => {
        const source = video.current
        if (!source || source.readyState < 2 || !source.videoWidth) return null
        const scale = Math.min(1, 1280 / Math.max(source.videoWidth, source.videoHeight))
        canvas.width = Math.round(source.videoWidth * scale)
        canvas.height = Math.round(source.videoHeight * scale)
        context.drawImage(source, 0, 0, canvas.width, canvas.height)
        return context.getImageData(0, 0, canvas.width, canvas.height)
      },
      decode: (frame, signal) => decoder.read(frame, signal),
      onStop: () => decoder.close(),
      onPhase: setPhase,
      onReady: (stream) => {
        const track = stream.getVideoTracks()[0]
        setSelected(track?.getSettings?.().deviceId ?? deviceId ?? '')
        setTorchAvailable(!!track && supportsTorch(track))
        void navigator.mediaDevices
          .enumerateDevices?.()
          .then((list) => {
            if (sessionId === generation.current)
              setDevices(list.filter((device) => device.kind === 'videoinput'))
          })
          .catch(() => {})
      },
      onRead: (text) => {
        setPhase('off')
        setTorchOn(false)
        try {
          onRead(validateQRLink(text))
        } catch (error) {
          onError(cameraError(error))
        }
      },
      onError: (error) => {
        setPhase('off')
        setTorchOn(false)
        onError(cameraError(error))
      },
    })
  }
  async function toggleTorch() {
    const track = trackRef.current
    if (!track || torchBusy) return
    const sessionId = generation.current
    setTorchBusy(true)
    setControlError('')
    try {
      await setTorch(track, !torchOn)
      if (sessionId === generation.current && trackRef.current === track) setTorchOn(!torchOn)
    } catch {
      if (sessionId === generation.current && trackRef.current === track)
        setControlError('Не получилось переключить фонарик. Добавьте света или выберите фото.')
    } finally {
      if (sessionId === generation.current) setTorchBusy(false)
    }
  }
  const phaseMessage = {
    asking: 'Разрешите доступ к камере в браузере',
    starting: 'Камера включается…',
    scanning: 'Держите QR целиком в кадре. Попробуйте приблизить код или добавить света.',
    off: '',
  }[phase]
  const active = phase !== 'off'
  return (
    <section className={`camera-panel ${active ? 'camera-active' : ''}`} aria-label="Сканер камеры">
      <div className="camera-view" hidden={!active}>
        <video ref={video} playsInline muted autoPlay aria-label="Изображение с камеры" />
        <div className="scan-guide" aria-hidden="true" />
      </div>
      {active ? (
        <>
          <p role="status">{phaseMessage}</p>
          {devices.length > 1 && (
            <label className="camera-select">
              Выбор камеры
              <select
                aria-label="Выбор камеры"
                value={selected}
                disabled={phase !== 'scanning'}
                onChange={(e) => start(e.target.value)}
              >
                {!selected && <option value="">Текущая камера</option>}
                {devices.map((device, index) => (
                  <option key={device.deviceId} value={device.deviceId}>
                    {device.label || `Камера ${index + 1}`}
                  </option>
                ))}
              </select>
            </label>
          )}
          <div className="camera-actions">
            {phase === 'scanning' && torchAvailable && (
              <button
                type="button"
                className="secondary"
                aria-pressed={torchOn}
                disabled={torchBusy}
                onClick={() => void toggleTorch()}
              >
                {torchOn ? 'Выключить фонарик' : 'Включить фонарик'}
              </button>
            )}
            <button type="button" className="secondary" onClick={stop}>
              Выключить камеру
            </button>
          </div>
        </>
      ) : (
        <>
          <span className="camera-icon" aria-hidden="true">
            ◎
          </span>
          <h3>Наведите камеру на QR</h3>
          <p>Считаем адрес с бумаги или другого экрана. Камера выключится после распознавания.</p>
          <button type="button" className="camera-start" onClick={() => start()}>
            Включить камеру
          </button>
        </>
      )}
      {controlError && (
        <p className="inline-error" role="alert">
          {controlError}
        </p>
      )}
      {onChooseFile && (
        <button
          type="button"
          className="text-action"
          onClick={() => {
            stop()
            onChooseFile()
          }}
        >
          Выбрать фото вместо камеры
        </button>
      )}
      <small>Без записи видео и доступа к микрофону.</small>
    </section>
  )
}

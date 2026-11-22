type TorchCapabilities = MediaTrackCapabilities & { torch?: boolean }
type TorchSettings = MediaTrackSettings & { torch?: boolean }
export function supportsTorch(track: MediaStreamTrack) {
  return !!(track.getCapabilities?.() as TorchCapabilities | undefined)?.torch
}
export async function setTorch(track: MediaStreamTrack, enabled: boolean) {
  if (!supportsTorch(track)) throw new Error('Фонарик недоступен у этой камеры.')
  await track.applyConstraints({ advanced: [{ torch: enabled } as MediaTrackConstraintSet] })
  const applied = (track.getSettings?.() as TorchSettings | undefined)?.torch
  if (applied !== undefined && applied !== enabled)
    throw new Error('Камера не смогла переключить фонарик.')
}
export function videoConstraints(deviceId?: string): MediaStreamConstraints {
  return {
    audio: false,
    video: {
      ...(deviceId ? { deviceId: { exact: deviceId } } : { facingMode: { ideal: 'environment' } }),
      width: { ideal: 1280 },
      height: { ideal: 720 },
    },
  }
}

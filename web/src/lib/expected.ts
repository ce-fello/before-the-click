// Окончательную проверку IDNA выполняет сервер.
export function expectedDomainPreview(value: string): string | null {
  const raw = value.trim()
  if (!raw || /[\s\\]/u.test(raw)) return null
  const full = raw.includes('://')
  if (!full && /[/:@?#%]/u.test(raw)) return null
  try {
    const url = new URL(full ? raw : `https://${raw}`)
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return null
    return url.hostname.replace(/\.$/, '')
  } catch {
    return null
  }
}

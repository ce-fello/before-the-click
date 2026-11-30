export type TrustedQR = { place: string; address: string }

export function webAddress(raw: string): URL {
  // Reject ambiguous spellings that the browser URL parser would silently repair.
  if (
    !/^https?:\/\/[^/\\?#]/i.test(raw) ||
    /[\p{Cc}\s\\]/u.test(raw) ||
    new TextEncoder().encode(raw).length > 4096
  )
    throw Error('Укажите полный HTTP- или HTTPS-адрес длиной до 4096 байт без пробелов.')
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    throw Error('Проверьте домен и порт в адресе.')
  }
  if (url.username || url.password || url.port === '0')
    throw Error('Адрес с данными для входа или нулевым портом не поддерживается.')
  return url
}

export function compareSticker(entry: TrustedQR, raw: string) {
  const trusted = webAddress(entry.address)
  const actual = webAddress(raw)
  const differences: string[] = []
  if (actual.protocol !== trusted.protocol) differences.push('протокол')
  if (actual.hostname !== trusted.hostname) differences.push('домен')
  if (actual.port !== trusted.port) differences.push('порт')
  if (actual.pathname !== trusted.pathname) differences.push('путь страницы')
  // search/hash omit empty delimiters. Keep them distinct in a full URL comparison.
  const suffix = (url: URL) => url.href.slice(url.origin.length + url.pathname.length)
  const actualSuffix = suffix(actual)
  const trustedSuffix = suffix(trusted)
  if (actualSuffix.split('#', 1)[0] !== trustedSuffix.split('#', 1)[0])
    differences.push('параметры запроса')
  if (actualSuffix.replace(/^[^#]*/, '') !== trustedSuffix.replace(/^[^#]*/, ''))
    differences.push('фрагмент ссылки')
  return { ...entry, actual: raw, differences }
}

async function database(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('before-the-click-registry', 1)
    open.onupgradeneeded = () => open.result.createObjectStore('points', { keyPath: 'place' })
    open.onsuccess = () => resolve(open.result)
    open.onerror = () => reject(open.error)
  })
}

async function transaction<T>(
  mode: IDBTransactionMode,
  operation: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await database()
  try {
    const tx = db.transaction('points', mode)
    const request = operation(tx.objectStore('points'))
    return await new Promise<T>((resolve, reject) => {
      tx.oncomplete = () => resolve(request.result)
      tx.onabort = () => reject(tx.error)
    })
  } finally {
    db.close()
  }
}

export const listPoints = (): Promise<TrustedQR[]> =>
  transaction('readonly', (store) => store.getAll())
export const readPoint = (place: string): Promise<TrustedQR | undefined> =>
  transaction('readonly', (store) => store.get(place))
export const registerPoint = (point: TrustedQR) =>
  transaction('readwrite', (store) => store.add(point))
export const removePoint = (place: string) =>
  transaction('readwrite', (store) => store.delete(place))

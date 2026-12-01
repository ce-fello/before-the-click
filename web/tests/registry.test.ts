import { expect, it } from 'vitest'
import { compareSticker, webAddress } from '../src/lib/registry'
import { resultView } from '../src/lib/result-view'
import type { Result } from '../src/lib/types'

const point = { place: 'Касса', address: 'https://cafe.example/pay?id=4#step' }

it.each([
  ['https://cafe.example/pay?id=8#step', ['параметры запроса']],
  ['https://cafe.example/menu?id=4#step', ['путь страницы']],
  ['https://cafe.example/pay?id=4#other', ['фрагмент ссылки']],
  ['http://cafe.example:8090/pay?id=4#step', ['протокол', 'порт']],
  ['https://order.cafe.example/pay?id=4#step', ['домен']],
  ['https://cаfe.example/pay?id=4#step', ['домен']],
  ['HTTPS://CAFE.EXAMPLE:443/pay?id=4#step', []],
])('compares the registered destination to %s', (url, differences) => {
  expect(compareSticker(point, url as string).differences).toEqual(differences)
})

it('preserves empty delimiters, encoded path separators and query order', () => {
  const differs = (expected: string, actual: string) =>
    compareSticker(
      { ...point, address: 'https://example.com' + expected },
      'https://example.com' + actual,
    ).differences
  expect(differs('/?', '/')).toEqual(['параметры запроса'])
  expect(differs('/#', '/')).toEqual(['фрагмент ссылки'])
  expect(differs('/a%2Fb', '/a/b')).toEqual(['путь страницы'])
  expect(differs('/?a=1&b=2', '/?b=2&a=1')).toEqual(['параметры запроса'])
})

it.each([
  'example.com',
  'ftp://example.com',
  'https://a:b@example.com',
  'https:///example.com',
  'https://example.com/\\x',
  'https://example.com:0',
])('rejects invalid official URL %s', (url) => {
  expect(() => webAddress(url)).toThrow()
})

it('retains the sticker warning even if redirect analysis finds no warning', () => {
  const result: Result = {
    sticker: compareSticker(point, 'https://cafe.example/pay?id=9#step'),
    risk: 'no_signals',
    verdict: 'no_signals',
    redirect_status: 'complete',
    ascii_host: 'cafe.example',
    unicode_host: 'cafe.example',
    normalized_url: point.address,
    findings: [],
  }
  expect(resultView(result)).toMatchObject({
    caution: true,
    title: 'Адрес наклейки отличается от записи',
  })
})

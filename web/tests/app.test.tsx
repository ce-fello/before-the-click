import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { App } from '../src/App'
import { loadQRImage, decodeQRBitmap } from '../src/lib/qr'

vi.mock('../src/lib/qr', () => ({
  loadQRImage: vi.fn(),
  decodeQRBitmap: vi.fn(),
  validateQRLink: (text: string) => text,
}))
const image = { width: 1000, height: 1000, close: vi.fn() }
beforeEach(() => {
  vi.mocked(loadQRImage).mockResolvedValue(image as unknown as ImageBitmap)
  vi.mocked(decodeQRBitmap).mockResolvedValue('https://example.com')
  vi.stubGlobal(
    'fetch',
    vi.fn(
      async (_url, options) =>
        new Response(
          JSON.stringify(
            options?.method === 'POST'
              ? {
                  normalized_url: 'https://example.com',
                  ascii_host: 'example.com',
                  unicode_host: 'example.com',
                  risk: 'no_signals',
                  verdict: 'no_signals',
                  findings: [],
                  redirect_status: 'not_requested',
                }
              : [],
          ),
          { headers: { 'Content-Type': 'application/json' } },
        ),
    ),
  )
  vi.stubGlobal('requestAnimationFrame', (callback: () => void) => {
    callback()
    return 0
  })
  Object.defineProperty(URL, 'createObjectURL', {
    configurable: true,
    value: vi.fn(() => 'blob:preview'),
  })
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})
function renderOneOff() {
  render(<App />)
  fireEvent.click(screen.getByRole('button', { name: 'Разовая проверка' }))
}
const photo = () => new File(['image'], 'screen.png', { type: 'image/png' })
it('pastes an image, decodes locally and never automatically posts the URL', async () => {
  renderOneOff()
  await screen.findByRole('textbox', { name: 'Адрес сайта' })
  fireEvent.paste(screen.getByRole('textbox', { name: 'Адрес сайта' }), {
    clipboardData: { files: [photo()] },
  })
  const input = await screen.findByRole('textbox', { name: 'Распознанная ссылка' })
  await waitFor(() => expect((input as HTMLTextAreaElement).value).toBe('https://example.com'))
  expect(loadQRImage).toHaveBeenCalledTimes(1)
  expect(vi.mocked(fetch).mock.calls.every((call) => call[1]?.method !== 'POST')).toBe(true)
})
it('clears a previously decoded address when the next photo fails', async () => {
  renderOneOff()
  fireEvent.click(screen.getByRole('button', { name: 'Фото QR' }))
  const upload = screen.getByLabelText('Файл QR-кода')
  fireEvent.change(upload, { target: { files: [photo()] } })
  await waitFor(() =>
    expect(
      (screen.getByRole('textbox', { name: 'Распознанная ссылка' }) as HTMLTextAreaElement).value,
    ).toBe('https://example.com'),
  )
  vi.mocked(decodeQRBitmap).mockRejectedValueOnce(Error('QR не найден'))
  fireEvent.change(upload, { target: { files: [photo()] } })
  await screen.findByRole('alert')
  expect(
    (screen.getByRole('textbox', { name: 'Распознанная ссылка' }) as HTMLTextAreaElement).value,
  ).toBe('')
  expect(
    (screen.getByRole('button', { name: 'Проверить адрес' }) as HTMLButtonElement).disabled,
  ).toBe(true)
})
it('supports keyboard crop controls and passes the selected area to decoding', async () => {
  renderOneOff()
  fireEvent.click(screen.getByRole('button', { name: 'Фото QR' }))
  fireEvent.change(screen.getByLabelText('Файл QR-кода'), { target: { files: [photo()] } })
  fireEvent.click(await screen.findByRole('button', { name: 'Выделить область QR на фото' }))
  await screen.findByAltText('Фото с QR для выделения области')
  fireEvent.click(screen.getByText('Настроить границы ползунками'))
  fireEvent.change(screen.getByRole('slider', { name: 'Отступ слева' }), {
    target: { value: '20' },
  })
  fireEvent.change(screen.getByRole('slider', { name: 'Отступ справа' }), {
    target: { value: '30' },
  })
  fireEvent.click(screen.getByRole('button', { name: 'Считать выделенный QR' }))
  await waitFor(() =>
    expect(vi.mocked(decodeQRBitmap).mock.calls.at(-1)?.[1]).toEqual({
      x: 0.2,
      y: 0,
      width: 0.49999999999999994,
      height: 1,
    }),
  )
  expect(URL.revokeObjectURL).toHaveBeenCalled()
})
it('switching from crop to URL leaves the submit button usable', async () => {
  renderOneOff()
  fireEvent.click(screen.getByRole('button', { name: 'Фото QR' }))
  fireEvent.change(screen.getByLabelText('Файл QR-кода'), { target: { files: [photo()] } })
  fireEvent.click(await screen.findByRole('button', { name: 'Выделить область QR на фото' }))
  fireEvent.click(screen.getByRole('button', { name: 'Ссылка', exact: true }))
  fireEvent.change(screen.getByRole('textbox', { name: 'Адрес сайта' }), {
    target: { value: 'https://example.com' },
  })
  expect(
    (screen.getByRole('button', { name: 'Проверить адрес' }) as HTMLButtonElement).disabled,
  ).toBe(false)
})
it('previews the extracted expected domain before submitting', () => {
  renderOneOff()
  fireEvent.change(screen.getByRole('textbox', { name: /Какой сайт вы ожидали/ }), {
    target: { value: 'https://example.com/account?next=evil.net' },
  })
  expect(screen.getByText('Сравним с').textContent).toBe('Сравним с example.com')
})

async function loadPhoto() {
  fireEvent.click(screen.getByRole('button', { name: 'Фото QR' }))
  fireEvent.change(screen.getByLabelText('Файл QR-кода'), { target: { files: [photo()] } })
  await waitFor(() =>
    expect(
      (screen.getByRole('textbox', { name: 'Распознанная ссылка' }) as HTMLTextAreaElement).value,
    ).toBe('https://example.com'),
  )
}
const network = () =>
  screen.getByRole('checkbox', { name: /Проследить переадресации/ }) as HTMLInputElement
it('preserves disabled network mode across upload, crop, camera and paste', async () => {
  renderOneOff()
  fireEvent.click(network())
  await loadPhoto()
  expect(network().checked).toBe(false)
  fireEvent.click(screen.getByRole('button', { name: 'Выделить область QR на фото' }))
  await screen.findByAltText('Фото с QR для выделения области')
  fireEvent.click(screen.getByRole('button', { name: 'Считать выделенный QR' }))
  await waitFor(() =>
    expect(
      (screen.getByRole('textbox', { name: 'Распознанная ссылка' }) as HTMLTextAreaElement).value,
    ).toBe('https://example.com'),
  )
  expect(network().checked).toBe(false)
  fireEvent.click(screen.getByRole('button', { name: 'Камера', exact: true }))
  expect(network().checked).toBe(false)
  fireEvent.paste(screen.getByRole('textbox', { name: 'Распознанная ссылка' }), {
    clipboardData: { files: [photo()] },
  })
  await waitFor(() =>
    expect(
      (screen.getByRole('textbox', { name: 'Распознанная ссылка' }) as HTMLTextAreaElement).value,
    ).toBe('https://example.com'),
  )
  fireEvent.click(screen.getByRole('button', { name: 'Проверить адрес' }))
  await waitFor(() =>
    expect(vi.mocked(fetch).mock.calls.some((c) => c[1]?.method === 'POST')).toBe(true),
  )
  const post = vi.mocked(fetch).mock.calls.find((c) => c[1]?.method === 'POST')!
  expect(JSON.parse(post[1]!.body as string).follow_redirects).toBe(false)
})
it('cancel crop restores the decoded link and clicking active photo tab does nothing', async () => {
  renderOneOff()
  await loadPhoto()
  fireEvent.click(screen.getByRole('button', { name: 'Фото QR' }))
  expect(
    (screen.getByRole('textbox', { name: 'Распознанная ссылка' }) as HTMLTextAreaElement).value,
  ).toBe('https://example.com')
  fireEvent.click(screen.getByRole('button', { name: 'Выделить область QR на фото' }))
  fireEvent.click(screen.getByRole('button', { name: 'Отмена обрезки' }))
  expect(
    (screen.getByRole('textbox', { name: 'Распознанная ссылка' }) as HTMLTextAreaElement).value,
  ).toBe('https://example.com')
  expect(
    (screen.getByRole('button', { name: 'Проверить адрес' }) as HTMLButtonElement).disabled,
  ).toBe(false)
  expect(screen.getByRole('button', { name: 'Выделить область QR на фото' })).toBeTruthy()
})
it('rejecting multiple pasted images leaves crop and recovery controls intact', async () => {
  renderOneOff()
  await loadPhoto()
  fireEvent.click(screen.getByRole('button', { name: 'Выделить область QR на фото' }))
  fireEvent.paste(screen.getByRole('heading', { name: 'Выделите QR целиком' }), {
    clipboardData: { files: [photo(), photo()] },
  })
  expect(screen.getByRole('alert').textContent).toContain('одно изображение')
  expect(screen.getByRole('button', { name: 'Отмена обрезки' })).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Отмена обрезки' }))
  expect(screen.getByRole('button', { name: /Выбрать другое фото/ })).toBeTruthy()
  expect(
    (screen.getByRole('textbox', { name: 'Распознанная ссылка' }) as HTMLTextAreaElement).value,
  ).toBe('https://example.com')
})
it('cancelling photo decode ignores its late result and permits a fresh upload', async () => {
  let resolve!: (value: string) => void
  vi.mocked(decodeQRBitmap).mockImplementationOnce(
    () =>
      new Promise((done) => {
        resolve = done
      }),
  )
  renderOneOff()
  fireEvent.click(screen.getByRole('button', { name: 'Фото QR' }))
  fireEvent.change(screen.getByLabelText('Файл QR-кода'), { target: { files: [photo()] } })
  await waitFor(() => expect(resolve).toBeTypeOf('function'))
  fireEvent.click(screen.getByRole('button', { name: 'Остановить распознавание' }))
  resolve('https://stale.example')
  await waitFor(() =>
    expect(
      (screen.getByRole('textbox', { name: 'Распознанная ссылка' }) as HTMLTextAreaElement).value,
    ).toBe(''),
  )
  fireEvent.change(screen.getByLabelText('Файл QR-кода'), { target: { files: [photo()] } })
  await waitFor(() =>
    expect(
      (screen.getByRole('textbox', { name: 'Распознанная ссылка' }) as HTMLTextAreaElement).value,
    ).toBe('https://example.com'),
  )
})
it('links validation errors to the specific field', async () => {
  vi.mocked(fetch).mockImplementation(
    async (_url, opts) =>
      new Response(
        JSON.stringify(
          opts?.method === 'POST' ? { error: 'Некорректный домен', field: 'url' } : [],
        ),
        {
          status: opts?.method === 'POST' ? 400 : 200,
          headers: { 'Content-Type': 'application/json' },
        },
      ),
  )
  renderOneOff()
  const input = screen.getByRole('textbox', { name: 'Адрес сайта' })
  fireEvent.change(input, { target: { value: 'https://xn--example-.com' } })
  fireEvent.click(screen.getByRole('button', { name: 'Проверить адрес' }))
  await screen.findByRole('alert')
  expect(input.getAttribute('aria-invalid')).toBe('true')
  expect(input.getAttribute('aria-describedby')).toContain('form-error')
  expect(
    screen.getByRole('textbox', { name: /Какой сайт вы ожидали/ }).getAttribute('aria-invalid'),
  ).toBe('false')
})

it('examples respect the network preference and a new check clears their expected domain', async () => {
  vi.mocked(fetch).mockImplementation(
    async (_url, opts) =>
      new Response(
        JSON.stringify(
          opts?.method === 'POST'
            ? {
                normalized_url: 'https://example.com',
                ascii_host: 'example.com',
                unicode_host: 'example.com',
                risk: 'no_signals',
                verdict: 'no_signals',
                findings: [],
                redirect_status: 'not_requested',
              }
            : [
                {
                  label: 'Пример адреса',
                  url: 'https://example.com',
                  expected_domain: 'example.com',
                  follow: true,
                  description: 'Образец',
                },
              ],
        ),
        { headers: { 'Content-Type': 'application/json' } },
      ),
  )
  renderOneOff()
  fireEvent.click(network())
  fireEvent.click(await screen.findByRole('button', { name: /Пример адреса/ }))
  expect(network().checked).toBe(false)
  expect(
    (screen.getByRole('textbox', { name: /Какой сайт вы ожидали/ }) as HTMLInputElement).value,
  ).toBe('example.com')
  fireEvent.click(screen.getByRole('button', { name: 'Проверить адрес' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Проверить другую ссылку' }))
  expect(
    (screen.getByRole('textbox', { name: /Какой сайт вы ожидали/ }) as HTMLInputElement).value,
  ).toBe('')
  expect(network().checked).toBe(false)
})

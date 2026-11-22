import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { ResultCard } from '../src/components/ResultCard'
import { comparisonGroups } from '../src/lib/result-view'
import { expectedDomainPreview } from '../src/lib/expected'
import type { Comparison, Result } from '../src/lib/types'

afterEach(cleanup)
const match: Comparison = {
  stage: 'input',
  severity: 'info',
  status: 'match',
  expected_host: 'example.com',
  actual_host: 'example.com',
  message: 'Домен совпадает.',
  differences: [],
}
const base: Result = {
  normalized_url: 'https://example.com',
  ascii_host: 'example.com',
  unicode_host: 'example.com',
  risk: 'no_signals',
  verdict: 'no_signals',
  findings: [],
  redirect_status: 'complete',
  chain: {
    status: 'complete',
    reason: 'Проверено',
    code: 'complete',
    final_url: 'https://example.com',
    duration_ms: 100,
    hops: [{ url: 'https://example.com', status: 200 }],
  },
}

describe('result meaning', () => {
  it('keeps information separate from risk', () => {
    render(
      <ResultCard
        result={{
          ...base,
          findings: [{ code: 'domain_changed', severity: 'info', message: 'Домен изменился' }],
        }}
      />,
    )
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('Явных признаков не найдено')
    expect(screen.getByLabelText('Полнота проверки').textContent).toContain(
      'HTTP-переходы проверены',
    )
  })
  it('keeps a known substitution prominent when network fails', () => {
    render(
      <ResultCard
        result={{
          ...base,
          verdict: 'caution',
          risk: 'caution',
          redirect_status: 'failed',
          chain: {
            ...base.chain!,
            status: 'failed',
            final_url: undefined,
            reason: 'Сайт не ответил за отведённое время',
          },
          comparisons: [
            {
              ...match,
              status: 'lookalike',
              severity: 'warning',
              actual_host: 'exаmple.com',
              message: 'В домене другая буква.',
            },
          ],
          findings: [
            {
              code: 'expected_domain_input',
              severity: 'warning',
              message: 'В домене другая буква.',
            },
          ],
        }}
      />,
    )
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe(
      'Похожий адрес, другой домен',
    )
    expect(screen.getByText('Переходы проверены не полностью')).toBeTruthy()
    expect(screen.getByText('Сайт не ответил за отведённое время')).toBeTruthy()
  })
  it('incomplete with no findings never looks completed', () => {
    render(
      <ResultCard
        result={{
          ...base,
          verdict: 'incomplete',
          redirect_status: 'failed',
          chain: { ...base.chain!, status: 'failed', final_url: undefined },
        }}
      />,
    )
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('Проверка не завершена')
    expect(screen.queryByText('Куда ведёт ссылка')).toBeNull()
  })
  it('merges identical comparisons and collapses detailed data', () => {
    render(<ResultCard result={{ ...base, comparisons: [match, { ...match, stage: 'final' }] }} />)
    expect(screen.getAllByText('Совпадает до и после переходов')).toHaveLength(1)
    expect(screen.queryByRole('region', { name: 'Исходный домен' })).toBeNull()
    const reasons = screen.getByText('Почему такой результат').closest('details')
    expect(reasons?.open).toBe(false)
    expect(screen.getByText('Путь ссылки').closest('details')?.open).toBe(false)
  })
  it('does not merge an initial imitation and final matching domain', () => {
    const initial = {
      ...match,
      actual_host: 'exаmple.com',
      status: 'lookalike',
      severity: 'warning',
    }
    expect(comparisonGroups([initial, { ...match, stage: 'final' }])).toHaveLength(2)
  })
  it('shows the final domain instead of the shortener', () => {
    render(
      <ResultCard
        result={{
          ...base,
          unicode_host: 'short.example',
          comparisons: [
            { ...match, actual_host: 'short.example', status: 'different' },
            { ...match, stage: 'final' },
          ],
        }}
      />,
    )
    const box = screen.getByText('Куда ведёт ссылка').closest('.domain-box')
    expect(box?.textContent).toContain('example.com')
    expect(box?.textContent).not.toContain('short.example')
  })
})

describe('expected domain preview', () => {
  it('extracts the hostname and ignores path or query labels', () => {
    expect(expectedDomainPreview('https://EXAMPLE.com/account?next=evil.net')).toBe('example.com')
    expect(expectedDomainPreview('https://example.com.evil.net/example.com')).toBe(
      'example.com.evil.net',
    )
  })
  it('does not silently accept credentials or non-web schemes', () => {
    for (const input of [
      'https://user@example.com',
      'javascript://example.com',
      'a b.com',
      'example.com/path',
    ])
      expect(expectedDomainPreview(input)).toBeNull()
  })
})

it('highlights a mixed-script letter without an expected domain', () => {
  const { container } = render(
    <ResultCard
      result={{
        ...base,
        chain: undefined,
        unicode_host: 'sberbаnk.example',
        registered_domain: 'sberbаnk.example',
        risk: 'caution',
        verdict: 'caution',
        findings: [
          {
            code: 'mixed_scripts',
            severity: 'warning',
            message: 'Смешаны алфавиты',
            domain: 'sberbаnk.example',
            positions: [6],
            characters: ['а U+0430'],
            stage: 'input',
            step: 0,
          },
        ],
      }}
    />,
  )
  expect(container.querySelector('.domain-box mark')?.textContent).toBe('а')
  expect(screen.getByText(/Для сравнения укажите ожидаемый сайт/)).toBeTruthy()
})
it('keeps intermediate warning when identical first and final comparisons are merged', () => {
  const hop: Comparison = {
    ...match,
    actual_host: 'exаmple.com',
    stage: 'hop',
    step: 1,
    severity: 'warning',
    status: 'lookalike',
    message: 'Подмена',
    differences: [{ actual: 'а', expected: 'a', position: 3, message: 'Кириллица' }],
  }
  const { container } = render(
    <ResultCard
      result={{
        ...base,
        comparisons: [match, hop, { ...match, stage: 'final', step: 2 }],
        findings: [
          {
            code: 'expected_domain_hop',
            severity: 'warning',
            domain: hop.actual_host,
            message: 'Подмена',
            step: 1,
          },
        ],
      }}
    />,
  )
  expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('Похожий адрес, другой домен')
  expect(container.querySelector('.earlier-warning')?.textContent).toContain('Переход 1')
  expect(container.querySelector('.earlier-warning mark')?.textContent).toBe('а')
})
it('distinguishes a response from an unconfirmed destination and explains a permanent block', () => {
  render(
    <ResultCard
      result={{
        ...base,
        chain: {
          ...base.chain!,
          status: 'blocked',
          code: 'network_policy',
          final_url: undefined,
          last_response_url: 'https://example.com',
          pending_url: 'http://127.0.0.1',
        },
        domains: [
          {
            url: 'https://example.com',
            domain: 'example.com',
            registered_domain: 'example.com',
            reached: true,
            step: 0,
          },
        ],
      }}
    />,
  )
  expect(screen.getByText('Последний ответивший домен')).toBeTruthy()
  expect(screen.getByText('Адрес без HTTP-ответа')).toBeTruthy()
  expect(screen.getByText(/Для этого адреса доступна только проверка написания/)).toBeTruthy()
  expect(screen.queryByText(/Попробуйте повторить/)).toBeNull()
})
it('shows the registrable domain above technical details', () => {
  render(
    <ResultCard
      result={{
        ...base,
        chain: undefined,
        unicode_host: 'example.com.evil.net',
        registered_domain: 'evil.net',
      }}
    />,
  )
  expect(screen.getByText('Основной домен').textContent).toContain('evil.net')
})

it('never labels a failed lookalike destination as matching the initial domain', () => {
  const hop: Comparison = {
    ...match,
    stage: 'hop',
    step: 1,
    actual_host: 'exаmple.com',
    status: 'lookalike',
    severity: 'warning',
    message: 'Подмена',
    differences: [],
  }
  const { container } = render(
    <ResultCard
      result={{
        ...base,
        chain: {
          ...base.chain!,
          status: 'failed',
          code: 'http_error',
          final_url: undefined,
          last_response_url: 'https://exаmple.com',
        },
        domains: [
          {
            url: 'https://exаmple.com',
            domain: 'exаmple.com',
            registered_domain: 'exаmple.com',
            reached: true,
            step: 1,
          },
        ],
        comparisons: [match, hop],
        findings: [{ code: 'expected_domain_hop', severity: 'warning', message: 'Подмена' }],
      }}
    />,
  )
  expect(container.querySelector('.domain-box')?.textContent).toContain('exаmple.com')
  expect(container.querySelector('.match-caption')).toBeNull()
})

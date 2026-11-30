import type { Comparison, Result } from './types'

export function comparisonGroups(comparisons: Comparison[] = []): Comparison[] {
  const input = comparisons.find((comparison) => comparison.stage === 'input')
  const final = comparisons.find((comparison) => comparison.stage === 'final')
  if (
    input &&
    final &&
    input.actual_host === final.actual_host &&
    input.expected_host === final.expected_host &&
    input.status === final.status
  ) {
    return [
      { ...final, stage: 'both' },
      ...comparisons.filter((comparison) => comparison !== input && comparison !== final),
    ]
  }
  return comparisons
}

export function resultView(result: Result) {
  const warnings = result.findings.filter((finding) => finding.severity === 'warning')
  const comparisons = comparisonGroups(result.comparisons)
  const mismatch =
    comparisons.find(
      (comparison) =>
        comparison.severity === 'warning' && ['lookalike', 'embedded'].includes(comparison.status),
    ) ?? comparisons.find((comparison) => comparison.severity === 'warning')
  const incomplete = !!result.chain && result.chain.status !== 'complete'
  const stickerChanged = !!result.sticker?.differences.length
  const caution = stickerChanged || warnings.length > 0
  const title = stickerChanged
    ? 'Адрес наклейки отличается от записи'
    : result.sticker && !caution && !incomplete
      ? 'Адрес наклейки совпадает с записью'
      : resultTitle(caution, incomplete, mismatch)
  const displayURL = result.chain?.final_url ?? result.chain?.last_response_url
  const observation = result.domains
    ?.slice()
    .reverse()
    .find((item) => item.url === displayURL && item.reached)
  const domain =
    observation?.domain ??
    (result.chain?.final_url
      ? (result.comparisons?.find((comparison) => comparison.stage === 'final')?.actual_host ??
        result.final_unicode_host ??
        new URL(result.chain.final_url).hostname)
      : result.unicode_host)
  const registeredDomain =
    observation?.registered_domain ??
    (result.chain?.final_url ? result.final_registered_domain : result.registered_domain)
  const primaryFinding =
    warnings.find((finding) => finding.domain && finding.positions?.length) ?? warnings[0]
  const reason =
    mismatch?.message ??
    primaryFinding?.message ??
    (incomplete
      ? 'Не удалось проверить все переходы. По этому результату нельзя судить о безопасности сайта.'
      : 'Подозрительных признаков в выполненных проверках не обнаружено.')
  return {
    warnings,
    comparisons,
    mismatch,
    incomplete,
    caution,
    title,
    domain,
    registeredDomain,
    primaryFinding,
    reason,
  }
}

export function stageLabel(stage?: string, step = 0): string {
  if (stage === 'both') return 'До и после переходов'
  if (stage === 'final') return 'Конечный адрес'
  if (stage === 'input' || step === 0) return 'Исходный адрес'
  return `Переход ${step}`
}
export function nextStep(result: Result): string {
  switch (result.chain?.code) {
    case 'network_policy':
      return 'Для этого адреса доступна только проверка написания. Отключите «Проследить переадресации».'
    case 'tls_invalid':
      return 'Не обходите предупреждение о сертификате. Найдите официальный адрес другим способом.'
    case 'dns_failed':
      return 'Проверьте написание адреса. Если оно верное, попробуйте позже.'
    case 'invalid_redirect':
    case 'redirect_loop':
    case 'redirect_limit':
      return 'Цепочка переходов не позволяет определить назначение. Найдите нужный сайт самостоятельно.'
    case 'http_error':
      return 'Сайт отклонил проверку. Сверьте адрес с официальным источником.'
    case 'timeout':
    case 'connection_failed':
    case 'cancelled':
      return 'Попробуйте повторить проверку или найдите нужный сайт самостоятельно.'
    default:
      return 'Убедитесь, что ожидали именно этот сайт. Отсутствие признаков не гарантирует безопасность.'
  }
}

function resultTitle(caution: boolean, incomplete: boolean, mismatch?: Comparison): string {
  if (caution) {
    if (mismatch?.status === 'lookalike') return 'Похожий адрес, другой домен'
    if (mismatch) return 'Домен отличается от ожидаемого'
    return 'Есть повод насторожиться'
  }
  return incomplete ? 'Проверка не завершена' : 'Явных признаков не найдено'
}

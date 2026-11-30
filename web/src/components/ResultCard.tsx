import type { Comparison, Result } from '../lib/types'
import { resultView, stageLabel, nextStep } from '../lib/result-view'

function Domain({ value, positions = [] }: { value: string; positions?: number[] }) {
  return (
    <bdi className="domain" dir="ltr">
      {Array.from(value).map((char, index) =>
        positions.includes(index + 1) ? <mark key={index}>{char}</mark> : char,
      )}
    </bdi>
  )
}

function ComparisonDetails({ comparison }: { comparison: Comparison }) {
  const changed = comparison.differences
    .filter((difference) => difference.actual)
    .map((difference) => difference.position)
  return (
    <section
      className="comparison-detail"
      aria-label={
        comparison.stage === 'both'
          ? 'Исходный и конечный домен'
          : comparison.stage === 'final'
            ? 'Конечный домен'
            : comparison.stage === 'hop'
              ? `Переход ${comparison.step}`
              : 'Исходный домен'
      }
    >
      <h3>{stageLabel(comparison.stage, comparison.step)}</h3>
      <dl className="compare-list">
        <div>
          <dt>Ожидали</dt>
          <dd>
            <bdi dir="ltr">{comparison.expected_host}</bdi>
          </dd>
        </div>
        <div>
          <dt>Получили</dt>
          <dd>
            <Domain value={comparison.actual_host} positions={changed} />
          </dd>
        </div>
      </dl>
      <p>{comparison.message}</p>
      {comparison.differences.length > 0 && (
        <ul className="character-differences">
          {comparison.differences.map((difference, i) => (
            <li key={i}>{difference.message}</li>
          ))}
        </ul>
      )}
    </section>
  )
}

export function StickerDetails({ sticker }: { sticker: NonNullable<Result['sticker']> }) {
  return (
    <div className="sticker-result">
      <h3>{sticker.place}</h3>
      <dl className="compare-list">
        <div>
          <dt>В реестре</dt>
          <dd>
            <bdi dir="ltr">{sticker.address}</bdi>
          </dd>
        </div>
        <div>
          <dt>На наклейке</dt>
          <dd>
            <bdi dir="ltr">{sticker.actual}</bdi>
          </dd>
        </div>
      </dl>
      <p>
        {sticker.differences.length
          ? `Отличия от записи — ${sticker.differences.join(', ')}. QR мог быть подменён. Сверьте наклейку с оригиналом заведения.`
          : 'Полный адрес совпадает с зарегистрированным для этого места.'}
      </p>
    </div>
  )
}

export function ResultCard({ result, onAgain }: { result: Result; onAgain?: () => void }) {
  const view = resultView(result)
  const { mismatch, comparisons, incomplete, caution } = view
  const final = !!result.chain?.final_url
  const expected = comparisons[0]?.expected_host
  const same = comparisons.length === 1 && comparisons[0].stage === 'both'
  const matches = result.comparisons
    ?.slice()
    .reverse()
    .find((comparison) => comparison.actual_host === view.domain)
  const changed = [
    ...new Set([
      ...(mismatch && mismatch.actual_host === view.domain
        ? mismatch.differences
            .filter((difference) => difference.actual)
            .map((difference) => difference.position)
        : []),
      ...result.findings
        .filter((finding) => finding.domain === view.domain)
        .flatMap((finding) => finding.positions ?? []),
    ]),
  ]
  const additionalFindings = result.findings.filter(
    (finding) => !finding.code.startsWith('expected_domain_'),
  )
  const warningDomain = mismatch?.actual_host ?? view.primaryFinding?.domain
  const warningPositions = mismatch
    ? mismatch.differences
        .filter((difference) => difference.actual)
        .map((difference) => difference.position)
    : view.primaryFinding?.positions
  const warningStage = mismatch?.stage ?? view.primaryFinding?.stage
  const warningStep = mismatch?.step ?? view.primaryFinding?.step
  return (
    <section
      className={`result-card ${caution ? 'warning' : incomplete ? 'incomplete' : 'neutral'}`}
      aria-label="Результат проверки"
    >
      <div className="result-top">
        <span className="eyebrow">РЕЗУЛЬТАТ</span>
        <span className="status-badge">
          <span className="status-symbol" aria-hidden="true">
            {caution ? '!' : incomplete ? '…' : '⌕'}
          </span>
          {caution ? 'Внимание' : incomplete ? 'Не всё проверено' : 'Без явных признаков'}
        </span>
      </div>
      <h2>{view.title}</h2>
      {result.sticker && <StickerDetails sticker={result.sticker} />}
      <div className="domain-box">
        <span className="mini-label">
          {final
            ? 'Куда ведёт ссылка'
            : result.chain?.last_response_url
              ? 'Последний ответивший домен'
              : incomplete
                ? 'Домен исходной ссылки'
                : 'Проверяемый домен'}
        </span>
        <Domain value={view.domain} positions={changed} />
        {view.registeredDomain && (
          <p className="registered-domain">
            Основной домен <strong dir="ltr">{view.registeredDomain}</strong>
          </p>
        )}
        {!expected && (
          <p className="expected-summary">Для сравнения укажите ожидаемый сайт в форме.</p>
        )}
        {expected && (
          <p className="expected-summary">
            Ожидали <bdi dir="ltr">{expected}</bdi>
            {matches && ['match', 'subdomain'].includes(matches.status) && (
              <span className="match-caption">
                {matches.status === 'subdomain'
                  ? 'Это его поддомен'
                  : result.sticker
                    ? 'Домен совпадает'
                    : 'Совпадает'}
                {same ? ' до и после переходов' : ''}
              </span>
            )}
          </p>
        )}
      </div>
      {(!result.sticker?.differences.length || mismatch || view.primaryFinding || incomplete) && (
        <p className="main-reason">{view.reason}</p>
      )}
      {warningDomain && warningDomain !== view.domain && (
        <div className="earlier-warning">
          <span>{stageLabel(warningStage, warningStep)}: найден признак риска</span>
          <Domain value={warningDomain} positions={warningPositions} />
          <p>Переход на другой сайт не отменяет этот признак.</p>
        </div>
      )}
      {caution && (
        <p className="next-action">
          Не вводите пароль и данные карты, пока не сверите адрес с официальным источником.
        </p>
      )}
      {(!caution || incomplete) && <p className="next-action">{nextStep(result)}</p>}
      {result.chain?.pending_url && (
        <div className="pending-target">
          <strong>Адрес без HTTP-ответа</strong>
          <code>{result.chain.pending_url}</code>
          <p>Цепочка остановилась на этом адресе. Причина указана ниже.</p>
        </div>
      )}
      <div
        className={`check-coverage ${incomplete ? 'check-coverage-partial' : ''}`}
        aria-label="Полнота проверки"
      >
        <strong>
          {result.chain
            ? incomplete
              ? 'Переходы проверены не полностью'
              : 'HTTP-переходы проверены'
            : result.sticker
              ? 'Проверены адрес наклейки и домен'
              : 'Проверено только написание'}
        </strong>
        <p>
          {incomplete
            ? result.chain!.reason
            : result.chain
              ? 'Результат относится к адресу и цепочке HTTP-переходов.'
              : 'Чтобы увидеть адрес после переходов, включите их проверку в форме.'}
        </p>
      </div>
      {(comparisons.length > 0 || result.findings.length > 0) && (
        <details className="result-details">
          <summary>Почему такой результат</summary>
          {comparisons.map((comparison) => (
            <ComparisonDetails
              key={`${comparison.stage}-${comparison.step ?? 0}-${comparison.actual_host}`}
              comparison={comparison}
            />
          ))}
          {additionalFindings.length > 0 && (
            <ul className="finding-list">
              {additionalFindings.map((finding, index) => (
                <li
                  className={`finding-${finding.severity}`}
                  key={`${finding.code}-${finding.step}-${index}`}
                >
                  <span className="finding-kind">
                    {finding.severity === 'warning' ? 'Признак риска' : 'К сведению'}
                  </span>
                  {finding.message}
                  {finding.domain && (
                    <div className="finding-domain">
                      <span>{stageLabel(finding.stage, finding.step)}</span>
                      <Domain value={finding.domain} positions={finding.positions} />
                    </div>
                  )}
                  {finding.characters?.length ? (
                    <ul>
                      {finding.characters.map((char, i) => (
                        <li key={i}>
                          Позиция {finding.positions?.[i]}: {char}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </details>
      )}
      {result.chain && (
        <details className="result-details chain">
          <summary>
            Путь ссылки{' '}
            <span>
              Ответов: {result.chain.hops.length} · {(result.chain.duration_ms / 1000).toFixed(1)} с
            </span>
          </summary>
          {result.chain.hops.length === 0 ? (
            <p>Ни один HTTP-ответ не получен.</p>
          ) : (
            <ol>
              {result.chain.hops.map((hop, index) => (
                <li key={index}>
                  <span className="http-code">{hop.status}</span>
                  <code>{hop.url}</code>
                </li>
              ))}
            </ol>
          )}
          {final && (
            <div className="destination">
              <span className="mini-label">Полный конечный адрес</span>
              <code>{result.chain!.final_url}</code>
            </div>
          )}
        </details>
      )}
      <details className="result-details">
        <summary>Технические сведения</summary>
        <dl>
          <dt>Исходный домен в ASCII / Punycode</dt>
          <dd>{result.ascii_host}</dd>
          <dt>Нормализованный адрес</dt>
          <dd>{result.normalized_url}</dd>
        </dl>
      </details>
      {onAgain && (
        <button type="button" className="secondary check-again" onClick={onAgain}>
          {result.sticker ? 'Проверить другую наклейку' : 'Проверить другую ссылку'}
        </button>
      )}
    </section>
  )
}

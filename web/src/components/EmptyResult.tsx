type Props = { busy: 'qr' | 'check' | null }

export function EmptyResult({ busy }: Props) {
  return (
    <section className="empty-state">
      <div className="empty-graphic" aria-hidden="true">
        <span className="graphic-orbit" />
        <span className="graphic-letters">
          a<span>а</span>
        </span>
        <span className="graphic-dot" />
      </div>
      <p className="eyebrow">ПОНЯТЬ, ПРЕЖДЕ ЧЕМ ОТКРЫТЬ</p>
      <h2>{busy ? 'Разбираемся в деталях…' : 'Ссылка расскажет о себе'}</h2>
      <p>
        {busy === 'qr'
          ? 'Читаем изображение прямо в браузере. Оно никуда не отправляется.'
          : busy === 'check'
            ? 'Проверяем адрес. Проследим HTTP-переходы, если вы включили эту опцию.'
            : 'Покажем настоящий домен, подозрительные символы и доступные сведения о переходах.'}
      </p>
      <ol className="promise-list">
        <li>
          <span>01</span>Адрес вместо догадок
        </li>
        <li>
          <span>02</span>Причины вместо оценки «на глаз»
        </li>
        <li>
          <span>03</span>Ограничения вместо ложной уверенности
        </li>
      </ol>
    </section>
  )
}

type Props = { busy: 'qr' | 'check' | null; registry?: boolean }

export function EmptyResult({ busy, registry }: Props) {
  return (
    <section className="empty-state">
      <div className="empty-graphic" aria-hidden="true">
        <span className="graphic-orbit" />
        <span className="graphic-letters">
          a<span>а</span>
        </span>
        <span className="graphic-dot" />
      </div>

      <h2>
        {busy ? 'Разбираемся в деталях…' : registry ? 'Результат сверки' : 'Результат проверки'}
      </h2>
      <p>
        {busy === 'qr'
          ? 'Читаем изображение прямо в браузере. Оно никуда не отправляется.'
          : busy === 'check'
            ? 'Проверяем адрес. Проследим HTTP-переходы, если вы включили эту опцию.'
            : registry
              ? 'Здесь появятся два адреса — сохранённый для выбранного места и считанный с наклейки. При расхождении вы увидите, какая часть ссылки изменилась.'
              : 'Покажем настоящий домен, подозрительные символы и доступные сведения о переходах.'}
      </p>
      {!registry && (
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
      )}
    </section>
  )
}

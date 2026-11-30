import { ScanIcon } from './ScanIcon'

export function SiteHeader() {
  return (
    <header className="site-header">
      <a className="brand" href="/" aria-label="До клика, главная">
        <ScanIcon small />
        <span>
          До клика<span className="brand-dot">.</span>
        </span>
      </a>
      <nav aria-label="Основная навигация">
        <a href="#how">Как это работает</a>
        <a href="#limits">Что мы проверяем</a>
      </nav>
      <a href="#check" className="header-cta">
        Проверить QR ↗
      </a>
    </header>
  )
}

export function Introduction() {
  return (
    <section className="hero">
      <p className="eyebrow">ДО КЛИКА / ДЛЯ МАЛОГО БИЗНЕСА</p>
      <h1>
        Куда ведёт QR-код
        <br />
        <span>в вашем заведении?</span>
      </h1>
      <p className="hero-description">
        Зарегистрируйте официальный адрес для стола, кассы или стойки. Во время обхода загрузите
        фото наклейки и сверьте её с записью.
      </p>
    </section>
  )
}

export function HowItWorks() {
  return (
    <section className="how-section" id="how">
      <div>
        <p className="eyebrow">ПРОВЕРКА ПО РЕЕСТРУ</p>
        <h2>Как проверить наклейку</h2>
      </div>
      <div className="how-grid">
        <article>
          <span>01 / ВВОД</span>
          <h3>Зарегистрируйте место</h3>
          <p>Сохраните название точки и официальный адрес из доверенного источника.</p>
        </article>
        <article>
          <span>02 / ПРОВЕРКА</span>
          <h3>Загрузите фото</h3>
          <p>
            Выберите точку и загрузите фото размещённого QR. Можно также считать наклейку камерой.
          </p>
        </article>
        <article>
          <span>03 / РЕШЕНИЕ</span>
          <h3>Причина и следующий шаг</h3>
          <p>
            Сверьте адреса. При расхождении в карточке указано, какая часть ссылки изменилась. При
            проверке переходов виден конечный адрес или причина остановки.
          </p>
        </article>
      </div>
    </section>
  )
}

export function Limitations() {
  return (
    <section className="limits" id="limits">
      <span className="limit-icon" aria-hidden="true">
        i
      </span>
      <div>
        <h3>Проверка помогает заметить риск, но не даёт гарантий</h3>
        <p>
          Мы проверяем написание домена и HTTP-переходы публичных сайтов. Мы не анализируем
          содержимое страниц, базы фишинга и переадресации через JavaScript. Отсутствие
          предупреждений не означает, что сайту можно доверять.
        </p>
      </div>
    </section>
  )
}

export function FrequentlyAskedQuestions() {
  return (
    <section className="faq" aria-label="Частые вопросы">
      <details>
        <summary>Откроется ли подозрительный сайт у меня?</summary>
        <p>
          Нет. При включённой проверке переходов запрос отправляет сервер. Он не запускает скрипты
          страницы и не передаёт ваши cookies. Целевой сайт при этом получает запрос с полным
          адресом, включая параметры ссылки. Для определения IP доменное имя передаётся
          DNS-провайдеру, по умолчанию Cloudflare. Путь и параметры ссылки в DNS не передаются.
        </p>
      </details>
      <details>
        <summary>Что означает «проверка не завершена»?</summary>
        <p>
          Сайт мог не ответить, отклонить запрос или направить его на недоступный адрес. В карточке
          видны причина остановки и признаки подмены, обнаруженные в адресах цепочки.
        </p>
      </details>
      <details>
        <summary>Почему похожая буква выделена цветом?</summary>
        <p>
          Некоторые символы разных алфавитов выглядят одинаково. Международные домены сами по себе
          допустимы. Подсветка помогает сравнить адрес, но не доказывает мошенничество.
        </p>
      </details>
    </section>
  )
}

export function SiteFooter() {
  return (
    <footer>
      <span className="footer-brand">До клика.</span>
      <span>Проверяйте до перехода</span>
      <span>Без истории проверок</span>
    </footer>
  )
}

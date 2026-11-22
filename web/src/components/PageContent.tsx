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
        Проверить ссылку ↗
      </a>
    </header>
  )
}

export function Introduction() {
  return (
    <section className="hero">
      <p className="eyebrow">ПРОВЕРЩИК QR И СКРЫТЫХ ССЫЛОК</p>
      <h1>
        Сначала адрес.
        <br />
        <span>
          Потом <span className="trust-word">доверие.</span>
        </span>
      </h1>
      <p className="hero-description">
        За знакомой буквой или QR может скрываться другой сайт.
        <br className="desktop-break" /> Посмотрите, куда ведёт ссылка, прежде чем её открывать.
      </p>
    </section>
  )
}

export function HowItWorks() {
  return (
    <section className="how-section" id="how">
      <div>
        <p className="eyebrow">ТРИ ШАГА ДО ЯСНОСТИ</p>
        <h2>Увидеть то, что скрыто</h2>
      </div>
      <div className="how-grid">
        <article>
          <span>01 / ВВОД</span>
          <h3>Ссылка или QR</h3>
          <p>
            Вставьте ссылку, выберите фото или наведите камеру на QR. Изображение обрабатывается в
            вашем браузере.
          </p>
        </article>
        <article>
          <span>02 / ПРОВЕРКА</span>
          <h3>Буквы и переходы</h3>
          <p>
            Сравним домен с ожидаемым, выделим отличия и проследим переадресации, если вы включили
            их проверку.
          </p>
        </article>
        <article>
          <span>03 / РЕШЕНИЕ</span>
          <h3>Причина и следующий шаг</h3>
          <p>
            В результате видны признаки подмены. При проверке переходов виден конечный адрес или
            причина остановки.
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
      <span>Без регистрации и истории проверок</span>
    </footer>
  )
}

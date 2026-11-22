import type { Example } from '../lib/types'

type Props = { examples: Example[]; disabled: boolean; onChoose: (example: Example) => void }

export function ExampleList({ examples, disabled, onChoose }: Props) {
  return (
    examples.length > 0 && (
      <section className="demo-section">
        <div className="section-heading">
          <div>
            <p className="eyebrow">ПОПРОБУЙТЕ БЕЗ СВОИХ ДАННЫХ</p>
            <h2>Одна ссылка. Разные истории.</h2>
          </div>
          <span className="demo-tag">Примеры проверок</span>
        </div>
        <div className="example-grid">
          {examples.map((ex, i) => (
            <button
              type="button"
              className="example-card"
              key={ex.label}
              disabled={disabled}
              onClick={() => onChoose(ex)}
            >
              <span className="example-number">0{i + 1}</span>
              <strong>
                {ex.label}
                <span aria-hidden="true">↗</span>
              </strong>
              <span>{ex.description}</span>
            </button>
          ))}
        </div>
        <p className="section-note">
          Пример заполнит форму. Нажмите «Проверить адрес», чтобы увидеть результат.
        </p>
      </section>
    )
  )
}

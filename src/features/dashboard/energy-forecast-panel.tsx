import { BatteryMedium } from "lucide-react";
import type { EnergyForecast } from "./energy-forecast";

const fields = [
  ["energy", "Энергия за день", "/ 10"],
  ["energy_3d_mean", "Энергия за 3 дня", "/ 10"],
  ["sleep_hours", "Сон", "ч"],
  ["caffeine_mg", "Кофеин", "мг"],
  ["activity_minutes", "Активность", "мин"],
] as const;

const dateLabel = (date: string) =>
  new Intl.DateTimeFormat("ru-RU", {
    dateStyle: "long",
    timeZone: "UTC",
  }).format(new Date(`${date}T00:00:00Z`));

const numberLabel = new Intl.NumberFormat("ru-RU", {
  maximumFractionDigits: 1,
});

export function EnergyForecastPanel({
  forecast,
  synthetic = false,
}: {
  forecast: EnergyForecast | null;
  synthetic?: boolean;
}) {
  return (
    <section
      className="current-state-panel panel energy-forecast"
      aria-labelledby="energy-forecast-title"
    >
      <div className="panel-heading">
        <div>
          <p>Линейная регрессия{synthetic && " · Синтетические наблюдения"}</p>
          <h2 id="energy-forecast-title">Прогноз энергии на завтра</h2>
        </div>
        <span className="stat-icon sage">
          <BatteryMedium size={20} aria-hidden />
        </span>
      </div>
      {forecast ? (
        <>
          <p className="energy-forecast-score">
            <strong>{numberLabel.format(forecast.value)}</strong> / 10
          </p>
          <p className="energy-forecast-detail">
            На{" "}
            <time dateTime={forecast.targetDate}>
              {dateLabel(forecast.targetDate)}
            </time>
            , следующий день после последней записи энергии от{" "}
            <time dateTime={forecast.observationDate}>
              {dateLabel(forecast.observationDate)}
            </time>
          </p>
          <dl className="energy-forecast-inputs">
            {fields.map(([key, label, unit]) => {
              const value = forecast.features[key];
              return (
                <div key={key}>
                  <dt>{label}</dt>
                  <dd>
                    {value === null
                      ? "Медиана обучения"
                      : `${numberLabel.format(value)} ${unit}`}
                  </dd>
                </div>
              );
            })}
          </dl>
          <p className="energy-forecast-detail">
            Модель складывает стандартизованные показатели с обученными весами.
            Для энергии за три дня берутся доступные значения за этот период.
            Веса рассчитаны на синтетических данных.
          </p>
        </>
      ) : (
        <p className="energy-forecast-detail">
          Недостаточно данных. Укажите энергию в дневном чек-ине или снимке
          состояния.
        </p>
      )}
    </section>
  );
}

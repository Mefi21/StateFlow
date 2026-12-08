import model from "../../../coursework/report_materials/model.json";
import { mean } from "@/lib/statistics";

export type ForecastDay = {
  date: string;
  energy: number;
  sleepHours: number | null;
  caffeineMg: number;
  activityMinutes: number;
};

export function shiftCalendarDate(date: string, days: number) {
  const utc = new Date(`${date}T00:00:00Z`);
  utc.setUTCDate(utc.getUTCDate() + days);
  return utc.toISOString().slice(0, 10);
}

export function predictEnergy(features: readonly (number | null)[]) {
  const prediction = model.coefficients.reduce((value, coefficient, index) => {
    const filled = features[index] ?? model.medians[index];
    const standardized = (filled - model.means[index]) / model.stds[index];
    return value + coefficient * standardized;
  }, model.intercept);
  return Math.max(0, Math.min(10, prediction));
}

export function forecastEnergy(
  day: ForecastDay,
  energyByDate: ReadonlyMap<string, number>,
) {
  const window = [day.energy];
  for (const offset of [-1, -2]) {
    const value = energyByDate.get(shiftCalendarDate(day.date, offset));
    if (value !== undefined) window.push(value);
  }
  const features: Record<string, number | null> = {
    energy: day.energy,
    energy_3d_mean: mean(window),
    sleep_hours: day.sleepHours,
    caffeine_mg: day.caffeineMg,
    activity_minutes: day.activityMinutes,
  };
  return {
    observationDate: day.date,
    targetDate: shiftCalendarDate(day.date, 1),
    value: predictEnergy(model.features.map((feature) => features[feature])),
    features,
  };
}

export type EnergyForecast = ReturnType<typeof forecastEnergy>;

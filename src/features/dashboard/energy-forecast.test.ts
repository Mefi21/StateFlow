import { describe, expect, it } from "vitest";
import results from "../../../coursework/report_materials/results.json";
import { forecastEnergy, predictEnergy } from "./energy-forecast";

describe("energy forecast", () => {
  it.each(results.parity_cases)(
    "matches NumPy case %#",
    ({ features, prediction }) => {
      expect(predictEnergy(features)).toBeCloseTo(prediction, 10);
    },
  );

  it("uses the last three calendar dates and forecasts the next calendar date", () => {
    const forecast = forecastEnergy(
      {
        date: "2026-10-31",
        energy: 7,
        sleepHours: null,
        caffeineMg: 0,
        activityMinutes: 0,
      },
      new Map([
        ["2026-10-29", 5],
        ["2026-10-28", 2],
        ["2026-11-01", 10],
      ]),
    );
    expect(forecast.features.energy_3d_mean).toBe(6);
    expect(forecast.targetDate).toBe("2026-11-01");
  });
});

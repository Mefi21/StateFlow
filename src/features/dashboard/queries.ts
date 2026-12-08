import "server-only";

import { and, desc, eq, gte, lt, or } from "drizzle-orm";
import { getDb } from "@/db";
import {
  activities,
  caffeineEntries,
  dailyEntries,
  metricDefinitions,
  metricValues,
  sleepRecords,
  snapshots,
} from "@/db/schema";
import { median } from "@/lib/statistics";
import { getUserPreferences } from "@/lib/user-preferences";
import { forecastEnergy, shiftCalendarDate } from "./energy-forecast";

function localDateFormatter(timezone: string) {
  const formatter = new Intl.DateTimeFormat("sv-SE", { timeZone: timezone });
  return (value: Date) => formatter.format(value);
}

export type DashboardData = Awaited<ReturnType<typeof getDashboardData>>;

export async function getDashboardData(userId: string) {
  const db = getDb();
  const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  const today = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const settings = await getUserPreferences(userId);
  const localDate = localDateFormatter(settings?.timezone ?? "UTC");
  const [values, snapshotRows, sleep, caffeine] = await Promise.all([
    db
      .select({
        slug: metricDefinitions.slug,
        value: metricValues.value,
        recordedAt: metricValues.recordedAt,
        entryType: metricValues.entryType,
        entryDate: dailyEntries.entryDate,
      })
      .from(metricValues)
      .innerJoin(
        metricDefinitions,
        eq(metricValues.metricDefinitionId, metricDefinitions.id),
      )
      .leftJoin(
        dailyEntries,
        and(
          eq(metricValues.entryType, "daily"),
          eq(metricValues.entryId, dailyEntries.id),
          eq(metricValues.userId, dailyEntries.userId),
        ),
      )
      .where(
        and(
          eq(metricValues.userId, userId),
          settings?.isDemo ? undefined : gte(metricValues.recordedAt, since),
          or(
            eq(metricValues.entryType, "snapshot"),
            eq(dailyEntries.isDraft, false),
          ),
        ),
      )
      .orderBy(metricValues.recordedAt),
    db
      .select()
      .from(snapshots)
      .where(
        and(
          eq(snapshots.userId, userId),
          settings?.isDemo ? undefined : gte(snapshots.recordedAt, since),
        ),
      )
      .orderBy(desc(snapshots.recordedAt)),
    db
      .select()
      .from(sleepRecords)
      .where(eq(sleepRecords.userId, userId))
      .orderBy(desc(sleepRecords.sleepStartedAt))
      .limit(1),
    db
      .select({
        caffeineMg: caffeineEntries.caffeineMg,
        recordedAt: caffeineEntries.recordedAt,
      })
      .from(caffeineEntries)
      .where(
        and(
          eq(caffeineEntries.userId, userId),
          gte(caffeineEntries.recordedAt, today),
        ),
      ),
  ]);

  const grouped = new Map<
    string,
    Map<string, { daily: number[]; snapshots: number[] }>
  >();
  for (const row of values) {
    const date = row.entryDate ?? localDate(row.recordedAt);
    const metrics =
      grouped.get(date) ??
      new Map<string, { daily: number[]; snapshots: number[] }>();
    const valuesForMetric = metrics.get(row.slug) ?? {
      daily: [],
      snapshots: [],
    };
    if (row.entryType === "daily") valuesForMetric.daily.push(row.value);
    else if (row.entryType === "snapshot")
      valuesForMetric.snapshots.push(row.value);
    metrics.set(row.slug, valuesForMetric);
    grouped.set(date, metrics);
  }
  const dailySeries = [...grouped]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, metrics]) => ({
      date,
      metrics: Object.fromEntries(
        [...metrics].map(([slug, metricData]) => [
          slug,
          median(
            metricData.daily.length ? metricData.daily : metricData.snapshots,
          ) ?? 0,
        ]),
      ),
    }));

  const latestSnapshots = snapshotRows.slice(0, 2);
  const latest = latestSnapshots[0] ?? null;
  const latestMetrics = latest
    ? Object.fromEntries(
        values
          .filter(
            (row) => row.recordedAt.getTime() === latest.recordedAt.getTime(),
          )
          .map((row) => [row.slug, row.value]),
      )
    : {};
  const previous = latestSnapshots[1];
  const previousMetrics = previous
    ? Object.fromEntries(
        values
          .filter(
            (row) => row.recordedAt.getTime() === previous.recordedAt.getTime(),
          )
          .map((row) => [row.slug, row.value]),
      )
    : {};

  return {
    latest,
    latestMetrics,
    previousMetrics,
    dailySeries,
    isDemo: settings?.isDemo ?? false,
    sleep: sleep[0] ?? null,
    caffeineMg: caffeine.reduce((total, entry) => total + entry.caffeineMg, 0),
    snapshotCounts: Object.fromEntries(
      snapshotRows.reduce((counts, row) => {
        const date = localDate(row.recordedAt);
        counts.set(date, (counts.get(date) ?? 0) + 1);
        return counts;
      }, new Map<string, number>()),
    ),
  };
}

export async function getDashboardEnergyForecast(
  userId: string,
  dailySeries: DashboardData["dailySeries"],
) {
  const past = dailySeries.filter((day) => day.metrics.energy !== undefined);
  const latest = past.at(-1);
  if (!latest) return null;

  const db = getDb();
  const settings = await getUserPreferences(userId);
  const localDate = localDateFormatter(settings?.timezone ?? "UTC");
  const day = latest.date;
  // UTC buffer covers all IANA offsets. Filter the result by local calendar day.
  const from = new Date(shiftCalendarDate(day, -1));
  const until = new Date(shiftCalendarDate(day, 2));
  const [[sleep], caffeine, movement] = await Promise.all([
    db
      .select({ duration: sleepRecords.sleepDurationMinutes })
      .from(sleepRecords)
      .where(
        and(eq(sleepRecords.userId, userId), eq(sleepRecords.sleepDate, day)),
      )
      .orderBy(desc(sleepRecords.wokeUpAt))
      .limit(1),
    db
      .select({
        at: caffeineEntries.recordedAt,
        amount: caffeineEntries.caffeineMg,
      })
      .from(caffeineEntries)
      .where(
        and(
          eq(caffeineEntries.userId, userId),
          gte(caffeineEntries.recordedAt, from),
          lt(caffeineEntries.recordedAt, until),
        ),
      ),
    db
      .select({ at: activities.startedAt, amount: activities.durationMinutes })
      .from(activities)
      .where(
        and(
          eq(activities.userId, userId),
          gte(activities.startedAt, from),
          lt(activities.startedAt, until),
        ),
      ),
  ]);
  const total = (rows: { at: Date; amount: number }[]) =>
    rows
      .filter((row) => localDate(row.at) === day)
      .reduce((sum, row) => sum + row.amount, 0);
  return forecastEnergy(
    {
      date: day,
      energy: latest.metrics.energy,
      sleepHours: sleep ? sleep.duration / 60 : null,
      caffeineMg: total(caffeine),
      activityMinutes: total(movement),
    },
    new Map(past.map((row) => [row.date, row.metrics.energy])),
  );
}

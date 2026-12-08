import { eq } from "drizzle-orm";
import { closeDb, getDb } from "@/db";
import {
  activities,
  caffeineEntries,
  dailyEntries,
  metricDefinitions,
  metricValues,
  sleepRecords,
  userSettings,
  users,
} from "@/db/schema";
import { seedCoreMetrics } from "@/db/seed/core";
import source from "./report_materials/source/stateflow_synthetic_01.json";

const username = "coursework_demo";
const email = "coursework_demo@stateflow.invalid";

async function main() {
  const url = new URL(process.env.DATABASE_URL ?? "postgresql://invalid");
  if (
    !["127.0.0.1", "localhost"].includes(url.hostname) ||
    url.pathname !== "/stateflow_coursework" ||
    process.env.NODE_ENV === "production"
  ) {
    throw new Error(
      "Укажите отдельную локальную БД stateflow_coursework в DATABASE_URL.",
    );
  }
  const password = process.env.COURSEWORK_DEMO_PASSWORD;
  if (!password || password.length < 8) {
    throw new Error("Задайте COURSEWORK_DEMO_PASSWORD (от 8 символов).");
  }
  const { getAuth } = await import("@/lib/auth/auth");
  const db = getDb();
  const [existing] = await db
    .select()
    .from(users)
    .where(eq(users.username, username));
  if (existing && existing.email !== email) {
    throw new Error("Имя coursework_demo уже занято другой учётной записью.");
  }
  const userId =
    existing?.id ??
    (
      await getAuth().api.signUpEmail({
        body: {
          email,
          username,
          name: "StateFlow · Синтетическая история",
          password,
        },
      })
    ).user.id;

  await seedCoreMetrics();
  const [energy] = await db
    .select({ id: metricDefinitions.id })
    .from(metricDefinitions)
    .where(eq(metricDefinitions.slug, "energy"));
  const timezone = source.userSettings[0].timezone;
  // Preserve the fixture's IDs so retrying the import does not duplicate rows.
  await db.transaction(async (tx) => {
    await tx
      .insert(userSettings)
      .values({ userId, timezone, isDemo: true })
      .onConflictDoUpdate({
        target: userSettings.userId,
        set: { timezone, isDemo: true },
      });
    await tx
      .insert(dailyEntries)
      .values(
        source.entries.daily.map((row) => ({
          id: row.id,
          userId,
          timezone,
          entryDate: row.entryDate,
          createdAt: new Date(row.createdAt),
          updatedAt: new Date(row.updatedAt),
        })),
      )
      .onConflictDoNothing({ target: dailyEntries.id });
    await tx
      .insert(metricValues)
      .values(
        source.entries.metricValues.map((row) => ({
          id: row.id,
          userId,
          metricDefinitionId: energy.id,
          entryType: "daily",
          entryId: row.entryId,
          value: row.value,
          recordedAt: new Date(row.recordedAt),
        })),
      )
      .onConflictDoNothing({ target: metricValues.id });
    await tx
      .insert(sleepRecords)
      .values(
        source.sleep.map((row) => ({
          id: row.id,
          userId,
          timezone,
          sleepDate: row.sleepDate,
          sleepStartedAt: new Date(row.sleepStartedAt),
          wokeUpAt: new Date(row.wokeUpAt),
          sleepDurationMinutes: row.sleepDurationMinutes,
          sleepMidpoint: new Date(row.sleepMidpoint),
        })),
      )
      .onConflictDoNothing({ target: sleepRecords.id });
    await tx
      .insert(caffeineEntries)
      .values(
        source.caffeine.map((row) => ({
          id: row.id,
          userId,
          timezone,
          beverageType: row.beverageType,
          caffeineMg: row.caffeineMg,
          recordedAt: new Date(row.recordedAt),
        })),
      )
      .onConflictDoNothing({ target: caffeineEntries.id });
    await tx
      .insert(activities)
      .values(
        source.activities.map((row) => ({
          id: row.id,
          userId,
          category: row.category,
          durationMinutes: row.durationMinutes,
          startedAt: new Date(row.startedAt),
          endedAt: new Date(row.endedAt),
        })),
      )
      .onConflictDoNothing({ target: activities.id });
  });
  console.log(
    `Загружено ${source.entries.daily.length} синтетических дней для ${username}.`,
  );
}

main()
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : "Ошибка импорта");
    process.exitCode = 1;
  })
  .finally(closeDb);

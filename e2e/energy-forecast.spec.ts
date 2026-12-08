import { expect, test } from "@playwright/test";
import { waitForHydration } from "./theme-test-helpers";

test("public demo displays the forecast and its historical date", async ({
  page,
}) => {
  await page.goto("/demo");
  const forecast = page.getByRole("region", {
    name: "Прогноз энергии на завтра",
  });
  await expect(forecast).toBeVisible();
  await expect(forecast.locator("time").first()).toHaveAttribute(
    "datetime",
    "2026-08-19",
  );
  await expect(forecast.locator("dt")).toHaveCount(5);
});

test("authenticated coursework history stays visible after its original dates", async ({
  page,
  browserName,
}) => {
  const password = process.env.COURSEWORK_DEMO_PASSWORD;
  test.skip(
    !password || browserName !== "chromium",
    "Requires the isolated coursework account",
  );
  await page.goto("/login");
  await waitForHydration(page);
  await page.getByLabel("Имя пользователя").fill("coursework_demo");
  await page.getByLabel("Пароль").fill(password!);
  await page.getByRole("button", { name: "Войти" }).click();
  await expect(page).toHaveURL(/\/app\/dashboard/);

  const forecast = page.getByRole("region", {
    name: "Прогноз энергии на завтра",
  });
  await expect(forecast).toContainText("Синтетические наблюдения");
  await expect(forecast.locator("time").first()).toHaveAttribute(
    "datetime",
    "2026-11-15",
  );
  await expect(forecast.locator("dt")).toHaveCount(5);
  await page.goto("/app/history");
  await expect(
    page.getByRole("heading", { name: /ноябрь 2026/i }),
  ).toBeVisible();
  await expect(page.getByLabel("Цвет календаря")).toHaveValue("energy");
  await expect(page.locator(".calendar-grid button strong")).toHaveCount(14);
  await page.getByRole("button", { name: "Предыдущий месяц" }).click();
  await expect(page.locator(".calendar-grid button strong")).toHaveCount(16);
  await page.goto("/app/analytics");
  const energyStats = page.locator("article.trend-panel").filter({
    has: page.getByText("Энергия", { exact: true }),
  });
  await expect(energyStats).toContainText("N = 30");
});

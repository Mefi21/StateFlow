"""Воспроизводимый эксперимент StateFlow на пяти синтетических выгрузках."""

import csv
import json
from collections import Counter, defaultdict
from datetime import date, datetime, timedelta
from pathlib import Path
from statistics import median
from zoneinfo import ZoneInfo

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
from sklearn.linear_model import Ridge

OUTPUT = Path(__file__).resolve().parent / "report_materials"
FEATURES = ["energy", "energy_3d_mean", "sleep_hours", "caffeine_mg", "activity_minutes"]
MODELS = ["Своя регрессия", "Как сегодня", "Среднее за три дня", "Ridge"]
DAY = timedelta(days=1)
EPOCHS = 1000


def load_observations(path):
    data = json.loads(path.read_text(encoding="utf-8"))
    provenance = data["researchProvenance"]
    user = data["userSettings"][0]
    timezone = ZoneInfo(user["timezone"])

    def local_date(value):
        return datetime.fromisoformat(value).astimezone(timezone).date()

    entries = data["entries"]
    energy_ids = {row["id"] for row in data["metricDefinitions"] if row["slug"] == "energy"}
    daily_dates = {
        row["id"]: date.fromisoformat(row["entryDate"])
        for row in entries["daily"]
        if not row["isDraft"]
    }
    snapshot_dates = {row["id"]: local_date(row["recordedAt"]) for row in entries["snapshots"]}
    energies = {"daily": defaultdict(list), "snapshot": defaultdict(list)}
    for row in entries["metricValues"]:
        if row["metricDefinitionId"] not in energy_ids or row["value"] is None:
            continue
        kind = row["entryType"]
        day = {"daily": daily_dates, "snapshot": snapshot_dates}.get(kind, {}).get(row["entryId"])
        if day is not None:
            energies[kind][day].append(row["value"])

    sleep = {}
    for row in sorted(data["sleep"], key=lambda item: datetime.fromisoformat(item["wokeUpAt"])):
        sleep[date.fromisoformat(row["sleepDate"])] = row["sleepDurationMinutes"]

    def totals(rows, time_key, value_key):
        sums = Counter()
        for row in rows:
            sums[local_date(row[time_key])] += row[value_key]
        return sums

    caffeine = totals(data["caffeine"], "recordedAt", "caffeineMg")
    activity = totals(data["activities"], "startedAt", "durationMinutes")

    observations = {}
    for day in sorted(energies["daily"].keys() | energies["snapshot"].keys()):
        observations[day] = {
            "energy": median(energies["daily"].get(day) or energies["snapshot"][day]),
            "sleep_hours": sleep[day] / 60 if sleep.get(day) is not None else None,
            "caffeine_mg": caffeine[day],
            "activity_minutes": activity[day],
        }
    return provenance, observations


def examples(provenance, days):
    review = provenance["reviewByDate"]
    for day, observation in days.items():
        tomorrow = day + DAY
        if tomorrow not in days:
            continue
        window = [day - i * DAY for i in range(3) if day - i * DAY in days]
        status = review.get(day.isoformat(), {})
        yield {
            "participant": provenance["participantId"],
            "dataset_type": provenance["datasetType"],
            "date": day.isoformat(),
            "target_date": tomorrow.isoformat(),
            "target_energy": days[tomorrow]["energy"],
            **observation,
            "energy_3d_mean": sum(days[d]["energy"] for d in window) / len(window),
            "energy_status": status.get("energy", "unknown"),
            "energy_3d_statuses": "|".join(review.get(d.isoformat(), {}).get("energy", "unknown") for d in window),
            "sleep_status": status.get("sleepDurationMinutes", "unknown"),
            "caffeine_status": status.get("caffeineMgTotal", "unknown"),
            "activity_status": status.get("activityMinutesTotal", "unknown"),
            "target_status": review.get(tomorrow.isoformat(), {}).get("energy", "unknown"),
        }


def write_csv(name, rows):
    with (OUTPUT / name).open("w", encoding="utf-8", newline="") as file:
        writer = csv.DictWriter(file, fieldnames=list(rows[0]), lineterminator="\n")
        writer.writeheader()
        writer.writerows(rows)


def write_json(name, data):
    (OUTPUT / name).write_text(json.dumps(data, ensure_ascii=False, indent=2, allow_nan=False) + "\n", encoding="utf-8")


def fit(x, y, learning_rate, regularization):
    weights = np.zeros(x.shape[1])
    intercept = 0.0
    history = []
    for epoch in range(EPOCHS + 1):
        error = x @ weights + intercept - y
        history.append(float((np.mean(error**2) + regularization * (weights @ weights)) / 2))
        if epoch < EPOCHS:
            weights -= learning_rate * (x.T @ error / len(y) + regularization * weights)
            intercept -= learning_rate * error.mean()
    return weights, float(intercept), history


def metrics(y, prediction):
    residual = y - prediction
    sse = np.sum(residual**2)
    sst = np.sum((y - y.mean())**2)
    return {
        "mae": float(np.mean(np.abs(residual))),
        "rmse": float(np.sqrt(np.mean(residual**2))),
        "r2": float(1 - sse / sst) if sst else None,
    }


def plots(history, testing, actual, predicted, comparisons):
    def save(name, draw, xlabel, ylabel):
        fig, ax = plt.subplots(figsize=(8, 4), layout="constrained")
        draw(ax)
        ax.set(xlabel=xlabel, ylabel=ylabel)
        ax.grid(axis="y", alpha=0.25)
        fig.savefig(OUTPUT / f"{name}.png", dpi=300)
        plt.close(fig)

    save("loss", lambda ax: ax.plot(history), "Шаг градиентного спуска", "Функция потерь")

    def predictions(ax):
        for index, person in enumerate(sorted({row["participant"] for row in testing})):
            subset = [i for i, row in enumerate(testing) if row["participant"] == person]
            start = index * (len(subset) + 1)
            positions = range(start, start + len(subset))
            ax.plot(positions, actual[subset], "o-", color="#226096", label="Факт" if index == 0 else None)
            ax.plot(positions, predicted[subset], "s--", color="#a95b23", label="Прогноз" if index == 0 else None)
            ax.text(start + (len(subset) - 1) / 2, -0.07, person, ha="center", transform=ax.get_xaxis_transform())
        ax.set_xticks([])
        ax.xaxis.labelpad = 24
        ax.legend()

    save("actual_vs_predicted", predictions, "Участник и его тестовые дни по порядку", "Энергия, баллы")

    def errors(ax):
        pos = np.arange(len(MODELS))
        ax.bar(pos - 0.18, [row["mae"] for row in comparisons], 0.36, label="MAE")
        ax.bar(pos + 0.18, [row["rmse"] for row in comparisons], 0.36, label="RMSE")
        ax.set_xticks(pos, MODELS, rotation=10)
        ax.legend()

    save("error_comparison", errors, "Модель", "Ошибка, баллы")

    def residuals(ax):
        ax.scatter(predicted, actual - predicted, alpha=0.75)
        ax.axhline(0, color="grey", linestyle="--")

    save("residuals", residuals, "Прогноз энергии, баллы", "Факт минус прогноз, баллы")


def main():
    print("Загрузка пяти синтетических выгрузок StateFlow")
    rows = []
    review_counts = Counter()
    observations = {}
    for index in range(1, 6):
        path = OUTPUT / "source" / f"stateflow_synthetic_{index:02}.json"
        provenance, days = load_observations(path)
        participant = provenance["participantId"]
        if participant in observations:
            raise ValueError(f"Повтор участника {participant}")
        observations[participant] = len(days)
        rows.extend(examples(provenance, days))
        review_counts.update(status for day in provenance["reviewByDate"].values() for status in day.values())
        print(f"  {path.name}: {participant}, {len(days)} дневных наблюдений")

    rows.sort(key=lambda row: (row["target_date"], row["participant"]))
    dates = sorted({row["target_date"] for row in rows})
    cuts = [dates[round(len(dates) * fraction)] for fraction in (0.6, 0.8)]
    labels = ("train", "validation", "test")
    groups = {label: [] for label in labels}
    for row in rows:
        label = labels[sum(row["target_date"] >= cut for cut in cuts)]
        row["split"] = label
        groups[label].append(row)
    write_csv("dataset.csv", rows)
    print(f"Пользователей: {len(observations)}. Наблюдений: {sum(observations.values())}. Пар для прогноза: {len(rows)}.")
    print("Обучение / валидация / тест:", " / ".join(str(len(groups[label])) for label in labels))

    raw = {label: np.array([[row[f] for f in FEATURES] for row in groups[label]], dtype=float) for label in labels}
    y = {label: np.array([row["target_energy"] for row in groups[label]]) for label in labels}
    medians = np.nanmedian(raw["train"], axis=0)
    if np.isnan(medians).any():
        raise ValueError("В обучающей выборке есть полностью пустой признак")
    filled = {label: np.where(np.isnan(values), medians, values) for label, values in raw.items()}
    means = filled["train"].mean(axis=0)
    stds = filled["train"].std(axis=0)
    stds[stds == 0] = 1
    x = {label: (filled[label] - means) / stds for label in labels}
    clip = lambda values: np.clip(values, 0, 10)

    print(f"Подбор параметров на валидации, по {EPOCHS} шагов на запуск")
    tuning = []
    best = None
    for lr in (0.01, 0.05, 0.1):
        for l2 in (0.0, 0.001, 0.01, 0.1, 1.0):
            weights, intercept, history = fit(x["train"], y["train"], lr, l2)
            score = metrics(y["validation"], clip(x["validation"] @ weights + intercept))["rmse"]
            tuning.append({"model": "gradient_descent", "learning_rate": lr, "l2": l2, "validation_rmse": score})
            print(f"  Шаг {lr:g}, L2 {l2:g}: RMSE {score:.6f}")
            if best is None or score < best[0]:
                best = (score, weights, intercept, history, lr, l2)
    _, weights, intercept, history, lr, l2 = best

    ridge_candidates = []
    for value in (0.0, 0.001, 0.01, 0.1, 1.0):
        ridge = Ridge(alpha=value * len(y["train"]), solver="svd").fit(x["train"], y["train"])
        score = metrics(y["validation"], clip(ridge.predict(x["validation"])))["rmse"]
        ridge_candidates.append((score, value, ridge))
        tuning.append({"model": "ridge", "learning_rate": None, "l2": value, "validation_rmse": score})
    _, ridge_l2, ridge = min(ridge_candidates, key=lambda candidate: candidate[0])

    print(f"Выбраны шаг {lr:g} и L2 {l2:g}. Потери: {history[0]:.6f} → {history[-1]:.6f}")
    print(f"Свободный член: {intercept:.8f}")
    for feature, weight in zip(FEATURES, weights):
        print(f"  {feature}: {weight:.8f}")
    model = {
        "features": FEATURES, "coefficients": weights.tolist(), "intercept": intercept,
        "medians": medians.tolist(), "means": means.tolist(), "stds": stds.tolist(),
        "learning_rate": lr, "l2": l2, "epochs": EPOCHS,
    }
    write_json("model.json", model)
    write_csv("training_history.csv", [{"epoch": i, "loss": loss} for i, loss in enumerate(history)])
    write_csv("hyperparameters.csv", tuning)
    prediction = clip(x["test"] @ weights + intercept)
    forecasts = [prediction, raw["test"][:, 0], raw["test"][:, 1], clip(ridge.predict(x["test"]))]
    comparisons = [{"model": name, **metrics(y["test"], values)} for name, values in zip(MODELS, forecasts)]
    for row in comparisons:
        print(f'{row["model"]}: MAE {row["mae"]:.4f}, RMSE {row["rmse"]:.4f}, R² {row["r2"]:.4f}')
    write_csv("model_comparison.csv", comparisons)
    write_csv("test_predictions.csv", [
        {"participant": row["participant"], "target_date": row["target_date"], "actual": row["target_energy"],
         **{name: float(values[i]) for name, values in zip(MODELS, forecasts)}}
        for i, row in enumerate(groups["test"])
    ])

    # Эти векторы использует тест соответствия Python и TypeScript.
    cases = []
    for values in [*raw["test"], np.array([5, 5, np.nan, 0, 0]), np.full(5, 100000), np.array([0, 0, 0, 2000, 0])]:
        standardized = (np.where(np.isnan(values), medians, values) - means) / stds
        cases.append({
            "features": [None if np.isnan(value) else float(value) for value in values],
            "prediction": float(clip(standardized @ weights + intercept)),
        })
    write_json("results.json", {
        "observations": observations, "total_rows": len(rows), "review_counts": dict(review_counts),
        "splits": {label: {"n": len(group), "from": group[0]["target_date"], "through": group[-1]["target_date"],
                    "missing": {feature: int(np.isnan(raw[label][:, i]).sum()) for i, feature in enumerate(FEATURES)}}
                   for label, group in groups.items()},
        "selected_ridge_l2": ridge_l2, "initial_loss": history[0], "final_loss": history[-1],
        "metrics": comparisons, "parity_cases": cases,
    })
    plots(history, groups["test"], y["test"], prediction, comparisons)
    print(f"Материалы сохранены в {OUTPUT}")


if __name__ == "__main__":
    main()

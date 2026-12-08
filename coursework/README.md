# Прогноз энергии в StateFlow

Множественная линейная регрессия для оценки Energy на следующий календарный день. Обучение выполняется автономно на Python. На дашбордах StateFlow работает тот же расчёт на TypeScript с параметрами из [model.json](report_materials/model.json).

## Воспроизведение эксперимента

Из корня проекта в окружении с Python 3.14:

```bash
python3 -m venv ~/stateflow-coursework-venv
source ~/stateflow-coursework-venv/bin/activate
python -m pip install -r coursework/requirements.txt
python coursework/train.py
```

Команда читает пять файлов из `coursework/report_materials/source/` и обновляет таблицы, модель, метрики и рисунки. Формулы, результаты и ограничения приведены в [описании эксперимента](report_materials/experiment.md).

## Сайт и демонстрационная история

Понадобятся Node.js 22+ и локальный PostgreSQL 16+. Создайте отдельную пустую базу `stateflow_coursework` на локальном PostgreSQL. В примере порт 55439 и пользователь `coursework` относятся к отдельному локальному кластеру. Укажите параметры своего изолированного кластера. Не наследуйте подключение к рабочей базе.

```bash
npm ci
export DATABASE_URL=postgresql://coursework@127.0.0.1:55439/stateflow_coursework
export BETTER_AUTH_URL=http://localhost:3000
export NEXT_PUBLIC_APP_URL=http://localhost:3000
export BETTER_AUTH_SECRET="$(openssl rand -hex 32)"
npm run db:migrate
read -rs "COURSEWORK_DEMO_PASSWORD?Пароль нового демо-аккаунта (от 8 символов): "
export COURSEWORK_DEMO_PASSWORD
npx tsx coursework/import-demo.ts
npm run dev
```

Пример ввода пароля рассчитан на zsh. На [публичном дашборде](http://localhost:3000/demo) используется существующая синтетическая демоистория сайта. Для показа 30 наблюдений из S01 войдите в [локальный аккаунт](http://localhost:3000/login) с именем `coursework_demo` и паролем, заданным при импорте. Повторный запуск импорта сохраняет существующую учётную запись и пароль. Даты записей сохраняются. В дашборде прогноз рассчитан на 15 ноября 2026 года, в календаре доступны октябрь и ноябрь, в статистике энергии N = 30.

## Vercel Preview

Если в окружении Vercel Preview отсутствует `DATABASE_URL`, сборка предоставляет общедоступную часть StateFlow с синтетическим прогнозом на `/demo`. Переходы к личному кабинету, входу и регистрации открывают демо. Для авторизованного показа с импортированной историей используйте локальный аккаунт из предыдущего раздела.

## Проверки

```bash
# Отдельная локальная база для интеграционных тестов
export TEST_DATABASE_URL=postgresql://coursework@127.0.0.1:55439/stateflow_coursework_test
npm run typecheck
npm test
npm run test:e2e -- e2e/energy-forecast.spec.ts --project=chromium
npm run build
```

Для браузерных тестов нужен Chromium из `npx playwright install chromium`. Авторизованный сценарий использует пароль из `COURSEWORK_DEMO_PASSWORD`. Для сборки нужны заданные выше `DATABASE_URL` и `BETTER_AUTH_SECRET`.

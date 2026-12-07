# Персонажи и редактор контента

Карточки релизного состава находятся в `web/content/characters/`; индекс `web/content/index.json` содержит массив их ID в порядке показа и читается игрой и CLI. `web/content/characters/index.json` — отдельный JSON-объект манифеста, он не используется игровым загрузчиком. Рабочие наборы и импорты держите отдельно от этого каталога, пока не готовы проверить их.

## Формат

Каждый файл — JSON версии схемы 1 с `schemaVersion`, `id`, `version`, `name`, `tags`, `profile`, `materials`, `combat`, `settlement`, `unlock`, `gifts` и `scenes`. Сохранённые в репозитории неизвестные поля не удаляются редактором. Для боевых параметров указывайте `combat.role`, `stats`, `growth`, `abilities`, `equipmentSlots`; для посёлка — `settlement.job`, `venues`, `effects`. ID ролей, работ, способностей, предметов и зданий сверяются с `web/world.json`.

Материалы задаются путями от `web/`, обычно `content/assets/<file>`. `portrait` и `sprite` обязательны; `thumbnail` необязателен. Каждый используемый портрет, миниатюра, спрайт, эмоция или костюм должен быть перечислен в `materials.sources` с `path`, источником, лицензией и атрибуцией. Общий helper `materialReferences` в `web/content-schema.mjs` собирает эти ссылки для валидатора, импорта и экспорта. Экспорт завершится ошибкой, если ссылка не зарегистрирована или файл отсутствует.

Сцена содержит `id`, `entry` и массив `nodes`. Поддерживаются `say`, `choice`, `condition`, `effect`, `end`. Реплика хранит `speaker`, `text`, `next`; выбор — `options` с `id`, `text`, `next`, `effects`. Ветвления и эффекты используют тот же интерпретатор `web/engine.mjs`, что и игра. Условия сцены можно вкладывать (`all`, `any`, `not`); расширенные узлы редактируются JSON-полем в редакторе.

## Работа

Создать набор-заготовку:

```powershell
node tools/content.mjs character create --id character.newcomer --output workbench/newcomer
```

Откройте GUI в отдельном рабочем наборе:

```powershell
node tools/content.mjs editor --port 4174 --root workbench/newcomer
```

В GUI выберите запись, заполните поля и загрузите материалы. Импорт JSON требует явного подтверждения обновления существующего ID. Сохранение формы выполняется атомарно. Для обмена используйте GUI экспорт или CLI:

```powershell
node tools/content.mjs validate --input workbench/newcomer --report reports/newcomer-validation.json
node tools/content.mjs export --root workbench/newcomer --output workbench/newcomer-package
node tools/content.mjs import --input workbench/newcomer-package --target workbench/newcomer --dry-run
node tools/content.mjs import --input workbench/newcomer-package --target workbench/newcomer --apply --replace
node tools/content.mjs preview --root workbench/newcomer --character character.newcomer --scene scene.newcomer.intro --choice greet
node tools/content.mjs index --root web/content
```

`--replace` разрешает обновить совпадающий ID. Без `--apply` импорт ничего не записывает. Импорт с `--apply` пишет во временный каталог и заменяет набор только после успешной проверки. Экспортный пакет содержит `manifest.json` для CLI-импорта и массив `index.json` для игрового загрузчика. Команда `index` сохраняет порядок доступных ID, добавляет новые JSON-файлы персонажей и игнорирует служебный `characters/index.json`. Для обновлений держите резервную копию.

`tools/examples/vesna.json` — пример, сохранённый из GUI; соответствующие тестовые изображения и индекс лежат в `workbench/vesna-editor/content`. Не копируйте тестовые материалы в релизный каталог без отдельной проверки прав и художественной замены.

## Проверки

### Собрать отдельную APK с новым жителем

Команды выполняются из корня проекта. Для этой проверки нужна новая, ещё не созданная папка `workbench/trial-web`. В ней будет отдельная копия игры с шестью стартовыми спутниками, к которым импорт добавит проверяемого персонажа.

```powershell
Copy-Item -LiteralPath web -Destination workbench/trial-web -Recurse
node tools/content.mjs export --root workbench/vesna-editor/content --output workbench/vesna-package
node tools/content.mjs import --input workbench/vesna-package --target workbench/trial-web/content --dry-run
node tools/content.mjs import --input workbench/vesna-package --target workbench/trial-web/content --apply
.\scripts\build-android.ps1 -WebRoot workbench/trial-web -ApplicationId com.animeidle.game.vesnatest -OutputApk dist/AniIdle-Vesna-test.apk
```

Для собственного персонажа замените путь к набору Весны. Поля `unlock.conditions` задают момент появления, `settlement.venues` — здания, где доступно назначение на работу. Необязательный массив строк `profile.greetings` задаёт короткие реплики при встрече на улице.

### Пакетное наполнение

Сложите JSON-файлы в `пакет/characters`, изображения в `пакет/assets`, а все ID перечислите в массиве `characters` файла `пакет/manifest.json` со значением `schemaVersion: 1`. Выполните `validate` для каталога пакета и затем `import --dry-run` для рабочего набора. Примените проверенный пакет через `import --apply`; при намеренном обновлении существующих карточек добавьте `--replace`. [Результаты проверки ста профилей](reports/game-content-report.md)

### Запустить проверки редактора

```powershell
node --test tests/content.test.mjs
node tests/studio-flow.mjs
```

`web/content-schema.mjs` экспортирует браузерно-безопасный `validateBundle(bundle, options)`. CLI и редактор используют его; игра использует ту же реализацию при загрузке карточек.

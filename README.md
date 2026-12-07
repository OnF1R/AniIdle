# Посёлок за туманом

[Скачать AniIdle для Android — debug APK](https://github.com/OnF1R/AniIdle/raw/refs/heads/main/dist/AniIdle-debug.apk)

Офлайн anime idle RPG для Android и настольного браузера. Игровые исходники находятся в `web/`, редактор персонажей — в `tools/`, CLI — `tools/content.mjs`. Текущие этапы и ограничения описаны в [PROJECT_STATUS.md](PROJECT_STATUS.md).

В деревне проведите пальцем вдоль улицы. Нажмите на жителя, чтобы заговорить или вручить подарок, либо на здание, чтобы открыть его действия или начать восстановление. Портрет героя открывает снаряжение. [Деревня и первый бой на Galaxy S25](reports/Galaxy-S25.jpg)

## Сборка Android

Нужны Node.js 20+, JDK 17, Android SDK Platform 35 и Build Tools 36.0.0. Перед сборкой один раз установите закреплённый `esbuild` из lock-файла:

```powershell
npm ci
.\scripts\build-android.ps1
```

Результат: `dist/AniIdle-debug.apk`. Сборка создаёт APK staging-копию `web/` и бандлит JavaScript с целью Chrome 70 для старого WebView EDA51; файлы исходной игры не переписываются. Скрипт пробует локальный Gradle, затем использует установленный JDK и инструменты Android SDK, если метаданные Android Gradle Plugin недоступны офлайн. SDK можно указать через `ANDROID_SDK_ROOT`.

Для повторных debug-сборок используется один локальный ключ `android/debug.keystore`; он исключён из Git и не должен передаваться или публиковаться. Не удаляйте его, если нужно обновлять уже установленную debug-версию с сохранением данных.

Установите APK на выбранное устройство по его serial и запустите приложение:

```powershell
adb -s <serial> install -r .\dist\AniIdle-debug.apk
adb -s <serial> shell monkey -p com.animeidle.game 1
```

`install -r` подходит для чистой установки или обновления AniIdle, подписанного тем же локальным debug-ключом.

Android запускает игру с локального HTTPS origin без разрешения `INTERNET`. `localStorage` сохраняется между перезапусками. Импорт JSON работает через HTML file input и системный выбор файла. Для экспорта доступен мост `window.Android.exportText(filename, text, mimeType)`; результат приходит событием `native-export` со статусом `saved`, `cancelled` или `error`.

## Предпросмотр игры и редактор

Предпросмотр игры в браузере:

```powershell
python -m http.server 4183 --bind 127.0.0.1 --directory web
```

Откройте `http://localhost:4183`.

Запуск визуального редактора на рабочем наборе персонажей:

```powershell
node tools/content.mjs editor --port 4174 --root workbench/content
```

Откройте `http://localhost:4174`. Редактор открывает локальный набор `workbench/content`, а не публикуемый состав игры.

Справка CLI и основные команды:

```powershell
node tools/content.mjs --help
node tools/content.mjs validate --input workbench/content --report reports/validation.json
node tools/content.mjs export --output reports/exported-content --root workbench/content
```

Проверки Android-обёртки:

```powershell
python -m unittest discover -s tests -p test_android_contract.py -v
```

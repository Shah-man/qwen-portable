# Portable Qwen Code — контекст проекта для веб-Qwen

Это портативный **Qwen Code CLI на USB-флешке** (exFAT) для Linux, Windows и
macOS (Apple Silicon). Вставил флешку в любой ПК, запустил лаунчер — Qwen Code
работает под подпиской Qwen, ничего не устанавливая на хост. Исходники и сборка
описаны ниже; при ответах учитывай эту архитектуру.

## Назначение
- Запуск Qwen Code на чужих/рабочих ПК без установки и без следов на хосте.
- Секреты (вход подписки) хранятся на флешке зашифрованными (age), не на ПК.
- Офлайн-помощник (локальная Qwen3-1.7B) когда нет интернета.
- Портативный браузер для входа в аккаунт без сохранения cookies на хосте.

## Структура на флешке (QWEN/)
- `cloud-start/` — облачные лаунчеры (Linux.sh, macOS.command, Windows.bat).
  Нужен интернет; при его отсутствии предлагают офлайн-помощника.
- `offline-start/` — офлайн-лаунчеры (локальная Qwen3-1.7B через llama.cpp,
  без пароля и интернета).
- `browser-start/` — открыть портативный браузер вручную.
- `offline/` — офлайн-кит: `models/Qwen3-1.7B-Q4_K_M.gguf` + `bin/<платформа>/`
  (llama.cpp b12480, CPU).
- `system/` — служебное:
  - `bin/<платформа>/` — qwen-code (со своим Node) + age;
  - `browser/<платформа>/` — портативный ungoogled-chromium (macOS —
    `macos-arm64.tar.gz`, распаковывается при старте);
  - `defaults/settings.json` — стартовые настройки;
  - `secret.age`, `key.age`, `key.pub` — секреты (НЕ в git);
  - скрипты: `start.sh`, `open-terminal.sh`, `check-model.mjs`,
    `update-client.mjs`, `offline-chat.mjs`, `offline-run.mjs`,
    `browser-open.sh`, `browser-open.ps1`, `get-browser.sh`, `get-offline.sh`,
    `init-secret.sh`, `cleanup-watch.ps1`.
- `work/` — рабочая папка пользователя.
- `README.md` — полная документация.

Платформы: linux-x64, windows-x64, macos-arm64 (Intel Mac macos-x64 убран).

## Ключевые принципы
1. **Изоляция от хоста.** Расшифрованные секреты, настройки, история сессий —
   во временной RAM-папке (`QWEN_HOME`/`QWEN_RUNTIME_DIR`), удаляются при выходе.
   На Linux `/dev/shm`, на macOS RAM-диск, на Windows `%TEMP%` (диск, компромисс).
   Наследуемые `QWEN*`/`DASHSCOPE*`/`OPENAI*` переменные хоста сбрасываются.
2. **Секреты.** Вход подписки (`subscription_credentials.json`) в `secret.age`
   (age, пароль). Ключ `key.age` защищён паролем. При выходе обновлённый вход
   шифруется обратно в `secret.age` (нужен только `key.pub`). Вход один раз на
   своём ПК — refresh-токен портативный, повторный вход обычно не нужен.
3. **Модель.** `check-model.mjs` при старте проверяет публичный список моделей
   api.qwen.ai и переключает на новейшую qwen*-max. Автообновление клиента
   отключено; `update-client.mjs` обновляет CLI при старте (sha256).
4. **Офлайн.** `offline-chat.mjs` — лёгкий быстрый чат (короткий промпт ~150
   токенов, ответ за 1–2 с). `offline-run.mjs` — полный Qwen Code офлайн
   (медленный prefill ~9300 токенов). Облачный лаунчер при отсутствии сети
   только подсказывает запустить offline-start (сам помощника не запускает).
5. **Портативный браузер (zero-trace вход).** ungoogled-chromium с флешки.
   Профиль живёт в RAM, при закрытии шифруется в `browser-profile.age` (key.pub).
   Cookies только на флешке. Linux/macOS: Qwen открывает ссылку входа через хук
   `BROWSER`; Windows: `NO_BROWSER=1` + вставить ссылку в browser-start.
   RAM нужен потому что exFAT не хранит симлинк Chromium SingletonLock.
   macOS-браузер лежит как `macos-arm64.tar.gz` (в .app симлинки, exFAT их не
   хранит) — browser-open.sh распаковывает при старте (~2 с).

## Сборка
`sh build.sh /путь/к/флешке` — качает qwen-code (OSS, sha256) + age (GitHub),
раскладывает скрипты/лаунчеры, вызывает `get-browser.sh` (Chromium) и
`get-offline.sh` (модель + llama.cpp). Секреты и work/ не трогает.
`sh system/init-secret.sh` — создание секретов (интерактивно, Linux).

## Важные технические детали
- exFAT: не хранит симлинки и права; исполняемость зависит от опций монтирования.
  Поэтому профиль браузера и секреты живут в RAM, на флешке — обычные файлы/tar.
- kgx (GNOME Console) из файлового менеджера убивает фоновые процессы при
  завершении команды — долгоживущие приложения (браузер) запускать в foreground.
- Уведомление «Расширения на диске изменились / reload-plugins» — ложное
  (0 расширений), безвредно, игнорировать; watcher отключается только в
  --bare/--safe-mode (не стоит терять функционал).

## Git
Исходники: приватный репозиторий (скрипты/лаунчеры/defaults/README/build.sh).
Секреты (`*.age`, `key.pub`), бинарники (`system/bin`, `system/browser`,
`offline/`) и `work/` в git НЕ попадают (.gitignore).
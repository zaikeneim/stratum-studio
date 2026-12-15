# Procedura di rilascio

## 1. Verifica locale (Windows)

```
npm ci
npm test
npm run build
cd src-tauri && cargo test --lib && cargo clippy --lib --tests -- -D warnings && cd ..
npm audit --omit=dev
npm run test:desktop        # app reale, kind e container Docker
```

Il test desktop richiede WebView2, Docker e kind: non gira in CI ed è il gate locale di ogni release.

## 2. Versione

Aggiornare la versione in `package.json`, `package-lock.json`, `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml` (e `Cargo.lock` con `cargo check`) e la sezione in `CHANGELOG.md`.

## 3. Installer

Locale, solo per l'OS corrente:

```
npm run tauri build
```

Windows produce `src-tauri/target/release/bundle/nsis/Stratum Studio_<versione>_x64-setup.exe` (installazione per utente, senza amministratore) e `bundle/msi/*.msi`.

Per tutti gli OS: push di un tag `v<versione>` sul repository GitHub. `.github/workflows/release.yml` costruisce Windows, macOS (universale) e Linux (deb, rpm, AppImage) e crea una release in bozza.

## 4. Firma

Senza certificati gli installer sono non firmati (SmartScreen e Gatekeeper avvisano). Segreti del repository:

| Piattaforma | Segreti |
|---|---|
| Windows (Authenticode) | `WINDOWS_CERTIFICATE` (PFX in base64), `WINDOWS_CERTIFICATE_PASSWORD` |
| macOS (Developer ID + notarizzazione) | `APPLE_CERTIFICATE`, `APPLE_CERTIFICATE_PASSWORD`, `APPLE_SIGNING_IDENTITY`, `APPLE_ID`, `APPLE_PASSWORD`, `APPLE_TEAM_ID` |

Linux non richiede firma per deb/AppImage.

## 5. Pubblicazione

Controllare la bozza (installer di ogni OS, note da `CHANGELOG.md`), installare almeno l'installer Windows su una macchina pulita, aprire un workspace e un backup, poi pubblicare.

# Sicurezza

## Modello

Stratum Studio è un'applicazione desktop locale, per un solo utente. Non ha server, account o telemetria e non invia dati infrastrutturali a servizi esterni né a servizi AI.

- **Sola lettura verso l'esterno.** I connettori eseguono solo letture fisse scelte dal backend (allowlist); nessuna modalità di modifica della produzione.
- **Credenziali** nel portachiavi del sistema operativo (Windows Credential Manager, macOS Keychain, Secret Service), mai nel workspace, nei risultati o nei log. Kubernetes e AWS usano le configurazioni dell'utente senza copiarle.
- **Workspace** in Markdown/YAML: il `.gitignore` generato e il backup escludono Terraform state, plan, tfvars, `.terraform/`, `.env`. Import e risultati dei connettori sono sanitizzati per allowlist.
- **Audit** delle operazioni di Discovery e Lab in `audit/` nel workspace, senza credenziali.
- **Separazione** tra workspace personali e aziendali: il tipo è fissato alla creazione e mantenuto nel backup.
- **WebView** con CSP restrittiva e capability Tauri minime; il frontend non accede al filesystem.
- **Crash log** in locale (`crash.log` nella cartella log dell'app) senza contenuti del workspace.

## Segnalare una vulnerabilità

Scrivere in privato al maintainer del repository (non aprire una issue pubblica), con versione, sistema operativo e passi per riprodurre. Risposta attesa entro 7 giorni.

## Versioni supportate

| Versione | Supportata |
|---|---|
| 1.0.x | sì |
| < 1.0 | no |

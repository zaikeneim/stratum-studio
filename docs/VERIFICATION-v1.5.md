# Verifica v1.5

Data: 2026-12-16. Windows 11, Docker Desktop 29.9.3.

| Controllo | Esito |
|---|---|
| `cargo test --lib` | 113 superati, 5 ignorati |
| `cargo clippy --lib --tests -D warnings` | pulito |
| `npm test` (Vitest) | 64 superati |
| `tsc --noEmit` | ok |
| `npm run test:desktop` (app reale, tutte le spec) | 49 superati |

Versione 1.5.0 già impostata durante la suite completa.

## Cosa copre

- Generazione Kubernetes: due generazioni identiche danno gli stessi byte. I file contengono Deployment con repliche dal modello, probe dall'endpoint di health, Service, PodDisruptionBudget, Ingress per l'elemento esposto, NetworkPolicy, variabili da `secretKeyRef`. Il worker senza porta non ha Service. Le relazioni di monitoraggio sono escluse. Il lint Kubernetes dà solo info, più l'avviso sulla readiness del worker. La scansione dei segreti non trova nulla.
- Helm: il chart generato si renderizza con il motore in-process senza errori; immagine, repliche, risorse e host vengono da `values.yaml`.
- Compose: immagini con versione, password come `${VAR:?…}`, healthcheck, `depends_on` con `service_healthy`, porta solo su 127.0.0.1. Il lint Compose dà solo info. **`docker compose config --quiet` eseguito davvero** sul file scritto nel workspace: nessun errore.
- Conflitti: un file modificato a mano risulta *Modificato a mano*, con le righe diverse. Non viene sovrascritto finché non lo si sceglie esplicitamente; scelto, viene rigenerato. Il README non modificato viene aggiornato.
- Opzioni rifiutate: tag `latest`, namespace non DNS, registro con caratteri non ammessi, destinazione sconosciuta, vista senza elementi generabili.
- Import, in unit test e nell'app con file reali fuori dal workspace:
  - Compose: componenti dalle immagini, relazioni da `depends_on`, valori delle variabili non salvati.
  - YAML Kubernetes: selettori dei Service, backend degli Ingress e variabili che nominano un Service; nessun legame dedotto da nomi simili; dati dei Secret non salvati.
  - Chart Helm: render con i values predefiniti.
  - Plan JSON: tipi mappati, riferimenti dalla configurazione, attributi sensibili e `random_password` esclusi, state rifiutato; il file non finisce nel workspace.
  - Le bozze sono valide per la validazione dell'architettura e si salvano dall'editor, con la provenienza nel corpo.
- Infrastructure Studio riconosce i file Compose e apre il file generato da *Apri in Infrastructure Studio*.

## Non verificato o limiti noti

- I manifest generati non sono stati applicati a un cluster né controllati con kubeconform o `helm lint` (non installati): validazione solo con il lint e il render in-process di Stratum.
- `docker compose config` interpreta il file ma non avvia i container: le immagini delle applicazioni (`registry.example.invalid/...`) sono segnaposto.
- Risorse, repliche mancanti, host e controller ingress sono ipotesi dichiarate, non dimensionamenti.
- Database e broker non sono generati su Kubernetes (AD-016). Terraform HCL, Dockerfile e configurazioni Prometheus, OpenTelemetry e RabbitMQ della §8 non sono ancora generati.
- L'import non deduce dipendenze configurate fuori dai file, non rende i subchart Helm e non legge Terraform HCL né state.
- Build release e installer non rifatti per la v1.5.

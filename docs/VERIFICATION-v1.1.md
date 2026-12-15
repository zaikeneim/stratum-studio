# Verifica v1.1

Data: 2026-12-15. Windows 11, Docker Desktop 29.9.3 in esecuzione.

| Controllo | Esito |
|---|---|
| `cargo test --lib` | 88 superati, 4 ignorati (campioni ed e2e manuali) |
| `cargo clippy --lib --tests -D warnings` | pulito |
| `npm test` (Vitest) | 51 superati |
| `tsc --noEmit` | ok |
| `npm run test:desktop` (app reale, IPC reale) | 26 superati, 1 fallito: `commands.spec.ts` test 1, aspettativa del test errata (vedi sotto); i 2 test successivi della stessa spec non eseguiti |
| `commands.spec.ts` dopo la correzione, app ricompilata con lo stato finale | 3 superati |

## Il fallimento

Il test si aspettava `'kubernetes.io/service-name=orders'` tra apici in PowerShell. Il valore contiene solo caratteri sicuri e il motore lo lascia correttamente nudo. Il test ora usa `orders $(id)`, che deve restare letterale in entrambe le shell, e lo verifica. Le altre spec non sono state rieseguite dopo la correzione: le modifiche successive alla run completa riguardano solo questa spec, il wrapping del blocco comandi e la versione.

## Cosa copre

- Catalogo incluso: 59 comandi, 9 tecnologie, valido (parametri noti, rollback per ogni modifica, riferimenti `https`, successivi esistenti).
- Iniezione: valori con `;`, `$()`, apici, a capo non diventano sintassi (unit test e test desktop).
- Script: arresto prima del primo comando se mancano parametri, conferma prima delle modifiche, avviso produzione, estensione del file verificata.
- PDF A4 2-up: numero di fogli e formato A4 orizzontale (unit test) e `MediaBox` del PDF prodotto dall'app (test desktop).

## Non verificato

- I comandi del catalogo non sono stati eseguiti contro sistemi reali: sintassi e opzioni sono verificate sulla documentazione ufficiale citata, non per esecuzione. Comandi AWS, RDS e Terraform richiedono account e state che questo ambiente non ha.
- Script `.ps1` e `.sh` esportati: verificati per contenuto, non eseguiti.
- Stampa fisica del 2-up.
- Build release e installer non rifatti per la v1.1.

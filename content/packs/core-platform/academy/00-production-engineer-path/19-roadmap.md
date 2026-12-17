---
id: pe-19-roadmap
kind: lesson
title: "19 · Roadmap"
track: track-00
order: 19
level: intermedio
skill_level: L4
diataxis: tutorial
prerequisites: [pe-18-prioritizzazione]
tech: [production-engineering]
links: [term-strangler-fig]
last_reviewed: 2026-12-17
---

## Obiettivi

- Costruire una roadmap per obiettivi e risultati, non per date di consegna.
- Allineare la roadmap a rischi, SLO e progetti dell'azienda.
- Aggiornarla con regolarità.

## Concetti

Una roadmap utile è organizzata in **adesso / prossimo / dopo**, con obiettivi misurabili (per esempio «RTO misurato sotto un'ora per i database critici») e non in elenchi di funzionalità con date.

Ogni voce dice quale rischio riduce o quale valore porta, le dipendenze e come si misurerà il risultato. La roadmap si rivede a intervalli fissi e dopo ogni evento rilevante (incidente grave, cambio di strategia).

## Scenario

Il management chiede una roadmap annuale con date precise per la migrazione su EKS, ma metà delle dipendenze non è ancora censita.

## Esercitazione

1. Scrivi una roadmap in tre orizzonti per i prossimi sei mesi.
2. Per ogni voce indica obiettivo, misura e dipendenze.
3. Separa ciò che è impegno da ciò che è ipotesi.
4. Prepara la versione per il management in una pagina.

## Laboratorio

Collega le voci della roadmap al backlog, alle TO-BE e al Migration Studio di Stratum.

## Errori comuni

- Date precise su lavori non ancora analizzati.
- Roadmap mai aggiornata.
- Solo funzionalità, nessun obiettivo di affidabilità.

## Decisioni e trade-off

- Prevedibilità contro adattabilità: impegni a breve, ipotesi a lungo termine.
- Un'unica roadmap per tutti gli stakeholder è semplice ma serve a pochi: prevedi viste diverse.

## Checklist

- [ ] Tre orizzonti
- [ ] Obiettivi misurabili
- [ ] Dipendenze
- [ ] Impegni e ipotesi separati
- [ ] Data di revisione

## Deliverable

Roadmap a sei mesi con obiettivi e misure.

## Runbook e approfondimenti

La migrazione segue un percorso incrementale: il pattern Strangler Fig riduce il rischio di ogni passo.

## Glossario

- Strangler Fig pattern (`term-strangler-fig`)

## Autovalutazione

1. Perché evitare date precise su lavori non analizzati?
2. Cosa rende misurabile un obiettivo di roadmap?
3. Quando si rivede una roadmap?

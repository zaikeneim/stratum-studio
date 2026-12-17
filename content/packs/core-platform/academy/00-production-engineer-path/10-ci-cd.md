---
id: pe-10-ci-cd
kind: lesson
title: "10 · CI/CD e rilasci sicuri"
track: track-00
order: 10
level: avanzato
skill_level: L2
diataxis: tutorial
tech: [production-engineering]
links: [UNI-K8S-003, UNI-HELM-002, term-graceful-shutdown, term-readiness-probe, term-idempotenza]
last_reviewed: 2026-12-17
---

## Obiettivi

- Progettare una pipeline che renda i rilasci frequenti e reversibili.
- Scegliere la strategia di rilascio adatta al rischio.
- Rendere il rollback una procedura provata.

## Concetti

Una pipeline sana: build riproducibile, test, analisi statica e quality gate, scansione delle immagini, artefatto immutabile firmato, rilascio progressivo, verifica automatica, rollback.

Strategie di rilascio:

| Strategia | Quando |
|---|---|
| Rolling update | servizi stateless con compatibilità all'indietro |
| Blue/green | rollback istantaneo, costo doppio durante il rilascio |
| Canary | rischio alto, metriche affidabili per decidere |
| Feature flag | separare il rilascio del codice dall'attivazione |

Le migrazioni di schema vanno rese compatibili con la versione precedente (*expand/contract*), altrimenti il rollback dell'applicazione non basta.

## Scenario

Un rilascio introduce una colonna obbligatoria nel database; dopo dieci minuti l'errore 500 sale al 30% e il rollback dell'immagine non risolve, perché la vecchia versione non conosce la colonna.

## Esercitazione

1. Disegna la pipeline attuale e quella desiderata.
2. Scegli la strategia di rilascio per tre servizi con rischio diverso.
3. Riscrivi la migrazione dello scenario in modalità expand/contract.
4. Prova un rollback seguendo `UNI-K8S-003`.

## Laboratorio

Nel Validation Lab esegui *Crash di un'istanza* con una e con due repliche per vedere l'effetto delle repliche durante un rilascio.

## Errori comuni

- Rollback mai provato.
- Tag `latest` in produzione.
- Migrazioni di schema non compatibili all'indietro.

## Decisioni e trade-off

- Rilasci frequenti e piccoli riducono il rischio di ognuno ma richiedono automazione matura.
- Canary dà sicurezza solo se le metriche distinguono davvero una versione dall'altra.

## Checklist

- [ ] Artefatti immutabili
- [ ] Quality gate
- [ ] Strategia per servizio
- [ ] Migrazioni compatibili
- [ ] Rollback provato

## Deliverable

Disegno della pipeline e procedura di rollback provata.

## Runbook e approfondimenti

`UNI-K8S-003` (rollout e rollback di un Deployment), `UNI-HELM-002` (rollback e sblocco di una release Helm).

## Glossario

- Graceful shutdown (`term-graceful-shutdown`)
- Readiness probe (`term-readiness-probe`)
- Idempotenza (`term-idempotenza`)

## Autovalutazione

1. Perché il rollback dell'immagine può non bastare?
2. Quando scegliere blue/green invece di canary?
3. Che ruolo ha la readiness probe in un rolling update?

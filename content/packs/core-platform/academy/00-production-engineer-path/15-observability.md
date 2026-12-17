---
id: pe-15-observability
kind: lesson
title: "15 · Observability"
track: track-00
order: 15
level: intermedio
skill_level: L3
diataxis: tutorial
tech: [production-engineering]
links: [term-sli, term-burn-rate, term-slo, term-throttling]
last_reviewed: 2026-12-17
---

## Obiettivi

- Coprire ogni servizio critico con metriche, log, tracce e alert utili.
- Collegare l'osservabilità ai sintomi percepiti dall'utente.
- Misurare la copertura dell'osservabilità sull'architettura.

## Concetti

Tre segnali:

- **Metriche**: numeri aggregati nel tempo (RED: rate, errors, duration per i servizi; USE: utilization, saturation, errors per le risorse).
- **Log**: eventi strutturati, con correlation id, senza dati personali o segreti.
- **Tracce distribuite**: il percorso di una richiesta fra i servizi (OpenTelemetry).

Un servizio è osservabile se, davanti a un sintomo, permette di rispondere a domande nuove senza rilasciare codice. La presenza di metriche non significa saper rilevare un impatto reale: servono SLI e alert collegati.

## Scenario

Dopo un rilascio la latenza p99 raddoppia solo per alcuni clienti; le dashboard mostrano medie perfette.

## Esercitazione

1. Elenca le metriche RED dell'API e le metriche USE del database.
2. Definisci un alert su burn rate e il runbook collegato.
3. Verifica in Observability Studio la copertura dell'architettura.
4. Scegli dove introdurre il tracing per primo.

## Laboratorio

Observability Studio di Stratum: copertura per componente, sistemi privi di alert o tracing evidenziati.

## Errori comuni

- Guardare solo le medie.
- Log non strutturati senza correlation id.
- Alert senza owner né runbook.

## Decisioni e trade-off

- Più telemetria costa in storage e licenze: campiona tracce e log, non le metriche degli SLI.
- Alta cardinalità nelle metriche dà dettaglio ma può far crollare il sistema di monitoraggio.

## Checklist

- [ ] RED per i servizi
- [ ] USE per le risorse
- [ ] Log strutturati
- [ ] Tracing sui flussi critici
- [ ] Alert con runbook

## Deliverable

Mappa di copertura dell'osservabilità e piano di miglioramento.

## Runbook e approfondimenti

`UNI-LINUX-002` usa le metriche USE per diagnosticare un host lento.

## Glossario

- SLI (Service Level Indicator) (`term-sli`)
- SLO (Service Level Objective) (`term-slo`)
- Burn rate (`term-burn-rate`)
- Throttling (`term-throttling`)

## Autovalutazione

1. Perché la media nasconde i problemi?
2. Che differenza c'è fra RED e USE?
3. Quando un servizio è osservabile?

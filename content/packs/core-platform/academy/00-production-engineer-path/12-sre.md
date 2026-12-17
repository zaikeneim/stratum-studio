---
id: pe-12-sre
kind: lesson
title: "12 · Site Reliability Engineering"
track: track-00
order: 12
level: avanzato
skill_level: L4
diataxis: tutorial
tech: [production-engineering]
links: [term-sli, term-slo, term-error-budget, term-burn-rate, term-sla]
last_reviewed: 2026-12-17
---

## Obiettivi

- Definire SLI e SLO per i servizi critici.
- Usare l'error budget per bilanciare rilasci e affidabilità.
- Ridurre il lavoro manuale ripetitivo (toil).

## Concetti

SRE applica metodi di ingegneria all'esercizio dei servizi:

- **SLI** misurati vicino all'utente; **SLO** concordati; **error budget** = 100% − SLO.
- **Alert** su sintomi e burn rate, non su ogni metrica di risorsa.
- **Toil**: lavoro manuale, ripetitivo, automatizzabile e senza valore duraturo; va misurato e ridotto.
- **Post-mortem blameless** dopo ogni incidente significativo.

Una policy di error budget scritta dice cosa succede quando il budget finisce: per esempio stop ai rilasci di funzionalità e priorità alla stabilità.

## Scenario

Il team riceve 200 alert a settimana, quasi tutti su CPU e memoria; gli utenti però segnalano lentezze che nessun alert ha rilevato.

## Esercitazione

1. Definisci due SLI e uno SLO per l'API principale.
2. Calcola l'error budget mensile in minuti.
3. Sostituisci tre alert su risorse con alert su burn rate a più finestre.
4. Misura per una settimana il toil del team.

## Laboratorio

Observability Studio: definisci gli SLO e verifica la copertura dell'osservabilità sull'architettura.

## Errori comuni

- SLO al 100%.
- SLO scelti dal team tecnico senza chi usa il servizio.
- Alert senza runbook associato.

## Decisioni e trade-off

- SLO più alti costano molto di più: ogni nove aggiunto moltiplica l'investimento.
- Ridurre gli alert rumorosi rischia di perdere segnali deboli: valuta gli incidenti passati.

## Checklist

- [ ] SLI misurati vicino all'utente
- [ ] SLO concordati
- [ ] Policy di error budget
- [ ] Alert su burn rate
- [ ] Toil misurato

## Deliverable

Documento SLO del servizio critico con policy di error budget e alert.

## Runbook e approfondimenti

`UNI-INC-002` descrive il post-mortem blameless.

## Glossario

- SLI (Service Level Indicator) (`term-sli`)
- SLO (Service Level Objective) (`term-slo`)
- SLA (Service Level Agreement) (`term-sla`)
- Error budget (`term-error-budget`)
- Burn rate (`term-burn-rate`)

## Autovalutazione

1. Perché un SLO al 100% è sbagliato?
2. Cosa misura un burn rate di 14,4?
3. Come riconosci il toil?

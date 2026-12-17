---
id: sre-sli-slo-error-budget-burn-rate
kind: lesson
title: SLI, SLO, Error Budget e alerting multi-window burn-rate
track: track-11
order: 1
level: intermedio
skill_level: L4
diataxis: explanation
tech: [prometheus, grafana, opentelemetry]
tags: [sli, slo, error-budget, burn-rate, alerting]
sources:
  - title: Google SRE Workbook — Alerting on SLOs
    url: https://sre.google/workbook/alerting-on-slos/
---

## Dai sintomi agli obiettivi di servizio

Gli alert basati solo su CPU o memoria generano rumore senza dire se gli utenti stanno subendo un disservizio. Gli **SLO** definiscono la qualità attesa misurata dagli **SLI** (disponibilità, latenza, error rate, freschezza).

## Error Budget e Burn Rate

Con un SLO del **99,9% su 30 giorni**, l'error budget è lo **0,1%** (43,2 minuti di indisponibilità equivalente). Un **burn rate** indica quanto velocemente si consuma il budget:

- **14,4× (1h / 5m — page)**: consuma il 2% del budget mensile in un'ora → intervento immediato.
- **6× (6h / 30m — page)**: consuma il 5% del budget in sei ore → intervento rapido.
- **1× (3d / 6h — ticket)**: degrado lento che esaurirebbe il budget entro fine finestra → ticket, non sveglia notturna.

In **Observability Studio** puoi definire gli SLO, calcolare budget e politiche di burn-rate e generare direttamente le regole Prometheus.

## Autovalutazione

1. Quanti minuti di error budget offre uno SLO del 99,9% su una finestra di 30 giorni?
2. Perché l'alerting multi-window (finestra lunga + finestra breve) riduce i falsi positivi?

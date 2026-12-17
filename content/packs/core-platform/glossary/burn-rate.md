---
id: term-burn-rate
kind: term
title: "Burn rate"
aliases: ["tasso di consumo del budget"]
tech: ["sre", "prometheus"]
tags: ["slo", "alerting"]
links: ["term-error-budget", "term-slo"]
sources:
  - title: "Google SRE Workbook — Alerting on SLOs"
    url: https://sre.google/workbook/alerting-on-slos/
last_reviewed: 2026-12-17
---

Velocità con cui un servizio consuma il proprio error budget rispetto a un consumo uniforme lungo la finestra dello SLO. Un burn rate di 1 esaurisce il budget esattamente a fine finestra.

## Esempio

Con SLO mensile, un burn rate di 14,4 sostenuto per un'ora consuma il 2% del budget: è la soglia classica per un alert che sveglia il reperibile. Un burn rate di 1 per giorni merita un ticket, non un page.

## Rilevanza operativa

Gli alert su burn rate a più finestre (1 h e 5 min, 6 h e 30 min) segnalano i problemi che contano davvero per l'utente e riducono gli alert rumorosi su soglie di risorse.

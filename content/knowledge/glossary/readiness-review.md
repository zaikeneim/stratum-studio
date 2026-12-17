---
id: term-readiness-review
kind: term
title: "Production Readiness Review (PRR)"
aliases: ["PRR", "readiness review"]
tech: ["sre", "governance"]
tags: ["go-live", "checklist"]
links: ["term-slo", "term-rpo-rto"]
sources:
  - title: "Google SRE Book — Evolving SRE Engagement Model"
    url: https://sre.google/sre-book/evolving-sre-engagement-model/
last_reviewed: 2026-12-17
---

Revisione strutturata, prima del rilascio in produzione o della presa in carico di un servizio, che verifica evidenze su architettura e resilienza, backup e DR, osservabilità e SLO, sicurezza, runbook e piano di rollback.

## Esempio

Prima del go-live del nuovo servizio pagamenti: SLO concordati, alert su burn rate attivi, restore provato in laboratorio, runbook di rollback testato, reperibilità definita. Due voci mancanti diventano condizioni bloccanti con un owner e una data.

## Rilevanza operativa

Il valore sta nelle evidenze, non nelle caselle spuntate: un 'sì' senza un link a un test, a una dashboard o a un report non conta. Stratum collega la review a report di validazione, runbook e rischi del workspace.

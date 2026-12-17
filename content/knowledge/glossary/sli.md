---
id: term-sli
kind: term
title: "SLI (Service Level Indicator)"
aliases: ["SLI", "indicatore di servizio"]
tech: ["sre", "observability"]
tags: ["slo", "metrics"]
links: ["term-slo", "term-error-budget"]
sources:
  - title: "Google SRE Book — Service Level Objectives"
    url: https://sre.google/sre-book/service-level-objectives/
last_reviewed: 2026-12-17
---

Misura quantitativa di un aspetto del servizio percepito dall'utente, espressa di solito come rapporto fra eventi buoni ed eventi totali: richieste riuscite, richieste sotto una soglia di latenza, messaggi elaborati entro un tempo.

## Esempio

`richieste HTTP con status < 500 e latenza < 300 ms / richieste totali` misurato sul load balancer, su finestre di 5 minuti.

## Rilevanza operativa

Un buon SLI si misura il più vicino possibile all'utente (load balancer, client sintetico) e non sulle risorse interne: CPU al 90% non è un SLI, perché non dice se l'utente sta soffrendo. Senza SLI definiti non si possono fissare SLO né error budget.

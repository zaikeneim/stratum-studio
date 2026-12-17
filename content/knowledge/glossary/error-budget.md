---
id: term-error-budget
kind: term
title: "Error budget"
aliases: ["budget di errore"]
tech: ["sre", "observability"]
tags: ["slo", "reliability"]
links: ["term-slo", "term-burn-rate"]
sources:
  - title: "Google SRE Workbook — Implementing SLOs"
    url: https://sre.google/workbook/implementing-slos/
last_reviewed: 2026-12-17
---

Quantità di inaffidabilità consentita in una finestra: `100% − SLO`. Uno SLO del 99,9% su 30 giorni concede lo 0,1%, pari a 43,2 minuti di indisponibilità equivalente.

## Esempio

A metà mese un rilascio difettoso consuma l'80% del budget: la policy concordata blocca i rilasci non urgenti finché il budget non si ricostituisce e sposta il team su stabilità e test.

## Rilevanza operativa

Trasforma l'affidabilità in una decisione condivisa fra prodotto e operazioni: con budget disponibile si rilascia, senza budget si stabilizza. Funziona solo se esiste una policy scritta e accettata prima del bisogno.

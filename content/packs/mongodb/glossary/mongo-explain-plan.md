---
id: term-mongo-explain-plan
kind: term
title: "Piano di esecuzione (explain)"
aliases: ["explain"]
tech: ["mongodb"]
tags: ["performance", "troubleshooting"]
links: ["mongo-modeling-indexes", "mongo-troubleshooting"]
sources:
  - title: "MongoDB docs — Explain Results"
    url: https://www.mongodb.com/docs/manual/reference/explain-results/
last_reviewed: 2026-12-17
---

Il resoconto di come MongoDB esegue una query: stage (`IXSCAN`, `COLLSCAN`, `SORT`), indice scelto, chiavi e documenti esaminati.

## Esempio

`explain("executionStats")` con `nReturned` 20 e `totalDocsExamined` 1.200.000 indica un indice mancante.

## Rilevanza operativa

Il rapporto fra documenti esaminati e restituiti è il primo controllo per una query lenta.

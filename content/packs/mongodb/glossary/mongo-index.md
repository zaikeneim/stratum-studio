---
id: term-mongo-index
kind: term
title: "Indice MongoDB"
aliases: ["index"]
tech: ["mongodb"]
tags: ["performance"]
links: ["mongo-modeling-indexes"]
sources:
  - title: "MongoDB docs — Indexes"
    url: https://www.mongodb.com/docs/manual/indexes/
last_reviewed: 2026-12-17
---

Struttura ordinata su uno o più campi di una collection che permette di trovare i documenti senza leggerla tutta. Gli indici composti seguono la guida Equality, Sort, Range.

## Esempio

`{ status: 1, createdAt: -1, total: 1 }` serve una query che filtra per stato, ordina per data e filtra un intervallo di totale.

## Rilevanza operativa

Ogni indice rallenta le scritture e occupa memoria nella cache: `$indexStats` aiuta a trovare quelli inutilizzati.

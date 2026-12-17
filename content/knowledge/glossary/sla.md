---
id: term-sla
kind: term
title: "SLA (Service Level Agreement)"
aliases: ["SLA", "accordo sul livello di servizio"]
tech: ["sre", "governance"]
tags: ["contract", "slo"]
links: ["term-slo", "term-sli"]
sources:
  - title: "Google SRE Book — Service Level Objectives"
    url: https://sre.google/sre-book/service-level-objectives/
last_reviewed: 2026-12-17
---

Accordo, spesso contrattuale, fra fornitore e cliente sul livello di servizio, con conseguenze (penali, crediti) se non viene rispettato.

## Esempio

Un provider cloud garantisce il 99,95% mensile di disponibilità di un servizio gestito e rimborsa il 10% del costo sotto quella soglia.

## Rilevanza operativa

Uno SLA si costruisce sopra SLO interni più severi. Attenzione alla composizione: un servizio che dipende in serie da tre componenti al 99,9% non può promettere il 99,9% complessivo. Gli SLA dei fornitori vanno censiti fra le dipendenze.

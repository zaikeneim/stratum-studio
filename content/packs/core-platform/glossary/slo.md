---
id: term-slo
kind: term
title: "SLO (Service Level Objective)"
aliases: ["SLO", "obiettivo di servizio"]
tech: ["sre", "observability"]
tags: ["slo", "reliability"]
links: ["term-sli", "term-sla", "term-error-budget", "term-burn-rate"]
sources:
  - title: "Google SRE Book — Service Level Objectives"
    url: https://sre.google/sre-book/service-level-objectives/
last_reviewed: 2026-12-17
---

Obiettivo interno su un SLI in una finestra temporale: per esempio il 99,9% delle richieste riuscite su 30 giorni. Definisce quanta inaffidabilità è accettabile.

## Esempio

SLO di disponibilità 99,9% su 30 giorni per l'API ordini: concede 43,2 minuti di errori equivalenti al mese. SLO di latenza: il 95% delle richieste sotto 300 ms.

## Rilevanza operativa

Lo SLO guida le decisioni: se il budget è consumato si rallentano i rilasci e si investe in affidabilità. Va scelto con chi usa il servizio; un 100% non è mai un obiettivo sensato. Deve essere più stringente dello SLA, per avere margine prima delle penali.

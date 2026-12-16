---
id: term-error-budget
kind: term
title: Error Budget
aliases: [budget di errore]
tech: [sre, observability]
tags: [slo, reliability]
---

Margine massimo di inaffidabilità tollerato in una finestra temporale: è pari a `100% − SLO`. Ad esempio, uno SLO del 99,9% su 30 giorni concede uno 0,1% di error budget (43,2 minuti di indisponibilità equivalente). Serve a bilanciare velocità di rilascio e investimenti in affidabilità.

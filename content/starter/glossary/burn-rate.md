---
id: term-burn-rate
kind: term
title: Burn Rate
aliases: [tasso di consumo budget]
tech: [sre, prometheus]
tags: [slo, alerting]
---

Velocità con cui un servizio sta consumando il proprio error budget rispetto al consumo uniforme lungo la finestra dell'SLO. Un burn rate pari a `1` esaurisce il budget esattamente a fine finestra; un burn rate di `14,4` esaurisce il 2% del budget mensile in un'ora e giustifica un alert immediato (page).

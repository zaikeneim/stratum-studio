---
id: term-failback
kind: term
title: "Failback"
aliases: ["ritorno al primario", "switchback"]
tech: ["high-availability", "dr"]
tags: ["failover", "dr"]
links: ["term-failover"]
sources:
  - title: "AWS Well-Architected — Reliability Pillar: disaster recovery"
    url: https://docs.aws.amazon.com/wellarchitected/latest/reliability-pillar/plan-for-disaster-recovery-dr.html
last_reviewed: 2026-12-17
---

Ritorno pianificato del servizio al sito o al componente originale dopo un failover, quando questo è stato riparato e riallineato.

## Esempio

Dopo un DR verso la regione secondaria, si ricostruisce la replica verso la regione primaria, si verifica l'allineamento e si sposta il traffico in una finestra concordata.

## Rilevanza operativa

Il failback è spesso più rischioso del failover: richiede di riallineare dati scritti nel frattempo e di ripetere un cambio di traffico. Va scritto nel runbook di DR con criteri di go/no-go, non improvvisato.

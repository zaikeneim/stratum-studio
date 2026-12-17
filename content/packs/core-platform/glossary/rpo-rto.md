---
id: term-rpo-rto
kind: term
title: "RPO e RTO"
aliases: ["RPO", "RTO", "Recovery Point Objective", "Recovery Time Objective"]
tech: ["backup", "dr"]
tags: ["backup", "disaster-recovery"]
links: ["UNI-PG-001", "UNI-PG-002", "term-pitr"]
sources:
  - title: "AWS Well-Architected — Reliability Pillar: disaster recovery objectives"
    url: https://docs.aws.amazon.com/wellarchitected/latest/reliability-pillar/disaster-recovery-dr-objectives.html
last_reviewed: 2026-12-17
---

- **RPO (Recovery Point Objective)**: quantità massima di dati, espressa in tempo, che l'organizzazione accetta di perdere in caso di incidente.
- **RTO (Recovery Time Objective)**: tempo massimo accettabile fra l'inizio dell'incidente e il servizio di nuovo disponibile e verificato.

## Esempio

Un database con backup notturno alle 02:00 e un guasto alle 18:00 perde fino a 16 ore di scritture: l'RPO effettivo è 16 ore, anche se il requisito ne chiedeva 1. Con l'archiviazione continua del WAL lo stesso guasto costa pochi minuti.

## Rilevanza operativa

Sono requisiti di business, non proprietà della tecnologia: vanno concordati con il responsabile del servizio e verificati con restore test reali. La sola frequenza del backup non dice nulla sull'RTO, che dipende da volume dei dati, banda, procedure e persone disponibili. In Stratum il Backup Validation Lab misura RPO osservato e RTO effettivo.

---
id: quality-gates-static-analysis
kind: lesson
title: Quality Gate, debito tecnico e analisi statica
track: track-10
order: 1
level: base
skill_level: L2
diataxis: explanation
tech: [sonarqube, ci-cd]
tags: [quality-gate, security, tech-debt, coverage]
sources:
  - title: SonarQube docs — Quality Gates
    url: https://docs.sonarsource.com/sonarqube-server/latest/user-guide/quality-gates/
---

## Qualità misurabile sul codice nuovo

Un Quality Gate efficace applica la filosofia *Clean as You Code*: blocca l'introduzione di nuove vulnerabilità, bug critici e duplicazioni nel codice nuovo, mentre il debito storico viene gestito in modo pianificato nel backlog.

## Incrociare qualità e criticità operativa

Un modulo con Quality Gate rosso e coverage bassa su un servizio interno di laboratorio ha un peso ben diverso dallo stesso segnale su un'API esposta in produzione con criticità `critical`. Usa la vista **Quality & Reliability** per leggere insieme SonarQube, rilievi live e rischi aperti per asset.

## Autovalutazione

1. Perché conviene combinare i rilievi di analisi statica con la criticità operativa dell'asset?
2. Quando ha senso trasformare il debito tecnico in un item esplicito del backlog di governance?

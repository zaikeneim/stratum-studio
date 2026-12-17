---
id: term-split-brain
kind: term
title: "Split brain"
aliases: ["cervello diviso", "dual primary"]
tech: ["distributed-systems"]
tags: ["consensus", "failover"]
links: ["term-quorum", "term-failover"]
sources:
  - title: "PostgreSQL docs — Failover"
    url: https://www.postgresql.org/docs/current/warm-standby-failover.html
last_reviewed: 2026-12-17
---

Situazione in cui, dopo una partizione di rete, due parti di un cluster si credono entrambe attive e accettano scritture indipendenti, producendo dati divergenti difficili da riconciliare.

## Esempio

Un failover PostgreSQL automatico senza fencing promuove lo standby mentre il vecchio primary, solo isolato dalla rete, continua a ricevere scritture da alcune applicazioni.

## Rilevanza operativa

Si previene con il quorum e con il *fencing*, cioè l'esclusione certa del vecchio primary (STONITH, revoca dell'indirizzo, blocco dello storage). Prima di un failover manuale va sempre verificato che il vecchio primario sia davvero fermo.

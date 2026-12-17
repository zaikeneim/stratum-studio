---
id: term-failover
kind: term
title: "Failover"
aliases: ["commutazione", "promozione"]
tech: ["high-availability", "dr"]
tags: ["failover", "resilience"]
links: ["term-failback", "term-split-brain", "term-rpo-rto"]
sources:
  - title: "AWS docs — Multi-AZ DB instance deployments"
    url: https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/Concepts.MultiAZSingleStandby.html
last_reviewed: 2026-12-17
---

Passaggio del servizio da un componente guasto a uno di riserva: promozione di uno standby a primary, spostamento del traffico su un'altra zona o regione.

## Esempio

RDS Multi-AZ: se l'istanza primaria cade, AWS promuove lo standby sincrono e aggiorna il record DNS dell'endpoint; le applicazioni si riconnettono in uno o due minuti.

## Rilevanza operativa

Un failover va provato in laboratorio e misurato: durata, scritture perse, comportamento dei client (pool di connessioni, cache DNS, retry). Un failover non provato è un'ipotesi. Va distinto dal backup: replica e failover non proteggono dagli errori logici.

---
id: term-transaction-outbox
kind: term
title: "Transactional Outbox"
aliases: ["Transaction Outbox", "outbox pattern"]
tech: ["architecture", "messaging", "postgresql"]
tags: ["consistency", "events"]
links: ["term-idempotenza", "UNI-RMQ-001"]
sources:
  - title: "microservices.io — Pattern: Transactional outbox"
    url: https://microservices.io/patterns/data/transactional-outbox.html
last_reviewed: 2026-12-17
---

Pattern che scrive l'evento da pubblicare in una tabella *outbox* nella stessa transazione del cambiamento di dati; un processo separato legge la tabella e pubblica sul broker.

## Esempio

L'API inserisce l'ordine e la riga `outbox(order_created)` in una sola transazione PostgreSQL; un relay pubblica su RabbitMQ e marca la riga come inviata. Se il broker è giù, l'ordine resta valido e l'evento parte appena il broker torna.

## Rilevanza operativa

Evita il *dual write* (scrivere nel database e poi sul broker), che perde o inventa eventi quando una delle due scritture fallisce. Il relay consegna almeno una volta: i consumer devono essere idempotenti. La tabella outbox va monitorata, perché righe non pubblicate segnalano un relay fermo.

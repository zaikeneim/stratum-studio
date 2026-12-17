---
id: term-idempotenza
kind: term
title: "Idempotenza"
aliases: ["idempotency", "operazione idempotente"]
tech: ["architecture", "messaging", "iac"]
tags: ["retry", "reliability"]
links: ["term-transaction-outbox"]
sources:
  - title: "AWS Builders' Library — Making retries safe with idempotent APIs"
    url: https://aws.amazon.com/builders-library/making-retries-safe-with-idempotent-APIs/
last_reviewed: 2026-12-17
---

Proprietà di un'operazione che produce lo stesso risultato sia eseguita una volta sia ripetuta più volte con gli stessi parametri.

## Esempio

Un pagamento inviato con una chiave di idempotenza `Idempotency-Key: 7f3c…`: se il client riprova dopo un timeout, il server riconosce la chiave e restituisce l'esito già registrato invece di addebitare due volte.

## Rilevanza operativa

Senza idempotenza i retry, indispensabili per sopravvivere ai guasti transitori, duplicano ordini, messaggi o risorse. Consumer di code con consegna *at-least-once*, script di runbook e codice IaC devono poter essere rieseguiti senza danni.

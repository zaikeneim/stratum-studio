---
id: app-graceful-shutdown-timeouts-retries
kind: lesson
title: Graceful shutdown, timeout espliciti e retry con jitter
track: track-09
order: 1
level: base
skill_level: L3
diataxis: production-readiness
tech: [nodejs, java, http]
tags: [resilience, timeout, retry, shutdown]
sources:
  - title: AWS Builders' Library — Timeouts, retries, and backoff with jitter
    url: https://aws.amazon.com/builders-library/timeouts-retries-and-backoff-with-jitter/
---

## Resilienza a livello applicativo

Un'architettura ridondata non evita i disservizi se il codice applicativo blocca i thread in attesa infinita o chiude le connessioni a metà di una richiesta durante un deploy.

## Quattro meccanismi indispensabili

1. **Timeout su ogni chiamata di rete**: connessione e lettura verso DB, broker e API esterne devono avere timeout inferiori al timeout del chiamante.
2. **Retry limitati con exponential backoff e jitter**: solo su operazioni idempotenti; senza jitter tutti i client ritentano insieme creando retry storm.
3. **Graceful shutdown**: su `SIGTERM` l'applicazione smette di accettare nuovo traffico (fallendo la readiness), completa le richieste in corso entro `terminationGracePeriodSeconds` e chiude i pool DB.
4. **Circuit breaker / bulkhead**: isola una dipendenza lenta prima che esaurisca tutti i worker.

## Autovalutazione

1. Perché i retry senza backoff né jitter possono aggravare un incidente?
2. Quale segnale invia Kubernetes a un Pod prima di terminarlo durante un rolling update?

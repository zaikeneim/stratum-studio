---
id: term-kc-client-credentials
kind: term
title: "Client Credentials Grant"
aliases: ["Machine-to-Machine", "M2M Grant"]
tech: ["keycloak"]
tags: ["oauth2", "m2m", "keycloak"]
links: ["term-kc-client", "term-kc-access-token"]
sources:
  - title: "Documentazione ufficiale — Client Credentials Grant"
    url: https://datatracker.ietf.org/doc/html/rfc6749#section-4.4
last_reviewed: 2026-12-17
---

Flusso OAuth 2.0 per comunicazioni servizio-a-servizio senza utente interattivo, in cui il client si autentica direttamente sull'endpoint `/token` tramite il proprio Service Account.

## Esempio

Un batch di riconciliazione richiede un Access Token a Keycloak con `grant_type=client_credentials` per chiamare l'API di contabilità.

## Rilevanza operativa

Ogni servizio deve avere il proprio client dedicato con ruoli minimi e piano di rotazione delle credenziali (o mTLS/`private_key_jwt`).
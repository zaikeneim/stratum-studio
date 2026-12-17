---
id: term-kc-token-exchange
kind: term
title: "Token Exchange (RFC 8693)"
aliases: ["OAuth Token Exchange", "Standard Token Exchange V2"]
tech: ["keycloak"]
tags: ["oauth2", "token-exchange", "keycloak"]
links: ["term-kc-audience", "term-kc-client-credentials", "UNI-KC-008"]
sources:
  - title: "Documentazione ufficiale — Token Exchange (RFC 8693)"
    url: https://www.keycloak.org/securing-apps/token-exchange
last_reviewed: 2026-12-17
---

Meccanismo OAuth 2.0 (RFC 8693) che consente a un servizio di scambiare un token ricevuto con un nuovo token mirato a un'audience o a uno scope diverso.

## Esempio

In Keycloak 26.2+, Standard Token Exchange V2 permette al servizio `checkout-api` di scambiare il token utente in ingresso con un token con `aud: payments-api` e scope ristretto.

## Rilevanza operativa

Verificare sempre la versione: Keycloak 26.2+ introduce Standard Token Exchange V2 (supported), distinto da Legacy Token Exchange V1 (preview, configurazione diversa).
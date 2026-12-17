---
id: term-kc-id-token
kind: term
title: "ID Token"
aliases: ["OpenID ID Token"]
tech: ["keycloak"]
tags: ["oidc", "token", "jwt"]
links: ["term-kc-oidc", "term-kc-access-token", "term-kc-jwt"]
sources:
  - title: "Documentazione ufficiale — ID Token"
    url: https://openid.net/specs/openid-connect-core-1_0.html#IDToken
last_reviewed: 2026-12-17
---

JWT emesso da OpenID Connect destinato esclusivamente al client che ha avviato il login, contenente prove dell'avvenuta autenticazione (`sub`, `iss`, `aud`, `auth_time`).

## Esempio

Il frontend legge nome visualizzato e `sub` dall'ID Token per mostrare il profilo utente dopo il callback OIDC.

## Rilevanza operativa

L'ID Token non va mai inoltrato come credenziale Bearer verso API backend: per quello esiste l'Access Token.
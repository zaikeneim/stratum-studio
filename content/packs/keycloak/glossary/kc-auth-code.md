---
id: term-kc-auth-code
kind: term
title: "Authorization Code Flow"
aliases: ["Auth Code Grant", "Authorization Code"]
tech: ["keycloak"]
tags: ["oauth2", "oidc", "flow"]
links: ["term-kc-pkce", "term-kc-access-token", "term-kc-refresh-token"]
sources:
  - title: "Documentazione ufficiale — Authorization Code Flow"
    url: https://datatracker.ietf.org/doc/html/rfc6749#section-4.1
last_reviewed: 2026-12-17
---

Flusso OAuth 2.0/OIDC in cui il browser riceve un codice monouso a breve durata, poi scambiato sul canale back-channel (o con PKCE) con i token.

## Esempio

Dopo il login su Keycloak, il browser viene reindirizzato a `/callback?code=...`; il backend BFF scambia il codice sull'endpoint `/token` per ottenere Access, ID e Refresh Token.

## Rilevanza operativa

Evita di esporre i token nella URL o nella cronologia del browser; in produzione va sempre abbinato a PKCE.
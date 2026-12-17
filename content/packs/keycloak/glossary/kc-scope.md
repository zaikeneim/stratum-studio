---
id: term-kc-scope
kind: term
title: "Client Scope (OAuth 2.0 / OIDC Scope)"
aliases: ["OAuth Scope", "Client Scope"]
tech: ["keycloak"]
tags: ["keycloak", "scope", "oauth2"]
links: ["term-kc-protocol-mapper", "term-kc-access-token", "term-kc-audience"]
sources:
  - title: "Documentazione ufficiale — Client Scope (OAuth 2.0 / OIDC Scope)"
    url: https://www.keycloak.org/docs/latest/server_admin/#_client_scopes
last_reviewed: 2026-12-17
---

Insieme riutilizzabile di Protocol Mapper e role scope mapping che definisce quali claim e permessi vengono inclusi in un token.

## Esempio

Lo scope opzionale `billing:write` viene incluso nell'Access Token solo quando il client lo richiede esplicitamente e l'utente è autorizzato.

## Rilevanza operativa

Separare scope default e optional applica il principio del privilegio minimo e impedisce token sovradimensionati.
---
id: term-kc-realm
kind: term
title: "Realm (Keycloak)"
aliases: ["Keycloak Realm"]
tech: ["keycloak"]
tags: ["keycloak", "realm", "isolation"]
links: ["term-kc-client", "term-kc-issuer", "term-kc-jwks"]
sources:
  - title: "Documentazione ufficiale — Realm (Keycloak)"
    url: https://www.keycloak.org/docs/latest/server_admin/#_realms
last_reviewed: 2026-12-17
---

Spazio logico isolato in Keycloak che contiene utenti, client, ruoli, gruppi, authentication flows e chiavi di firma proprie.

## Esempio

Un ambiente aziendale separa il realm amministrativo `master` dal realm applicativo `production-app`, ognuno con proprio issuer e set JWKS.

## Rilevanza operativa

Ogni realm espone un issuer distinto: sbagliare nome del realm nei client provoca immediatamente errori HTTP 401/404 su discovery e validazione token.
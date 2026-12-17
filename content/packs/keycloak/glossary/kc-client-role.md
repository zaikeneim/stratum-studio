---
id: term-kc-client-role
kind: term
title: "Client Role"
aliases: ["Ruolo client"]
tech: ["keycloak"]
tags: ["keycloak", "role", "client"]
links: ["term-kc-role", "term-kc-realm-role", "term-kc-client"]
sources:
  - title: "Documentazione ufficiale — Client Role"
    url: https://www.keycloak.org/docs/latest/server_admin/#_client_roles
last_reviewed: 2026-12-17
---

Ruolo confinato allo spazio dei nomi di uno specifico client Keycloak, esposto tipicamente sotto `resource_access.<client-id>.roles` nel JWT.

## Esempio

Il client `orders-api` definisce i client role `orders.read` e `orders.refund` senza inquinare gli altri servizi del realm.

## Rilevanza operativa

I client role evitano collisioni di nomi tra microservizi indipendenti e limitano il blast radius di configurazioni errate.
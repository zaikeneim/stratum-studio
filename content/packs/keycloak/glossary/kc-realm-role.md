---
id: term-kc-realm-role
kind: term
title: "Realm Role"
aliases: ["Ruolo realm"]
tech: ["keycloak"]
tags: ["keycloak", "role", "realm"]
links: ["term-kc-role", "term-kc-client-role", "term-kc-realm"]
sources:
  - title: "Documentazione ufficiale — Realm Role"
    url: https://www.keycloak.org/docs/latest/server_admin/#_realm_roles
last_reviewed: 2026-12-17
---

Ruolo globale all'interno di un realm Keycloak, esposto sotto `realm_access.roles` nei token emessi per quel realm.

## Esempio

Il realm role `platform-auditor` consente accesso in sola lettura trasversale a più applicazioni del medesimo realm.

## Rilevanza operativa

Un uso indiscriminato di realm role accoppia servizi eterogenei e fa crescere la dimensione dei token per ogni client del realm.
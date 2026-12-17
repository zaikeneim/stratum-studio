---
id: term-kc-group
kind: term
title: "Group (Gruppo Keycloak)"
aliases: ["Keycloak Group"]
tech: ["keycloak"]
tags: ["keycloak", "group", "rbac"]
links: ["term-kc-user", "term-kc-role"]
sources:
  - title: "Documentazione ufficiale — Group (Gruppo Keycloak)"
    url: https://www.keycloak.org/docs/latest/server_admin/#_groups
last_reviewed: 2026-12-17
---

Collezione gerarchica di utenti che consente di assegnare attributi e mappature di ruoli in modo centralizzato.

## Esempio

Il gruppo `/engineering/sre` eredita automaticamente i ruoli di lettura sulle dashboard operative per tutti i suoi membri.

## Rilevanza operativa

Strutture di gruppi eccessivamente profonde o numerose gonfiano il payload JWT se mappate integralmente nei token.
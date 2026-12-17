---
id: term-kc-user
kind: term
title: "User (Utente Keycloak)"
aliases: ["Keycloak User", "Principal"]
tech: ["keycloak"]
tags: ["keycloak", "user", "identity"]
links: ["term-kc-group", "term-kc-role", "term-kc-federation"]
sources:
  - title: "Documentazione ufficiale — User (Utente Keycloak)"
    url: https://www.keycloak.org/docs/latest/server_admin/#_users
last_reviewed: 2026-12-17
---

Identità digitale gestita localmente nel database Keycloak oppure federata da una directory esterna (LDAP/Active Directory) o brokerata da un IdP.

## Esempio

L'utente `m.rossi` possiede un UUID stabile (`sub` nei JWT), credenziali MFA e appartenenza ai gruppi di reparto.

## Rilevanza operativa

Le applicazioni devono legare i dati all'identificativo stabile `sub`, mai a email o username mutabili.
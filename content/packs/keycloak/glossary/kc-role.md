---
id: term-kc-role
kind: term
title: "Role (Ruolo Keycloak)"
aliases: ["RBAC Role", "Ruolo IAM"]
tech: ["keycloak"]
tags: ["keycloak", "role", "rbac"]
links: ["term-kc-realm-role", "term-kc-client-role", "term-kc-authorization"]
sources:
  - title: "Documentazione ufficiale — Role (Ruolo Keycloak)"
    url: https://www.keycloak.org/docs/latest/server_admin/#_roles
last_reviewed: 2026-12-17
---

Permesso logico o profilo funzionale assegnabile a utenti, gruppi o service account e proiettato nei token OIDC/SAML.

## Esempio

Un ruolo composito `billing-operator` aggrega i ruoli granulari di lettura fatture e creazione note di credito.

## Rilevanza operativa

Mantenere una tassonomia chiara dei ruoli riduce il rischio di permessi orfani e facilita gli audit periodici di accesso.
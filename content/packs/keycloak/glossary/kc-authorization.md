---
id: term-kc-authorization
kind: term
title: "Authorization (Autorizzazione)"
aliases: ["AuthZ", "autorizzazione"]
tech: ["keycloak"]
tags: ["iam", "authz", "keycloak"]
links: ["term-kc-authentication", "term-kc-role", "term-kc-scope"]
sources:
  - title: "Documentazione ufficiale — Authorization (Autorizzazione)"
    url: https://www.keycloak.org/docs/latest/authorization_services/
last_reviewed: 2026-12-17
---

Valutazione delle autorizzazioni che determina quali risorse e azioni sono consentite a un soggetto già autenticato.

## Esempio

Un API gateway o un microservizio verifica che l'Access Token contenga il ruolo client `orders:write` e l'audience corretta prima di accettare una richiesta POST.

## Rilevanza operativa

Confondere autenticazione e autorizzazione porta a privilege escalation: un token valido per un altro servizio non deve mai conferire accesso implicito.
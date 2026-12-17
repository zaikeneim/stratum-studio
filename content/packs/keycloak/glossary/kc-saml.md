---
id: term-kc-saml
kind: term
title: "SAML 2.0"
aliases: ["SAML", "Security Assertion Markup Language"]
tech: ["keycloak"]
tags: ["saml", "federation", "enterprise"]
links: ["term-kc-oidc", "term-kc-identity-brokering", "term-kc-federation"]
sources:
  - title: "Documentazione ufficiale — SAML 2.0"
    url: https://www.keycloak.org/docs/latest/server_admin/#_saml
last_reviewed: 2026-12-17
---

Standard basato su XML per lo scambio di asserzioni di autenticazione e attributi tra Identity Provider (IdP) e Service Provider (SP).

## Esempio

Keycloak funge da IdP SAML verso un gestionale ERP legacy oppure da broker verso un IdP SAML aziendale.

## Rilevanza operativa

La scadenza dei certificati di firma SAML è una causa ricorrente di blocchi improvvisi di accesso: monitorare le date di scadenza e pianificare la rotazione dual-cert.
---
id: term-kc-authentication
kind: term
title: "Authentication (Autenticazione)"
aliases: ["AuthN", "autenticazione"]
tech: ["keycloak"]
tags: ["iam", "authn", "keycloak"]
links: ["term-kc-authorization", "term-kc-oidc"]
sources:
  - title: "Documentazione ufficiale — Authentication (Autenticazione)"
    url: https://www.keycloak.org/docs/latest/server_admin/#_authentication
last_reviewed: 2026-12-17
---

Processo mediante il quale Keycloak verifica l'identità di un utente o di un servizio attraverso credenziali, MFA, certificati o Identity Provider esterni.

## Esempio

Un utente inserisce username, password e codice WebAuthn/TOTP su Keycloak prima di ricevere un ID Token firmato dal realm applicativo.

## Rilevanza operativa

Fallimenti diffusi di autenticazione indicano problemi su User Federation (LDAP), brute-force lockout, clock skew OTP o indisponibilità di un IdP federato.
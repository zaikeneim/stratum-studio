---
id: term-kc-jws
kind: term
title: "JWS (JSON Web Signature)"
aliases: ["JWS", "JSON Web Signature"]
tech: ["keycloak"]
tags: ["jwt", "jws", "cryptography"]
links: ["term-kc-jwt", "term-kc-jwks"]
sources:
  - title: "Documentazione ufficiale — JWS (JSON Web Signature)"
    url: https://datatracker.ietf.org/doc/html/rfc7515
last_reviewed: 2026-12-17
---

Standard (RFC 7515) che applica una firma digitale o MAC a un payload JSON (es. JWT) per garantirne integrità e autenticità.

## Esempio

Keycloak firma i token con RS256 o ES256 usando la chiave privata del realm; i microservizi verificano la firma JWS con la chiave pubblica corrispondente.

## Rilevanza operativa

Rifiutare sempre token con `alg: none` e vincolare gli algoritmi accettati lato Resource Server.
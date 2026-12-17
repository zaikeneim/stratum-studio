---
id: term-kc-audience
kind: term
title: "Audience (claim aud)"
aliases: ["aud", "JWT Audience"]
tech: ["keycloak"]
tags: ["jwt", "security", "oidc"]
links: ["term-kc-access-token", "term-kc-protocol-mapper", "UNI-KC-003"]
sources:
  - title: "Documentazione ufficiale — Audience (claim aud)"
    url: https://datatracker.ietf.org/doc/html/rfc7519#section-4.1.3
last_reviewed: 2026-12-17
---

Claim JWT (`aud`) che identifica i destinatari (Resource Server / API) per i quali il token è stato espressamente emesso.

## Esempio

Il microservizio `payments-api` accetta solo token che contengono `payments-api` nel claim `aud`, rifiutando token emessi per altri servizi dello stesso realm.

## Rilevanza operativa

Dimenticare di configurare l'Audience Protocol Mapper o la verifica `aud` è una delle cause più comuni di errori 401 dopo un deploy o di vulnerabilità confused-deputy.
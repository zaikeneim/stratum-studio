---
id: term-kc-access-token
kind: term
title: "Access Token"
aliases: ["Bearer Token", "Access Token"]
tech: ["keycloak"]
tags: ["oauth2", "token", "jwt"]
links: ["term-kc-jwt", "term-kc-id-token", "term-kc-refresh-token", "term-kc-audience"]
sources:
  - title: "Documentazione ufficiale — Access Token"
    url: https://datatracker.ietf.org/doc/html/rfc6749#section-1.4
last_reviewed: 2026-12-17
---

Token a vita breve presentato dal client (tipicamente in `Authorization: Bearer`) per autorizzare richieste verso API e Resource Server.

## Esempio

Un Access Token con durata 300 secondi autorizza chiamate a `orders-api` con i ruoli e gli scope assegnati al soggetto.

## Rilevanza operativa

Una durata troppo lunga ritarda l'effetto di revoche di ruoli o disabilitazioni utente perché i Resource Server validano il JWT localmente.
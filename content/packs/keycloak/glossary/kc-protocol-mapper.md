---
id: term-kc-protocol-mapper
kind: term
title: "Protocol Mapper"
aliases: ["Token Mapper", "Claim Mapper"]
tech: ["keycloak"]
tags: ["keycloak", "mapper", "jwt"]
links: ["term-kc-scope", "term-kc-jwt", "term-kc-audience"]
sources:
  - title: "Documentazione ufficiale — Protocol Mapper"
    url: https://www.keycloak.org/docs/latest/server_admin/#_protocol-mappers
last_reviewed: 2026-12-17
---

Regola di trasformazione di Keycloak che inserisce attributi utente, ruoli, gruppi o audience nei claim di ID Token, Access Token o asserzioni SAML.

## Esempio

Un Audience Protocol Mapper aggiunge `orders-api` al claim `aud` dell'Access Token emesso per il client frontend.

## Rilevanza operativa

Un mapper rimosso o modificato durante un rilascio può rompere immediatamente l'autorizzazione di tutti i microservizi che si aspettano quel claim.
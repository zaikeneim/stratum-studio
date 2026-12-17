---
id: term-docker-network
kind: term
title: "Rete Docker"
aliases: ["docker network"]
tech: ["docker"]
tags: ["networking"]
links: ["docker-runtime-signals-networks-volumes"]
sources:
  - title: "Docker docs — Networking overview"
    url: https://docs.docker.com/engine/network/
last_reviewed: 2026-12-17
---

La rete a cui si collega un container: bridge predefinita, bridge definite dall'utente (con DNS interno fra container), host o none.

## Esempio

API e database sulla rete `shop` si raggiungono come `db:5432`.

## Rilevanza operativa

Sulla rete predefinita i container non si risolvono per nome; dall'esterno si raggiungono solo le porte pubblicate con `-p`.

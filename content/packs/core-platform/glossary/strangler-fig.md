---
id: term-strangler-fig
kind: term
title: "Strangler Fig pattern"
aliases: ["strangler fig", "migrazione incrementale"]
tech: ["architecture", "migration"]
tags: ["migration", "modernization"]
links: ["term-blast-radius"]
sources:
  - title: "Martin Fowler — StranglerFigApplication"
    url: https://martinfowler.com/bliki/StranglerFigApplication.html
last_reviewed: 2026-12-17
---

Strategia di migrazione incrementale che sostituisce una funzionalità alla volta di un sistema legacy, instradando porzioni di traffico verso i nuovi servizi fino a poter spegnere il vecchio sistema.

## Esempio

Un proxy davanti al monolite instrada `/api/catalog` al nuovo servizio su EKS e tutto il resto al monolite; dopo catalogo e ricerca si passa agli ordini.

## Rilevanza operativa

Riduce il rischio rispetto a un cutover unico: ogni passo è piccolo, misurabile e reversibile con un cambio di instradamento. Richiede un punto di instradamento controllato e attenzione ai dati condivisi fra vecchio e nuovo sistema.

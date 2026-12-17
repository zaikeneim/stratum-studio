---
id: term-blast-radius
kind: term
title: "Blast radius"
aliases: ["raggio d'impatto"]
tech: ["architecture", "sre"]
tags: ["resilience", "dependencies"]
links: ["term-failover"]
sources:
  - title: "AWS Well-Architected — Reliability Pillar: fault isolation"
    url: https://docs.aws.amazon.com/wellarchitected/latest/reliability-pillar/use-fault-isolation-to-protect-your-workload.html
last_reviewed: 2026-12-17
---

Insieme degli elementi di un'architettura colpiti, direttamente o a catena, quando un componente diventa indisponibile o degradato.

## Esempio

Se cade il Redis delle sessioni e sia l'API sia il backoffice dipendono da lui senza fallback, il blast radius comprende entrambi e tutti i loro utenti.

## Rilevanza operativa

Ridurre il blast radius (celle, zone, code, timeout, degradazione controllata) è spesso più efficace che rendere un singolo componente infallibile. In Architecture Studio si calcola seguendo le relazioni modellate; monitoraggio, backup e deployment non propagano il guasto, e un elemento non modellato non compare.

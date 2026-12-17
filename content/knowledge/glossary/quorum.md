---
id: term-quorum
kind: term
title: "Quorum"
aliases: ["maggioranza", "majority"]
tech: ["distributed-systems", "mongodb", "rabbitmq", "kubernetes"]
tags: ["consensus", "high-availability"]
links: ["term-split-brain", "term-replica-set"]
sources:
  - title: "RabbitMQ docs — Quorum Queues"
    url: https://www.rabbitmq.com/docs/quorum-queues
  - title: "etcd docs — FAQ: cluster size"
    url: https://etcd.io/docs/latest/faq/
last_reviewed: 2026-12-17
---

Numero minimo di membri che devono essere d'accordo perché un sistema distribuito prenda una decisione: di solito la maggioranza dei votanti, `floor(n/2) + 1`.

## Esempio

Un cluster etcd di 3 nodi tollera la perdita di 1 nodo, uno di 5 ne tollera 2. Un cluster di 4 nodi ne tollera comunque 1 sola: i numeri pari aggiungono costo senza aumentare la tolleranza.

## Rilevanza operativa

La regola della maggioranza impedisce lo split brain. Nella progettazione si contano i votanti per zona: tre nodi in due zone, con due nella stessa, perdono il quorum se cade quella zona. Etcd, replica set MongoDB e quorum queue RabbitMQ seguono questo principio.

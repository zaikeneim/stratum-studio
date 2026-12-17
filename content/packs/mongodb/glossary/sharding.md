---
id: term-sharding
kind: term
title: "Sharding"
aliases: ["sharded cluster", "partizionamento orizzontale"]
tech: ["mongodb", "database"]
tags: ["scalability", "partitioning"]
links: ["term-replica-set"]
sources:
  - title: "MongoDB docs — Sharding"
    url: https://www.mongodb.com/docs/manual/sharding/
last_reviewed: 2026-12-17
---

Distribuzione dei dati di una collection su più gruppi di server (shard) in base a una chiave. In MongoDB ogni shard è un replica set; i router `mongos` instradano le query e i config server conservano la mappa dei chunk.

## Esempio

Gli ordini sono distribuiti per `customer_id` con hashing: ogni shard ne contiene una parte, e una query per cliente raggiunge un solo shard.

## Rilevanza operativa

La chiave di sharding è difficile da cambiare: una chiave sbilanciata crea shard caldi. Il backup di un cluster shardato richiede consistenza fra tutti gli shard e i config server: `mongodump` dai router non basta. In Stratum il laboratorio non riproduce cluster shardati.

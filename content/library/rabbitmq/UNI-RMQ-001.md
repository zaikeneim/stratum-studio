---
id: "UNI-RMQ-001"
kind: "procedure"
runbook_type: "universal"
approval: "under-review"
validation: "draft"
version: "0.1.0"
last_reviewed: "2026-12-15"
title: "Code RabbitMQ che crescono"
domain: "rabbitmq/queues"
category: "triage"
risk: "read-only"
environments: ["lab", "dev", "staging", "prod"]
versions: ["RabbitMQ 3.12+"]
tech: ["rabbitmq"]
tags: ["queue", "consumer", "backlog"]
permissions: ["Accesso a rabbitmqctl sul nodo o tag monitoring sulla management API"]
prerequisites: ["Nome del vhost e delle code interessate"]
rollback: "Non applicabile: procedura solo diagnostica."
sources: [{"title": "RabbitMQ docs — Monitoring", "url": "https://www.rabbitmq.com/docs/monitoring"}, {"title": "RabbitMQ docs — Consumers", "url": "https://www.rabbitmq.com/docs/consumers"}, {"title": "RabbitMQ docs — Memory and disk alarms", "url": "https://www.rabbitmq.com/docs/alarms"}]
decision_tree: {"title": "Backlog in crescita", "start": "consumers", "nodes": [{"id": "consumers", "question": "La coda ha consumer collegati?", "command": "rabbit-queues", "answers": [{"label": "No", "outcome": "Consumer fermi o disconnessi: verificare il deployment dei consumer e i loro log di connessione."}, {"label": "Sì", "next": "unacked"}]}, {"id": "unacked", "question": "Molti messaggi sono 'unacknowledged'?", "command": "rabbit-queues", "answers": [{"label": "Sì", "outcome": "I consumer ricevono ma non confermano: elaborazione lenta o bloccata. Controllare il prefetch e i tempi di elaborazione."}, {"label": "No", "next": "alarm"}]}, {"id": "alarm", "question": "È attivo un allarme di memoria o disco sul cluster?", "command": "rabbit-health", "answers": [{"label": "Sì", "outcome": "I publisher sono bloccati dall'allarme: liberare spazio o memoria; il backlog è un effetto, non la causa."}, {"label": "No", "outcome": "Il tasso di pubblicazione supera la capacità dei consumer: scalare i consumer o ridurre il carico in ingresso."}]}]}
---

## Scopo

Capire perché i messaggi si accumulano in una coda e chi deve intervenire.

## Quando usarla

Allarme sulla profondità di una coda, ritardi nell'elaborazione asincrona.

## Checklist preliminare

- [ ] Vhost e nome della coda noti.
- [ ] Andamento storico della coda disponibile dal monitoraggio.

## Procedura

1. Profondità, consumer e messaggi non confermati.

```
rabbitmqctl list_queues -p <vhost> name messages_ready messages_unacknowledged consumers --formatter=pretty_table
```

2. Consumer e prefetch.

```
rabbitmqctl list_consumers -p <vhost>
```

3. Allarmi di risorse e stato del nodo.

```
rabbitmq-diagnostics alarms
rabbitmq-diagnostics status
```

## Output atteso e interpretazione

- `consumers = 0`: nessuno sta consumando.
- `messages_unacknowledged` alto: consumer lenti o bloccati; con prefetch illimitato un singolo consumer può trattenere tutto.
- Allarme memoria o disco: le connessioni dei publisher risultano `blocked`.

## Errori frequenti

- Purgare la coda per far sparire l'allarme: si perdono messaggi.
- Aumentare i consumer senza verificare che la dipendenza a valle (database) regga.

## Verifiche finali e criteri di successo

- [ ] La profondità della coda scende in modo costante.
- [ ] Nessun allarme di risorse attivo.

## Rollback

Diagnostica senza modifiche.

## Escalation

Team dei consumer per errori applicativi; platform team per allarmi di risorse del cluster.

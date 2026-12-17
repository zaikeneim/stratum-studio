---
id: "UNI-DOCKER-002"
kind: "procedure"
runbook_type: "universal"
approval: "under-review"
validation: "doc-verified"
version: "1.0.0"
last_reviewed: "2026-12-17"
title: "Docker runtime: permission denied, entrypoint errato e gestione segnali SIGTERM"
domain: "docker/runtime"
category: "diagnosis"
risk: "read-only"
environments: ["lab", "dev", "staging", "prod"]
versions: ["Docker Engine 24+"]
tech: ["docker", "linux"]
tags: ["docker", "permission-denied", "non-root", "entrypoint", "sigterm", "graceful-shutdown"]
permissions: ["accesso in sola lettura a docker inspect e docker logs"]
prerequisites: ["Nome container o riferimento immagine identificati"]
rollback: "Non applicabile: diagnosi in sola lettura."
sources: [{"title": "Docker — ENTRYPOINT and CMD exec form", "url": "https://docs.docker.com/reference/dockerfile/#entrypoint"}, {"title": "Docker — Non-root user best practices", "url": "https://docs.docker.com/build/building/best-practices/#user"}]
decision_tree: {"title": "Diagnosi permessi, entrypoint e segnali", "start": "inspect", "nodes": [{"id": "inspect", "question": "docker image inspect mostra ENTRYPOINT/CMD in forma exec (array JSON) e un USER non-root?", "command": "docker-image-inspect", "answers": [{"label": "Forma shell (/bin/sh -c)", "outcome": "Converti ENTRYPOINT e CMD in forma exec JSON (es. [\"node\", \"server.js\"]) così il processo applicativo riceve SIGTERM come PID 1."}, {"label": "Forma exec corretta", "next": "logs"}]}, {"id": "logs", "question": "I log mostrano EACCES / Permission denied o file non eseguibile?", "command": "docker-logs", "answers": [{"label": "Sì (EACCES / read-only)", "outcome": "Verifica ownership con COPY --chown=<uid>:<gid>, permessi +x sull'eseguibile e che le scritture temporanee vadano su /tmp montato tmpfs (compatibile con readOnlyRootFilesystem)."}, {"label": "No (exit 137 dopo timeout stop)", "outcome": "L'applicazione non gestisce SIGTERM entro il grace period: aggiungi handler SIGTERM per chiudere nuove connessioni e completare le richieste in corso."}]}]}
---

## Scopo

Risolvere gli errori di permessi (`EACCES` / `Permission denied`), gli entrypoint mal configurati e i container che ignorano `SIGTERM` subendo `SIGKILL` (exit 137) dopo il timeout di spegnimento.

## Quando usarla

Il container fallisce all'avvio con `permission denied`, non trova l'eseguibile, oppure impiega 10–30 secondi a fermarsi terminando con codice 137 durante rollout o `docker stop`.

## Checklist preliminare

- [ ] Immagine e container ispezionabili in sola lettura.
- [ ] UID/GID atteso dal `securityContext` Kubernetes o dalla direttiva `USER` noto.

## Procedura

1. Ispezionare `Config.User`, `Config.Entrypoint` e `Config.Cmd` dell'immagine (`docker-image-inspect`).
2. Leggere i log del container (`docker-logs`) per individuare `EACCES`, `EROFS` (read-only filesystem) o `exec: no such file or directory`.
3. Verificare se il processo gira sotto `/bin/sh -c` (forma shell), che non inoltra `SIGTERM` ai figli.
4. Verificare che i file copiati nello stage runtime abbiano `--chown=<uid>:<gid>` coerente con `USER` e che eventuali porte siano `>= 1024` (unprivileged).

## Output atteso e interpretazione

`Entrypoint`/`Cmd` in forma exec JSON, utente numerico non-root coerente con l'ownership dei file e arresto pulito entro pochi secondi al `SIGTERM` (exit 0 o 143).

## Errori frequenti

- Risolvere un `EACCES` rimuovendo `USER` e tornando a eseguire il container come `root`.
- Usare una porta `< 1024` (es. 80) con utente non-root senza `NET_BIND_SERVICE` o reverse proxy.
- Scrivere file di log/cache dentro `/app` quando il container usa `readOnlyRootFilesystem: true`.

## Verifiche finali e criteri di successo

1. Smoke test sandbox superato (utente non-root verificato). 2. Arresto su `SIGTERM` con codice 0 o 143 senza attesa fino a `SIGKILL`.

## Rollback

Non applicabile: diagnosi in sola lettura.

## Escalation

Se il binario applicativo richiede librerie o capability speciali non compatibili con le policy del cluster, aprire un ADR con il team Security/Platform.

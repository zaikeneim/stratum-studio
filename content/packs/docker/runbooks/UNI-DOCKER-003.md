---
id: "UNI-DOCKER-003"
kind: "procedure"
runbook_type: "universal"
approval: "under-review"
validation: "doc-verified"
version: "1.0.0"
last_reviewed: "2026-12-17"
title: "Docker container exit, porta occupata, health check fallito e OOMKilled"
domain: "docker/runtime"
category: "triage"
risk: "read-only"
environments: ["lab", "dev", "staging", "prod"]
versions: ["Docker Engine 24+"]
tech: ["docker", "linux"]
tags: ["docker", "exit", "oom", "healthcheck", "port-allocated", "unhealthy"]
permissions: ["accesso in sola lettura al demone Docker"]
prerequisites: ["Nome container o servizio Compose identificato"]
rollback: "Non applicabile: triage in sola lettura."
sources: [{"title": "Docker — Container inspect and exit codes", "url": "https://docs.docker.com/reference/cli/docker/container/inspect/"}, {"title": "Docker — HEALTHCHECK reference", "url": "https://docs.docker.com/reference/dockerfile/#healthcheck"}]
decision_tree: {"title": "Triage container exit / unhealthy / OOM", "start": "state", "nodes": [{"id": "state", "question": "Cosa riporta docker inspect su State.Status, ExitCode, OOMKilled e Health?", "command": "docker-status", "answers": [{"label": "OOMKilled=true / ExitCode=137", "next": "stats"}, {"label": "Status=unhealthy", "outcome": "Leggi State.Health.Log in docker inspect: verifica endpoint, porta locale 127.0.0.1, start-period troppo breve o assenza di curl/wget nell'immagine."}, {"label": "Port already allocated", "next": "ports"}, {"label": "Exited (codice != 0, non OOM)", "next": "logs"}]}, {"id": "ports", "question": "docker port / docker ps mostra un altro container già in ascolto sulla porta host?", "command": "docker-port-events", "answers": [{"label": "Sì", "outcome": "Cambia la porta host legata a 127.0.0.1 nel Compose/smoke test oppure arresta il container in conflitto."}, {"label": "No", "outcome": "Verifica i processi host in ascolto sulla porta (ss -tulpn su Linux o Get-NetTCPConnection su Windows)."}]}, {"id": "stats", "question": "Il consumo memoria in docker stats satura il limite configurato?", "command": "docker-stats", "answers": [{"label": "Sì", "outcome": "Identifica leak o heap non vincolato al cgroup (es. -XX:MaxRAMPercentage in Java, --max-old-space-size in Node.js) prima di alzare i limiti."}, {"label": "No", "outcome": "Controlla eventi kernel host (dmesg) o picchi brevi di memoria durante l'avvio."}]}, {"id": "logs", "question": "I log evidenziano variabili ambiente mancanti, crash applicativo o dipendenza irraggiungibile?", "command": "docker-logs", "answers": [{"label": "Sì", "outcome": "Risolvi la configurazione o la dipendenza a valle segnalata dallo stacktrace senza riavviare alla cieca."}, {"label": "No (log vuoti)", "outcome": "Verifica entrypoint, percorso binario e compatibilità architettura (UNI-DOCKER-002 o UNI-DOCKER-004)."}]}]}
---

## Scopo

Classificare rapidamente un container terminato (`Exited`), bloccato in stato `unhealthy`, ucciso per memoria (`OOMKilled` / exit 137) o impedito all'avvio da conflitto porte (`port is already allocated`).

## Quando usarla

Un container locale, un servizio Compose o uno smoke test non riesce ad avviarsi, va in crash loop o risulta `unhealthy`.

## Checklist preliminare

- [ ] Container e host Docker identificati.
- [ ] Eventuali limiti `--memory` / Compose `mem_limit` noti.

## Procedura

1. Ispezionare stato, exit code, `OOMKilled` e `State.Health` del container (`docker-status`).
2. Leggere gli ultimi log con timestamp (`docker-logs`).
3. Verificare i consumi di memoria/CPU contro i limiti (`docker-stats`) e gli eventi recenti/porte esposte (`docker-port-events`).
4. In caso di `unhealthy`, ispezionare l'output dell'ultimo tentativo in `State.Health.Log` e verificare se l'utility usata dall'`HEALTHCHECK` esiste nell'immagine.

## Output atteso e interpretazione

- `ExitCode 137` + `OOMKilled: true`: esaurimento memoria del cgroup.
- `ExitCode 126/127`: binario non eseguibile o mancante (`UNI-DOCKER-002`).
- `unhealthy` con `wget: not found`: l'immagine minimale/distroless non contiene il comando usato dall'`HEALTHCHECK`.

## Errori frequenti

- Aumentare il limite di memoria senza aver verificato se il runtime (JVM/Node.js) rispetta i limiti cgroup.
- Esporre porte su `0.0.0.0` invece di `127.0.0.1` in ambiente locale.

## Verifiche finali e criteri di successo

1. Container `running` e `healthy` (se definito). 2. Consumo memoria stabile sotto l'80% del limite. 3. Nessun riavvio inatteso.

## Rollback

Non applicabile: triage in sola lettura.

## Escalation

Se il container va in OOM in produzione o staging su Kubernetes, proseguire con `UNI-K8S-002` e raccogliere heap dump in ambiente controllato.

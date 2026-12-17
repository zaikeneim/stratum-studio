---
id: "UNI-DOCKER-001"
kind: "procedure"
runbook_type: "universal"
approval: "under-review"
validation: "doc-verified"
version: "1.0.0"
last_reviewed: "2026-12-17"
title: "Docker build failure: dipendenze, artefatti mancanti ed errori COPY"
domain: "docker/build"
category: "diagnosis"
risk: "read-only"
environments: ["lab", "dev", "staging"]
versions: ["Docker Engine 24+ / BuildKit"]
tech: ["docker"]
tags: ["docker", "build", "copy", "missing-artifact", "dependencies", "buildkit"]
permissions: ["accesso al demone Docker locale in lettura/build"]
prerequisites: ["Dockerfile, .dockerignore e build context ispezionabili localmente"]
rollback: "Non applicabile: diagnosi in sola lettura sulla build."
sources: [{"title": "Docker Build — Troubleshooting", "url": "https://docs.docker.com/build/building/best-practices/"}, {"title": "Docker — Build context and .dockerignore", "url": "https://docs.docker.com/build/concepts/context/"}]
decision_tree: {"title": "Diagnosi build failure Docker", "start": "check", "nodes": [{"id": "check", "question": "Il comando docker build --check segnala errori di sintassi o path nel Dockerfile?", "command": "docker-build-check", "answers": [{"label": "Sì", "outcome": "Correggi la direttiva Dockerfile segnalata (FROM, COPY, STAGE) prima di rilanciare la build."}, {"label": "No", "next": "step"}]}, {"id": "step", "question": "L'errore avviene durante COPY / COPY --from oppure durante RUN (installazione dipendenze)?", "answers": [{"label": "COPY / file not found", "next": "ignore"}, {"label": "RUN / dipendenze o compilazione", "outcome": "Rilancia con --progress=plain per leggere l'errore completo del package manager (rete, lockfile disallineato, versione runtime o cache corrotta)."}]}, {"id": "ignore", "question": "Il file o la directory copiata è esclusa da .dockerignore o prodotta in un altro path dallo stage precedente?", "answers": [{"label": "Esclusa da .dockerignore", "outcome": "Rimuovi la regola conflittuale da .dockerignore mantenendo esclusi .git, .env e credenziali."}, {"label": "Path errato in COPY --from", "outcome": "Verifica il WORKDIR e il percorso reale dell'artefatto nello stage di build (es. /workspace/target/*.jar o /app/dist)."}]}]}
---

## Scopo

Isolare rapidamente le cause di fallimento di una `docker build`: errori di sintassi, file non trovati in `COPY` / `COPY --from`, regole `.dockerignore` troppo ampie e fallimenti di installazione dipendenze o compilazione.

## Quando usarla

Una build locale o CI fallisce con `failed to compute cache key: not found`, `COPY failed`, errori di compilazione o dipendenze non risolte.

## Checklist preliminare

- [ ] Contesto di build (`docker context show`) e directory radice del build context verificati.
- [ ] Presenza e contenuto di `.dockerignore` verificati (nessun file `.env` o chiave privata inclusa).
- [ ] Log completi della build leggibili con `--progress=plain`.

## Procedura

1. Eseguire un controllo statico del Dockerfile (`docker-build-check`) senza creare layer.
2. Verificare con `docker build --progress=plain` lo stage esatto in cui avviene l'errore.
3. Per `COPY failed` o artefatto mancante: confrontare il percorso sorgente con il build context, `.dockerignore` e il `WORKDIR` dello stage precedente in `COPY --from=<stage>`.
4. Per errori di dipendenze (`npm ci`, `mvn`, `pip`, `cargo`, `go mod`): verificare coerenza del lockfile, connettività/proxy del registro pacchetti e integrità del cache mount BuildKit.

## Output atteso e interpretazione

La causa è circoscritta a una singola istruzione (`COPY`, `RUN` o `.dockerignore`) senza ricorrere a `--no-cache` indiscriminato.

## Errori frequenti

- Eseguire `docker build` da una sottocartella diversa dal context atteso dai `COPY`.
- Escludere in `.dockerignore` file di configurazione necessari alla compilazione.
- Usare `COPY --from=build` verso un percorso relativo diverso dal `WORKDIR` dello stage `build`.

## Verifiche finali e criteri di successo

1. `docker build --check` pulito. 2. Build riproducibile completata con exit code 0. 3. Nessun segreto nel build context né nei layer generati.

## Rollback

Non applicabile: procedura diagnostica in sola lettura.

## Escalation

Se il fallimento riguarda proxy aziendali, mirror pacchetti o certificati CA interni, coinvolgere il team Platform/Network.

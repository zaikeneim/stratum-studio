---
id: "UNI-DOCKER-005"
kind: "procedure"
runbook_type: "universal"
approval: "under-review"
validation: "doc-verified"
version: "1.0.0"
last_reviewed: "2026-12-17"
title: "Docker immagine sovradimensionata e librerie condivise mancanti (glibc / musl / distroless)"
domain: "docker/optimization"
category: "diagnosis"
risk: "read-only"
environments: ["lab", "dev", "staging", "prod"]
versions: ["Docker Engine 24+"]
tech: ["docker", "linux"]
tags: ["docker", "large-image", "layers", "shared-library", "musl", "glibc", "distroless"]
permissions: ["accesso in lettura a docker image history e docker image inspect"]
prerequisites: ["Riferimento immagine locale disponibile"]
rollback: "Non applicabile: analisi in sola lettura."
sources: [{"title": "Docker — Multi-stage builds", "url": "https://docs.docker.com/build/building/multi-stage/"}, {"title": "Docker — Image history reference", "url": "https://docs.docker.com/reference/cli/docker/image/history/"}]
decision_tree: {"title": "Diagnosi immagine grande o missing shared library", "start": "symptom", "nodes": [{"id": "symptom", "question": "Il problema è un'immagine troppo grande oppure un errore 'not found' / 'error while loading shared libraries' all'avvio?", "answers": [{"label": "Immagine troppo grande", "next": "history"}, {"label": "Missing shared library / binary not found", "outcome": "Il binario è stato compilato contro glibc (es. Debian/Ubuntu) ma copiato in Alpine (musl) o scratch/distroless: allinea la base runtime (es. debian:bookworm-slim) oppure compila staticamente (es. CGO_ENABLED=0 / target musl)."}]}, {"id": "history", "question": "docker image history mostra uno o pochi layer molto grandi (cache pacchetti, SDK, node_modules/target)?", "command": "docker-image-history", "answers": [{"label": "Sì (SDK o cache nel runtime)", "outcome": "Passa a una build multi-stage copiando solo gli artefatti runtime, usa BuildKit --mount=type=cache e rimuovi apt/apk cache nello stesso layer RUN."}, {"label": "Sì (file del repo copiati in blocco)", "outcome": "Aggiungi .dockerignore per escludere .git, test, build locali e file temporanei prima di COPY . ."}]}]}
---

## Scopo

Individuare i layer che gonfiano inutilmente un'immagine Docker e risolvere gli errori di avvio causati da librerie condivise mancanti (incompatibilità glibc vs musl/Alpine o librerie dinamiche assenti in immagini minimali/distroless).

## Quando usarla

Il pull dell'immagine è lento, la scansione CVE riporta centinaia di pacchetti di build non necessari, oppure un binario copiato in uno stage minimale termina con `not found` o `error while loading shared libraries: lib...so`.

## Checklist preliminare

- [ ] Immagine costruita e ispezionabile localmente.
- [ ] Dockerfile multi-stage disponibile.

## Procedura

1. Analizzare dimensione e comando generatore di ogni layer (`docker-image-history`).
2. Ispezionare base image, env e entrypoint (`docker-image-inspect`).
3. Per immagini grandi: separare dipendenze/compilatore in uno stage `build`, escludere directory inutili in `.dockerignore` e sostituire cache su filesystem con BuildKit `--mount=type=cache`.
4. Per `missing shared library` o `exec /app/bin: no such file or directory` (messaggio tipico del dynamic linker glibc mancante su Alpine): verificare la compatibilità libc tra stage di build e stage runtime (es. `rust:slim` → `debian:bookworm-slim` oppure compilazione statica `CGO_ENABLED=0` / target `musl`).

## Output atteso e interpretazione

Layer runtime limitati alla base image minimale + soli artefatti applicativi; dynamic linker coerente con la libc della base runtime.

## Errori frequenti

- Cancellare file in un `RUN rm ...` separato da quello che li ha creati: nei layer OCI lo spazio del layer precedente non si libera.
- Copiare un binario Go con `CGO_ENABLED=1` o Rust glibc dentro `alpine` o `distroless/static`.

## Verifiche finali e criteri di successo

1. Dimensione immagine ridotta e nessun compilatore/package cache nei layer finali. 2. Container avviato con successo nello smoke test senza errori di librerie condivise.

## Rollback

Non applicabile: analisi in sola lettura.

## Escalation

Se il servizio usa estensioni native C/C++ (es. driver DB o librerie crittografiche), documentare il vincolo libc e le scelte di base image in un ADR.

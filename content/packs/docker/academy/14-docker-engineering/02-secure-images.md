---
id: docker-secure-images
kind: lesson
title: "Immagini sicure: utente non root, base minimale, nessun segreto nei layer"
track: track-docker
order: 2
level: intermedio
skill_level: L3
diataxis: production-readiness
tech: [docker]
tags: [security, non-root, secrets, digest, sbom, scanning, supply-chain]
prerequisites: [docker-images-layers-build]
links: [term-docker-image-digest, term-docker-sbom, term-docker-buildkit, term-docker-registry]
objectives:
  - Costruire immagini che girano come utente non root su una base minimale
  - Usare segreti durante il build senza lasciarli nei layer o nella cronologia
  - Rendere l'immagine verificabile con digest, SBOM e scansione delle vulnerabilità
compatible_versions:
  - "Docker Engine 23+ con BuildKit; Dockerfile syntax 1.x"
quiz:
  - question: Serve un token per scaricare una dipendenza privata durante il build. Quale approccio non lascia il token nell'immagine?
    options:
      - ARG NPM_TOKEN passato con --build-arg
      - ENV NPM_TOKEN e poi unset in un RUN successivo
      - Un secret mount di BuildKit (RUN --mount=type=secret) usato solo nel RUN che ne ha bisogno
      - COPY del file .npmrc e poi RUN rm .npmrc
    answer: 2
    explanation: Il secret mount rende il segreto disponibile solo durante quel RUN, senza scriverlo in un layer né nei metadati. Gli ARG restano visibili nella cronologia del build e i file copiati e poi cancellati restano nel layer precedente.
  - question: Perché in produzione si riferisce un'immagine per digest e non solo per tag?
    options:
      - Perché il digest è più corto
      - Perché un tag può essere spostato su un contenuto diverso, mentre il digest identifica sempre lo stesso contenuto
      - Perché i tag non funzionano su Kubernetes
      - Perché il digest cifra l'immagine
    answer: 1
    explanation: Il digest è l'hash del contenuto. Con il digest il deploy esegue esattamente l'immagine verificata e scansionata, anche se qualcuno ripubblica lo stesso tag.
sources:
  - title: Docker docs — Building best practices
    url: https://docs.docker.com/build/building/best-practices/
  - title: Docker docs — Build secrets
    url: https://docs.docker.com/build/building/secrets/
  - title: Docker docs — SBOM attestations
    url: https://docs.docker.com/build/metadata/attestations/sbom/
  - title: Docker docs — Docker Engine security
    url: https://docs.docker.com/engine/security/
  - title: Dockerfile reference — USER
    url: https://docs.docker.com/reference/dockerfile/#user
last_reviewed: 2026-12-17
---

## Concetti

- **Utente non root**: il processo del container non deve girare come root. Se l'applicazione viene compromessa, i privilegi sono minori e molte evasioni dal container diventano più difficili.
- **Base minimale**: meno pacchetti nell'immagine significa meno vulnerabilità da gestire e meno strumenti a disposizione di un attaccante (immagini *slim*, *distroless*, o costruite da zero per binari statici).
- **Segreti di build**: credenziali necessarie solo durante il build (registri privati, repository di dipendenze) da non lasciare nell'immagine.
- **Catena di fornitura**: digest per fissare il contenuto, **SBOM** (elenco dei componenti) e scansione delle vulnerabilità per sapere cosa contiene l'immagine.

## Come funziona

Tutto ciò che entra in un layer resta nell'immagine e chiunque possa scaricarla può estrarlo. I valori di `ARG` e `ENV` sono visibili nei metadati e nella cronologia. Per questo i segreti di build passano solo da un **secret mount** di BuildKit, disponibile per la durata di una singola istruzione `RUN`.

L'utente si imposta con `USER`; i file che l'applicazione deve scrivere vanno resi di sua proprietà o, meglio, spostati in volumi. Su Kubernetes `runAsNonRoot: true` nel `securityContext` rifiuta di avviare un'immagine che girerebbe come root, e `readOnlyRootFilesystem: true` impedisce scritture fuori dai volumi.

La scansione confronta i pacchetti dell'immagine con database di vulnerabilità (per esempio con Docker Scout o Trivy). L'esito dipende dalla data: un'immagine pulita oggi può avere vulnerabilità note domani, quindi le immagini in uso vanno riscansionate periodicamente, non solo al build.

## Diagramma

```
build con secret mount ──> layer senza segreti
          │
          ├─ SBOM (attestazione) ── elenco componenti
          ├─ scansione ──────────── vulnerabilità note alla data X
          └─ push sul registro ──── digest sha256:...  (azione esplicita, approvata)
deploy per digest ──> esegue esattamente ciò che è stato verificato
```

## Esempio

```
# syntax=docker/dockerfile:1
FROM node:22-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN --mount=type=secret,id=npmrc,target=/root/.npmrc npm ci
COPY . .
RUN npm run build && npm prune --omit=dev

FROM gcr.io/distroless/nodejs22-debian12
WORKDIR /app
COPY --from=build --chown=1000:1000 /app/node_modules ./node_modules
COPY --from=build --chown=1000:1000 /app/dist ./dist
USER 1000
CMD ["dist/server.js"]
```

Il build riceve il file con `docker build --secret id=npmrc,src=$HOME/.npmrc .`: il percorso del file non va scritto nei log della pipeline e il file non entra in nessun layer.

## Comandi

Verifiche in sola lettura:

```
docker image inspect orders:1.8.2 --format '{{.Config.User}}'
docker history --no-trunc orders:1.8.2
docker buildx imagetools inspect registry.example.com/orders:1.8.2
docker run --rm orders:1.8.2 id
```

Il build con attestazioni (`docker buildx build --sbom=true --provenance=true ...`) e il push sul registro modificano sistemi esterni: Stratum li mostra, l'esecuzione resta un'azione esplicita.

## Errori comuni

- Credenziali passate con `--build-arg` o scritte con `ENV`.
- `COPY` di file di configurazione locali (`.npmrc`, `.env`) poi cancellati con `rm`.
- Immagini che girano come root perché "funziona".
- Scansione eseguita una volta al build e mai più.
- Deploy per tag mobile, così l'immagine in esecuzione non è quella scansionata.

## Caso realistico

Un'analisi delle immagini pubblicate su un registro interno trova, con `docker history --no-trunc`, un token di accesso al repository delle dipendenze in un `ARG` di un build di mesi prima. Il token era ancora valido. Azioni: revoca e rotazione del token, ricostruzione delle immagini con secret mount, rimozione delle immagini esposte dal registro e un controllo in CI che fallisce il build se la cronologia contiene valori simili a credenziali.

## Esercitazione

1. Costruisci un'immagine che usa un `ARG` con un valore fittizio e trovalo con `docker history --no-trunc`.
2. Ricostruisci usando un secret mount con lo stesso valore fittizio e verifica che non compaia né nella cronologia né nei layer.
3. Imposta un utente non root e verifica con `docker run --rm IMMAGINE id`.
4. Esegui una scansione con lo strumento disponibile nel tuo ambiente e annota data e risultato.

## Criteri di successo

- Il valore usato nel build non compare in nessuna parte dell'immagine.
- Il processo del container non gira come root.
- Sai indicare il digest dell'immagine che verrebbe distribuita.

## Autovalutazione

1. Perché `ARG` non è adatto ai segreti?
2. Cosa aggiunge `runAsNonRoot` su Kubernetes rispetto a `USER` nel Dockerfile?
3. Perché l'esito di una scansione ha una data?

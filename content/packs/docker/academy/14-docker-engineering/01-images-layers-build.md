---
id: docker-images-layers-build
kind: lesson
title: "Immagini, layer e build: Dockerfile, cache e multi-stage"
track: track-docker
order: 1
level: base
skill_level: L1
diataxis: explanation
tech: [docker]
tags: [image, layer, dockerfile, build-cache, multi-stage, oci]
links: [term-docker-image, term-docker-layer, term-docker-dockerfile, term-docker-build-cache, term-docker-multi-stage-build, term-docker-oci]
objectives:
  - Spiegare come un Dockerfile diventa un'immagine fatta di layer
  - Ordinare le istruzioni per sfruttare la cache di build
  - Separare build e runtime con un build multi-stage
compatible_versions:
  - "Docker Engine 23+ (BuildKit come builder predefinito)"
quiz:
  - question: In un Dockerfile COPY . . precede RUN npm ci. Perché ogni modifica al codice reinstalla tutte le dipendenze?
    options:
      - Perché npm ci non usa mai la cache
      - Perché la modifica di un file copiato invalida la cache di quel layer e di tutti i successivi, compreso RUN npm ci
      - Perché BuildKit disattiva la cache con Node.js
      - Perché COPY crea sempre un layer nuovo anche senza modifiche
    answer: 1
    explanation: La cache si invalida dal primo layer che cambia in poi. Copiando prima solo package.json e package-lock.json, poi eseguendo npm ci e solo dopo copiando il resto, le dipendenze si reinstallano solo quando cambiano i file di lock.
  - question: Cosa ottieni con un build multi-stage?
    options:
      - Un'immagine finale che contiene solo ciò che serve a eseguire l'applicazione, senza compilatori e file di build
      - Un'immagine per ogni architettura
      - Build eseguiti in parallelo su più macchine
      - Un'immagine cifrata
    answer: 0
    explanation: Gli stage intermedi compilano; quello finale copia solo gli artefatti con COPY --from. L'immagine è più piccola e ha meno superficie d'attacco.
  - question: Un file viene creato in un layer e cancellato con RUN rm in un layer successivo. È ancora nell'immagine?
    options:
      - No, rm lo rimuove definitivamente
      - Sì, resta nel layer in cui è stato creato e si può estrarre dall'immagine
      - Solo se l'immagine è stata pubblicata
      - Solo con BuildKit disattivato
    answer: 1
    explanation: "I layer sono immutabili e si sommano. La cancellazione nasconde il file nel file system finale ma il contenuto resta nel layer precedente: per questo un segreto copiato e poi cancellato resta esposto."
sources:
  - title: Docker docs — Dockerfile overview
    url: https://docs.docker.com/build/concepts/dockerfile/
  - title: Docker docs — Docker build cache
    url: https://docs.docker.com/build/cache/
  - title: Docker docs — Multi-stage builds
    url: https://docs.docker.com/build/building/multi-stage/
  - title: Docker docs — Building best practices
    url: https://docs.docker.com/build/building/best-practices/
  - title: OCI Image Format Specification
    url: https://github.com/opencontainers/image-spec
last_reviewed: 2026-12-17
---

## Concetti

- **Immagine**: un pacchetto immutabile con il file system e i metadati (comando di avvio, utente, variabili, porte) necessari a eseguire un container. Il formato è standard (OCI), quindi un'immagine costruita con Docker gira con containerd o CRI-O.
- **Layer**: ogni istruzione che modifica il file system (`RUN`, `COPY`, `ADD`) produce un layer. I layer sono immutabili, condivisi fra immagini e scaricati una sola volta.
- **Dockerfile**: la ricetta del build, letta dall'alto in basso.
- **Cache di build**: se un'istruzione e i suoi input non sono cambiati, il layer viene riusato.
- **Build multi-stage**: più `FROM` nello stesso Dockerfile; l'immagine finale copia solo gli artefatti degli stage precedenti.

## Come funziona

Il builder (BuildKit) esegue le istruzioni in ordine e calcola per ciascuna una chiave di cache dagli input: il testo dell'istruzione, il contenuto dei file copiati, il layer precedente. Al primo cambiamento la cache si interrompe e tutti i layer successivi vengono ricostruiti. Le istruzioni che cambiano raramente (immagine base, dipendenze di sistema, file di lock delle dipendenze) vanno quindi in alto, il codice sorgente in basso.

Il contesto di build è la cartella inviata al builder: `.dockerignore` esclude ciò che non serve (`.git`, `node_modules`, file locali di configurazione), rendendo il build più veloce e impedendo che file sensibili finiscano per errore in un `COPY . .`.

Un tag (`orders:1.8.2`) è un nome mobile; il **digest** (`sha256:...`) identifica in modo univoco un contenuto. Due build dello stesso Dockerfile possono produrre digest diversi se cambia l'immagine base o una dipendenza non fissata.

## Diagramma

```
FROM node:22-slim AS build      layer base (condiviso)
COPY package*.json ./           cambia solo con le dipendenze
RUN npm ci                      riusato se il lock non cambia
COPY . .                        cambia a ogni commit
RUN npm run build

FROM node:22-slim               stage finale
COPY --from=build /app/dist ./dist     solo gli artefatti
```

## Esempio

```
# syntax=docker/dockerfile:1
FROM node:22-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build && npm prune --omit=dev

FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
USER node
CMD ["node", "dist/server.js"]
```

Con `.dockerignore`:

```
.git
node_modules
*.env
coverage
```

## Comandi

```
docker build -t orders:dev .
docker image ls orders
docker history orders:dev
docker image inspect orders:dev --format '{{.Id}} {{.Config.User}}'
docker buildx du
```

`docker history` mostra i layer e le istruzioni che li hanno creati, utile per capire dimensioni e cache.

## Errori comuni

- `COPY . .` all'inizio: ogni modifica invalida tutta la cache.
- Nessun `.dockerignore`: contesto enorme e rischio di copiare file locali sensibili.
- Strumenti di build nell'immagine finale.
- Immagini base con tag `latest` o non fissate: build non riproducibili.
- Cancellare in un layer successivo file creati prima, credendo di ridurre l'immagine o di rimuovere un segreto.

## Caso realistico

Il build di un servizio impiega 9 minuti in CI anche per una modifica di una riga: il Dockerfile copia tutto il repository prima di installare le dipendenze, e il contesto include `.git` e `node_modules` locali. Riordinando le istruzioni come nell'esempio e aggiungendo `.dockerignore`, la cache delle dipendenze viene riusata e il build scende a meno di un minuto per le modifiche al codice; l'immagine finale multi-stage passa da 1,2 GB a meno di 300 MB.

## Esercitazione

1. Costruisci un'applicazione con un Dockerfile a singolo stage che copia tutto all'inizio; misura il tempo di un secondo build dopo una modifica al codice.
2. Riordina le istruzioni e aggiungi `.dockerignore`; ripeti la misura.
3. Trasforma il Dockerfile in multi-stage e confronta le dimensioni con `docker image ls`.
4. Leggi con `docker history` quali layer sono cambiati fra due build.

## Criteri di successo

- Una modifica al solo codice non reinstalla le dipendenze.
- L'immagine finale non contiene compilatori né sorgenti non necessari.
- Sai spiegare perché tag e digest identificano cose diverse.

## Autovalutazione

1. Da quale istruzione in poi si invalida la cache quando cambia un file di codice?
2. Perché `.dockerignore` riduce anche un rischio di sicurezza?
3. Perché un file cancellato in un layer successivo resta nell'immagine?

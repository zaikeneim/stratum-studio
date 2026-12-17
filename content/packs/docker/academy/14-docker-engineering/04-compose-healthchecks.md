---
id: docker-compose-healthchecks
kind: lesson
title: "Docker Compose per lo sviluppo: servizi, healthcheck e ordine di avvio"
track: track-docker
order: 4
level: base
skill_level: L2
diataxis: how-to
tech: [docker]
tags: [compose, healthcheck, depends-on, local-development]
prerequisites: [docker-runtime-signals-networks-volumes]
links: [term-docker-compose, term-docker-healthcheck, term-docker-volume, term-docker-network]
objectives:
  - Descrivere un ambiente locale multi-servizio con Compose
  - Far partire un servizio solo quando le sue dipendenze sono sane
  - Tenere configurazione e segreti locali fuori dal file versionato
compatible_versions:
  - "Docker Compose v2 (comando docker compose)"
quiz:
  - question: Con depends_on semplice, l'API parte prima che il database accetti connessioni. Cosa lo evita?
    options:
      - restart always sull'API
      - Un healthcheck sul database e depends_on con condition service_healthy sull'API
      - Aumentare la memoria del database
      - links fra i servizi
    answer: 1
    explanation: depends_on semplice attende solo l'avvio del container. Con condition service_healthy Compose attende che l'healthcheck del database riesca. L'applicazione deve comunque saper ritentare, perché il database può diventare indisponibile anche dopo l'avvio.
  - question: Il Dockerfile dell'immagine contiene un'istruzione HEALTHCHECK. Kubernetes la usa per decidere se il Pod è pronto?
    options:
      - Sì, sostituisce la readiness probe
      - No, Kubernetes ignora HEALTHCHECK; vanno definite le probe nel manifest
      - Solo con containerd
      - Solo se la probe manca
    answer: 1
    explanation: HEALTHCHECK è usato da Docker e da Compose. Kubernetes usa solo liveness, readiness e startup probe dichiarate nel Pod.
sources:
  - title: Docker docs — Docker Compose
    url: https://docs.docker.com/compose/
  - title: Docker docs — Control startup order in Compose
    url: https://docs.docker.com/compose/how-tos/startup-order/
  - title: Compose file reference — services
    url: https://docs.docker.com/reference/compose-file/services/
  - title: Dockerfile reference — HEALTHCHECK
    url: https://docs.docker.com/reference/dockerfile/#healthcheck
last_reviewed: 2026-12-17
---

## Concetti

- **Docker Compose**: descrive in un file YAML (`compose.yaml`) un insieme di servizi, reti e volumi e li gestisce insieme (`docker compose up`, `down`, `logs`).
- **Healthcheck**: un comando eseguito periodicamente nel container che ne dichiara lo stato (`healthy`, `unhealthy`, `starting`).
- **depends_on** con condizione: ordine di avvio basato sullo stato dei servizi da cui si dipende.

## Come funziona

Compose crea una rete per il progetto in cui i servizi si raggiungono per nome, e volumi con nome che sopravvivono a `docker compose down` (non a `down -v`). Le variabili si possono leggere da un file `.env` locale, che non va versionato se contiene valori sensibili; nel repository resta un `.env.example` con valori fittizi.

`depends_on` con `condition: service_healthy` fa attendere l'avvio di un servizio finché l'healthcheck della dipendenza riesce. È un aiuto per lo sviluppo, non una garanzia di produzione: l'applicazione deve comunque ritentare le connessioni.

Compose è adatto a sviluppo, test di integrazione e ambienti piccoli. In Kubernetes gli equivalenti sono le probe (l'`HEALTHCHECK` dell'immagine viene ignorato) e la tolleranza ai ritardi delle dipendenze.

## Diagramma

```
compose.yaml
 ├─ db   (postgres)   healthcheck: pg_isready  ──> healthy
 ├─ api  depends_on: db (service_healthy)      ──> parte dopo
 └─ volume pgdata, rete del progetto (DNS: "db", "api")
.env (locale, non versionato)   .env.example (nel repository)
```

## Esempio

```
services:
  db:
    image: postgres:17
    environment:
      POSTGRES_DB: orders
      POSTGRES_USER: orders
      POSTGRES_PASSWORD_FILE: /run/secrets/db_password
    secrets: [db_password]
    volumes: [pgdata:/var/lib/postgresql/data]
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U orders -d orders"]
      interval: 5s
      timeout: 3s
      retries: 10
  api:
    build: .
    ports: ["8080:8080"]
    environment:
      DB_HOST: db
    depends_on:
      db:
        condition: service_healthy
volumes:
  pgdata:
secrets:
  db_password:
    file: ./secrets/db_password.txt
```

La cartella `secrets/` è nel `.gitignore`; ogni sviluppatore crea il proprio file locale.

## Comandi

```
docker compose config
docker compose ps
docker compose logs -f api
docker compose exec db pg_isready -U orders
docker compose down
```

`docker compose config` mostra il file risolto con le variabili: utile per verificarlo, ma va letto con attenzione perché espande anche i valori del file `.env`. `docker compose down -v` cancella anche i volumi e quindi i dati locali.

## Errori comuni

- `depends_on` senza condizione, con l'API che fallisce al primo avvio.
- File `.env` con credenziali reali nel repository.
- `docker compose down -v` usato per abitudine, perdendo i dati di sviluppo.
- Considerare Compose un ambiente equivalente alla produzione Kubernetes.
- Healthcheck che chiama dipendenze esterne, come per le readiness probe.

## Caso realistico

Un nuovo sviluppatore avvia l'ambiente e l'API va in errore all'avvio una volta su due: il database impiega qualche secondo a inizializzarsi e `depends_on` attende solo il container. Con l'healthcheck `pg_isready`, la condizione `service_healthy` e un ciclo di retry nella connessione dell'API, l'avvio è stabile. Lo stesso retry evita errori anche in Kubernetes, dove non esiste un ordine di avvio fra Deployment.

## Esercitazione

1. Scrivi un `compose.yaml` con un database e un'API come nell'esempio, senza healthcheck; avvia più volte e osserva gli errori.
2. Aggiungi healthcheck e condizione; verifica con `docker compose ps` lo stato `healthy`.
3. Sposta la password in un secret locale escluso da Git e verifica con `git status` che non sia tracciato.

## Criteri di successo

- L'ambiente si avvia senza errori di connessione in 5 tentativi consecutivi.
- Nessun valore sensibile è nel repository.
- Sai spiegare perché l'healthcheck dell'immagine non serve in Kubernetes.

## Autovalutazione

1. Che differenza c'è fra `depends_on` semplice e con `service_healthy`?
2. Quando `docker compose down` cancella i dati?
3. Perché l'applicazione deve ritentare la connessione anche con l'ordine di avvio garantito?

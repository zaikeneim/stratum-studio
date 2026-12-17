---
id: docker-troubleshooting
kind: lesson
title: "Troubleshooting dei container: exit code, log, pull, rete e disco"
track: track-docker
order: 5
level: intermedio
skill_level: L3
diataxis: troubleshooting
tech: [docker]
tags: [troubleshooting, exit-code, logs, image-pull, disk-usage, network]
prerequisites: [docker-runtime-signals-networks-volumes]
links: [term-docker-container, term-docker-registry, term-docker-pid-1, term-oomkilled]
objectives:
  - Interpretare gli exit code più comuni e confermarne la causa
  - Diagnosticare errori di pull, di rete e di spazio su disco senza azioni distruttive
  - Raccogliere le evidenze prima di rimuovere o ricreare un container
compatible_versions:
  - "Docker Engine 23+"
quiz:
  - question: Un container termina con exit code 127. Cosa significa di solito?
    options:
      - Il processo è stato ucciso per memoria
      - Il comando indicato non è stato trovato nell'immagine (percorso o nome errato, binario mancante)
      - Il container è stato fermato con docker stop
      - La rete non è disponibile
    answer: 1
    explanation: 127 è il codice della shell per comando non trovato. 126 indica un file non eseguibile, 137 SIGKILL, 143 SIGTERM, mentre 125 è un errore di docker run stesso.
  - question: Il disco dell'host è pieno a causa di Docker. Qual è il primo passo sicuro?
    options:
      - docker system prune -a --volumes
      - Misurare con docker system df e identificare cosa occupa spazio (immagini, container fermi, volumi, cache di build) prima di decidere cosa rimuovere
      - Cancellare la cartella dati di Docker
      - Riavviare il servizio Docker
    answer: 1
    explanation: prune con --volumes cancella anche volumi che possono contenere dati. Prima si misura, poi si rimuove in modo mirato ciò che è certamente rigenerabile, come la cache di build o le immagini non usate.
sources:
  - title: Docker docs — docker container inspect
    url: https://docs.docker.com/reference/cli/docker/container/inspect/
  - title: Docker docs — docker container logs
    url: https://docs.docker.com/reference/cli/docker/container/logs/
  - title: Docker docs — docker system df
    url: https://docs.docker.com/reference/cli/docker/system/df/
  - title: Docker docs — Prune unused Docker objects
    url: https://docs.docker.com/engine/manage-resources/pruning/
  - title: Docker docs — Networking overview
    url: https://docs.docker.com/engine/network/
last_reviewed: 2026-12-17
---

## Concetti

| Exit code | Significato abituale | Verifica |
|---|---|---|
| 0 | uscita normale | il processo ha finito il suo lavoro: per un servizio è comunque un problema |
| 1 | errore dell'applicazione | log |
| 125 | errore di `docker run` (opzione non valida, conflitto di nomi) | output del comando |
| 126 | comando non eseguibile | permessi del file, architettura del binario |
| 127 | comando non trovato | `ENTRYPOINT`/`CMD`, `PATH` nell'immagine |
| 137 | SIGKILL | `State.OOMKilled`, timeout di stop, `docker kill` |
| 143 | SIGTERM | arresto richiesto |

## Come funziona

Il metodo è lo stesso del troubleshooting in Kubernetes: sintomo, evidenze in sola lettura, ipotesi, verifica. Un container fermo conserva stato e log finché non viene rimosso: rimuoverlo o ricrearlo prima di aver letto `docker inspect` e `docker logs` cancella le evidenze.

Gli errori di **pull** si distinguono dal messaggio: `manifest unknown` (tag inesistente), `unauthorized` o `denied` (credenziali), `toomanyrequests` (limiti del registro), errori TLS o di rete. Un'immagine costruita per un'altra architettura (per esempio arm64 su un host amd64) fallisce all'avvio con `exec format error`.

Lo **spazio su disco** viene consumato da immagini, container fermi, volumi, log dei container e cache di build. `docker system df` ne misura le parti. La rimozione va scelta: la cache di build e le immagini non usate sono rigenerabili, i volumi no.

## Diagramma

```
sintomo
 ├─ container esce   -> exit code + State + logs (anche del container fermo)
 ├─ non parte        -> pull? architettura? comando?
 ├─ non raggiungibile-> porte pubblicate? rete? processo in ascolto su 0.0.0.0?
 └─ host degradato   -> docker system df, log dei container, docker stats
prima delle evidenze: niente rm, prune o ricreazione
```

## Esempio

Un container si avvia e termina subito. Evidenze:

```
docker ps -a --filter name=api
docker inspect api --format '{{.State.ExitCode}} {{.State.OOMKilled}} {{.State.Error}}'
docker logs --tail 50 api
docker image inspect registry.example.com/orders:1.8.2 --format '{{.Architecture}} {{json .Config.Entrypoint}} {{json .Config.Cmd}}'
```

Exit 127 e un `Cmd` che punta a `dist/server.js` mentre il build produce `build/server.js`: il comando non esiste nell'immagine. La correzione è nel Dockerfile, non nel container.

## Comandi

```
docker ps -a
docker logs --since 15m NOME
docker inspect NOME
docker events --since 30m
docker system df -v
docker stats --no-stream
docker port NOME
```

Rimozioni e pulizie (`docker rm`, `docker system prune`, `docker volume rm`) sono operazioni distruttive: si eseguono solo dopo aver salvato le evidenze e con la certezza di cosa viene rimosso.

## Errori comuni

- Ricreare il container prima di leggerne stato e log.
- Interpretare 137 sempre come problema di memoria.
- Applicazione in ascolto su `127.0.0.1` dentro il container: dall'esterno non è raggiungibile anche con la porta pubblicata; deve ascoltare su `0.0.0.0`.
- `docker system prune -a --volumes` per liberare spazio, perdendo dati.
- Log dei container senza rotazione che riempiono il disco.

## Caso realistico

Un host di build esaurisce il disco ogni due settimane. `docker system df -v` mostra 140 GB di cache di build e 30 GB di immagini non usate; i volumi occupano 2 GB e contengono il database di test condiviso. La pulizia mirata della cache di build e delle immagini non usate libera lo spazio senza toccare i volumi; una pulizia pianificata della sola cache e la rotazione dei log evitano che il problema si ripresenti.

## Esercitazione

1. Provoca tre errori: comando inesistente nell'immagine, tag inesistente al pull, applicazione in ascolto su `127.0.0.1`.
2. Per ciascuno raccogli le evidenze con i comandi della lezione e scrivi causa ed evidenza che la conferma.
3. Misura lo spazio con `docker system df -v` e scrivi quali parti sono rigenerabili e quali no.

## Criteri di successo

- Ogni causa è confermata da un'evidenza.
- Nessun container o volume è stato rimosso prima di aver raccolto stato e log.
- Sai dire cosa rimuovere per liberare spazio senza perdere dati.

## Autovalutazione

1. Come distingui un SIGKILL per memoria da uno per timeout di `docker stop`?
2. Perché un'applicazione in ascolto su `127.0.0.1` non è raggiungibile con `-p`?
3. Quali oggetti Docker sono rigenerabili e quali no?

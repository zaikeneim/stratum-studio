---
id: docker-runtime-signals-networks-volumes
kind: lesson
title: "Runtime dei container: PID 1 e segnali, reti, volumi e limiti di risorse"
track: track-docker
order: 3
level: intermedio
skill_level: L2
diataxis: explanation
tech: [docker]
tags: [container, pid-1, signals, network, volume, bind-mount, resources, restart-policy]
prerequisites: [docker-images-layers-build]
links: [term-docker-container, term-docker-pid-1, term-docker-entrypoint-cmd, term-docker-network, term-docker-volume, term-docker-bind-mount, term-graceful-shutdown]
objectives:
  - Garantire che il processo del container riceva e gestisca SIGTERM
  - Scegliere fra rete predefinita e reti definite dall'utente, e fra volumi e bind mount
  - Limitare memoria e CPU e leggere l'esito di un superamento del limite
compatible_versions:
  - "Docker Engine 23+"
quiz:
  - question: Il Dockerfile termina con CMD node server.js (forma shell). docker stop impiega sempre 10 secondi e il processo viene ucciso. Perché?
    options:
      - Perché Node.js ignora sempre SIGTERM
      - Perché con la forma shell il processo principale è una shell che può non inoltrare SIGTERM all'applicazione, e allo scadere del timeout arriva SIGKILL
      - Perché docker stop invia solo SIGKILL
      - Perché manca un volume
    answer: 1
    explanation: La forma shell avvia /bin/sh -c come PID 1. Con la forma exec (CMD ["node", "server.js"]) l'applicazione è PID 1 e riceve il segnale; deve comunque gestirlo, oppure si usa un init minimale come quello di docker run --init.
  - question: Due container sulla rete bridge predefinita non riescono a raggiungersi per nome. Cosa risolve?
    options:
      - Usare --privileged
      - Collegarli a una rete bridge definita dall'utente, che offre la risoluzione dei nomi fra container
      - Pubblicare le porte con -p
      - Usare un bind mount
    answer: 1
    explanation: La rete bridge predefinita non offre la risoluzione dei nomi dei container; le reti definite dall'utente hanno un DNS interno che risolve i nomi dei container collegati.
  - question: Un container con --memory 512m termina con exit code 137. Come confermi che si tratta di un superamento del limite di memoria?
    options:
      - Dal codice 137 da solo
      - Con docker inspect, verificando che State.OOMKilled sia true
      - Dai log dell'applicazione
      - Da docker ps
    answer: 1
    explanation: 137 significa solo che il processo ha ricevuto SIGKILL, che può arrivare anche da docker kill o dal timeout di docker stop. State.OOMKilled true conferma l'intervento dell'OOM killer.
sources:
  - title: Dockerfile reference — CMD and ENTRYPOINT (shell and exec form)
    url: https://docs.docker.com/reference/dockerfile/#shell-and-exec-form
  - title: Docker docs — Networking overview
    url: https://docs.docker.com/engine/network/
  - title: Docker docs — Volumes
    url: https://docs.docker.com/engine/storage/volumes/
  - title: Docker docs — Bind mounts
    url: https://docs.docker.com/engine/storage/bind-mounts/
  - title: Docker docs — Resource constraints
    url: https://docs.docker.com/engine/containers/resource_constraints/
  - title: Docker docs — Start containers automatically
    url: https://docs.docker.com/engine/containers/start-containers-automatically/
last_reviewed: 2026-12-17
---

## Concetti

- **Container**: un processo isolato con namespace (PID, rete, file system) e cgroup (limiti di risorse), avviato da un'immagine.
- **PID 1**: il primo processo del container. Riceve i segnali di `docker stop` e, se termina, termina il container.
- **ENTRYPOINT e CMD**: il comando di avvio. Nella forma exec (`["node", "server.js"]`) il programma è PID 1; nella forma shell viene avviato da `/bin/sh -c`.
- **Reti**: bridge predefinita, reti bridge definite dall'utente (con DNS fra container), `host`, `none`.
- **Volumi** (gestiti da Docker) e **bind mount** (una cartella dell'host montata nel container).
- **Limiti**: `--memory`, `--cpus`, `--pids-limit`; **restart policy**: `no`, `on-failure`, `always`, `unless-stopped`.

## Come funziona

`docker stop` invia SIGTERM a PID 1 e, dopo un timeout (default 10 secondi), SIGKILL. Un processo come PID 1 non riceve i comportamenti predefiniti dei segnali: se non installa un gestore per SIGTERM, il segnale viene ignorato. Quindi l'applicazione deve gestire SIGTERM in modo esplicito (chiudere il server, completare le richieste, uscire), oppure si usa un init minimale (`docker run --init`) che inoltra i segnali e raccoglie i processi figli. Lo stesso comportamento vale in Kubernetes, dove il periodo di grazia predefinito è 30 secondi.

Nelle reti definite dall'utente un DNS interno risolve i nomi dei container; `-p 8080:80` pubblica una porta sull'host ed è l'unico modo per raggiungere il container dall'esterno sulla rete bridge.

I dati scritti nel layer del container si perdono quando il container viene rimosso. I **volumi** persistono, sono gestiti da Docker e indipendenti dalla struttura dell'host; i **bind mount** dipendono da un percorso dell'host e danno al container accesso a quella parte del file system.

Oltre il limite di memoria il kernel termina il processo (exit 137, `State.OOMKilled: true`); oltre il limite di CPU il processo viene rallentato.

## Diagramma

```
docker stop ──SIGTERM──> PID 1 (app con gestore) ──chiude──> exit 0
                  └── timeout 10 s ──SIGKILL──> exit 137

rete "shop" (definita dall'utente):  api ──"db:5432"──> db      DNS interno
host:8080 ──-p 8080:8080──> api

volume pgdata ──> /var/lib/postgresql/data    (persiste alla rimozione)
```

## Esempio

```
docker network create shop
docker volume create pgdata
docker run -d --name db --network shop \
  -v pgdata:/var/lib/postgresql/data \
  --memory 1g --restart unless-stopped \
  -e POSTGRES_PASSWORD_FILE=/run/secrets/pg \
  postgres:17
docker run -d --name api --network shop -p 8080:8080 \
  --memory 512m --cpus 1 --init \
  registry.example.com/orders:1.8.2
```

La password del database è letta da un file montato (`POSTGRES_PASSWORD_FILE`), non passata come valore nella riga di comando, dove resterebbe nella cronologia della shell e in `docker inspect`.

## Comandi

```
docker ps -a
docker inspect api --format '{{.State.ExitCode}} {{.State.OOMKilled}}'
docker inspect api --format '{{json .HostConfig.Memory}} {{json .HostConfig.RestartPolicy}}'
docker network inspect shop
docker volume ls
docker stats --no-stream
```

## Errori comuni

- Forma shell di `CMD` o script di avvio che non usano `exec`, così il segnale non arriva all'applicazione.
- Applicazione che non gestisce SIGTERM e viene sempre uccisa allo scadere del timeout.
- Container che comunicano per IP sulla rete predefinita.
- Dati del database nel layer del container invece che in un volume.
- Bind mount di cartelle sensibili dell'host (o del socket di Docker) in container che non ne hanno bisogno.
- Credenziali passate con `-e` in chiaro.

## Caso realistico

A ogni rilascio un worker perde i messaggi che stava elaborando. Il Dockerfile avvia il worker con uno script `start.sh` che non usa `exec`: SIGTERM arriva alla shell, il worker non lo riceve e dopo 10 secondi viene ucciso a metà lavoro. Con `exec node worker.js` nello script e un gestore di SIGTERM che smette di prelevare messaggi e completa quelli in corso, i rilasci non perdono più messaggi.

## Esercitazione

1. Costruisci un'immagine con `CMD` in forma shell e misura il tempo di `docker stop`; ripeti con la forma exec e un gestore di SIGTERM.
2. Avvia due container sulla rete predefinita e prova a raggiungerli per nome; ripeti con una rete definita dall'utente.
3. Avvia un container con `--memory 64m` e un processo che alloca più memoria; verifica `State.OOMKilled`.

## Criteri di successo

- `docker stop` termina il container in meno del timeout con exit code 0.
- I container comunicano per nome sulla rete definita dall'utente.
- Sai distinguere un'uccisione per memoria da una per timeout di stop.

## Autovalutazione

1. Perché un processo PID 1 senza gestore ignora SIGTERM?
2. Quando preferisci un volume a un bind mount?
3. Che cosa indica una restart policy `unless-stopped` dopo un riavvio dell'host?

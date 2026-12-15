---
id: "UNI-LINUX-002"
kind: "procedure"
runbook_type: "universal"
approval: "under-review"
validation: "draft"
version: "0.1.0"
last_reviewed: "2026-12-15"
title: "Host Linux lento: CPU, memoria e I/O"
domain: "linux/performance"
category: "diagnosis"
risk: "read-only"
environments: ["lab", "dev", "staging", "prod"]
versions: ["Linux con procps e sysstat"]
tech: ["linux"]
tags: ["cpu", "memoria", "io", "load"]
permissions: ["Utente con accesso SSH; sudo per alcuni dettagli dei processi"]
prerequisites: ["Pacchetto sysstat per iostat"]
rollback: "Non applicabile: procedura solo diagnostica."
sources: [{"title": "procps — vmstat", "url": "https://man7.org/linux/man-pages/man8/vmstat.8.html"}, {"title": "sysstat — iostat", "url": "https://man7.org/linux/man-pages/man1/iostat.1.html"}, {"title": "Linux kernel docs — /proc/pressure (PSI)", "url": "https://docs.kernel.org/accounting/psi.html"}]
---

## Scopo

Capire quale risorsa satura un host Linux: CPU, memoria o disco.

## Quando usarla

Load average alto, latenze, servizi lenti senza errori evidenti.

## Checklist preliminare

- [ ] Numero di CPU noto (`nproc`), per interpretare il load average.

## Procedura

1. Panoramica ogni secondo per 5 campioni.

```
vmstat 1 5
```

2. Pressione sulle risorse (kernel 4.20+).

```
cat /proc/pressure/cpu /proc/pressure/memory /proc/pressure/io
```

3. Processi che consumano di più.

```
ps -eo pid,user,%cpu,%mem,rss,cmd --sort=-%cpu | head -15
```

4. Utilizzo dei dischi.

```
iostat -xz 1 5
```

5. Memoria ed eventuali interventi dell'OOM killer.

```
free -h
sudo dmesg -T | grep -i -E 'killed process|out of memory' | tail
```

## Output atteso e interpretazione

- `vmstat`: `r` stabilmente oltre il numero di CPU = CPU satura; `wa` alto = attesa I/O; `si/so` diversi da zero = swap attivo.
- PSI `some avg10` alto: processi in attesa di quella risorsa.
- `iostat`: `%util` vicino a 100 e `await` alto = disco saturo.

## Errori frequenti

- Leggere il load average senza rapportarlo al numero di CPU.
- Considerare `free` basso un problema: Linux usa la memoria libera come cache; conta `available`.

## Verifiche finali e criteri di successo

- [ ] Risorsa satura identificata e processo responsabile noto.

## Rollback

Diagnostica senza modifiche.

## Escalation

Owner del processo responsabile; platform team per capacità dell'host.

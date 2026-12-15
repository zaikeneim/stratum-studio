---
id: "UNI-LINUX-001"
kind: "procedure"
runbook_type: "universal"
approval: "under-review"
validation: "draft"
version: "0.1.0"
last_reviewed: "2026-12-15"
title: "Disco pieno su un host Linux"
domain: "linux/storage"
category: "remediation"
risk: "write"
environments: ["lab", "dev", "staging", "prod"]
versions: ["Linux con coreutils e systemd"]
tech: ["linux"]
tags: ["disco", "inode", "journald"]
permissions: ["Utente con sudo per leggere e pulire i log di sistema"]
prerequisites: ["Accesso SSH all'host"]
rollback: "I file eliminati non si recuperano: prima di cancellare, spostare o comprimere ciò che non è chiaramente temporaneo."
sources: [{"title": "GNU coreutils — df", "url": "https://www.gnu.org/software/coreutils/manual/html_node/df-invocation.html"}, {"title": "systemd — journalctl", "url": "https://www.freedesktop.org/software/systemd/man/latest/journalctl.html"}]
---

## Scopo

Recuperare spazio su un file system pieno individuando la causa, senza cancellare dati necessari.

## Quando usarla

Allarme di spazio disco, errori `No space left on device`.

## Checklist preliminare

- [ ] File system interessato identificato.
- [ ] Servizi che scrivono su quel file system noti (database, log, container).

## Procedura

1. Spazio e inode.

```
df -h
df -i
```

2. Directory più grandi sul file system pieno (senza attraversare altri mount).

```
sudo du -xh --max-depth=2 / 2>/dev/null | sort -h | tail -20
```

3. File cancellati ma ancora aperti da un processo (lo spazio non si libera finché il processo resta attivo).

```
sudo lsof +L1 2>/dev/null | head -20
```

4. Log di systemd: dimensione e riduzione.

```
journalctl --disk-usage
sudo journalctl --vacuum-time=7d
```

## Output atteso e interpretazione

- `df -i` al 100% con spazio libero: troppi file piccoli, non troppi byte.
- File `(deleted)` in `lsof +L1`: riavviare o far riaprire i log al processo libera lo spazio.
- `/var/lib/docker` o `/var/lib/containerd` grandi: immagini e container non usati (`docker system df`).

## Errori frequenti

- Cancellare file di un database attivo (WAL di PostgreSQL, journal di MongoDB): corrompe il database.
- Cancellare un log aperto invece di troncarlo: lo spazio non si libera.
- Lavorare su `/` quando il file system pieno è un altro mount.

## Verifiche finali e criteri di successo

- [ ] Utilizzo sotto la soglia di allarme.
- [ ] Causa della crescita identificata (rotazione dei log, retention, dati applicativi).

## Rollback

Non esiste rollback per file cancellati: ripristinare dal backup se si è eliminato qualcosa di necessario.

## Escalation

Owner del servizio che produce i dati; platform team per ampliare il volume.

---
id: infra-linux-networking-dns-tls
kind: lesson
title: Rete Linux, DNS e catena TLS in produzione
track: track-01
order: 1
level: base
skill_level: L3
diataxis: troubleshooting
tech: [linux, networking, tls]
tags: [dns, tls, tcp, troubleshooting]
sources:
  - title: RFC 8446 — TLS 1.3
    url: https://datatracker.ietf.org/doc/html/rfc8446
---

## Il problema

La maggior parte dei timeout in produzione nasce prima del codice applicativo: risoluzione DNS lenta, pool di socket esauriti, MTU non allineato o certificati TLS scaduti o privi della catena intermedia.

## I quattro livelli da isolare

1. **Risoluzione DNS**: un record `A`/`AAAA` mancante o un `ndots:5` in Kubernetes moltiplica le query verso CoreDNS.
2. **Connettività TCP**: `connection refused` indica porta chiusa o processo fermo; `timeout` indica firewall, Security Group o NetworkPolicy che scarta i pacchetti.
3. **Handshake TLS**: SNI errato, certificato scaduto o CA intermedia assente bloccano la connessione prima del primo byte HTTP.
4. **Livello applicativo**: keep-alive disallineato fra load balancer e backend genera errori `502` intermittenti.

## Anti-pattern

- Disabilitare la verifica del certificato (`insecureSkipVerify`, `tls=false`) invece di installare la CA corretta.
- Confondere `connection refused` con `timeout` durante il triage di un incidente.

## Autovalutazione

1. Che differenza c'è tra un errore `connection refused` e un timeout TCP?
2. Perché un certificato valido sul browser può fallire in un client server-to-server?

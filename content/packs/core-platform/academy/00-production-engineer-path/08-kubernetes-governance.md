---
id: pe-08-kubernetes-governance
kind: lesson
title: "08 · Kubernetes governance"
track: track-00
order: 8
level: avanzato
skill_level: L4
diataxis: tutorial
tech: [production-engineering]
links: [UNI-K8S-001, UNI-K8S-002, term-oomkilled, term-eviction, term-readiness-probe, term-liveness-probe, term-throttling]
last_reviewed: 2026-12-17
---

## Obiettivi

- Definire regole comuni per i workload su cluster condivisi.
- Applicare le regole con strumenti, non solo con documenti.
- Gestire eccezioni in modo tracciato.

## Concetti

La governance di Kubernetes stabilisce cosa deve avere ogni workload e come si verifica:

- **Risorse**: `requests` e `limits` per ogni container, quote per namespace.
- **Probe**: readiness sempre, liveness solo se serve, startup per avvii lenti.
- **Disponibilità**: almeno due repliche e PodDisruptionBudget per i servizi critici, distribuzione su nodi e zone.
- **Sicurezza**: utenti non root, filesystem read-only dove possibile, NetworkPolicy default-deny, nessun privilegio.
- **Accessi**: RBAC per namespace, nessun cluster-admin per i team applicativi.
- **Rilasci**: immagini con tag immutabile, niente `latest`.

Le regole si fanno rispettare con admission policy (Pod Security Admission, policy engine) e con lint in pipeline. Ogni eccezione ha un owner e una scadenza.

## Scenario

Un team rilascia un Deployment senza requests né probe con immagine `latest`; durante un picco il nodo va in pressione di memoria e i suoi Pod vengono espulsi insieme a quelli di altri team.

## Esercitazione

1. Scrivi le regole minime per i workload di produzione.
2. Analizza un manifest in Infrastructure Studio e correggi i rilievi del lint.
3. Definisci una ResourceQuota e una LimitRange per un namespace.
4. Scrivi il processo di richiesta di un'eccezione.

## Laboratorio

Engineering Lab: esegui *OOMKilled* e *HTTP 503* sul cluster kind locale per vedere dal vivo gli effetti di limiti e probe sbagliati.

## Errori comuni

- Regole scritte ma non applicate da nessuno strumento.
- Liveness probe identica alla readiness.
- Limiti di CPU troppo bassi che causano throttling invisibile.

## Decisioni e trade-off

- Policy rigide proteggono il cluster ma bloccano i team: introduci prima in modalità audit, poi enforce.
- Limiti di CPU: proteggono i vicini ma introducono throttling; molti team impostano solo requests per la CPU.

## Checklist

- [ ] Regole scritte
- [ ] Lint in pipeline
- [ ] Admission policy attive
- [ ] Quote per namespace
- [ ] Registro delle eccezioni

## Deliverable

Standard dei workload e piano di applicazione con policy e lint.

## Runbook e approfondimenti

`UNI-K8S-001` (HTTP 503) e `UNI-K8S-002` (CrashLoopBackOff e OOMKilled) sono le procedure più usate su cluster senza governance.

## Glossario

- OOMKilled (`term-oomkilled`)
- Eviction (`term-eviction`)
- Readiness probe (`term-readiness-probe`)
- Liveness probe (`term-liveness-probe`)
- Throttling (`term-throttling`)

## Autovalutazione

1. Perché una regola senza enforcement non basta?
2. Quando serve una startup probe?
3. Cosa succede ai Pod senza requests quando il nodo è sotto pressione?

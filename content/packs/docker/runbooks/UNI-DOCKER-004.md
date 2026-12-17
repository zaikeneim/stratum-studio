---
id: "UNI-DOCKER-004"
kind: "procedure"
runbook_type: "universal"
approval: "under-review"
validation: "doc-verified"
version: "1.0.0"
last_reviewed: "2026-12-17"
title: "Docker registry e architettura: ImagePullBackOff, autenticazione, platform mismatch e exec format error"
domain: "docker/registry"
category: "diagnosis"
risk: "read-only"
environments: ["lab", "dev", "staging", "prod"]
versions: ["Docker Engine 24+ / Kubernetes 1.28+"]
tech: ["docker", "kubernetes"]
tags: ["docker", "imagepullbackoff", "registry", "auth", "platform-mismatch", "exec-format-error"]
permissions: ["accesso in lettura a docker inspect, eventi Kubernetes e configurazione registry"]
prerequisites: ["Riferimento completo immagine (registry/repo:tag o @digest) e architettura del nodo target noti"]
rollback: "Non applicabile: diagnosi in sola lettura."
sources: [{"title": "Docker — Multi-platform images", "url": "https://docs.docker.com/build/building/multi-platform/"}, {"title": "Kubernetes — Images and ImagePullSecrets", "url": "https://kubernetes.io/docs/concepts/containers/images/"}]
decision_tree: {"title": "Diagnosi ImagePullBackOff e platform mismatch", "start": "symptom", "nodes": [{"id": "symptom", "question": "Il sintomo è ImagePullBackOff / unauthorized oppure exec format error all'avvio?", "answers": [{"label": "ImagePullBackOff / pull fallito", "next": "k8s"}, {"label": "exec format error / platform mismatch", "next": "arch"}]}, {"id": "k8s", "question": "Gli eventi del Pod mostrano 401/403 unauthorized, manifest unknown oppure timeout di rete?", "command": "k8s-pods-diagnostics", "answers": [{"label": "401 / 403 unauthorized", "outcome": "Verifica imagePullSecrets nel namespace, scadenza del token registry (es. ECR 12h) o credenziali IRSA/service account."}, {"label": "manifest unknown / not found", "outcome": "Verifica nome esatto del repository, tag o digest @sha256 e, su cluster kind locale, carica l'immagine con kind load docker-image e usa imagePullPolicy: IfNotPresent."}, {"label": "timeout / TLS", "outcome": "Verifica firewall/egress, NAT Gateway, DNS o CA aziendale del registry privato."}]}, {"id": "arch", "question": "Os/Architecture dell'immagine coincide con l'architettura del nodo (es. linux/amd64 vs linux/arm64)?", "command": "docker-image-inspect", "answers": [{"label": "No (mismatch amd64 vs arm64)", "outcome": "Ricompila con --platform linux/amd64 (o multi-arch linux/amd64,linux/arm64 con docker buildx) coerente con i nodi target."}, {"label": "Sì (architettura uguale)", "outcome": "Controlla shebang dello script (CRLF Windows \\r\\n o interprete mancante) e librerie dinamiche (UNI-DOCKER-005)."}]}]}
---

## Scopo

Diagnosticare i fallimenti di pull dal registry (`ImagePullBackOff`, `401 Unauthorized`, `manifest unknown`) e gli errori di incompatibilità architetturale (`exec format error` tra `amd64` e `arm64`, tipici di build su Apple Silicon distribuite su nodi x86_64).

## Quando usarla

I Pod restano in `ImagePullBackOff` / `ErrImagePull`, il pull da registry privato fallisce oppure il container esce istantaneamente con `exec format error`.

## Checklist preliminare

- [ ] Nome completo dell'immagine (registry, repository, tag/digest) confermato.
- [ ] Architettura CPU dei nodi target (`linux/amd64` o `linux/arm64`) confermata.
- [ ] Su cluster kind locale verificato che l'immagine sia stata caricata nel cluster `stratum-lab`.

## Procedura

1. In caso di `ImagePullBackOff`, leggere gli eventi esatti del Pod (`k8s-pods-diagnostics`).
2. Distinguere: errore di autenticazione (`401/403`), immagine/tag inesistente (`manifest unknown`), `imagePullPolicy: Always` su immagine solo locale (kind), o errore di rete/TLS verso il registry.
3. In caso di `exec format error`, ispezionare `Os` e `Architecture` dell'immagine (`docker-image-inspect`).
4. Verificare il flag `--platform` usato in build e, se si usano script shell come entrypoint, verificare che abbiano terminatori LF (non CRLF).

## Output atteso e interpretazione

- `Architecture: arm64` su cluster `amd64` spiega immediatamente `exec format error`.
- `manifest unknown` su kind locale con `imagePullPolicy: Always` richiede `kind load docker-image` e `imagePullPolicy: IfNotPresent`.

## Errori frequenti

- Usare `:latest` facendo scattare automaticamente `imagePullPolicy: Always` anche nei laboratori locali.
- Copiare un `imagePullSecret` nel namespace sbagliato.
- Compilare su laptop ARM64 senza `--platform linux/amd64` prima del deploy su EKS x86_64.

## Verifiche finali e criteri di successo

1. Immagine presente con architettura coerente ai nodi target. 2. Pod avvia il container senza `ErrImagePull` né `exec format error`.

## Rollback

Non applicabile: diagnosi in sola lettura.

## Escalation

Per errori di permessi IAM/ECR o CA privata del registry aziendale, coinvolgere il team Cloud/Platform.

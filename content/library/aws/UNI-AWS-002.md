---
id: "UNI-AWS-002"
kind: "procedure"
runbook_type: "universal"
approval: "under-review"
validation: "draft"
version: "0.1.0"
last_reviewed: "2026-12-15"
title: "Accesso a un cluster EKS e verifica dei nodi"
domain: "aws/eks"
category: "triage"
risk: "read-only"
environments: ["lab", "dev", "staging", "prod"]
versions: ["AWS CLI v2", "Kubernetes 1.27+"]
tech: ["aws", "kubernetes"]
tags: ["eks", "kubeconfig", "nodegroup"]
permissions: ["eks:DescribeCluster, eks:ListNodegroups, eks:DescribeNodegroup", "Accesso al cluster tramite access entry o aws-auth"]
prerequisites: ["Profilo AWS CLI con credenziali temporanee"]
rollback: "Rimuovere il contesto aggiunto: kubectl config delete-context <contesto>."
sources: [{"title": "AWS docs — Connect kubectl to an EKS cluster", "url": "https://docs.aws.amazon.com/eks/latest/userguide/create-kubeconfig.html"}, {"title": "AWS docs — Managed node groups", "url": "https://docs.aws.amazon.com/eks/latest/userguide/managed-node-groups.html"}]
---

## Scopo

Ottenere accesso in lettura a un cluster EKS e verificare stato di control plane e node group.

## Quando usarla

Primo accesso a un cluster, nodi `NotReady`, Pod non schedulati per mancanza di capacità.

## Checklist preliminare

- [ ] Account e regione verificati con `aws sts get-caller-identity`.
- [ ] Nome del cluster noto.

## Procedura

1. Stato del cluster.

```
aws eks describe-cluster --name <cluster> --profile <profilo> --region <regione> --query 'cluster.[status,version,endpoint]'
```

2. Contesto kubectl (scrive nel kubeconfig dell'utente, nessuna credenziale statica: il token è generato a ogni chiamata).

```
aws eks update-kubeconfig --name <cluster> --profile <profilo> --region <regione> --alias <cluster>
```

3. Node group e nodi.

```
aws eks list-nodegroups --cluster-name <cluster> --profile <profilo> --region <regione>
aws eks describe-nodegroup --cluster-name <cluster> --nodegroup-name <nodegroup> --profile <profilo> --region <regione> --query 'nodegroup.[status,scalingConfig,health]'
kubectl get nodes -o wide
```

## Output atteso e interpretazione

- Cluster `ACTIVE`; node group `ACTIVE` con `health.issues` vuoto.
- Nodi `NotReady`: guardare `kubectl describe node` (condizioni e eventi).
- `Unauthorized` da kubectl: l'identità IAM non ha un access entry nel cluster.

## Errori frequenti

- Usare un profilo di un altro account con lo stesso nome di cluster.
- Confondere la versione del control plane con quella dei nodi.

## Verifiche finali e criteri di successo

- [ ] `kubectl get nodes` restituisce i nodi attesi `Ready`.
- [ ] Capacità del node group coerente con lo scaling configurato.

## Rollback

`kubectl config delete-context <cluster>` rimuove il contesto aggiunto.

## Escalation

Cloud team per IAM e access entry; platform team per node group in errore.

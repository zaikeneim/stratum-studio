---
id: aws-eks-irsa-vpc-nodegroups
kind: lesson
title: "EKS in produzione: VPC, Node Group e IRSA"
track: track-03
order: 1
level: intermedio
skill_level: L2
diataxis: production-readiness
tech: [aws, eks, kubernetes]
tags: [iam, irsa, vpc, eks]
sources:
  - title: AWS EKS Best Practices Guide — Security
    url: https://aws.github.io/aws-eks-best-practices/security/docs/
---

## Tre pilastri di un cluster EKS affidabile

1. **Rete multi-AZ**: nodi worker e database in subnet private distribuite su almeno 2–3 Availability Zone; solo i load balancer pubblici stanno in subnet pubbliche.
2. **Identità per workload (IRSA / Pod Identity)**: ogni ServiceAccount assume un ruolo IAM dedicato a minimo privilegio. Mai concedere permessi applicativi al ruolo IAM del nodo EC2.
3. **Node Group e aggiornamenti**: pianificare gli upgrade minor di Kubernetes prima della fine dello Standard Support AWS per evitare costi di Extended Support e drift di sicurezza.

## Anti-pattern

- Usare chiavi statiche `AWS_ACCESS_KEY_ID` nei Secret Kubernetes invece di IRSA / EKS Pod Identity.
- Endpoint API Kubernetes pubblico aperto a `0.0.0.0/0` senza restrizione CIDR o accesso privato.

## Autovalutazione

1. Quale rischio introduce l'assegnazione dei permessi S3 direttamente al ruolo IAM del nodo EC2?
2. Perché la capacità degli IP nelle subnet VPC va pianificata con AWS VPC CNI?

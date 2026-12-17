---
id: rancher-fleet-multicluster
kind: lesson
title: Gestione multi-cluster con Rancher e Fleet
track: track-06
order: 1
level: intermedio
skill_level: L2
diataxis: how-to
tech: [rancher, fleet, kubernetes]
tags: [multicluster, gitops, fleet]
sources:
  - title: Rancher Fleet documentation
    url: https://fleet.rancher.io/
---

## Governance multi-cluster

Con più cluster (dev, staging, prod, edge) applicare manifest a mano crea configurazioni divergenti. Fleet distribuisce bundle dichiarativi da Git selezionando i cluster tramite label (`ClusterGroup` e `targetCustomizations`).

## Controlli prima del rollout

- Definire `targetCustomizations` esplicite per ambiente (repliche, limiti, ingress host) evitando default di sviluppo in produzione.
- Monitorare lo stato dei cluster (`active` vs `unavailable`) e dei bundle `NotReady` prima di promuovere nuove versioni.
- Limitare i token API Rancher al perimetro strettamente necessario (sola lettura per discovery e audit).

## Autovalutazione

1. Come evita Fleet di applicare parametri di laboratorio a un cluster di produzione?
2. Quali rischi comporta un cluster in stato `unavailable` durante un rollout Fleet?

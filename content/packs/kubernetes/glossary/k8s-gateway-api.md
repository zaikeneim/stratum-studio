---
id: term-k8s-gateway-api
kind: term
title: "Gateway API"
tech: ["kubernetes"]
tags: ["networking"]
links: ["k8s-ingress-gateway-networkpolicy"]
sources:
  - title: "Kubernetes docs — Gateway API"
    url: https://kubernetes.io/docs/concepts/services-networking/gateway/
last_reviewed: 2026-12-17
---

L'insieme di API (GatewayClass, Gateway, HTTPRoute, GRPCRoute e altre) che succede a Ingress, con ruoli separati fra piattaforma e team applicativi e funzionalità standard come pesi e header matching.

## Esempio

La piattaforma gestisce un Gateway con il listener HTTPS; i team collegano le proprie HTTPRoute al Gateway dai loro namespace.

## Rilevanza operativa

Le condizioni Accepted e ResolvedRefs di una rotta dicono se il Gateway l'ha accettata e se i Service a cui punta esistono.

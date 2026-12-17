---
id: term-k8s-control-plane
kind: term
title: "Control plane"
aliases: ["piano di controllo"]
tech: ["kubernetes"]
tags: ["architecture"]
links: ["k8s-control-plane"]
sources:
  - title: "Kubernetes docs — Kubernetes Components"
    url: https://kubernetes.io/docs/concepts/overview/components/
last_reviewed: 2026-12-17
---

L'insieme dei componenti che conservano lo stato desiderato del cluster e lo fanno rispettare: kube-apiserver, etcd, kube-scheduler, kube-controller-manager e, sui cloud, cloud-controller-manager.

## Esempio

In un cluster gestito come EKS il control plane è fornito dal provider e non compare come Pod; in un cluster kubeadm i suoi componenti girano come Pod statici in `kube-system`.

## Rilevanza operativa

Se il control plane non è disponibile i Pod esistenti continuano a girare, ma il cluster non reagisce: niente rilasci, scaling o sostituzione dei Pod di un nodo guasto.

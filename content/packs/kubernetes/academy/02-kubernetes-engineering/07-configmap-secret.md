---
id: k8s-configmap-secret
kind: lesson
title: "ConfigMap e Secret: configurazione e dati sensibili"
track: track-02
order: 7
level: base
skill_level: L2
diataxis: how-to
tech: [kubernetes]
tags: [configmap, secret, configuration, security]
prerequisites: [k8s-pod-deployment-rollout]
links: [term-k8s-configmap, term-k8s-secret, term-k8s-rbac]
objectives:
  - Iniettare configurazione con ConfigMap come variabili o file e sapere quando gli aggiornamenti arrivano al Pod
  - Spiegare cosa protegge e cosa non protegge un Secret
  - Applicare le pratiche minime per i Secret (RBAC, cifratura a riposo, nessun segreto in Git)
compatible_versions:
  - "Kubernetes 1.25+"
quiz:
  - question: Un Secret Kubernetes contiene una password codificata in base64. Chi può leggerla in chiaro?
    options:
      - Nessuno, è cifrata
      - Chiunque possa leggere il Secret via API o accedere a etcd non cifrato, perché base64 è solo una codifica
      - Solo kube-apiserver
      - Solo i Pod che la montano
    answer: 1
    explanation: Il base64 non è cifratura. La protezione viene da RBAC sull'API, dalla cifratura a riposo di etcd (EncryptionConfiguration o servizio KMS) e dal limitare chi può creare Pod nel namespace, perché un Pod può montare qualsiasi Secret del suo namespace.
  - question: Modifichi una ConfigMap usata come variabili d'ambiente. Quando vede il nuovo valore l'applicazione?
    options:
      - Subito
      - Entro un minuto, quando il kubelet sincronizza
      - Solo quando il Pod viene ricreato
      - Mai, le ConfigMap sono immutabili
    answer: 2
    explanation: Le variabili d'ambiente si leggono all'avvio del container. I file montati da un volume ConfigMap vengono aggiornati dal kubelet dopo un ritardo (non con subPath), ma l'applicazione deve comunque rileggerli.
sources:
  - title: Kubernetes docs — ConfigMaps
    url: https://kubernetes.io/docs/concepts/configuration/configmap/
  - title: Kubernetes docs — Secrets
    url: https://kubernetes.io/docs/concepts/configuration/secret/
  - title: Kubernetes docs — Good practices for Kubernetes Secrets
    url: https://kubernetes.io/docs/concepts/security/secrets-good-practices/
  - title: Kubernetes docs — Encrypting Confidential Data at Rest
    url: https://kubernetes.io/docs/tasks/administer-cluster/encrypt-data/
last_reviewed: 2026-12-17
---

## Concetti

- **ConfigMap**: dati di configurazione non sensibili (chiave-valore o file), al massimo 1 MiB per oggetto.
- **Secret**: dati sensibili (password, token, certificati). Ha la stessa forma di una ConfigMap, con valori codificati in base64 e trattamenti in più: RBAC dedicato, possibilità di cifratura a riposo in etcd, montaggio su tmpfs nei nodi.
- Entrambi si usano come **variabili d'ambiente** o come **file in un volume**, e possono essere dichiarati `immutable: true`.

## Come funziona

Variabili d'ambiente: lette all'avvio del container, non cambiano finché il Pod non viene ricreato.

Volume: il kubelet aggiorna i file quando l'oggetto cambia, con un ritardo di propagazione; i montaggi con `subPath` non si aggiornano. L'applicazione deve accorgersi del cambiamento e rileggere i file.

Per propagare una modifica in modo controllato si cambia il template del Deployment (per esempio con un'annotazione che contiene l'hash della configurazione): parte un rolling update e il rollback torna alla configurazione precedente solo se anche la ConfigMap ha un nome versionato.

Un Secret è leggibile da chi ha `get` sui Secret del namespace, da chi può creare un Pod che lo monta e da chi accede a etcd se non è cifrato. Le pratiche minime sono: RBAC stretto, cifratura a riposo, nessun segreto nei manifest in Git (usare un gestore esterno o una soluzione di cifratura dei manifest), rotazione pianificata.

## Diagramma

```
ConfigMap app-config-v7 --env--> letto all'avvio
                        --volume--> /etc/app/  (aggiornato dal kubelet, non con subPath)
Secret db-credentials --volume tmpfs--> /var/run/secrets/db/
   protezione: RBAC + cifratura etcd + chi può creare Pod nel namespace
```

## Esempio

```
apiVersion: v1
kind: ConfigMap
metadata: { name: orders-config-v7 }
data:
  LOG_LEVEL: info
  application.yaml: |
    http:
      timeout: 2s
---
# nel template del Deployment
envFrom:
  - configMapRef: { name: orders-config-v7 }
volumeMounts:
  - { name: db, mountPath: /var/run/secrets/db, readOnly: true }
volumes:
  - name: db
    secret: { secretName: orders-db }
```

Il nome versionato (`-v7`) rende ogni modifica un nuovo rollout, con rollback possibile alla `-v6`.

## Comandi

```
kubectl get configmap,secret -n NS
kubectl describe secret NOME -n NS
kubectl auth can-i get secrets -n NS --as=system:serviceaccount:NS:SA
```

`describe` mostra le chiavi e le dimensioni di un Secret, non i valori. Evitare `kubectl get secret -o yaml` in terminali condivisi o registrati: stampa i valori, solo codificati.

## Errori comuni

- Mettere password in una ConfigMap.
- Versionare in Git manifest di Secret con valori reali, anche "solo base64".
- Montare configurazione con `subPath` e aspettarsi aggiornamenti automatici.
- Dare `get secrets` a livello di cluster a utenti o ServiceAccount che non ne hanno bisogno.
- Stampare i valori dei Secret in log, report o ticket.

## Caso realistico

Una pipeline di CI esegue `kubectl get secret -o yaml` per verificare un deploy e il log della pipeline, conservato e visibile a tutto il dipartimento, contiene le credenziali del database codificate in base64. Le azioni corrette: rotazione immediata delle credenziali, rimozione dei log, verifica con `describe` (chiavi e dimensioni) invece che con l'output completo, e RBAC che neghi la lettura dei Secret all'account della pipeline.

## Esercitazione

1. Crea una ConfigMap e montala sia come variabili sia come volume in un Pod.
2. Modifica la ConfigMap e osserva quale delle due forme si aggiorna e dopo quanto.
3. Crea un Secret e verifica con `kubectl auth can-i` quali ServiceAccount del namespace possono leggerlo.
4. Verifica nella documentazione del tuo cluster (o del provider gestito) se la cifratura a riposo dei Secret è attiva.

## Criteri di successo

- Sai dire quando una modifica di configurazione arriva all'applicazione.
- Sai elencare chi può leggere un Secret nel tuo namespace.
- Nessun valore sensibile compare nei comandi, nei log o nei file prodotti durante l'esercitazione.

## Autovalutazione

1. Perché chi può creare Pod in un namespace può leggerne tutti i Secret?
2. Che vantaggio dà un nome versionato per le ConfigMap?
3. Quali due misure, oltre a RBAC, riducono l'esposizione dei Secret?

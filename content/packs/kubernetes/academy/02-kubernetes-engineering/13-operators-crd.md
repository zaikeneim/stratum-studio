---
id: k8s-operators-crd
kind: lesson
title: "CustomResourceDefinition e Kubernetes Operator"
track: track-02
order: 13
level: avanzato
skill_level: L3
diataxis: explanation
tech: [kubernetes]
tags: [crd, operator, controller, finalizer, extension]
prerequisites: [k8s-control-plane]
links: [term-k8s-crd, term-k8s-operator, term-k8s-controller-manager]
objectives:
  - Spiegare come una CRD estende l'API e come un controller la rende operativa
  - Valutare un Operator prima di adottarlo in produzione
  - Diagnosticare una risorsa bloccata in cancellazione da un finalizer
compatible_versions:
  - "Kubernetes 1.25+ (apiextensions.k8s.io/v1)"
quiz:
  - question: Cosa succede se crei una risorsa personalizzata la cui CRD è installata ma il suo Operator non è in esecuzione?
    options:
      - L'API server la rifiuta
      - La risorsa viene salvata ma nulla la realizza finché un controller non la elabora
      - Kubernetes usa un controller generico al suo posto
      - La risorsa viene cancellata
    answer: 1
    explanation: "La CRD aggiunge solo un tipo all'API: salvataggio, validazione dello schema e accesso via RBAC. Il comportamento lo dà il controller dell'Operator."
  - question: Un namespace resta in Terminating per ore. Una risorsa personalizzata al suo interno ha un finalizer e il suo Operator è stato disinstallato. Qual è l'approccio corretto?
    options:
      - Rimuovere subito tutti i finalizer con un patch
      - Capire cosa doveva fare il finalizer (per esempio cancellare risorse esterne), ripristinare l'Operator o fare a mano quella pulizia, e solo poi rimuovere il finalizer
      - Riavviare l'API server
      - Cancellare la CRD
    answer: 1
    explanation: Un finalizer esiste per far completare una pulizia prima della cancellazione. Rimuoverlo alla cieca sblocca la risorsa ma può lasciare risorse esterne orfane, come dischi, bucket o utenze.
sources:
  - title: Kubernetes docs — Custom Resources
    url: https://kubernetes.io/docs/concepts/extend-kubernetes/api-extension/custom-resources/
  - title: Kubernetes docs — Extend the Kubernetes API with CustomResourceDefinitions
    url: https://kubernetes.io/docs/tasks/extend-kubernetes/custom-resources/custom-resource-definitions/
  - title: Kubernetes docs — Operator pattern
    url: https://kubernetes.io/docs/concepts/extend-kubernetes/operator/
  - title: Kubernetes docs — Finalizers
    url: https://kubernetes.io/docs/concepts/overview/working-with-objects/finalizers/
last_reviewed: 2026-12-17
---

## Concetti

- **CustomResourceDefinition (CRD)**: aggiunge un nuovo tipo di risorsa all'API (per esempio `PostgresCluster`, `Certificate`), con uno schema OpenAPI per la validazione e una o più versioni.
- **Custom resource**: un'istanza di quel tipo.
- **Operator**: un controller che osserva le custom resource e incorpora conoscenza operativa (creazione, failover, backup, aggiornamenti) di un sistema specifico.
- **Finalizer**: una chiave nei metadati che impedisce la cancellazione definitiva finché un controller non ha completato la sua pulizia e la rimuove.

## Come funziona

L'Operator segue lo stesso ciclo dei controller integrati: legge lo stato desiderato dalla custom resource, osserva lo stato reale (Pod, PVC, Service, risorse esterne), agisce per allinearli e scrive lo stato in `status`. Le sue azioni sono limitate dai permessi RBAC del suo ServiceAccount, spesso ampi.

Alla cancellazione di una risorsa con finalizer, l'API server imposta `deletionTimestamp` e la lascia esistere; il controller esegue la pulizia e rimuove il finalizer, poi la risorsa sparisce. Se il controller non c'è più, la risorsa (e il suo namespace) resta in Terminating.

Prima di adottare un Operator conviene valutare: chi lo mantiene e con che frequenza di rilascio, versioni supportate, permessi richiesti, cosa fa in caso di aggiornamento della CRD, come si fa backup e restore dei dati che gestisce, e cosa succede se lo si disinstalla.

## Diagramma

```
CRD PostgresCluster (schema, versioni)
        |
custom resource "orders-db"  <--- osservata da --->  Operator (Deployment + RBAC)
        |                                              |
     status: ready, primary orders-db-1               crea/aggiorna StatefulSet,
                                                       Service, Secret, backup
```

## Esempio

Una custom resource di un Operator per database (forma illustrativa: i campi reali dipendono dall'Operator scelto):

```
apiVersion: example.com/v1
kind: PostgresCluster
metadata: { name: orders-db, namespace: shop }
spec:
  instances: 3
  storage: { size: 50Gi, storageClassName: fast-ssd-retain }
  backup:
    schedule: "0 2 * * *"
```

Con un solo oggetto si dichiara un cluster di 3 istanze con backup; l'Operator traduce la richiesta in StatefulSet, Service, Secret e Job.

## Comandi

```
kubectl get crd
kubectl explain postgrescluster.spec
kubectl get postgrescluster -A
kubectl describe postgrescluster orders-db -n shop
kubectl get NOME_RISORSA -n NS -o jsonpath='{.metadata.finalizers}'
kubectl logs deploy/NOME_OPERATOR -n NS_OPERATOR
```

## Errori comuni

- Installare un Operator con permessi a livello di cluster senza leggerli.
- Disinstallare un Operator prima di aver rimosso le sue risorse, lasciando finalizer pendenti.
- Rimuovere finalizer con un patch per "sbloccare" senza sapere quale pulizia saltano.
- Aggiornare la CRD e l'Operator in ordine sbagliato rispetto alle note di rilascio.
- Considerare il backup dell'Operator verificato senza averne provato il restore.

## Caso realistico

La rimozione di un namespace di test resta bloccata: dentro c'è una risorsa `Bucket` con finalizer di un Operator di storage che è stato disinstallato la settimana prima. Il finalizer doveva cancellare il bucket esterno. Rimuoverlo con un patch sblocca il namespace ma lascia il bucket a pagamento senza proprietario. La sequenza corretta è reinstallare l'Operator, lasciare che completi la cancellazione e poi disinstallarlo, oppure cancellare il bucket a mano e solo dopo togliere il finalizer.

## Esercitazione

1. Elenca le CRD del cluster e, per una di esse, leggi lo schema con `kubectl explain`.
2. Individua il controller che la gestisce, il suo ServiceAccount e i permessi RBAC concessi.
3. In laboratorio, crea una risorsa qualsiasi con un finalizer fittizio (per esempio in una ConfigMap), cancellala e osserva `deletionTimestamp`; poi rimuovi il finalizer e verifica che sparisca.

## Criteri di successo

- Sai spiegare la differenza fra CRD e Operator.
- Sai dire quali permessi ha l'Operator più potente del cluster.
- Sai diagnosticare una risorsa in Terminating per un finalizer senza perdere la pulizia che rappresenta.

## Autovalutazione

1. Perché una custom resource senza controller non produce alcun effetto?
2. Quali domande fai prima di installare un Operator in produzione?
3. Cosa rischi rimuovendo un finalizer a mano?

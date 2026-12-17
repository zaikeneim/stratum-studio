---
id: k8s-ingress-gateway-networkpolicy
kind: lesson
title: "Ingress, Gateway API e NetworkPolicy"
track: track-02
order: 6
level: intermedio
skill_level: L2
diataxis: explanation
tech: [kubernetes]
tags: [ingress, gateway-api, networkpolicy, networking, security]
prerequisites: [k8s-service-endpointslice-readiness]
links: [term-k8s-ingress, term-k8s-gateway-api, term-k8s-networkpolicy, term-k8s-cni, UNI-K8S-001]
objectives:
  - Spiegare il ruolo dell'Ingress controller e le differenze con la Gateway API
  - Separare le responsabilità fra team di piattaforma e team applicativi con Gateway e HTTPRoute
  - Scrivere NetworkPolicy che isolano un namespace senza rompere il DNS
compatible_versions:
  - "Kubernetes 1.25+; Gateway API v1 (GatewayClass, Gateway, HTTPRoute) installata come CRD"
quiz:
  - question: In un namespace senza alcuna NetworkPolicy, quale traffico è consentito verso i Pod?
    options:
      - Nessuno
      - Solo quello dallo stesso namespace
      - Tutto
      - Solo quello dall'Ingress controller
    answer: 2
    explanation: Senza policy che selezionino un Pod, il traffico verso e da quel Pod è consentito. L'isolamento inizia quando una policy seleziona il Pod per la direzione considerata.
  - question: Hai applicato una policy di egress che consente solo il traffico verso il database. L'applicazione ora non risolve più i nomi. Perché?
    options:
      - Le NetworkPolicy disabilitano CoreDNS
      - Il traffico DNS verso CoreDNS (porta 53 UDP e TCP) non è consentito dalla policy
      - Il database deve essere raggiunto per IP
      - Serve riavviare i Pod
    answer: 1
    explanation: Quando un Pod è isolato in egress, anche le query DNS sono traffico in uscita. Va consentito esplicitamente l'egress verso i Pod di CoreDNS in kube-system sulla porta 53.
  - question: Nella Gateway API, quale risorsa gestisce di solito il team applicativo?
    options:
      - GatewayClass
      - Gateway
      - HTTPRoute
      - Il controller
    answer: 2
    explanation: GatewayClass e Gateway sono in genere della piattaforma (quale implementazione, quali listener e certificati); i team applicativi collegano le loro HTTPRoute al Gateway, entro i namespace che il Gateway ammette.
sources:
  - title: Kubernetes docs — Ingress
    url: https://kubernetes.io/docs/concepts/services-networking/ingress/
  - title: Kubernetes docs — Gateway API
    url: https://kubernetes.io/docs/concepts/services-networking/gateway/
  - title: Gateway API — documentazione ufficiale
    url: https://gateway-api.sigs.k8s.io/
  - title: Kubernetes docs — Network Policies
    url: https://kubernetes.io/docs/concepts/services-networking/network-policies/
last_reviewed: 2026-12-17
---

## Concetti

- **Ingress**: oggetto che descrive regole HTTP/HTTPS (host, path, TLS) verso i Service. Da solo non fa nulla: serve un **Ingress controller** (un proxy che legge gli Ingress). Le estensioni passano da annotazioni specifiche del controller, quindi non portabili. L'API Ingress è stabile ma non riceve nuove funzionalità.
- **Gateway API**: il successore, con ruoli separati. `GatewayClass` (quale implementazione), `Gateway` (listener, porte, certificati), `HTTPRoute`/`GRPCRoute` (instradamento verso i Service). Funzionalità come pesi del traffico e header matching sono nello standard, non in annotazioni.
- **NetworkPolicy**: regole di firewall a livello di Pod (ingress ed egress) basate su label, namespace e blocchi IP. Le applica il plugin CNI.

## Come funziona

**Ingress e Gateway** stanno davanti ai Service: il proxy termina TLS, sceglie la rotta e inoltra agli endpoint pronti del Service. Un 503 dal proxy indica di solito che il Service di destinazione non ha endpoint pronti o che la rotta punta a un Service o a una porta sbagliati.

Con la Gateway API un Gateway dichiara da quali namespace accetta rotte (`allowedRoutes`): la piattaforma controlla l'esposizione, i team controllano le proprie rotte.

**NetworkPolicy** è additiva e solo permissiva: non esistono regole di negazione. Un Pod selezionato da almeno una policy per una direzione (ingress o egress) accetta solo il traffico che una policy consente in quella direzione. Il modello tipico è una policy *default deny* per namespace più policy che aprono i flussi necessari.

## Diagramma

```
Internet -> LoadBalancer -> Gateway (listener :443, certificato)
                               |
                 HTTPRoute team-a        HTTPRoute team-b
                       |                        |
                 Service api (NS a)       Service web (NS b)

NetworkPolicy NS a: default deny ingress
  + consenti da namespace del Gateway verso app=api :8080
  + consenti egress verso CoreDNS :53 e database :5432
```

## Esempio

Isolamento di un namespace che mantiene il DNS:

```
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata: { name: default-deny, namespace: shop }
spec:
  podSelector: {}
  policyTypes: [Ingress, Egress]
---
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata: { name: allow-dns, namespace: shop }
spec:
  podSelector: {}
  policyTypes: [Egress]
  egress:
    - to:
        - namespaceSelector:
            matchLabels: { kubernetes.io/metadata.name: kube-system }
          podSelector:
            matchLabels: { k8s-app: kube-dns }
      ports:
        - { protocol: UDP, port: 53 }
        - { protocol: TCP, port: 53 }
```

## Comandi

```
kubectl get ingress,gateway,httproute -A
kubectl describe httproute NOME -n NS
kubectl get networkpolicy -n NS
kubectl describe networkpolicy NOME -n NS
```

Le condizioni `Accepted` e `ResolvedRefs` di una HTTPRoute dicono se il Gateway l'ha accettata e se i Service a cui punta esistono.

## Errori comuni

- Creare un Ingress senza controller installato, o senza `ingressClassName` quando i controller sono più di uno.
- Affidarsi ad annotazioni del controller per funzioni critiche e scoprirle al cambio di controller.
- Policy di egress senza la regola per il DNS.
- NetworkPolicy con un CNI che non le applica: nessun errore, nessun filtro.
- Selezionare i namespace per nome con una label personalizzata che nessuno mantiene, invece di `kubernetes.io/metadata.name`.

## Caso realistico

Dopo l'introduzione di un *default deny* in egress, il servizio ordini inizia a fallire le chiamate verso il provider di pagamento con errori di risoluzione DNS, mentre le chiamate al database interno funzionano perché erano consentite per IP. La causa è la mancanza della regola verso CoreDNS. La correzione è la policy `allow-dns` dell'esempio, con un test di connettività prima del rilascio delle policy successive.

## Esercitazione

In un cluster di laboratorio con un CNI che applica le NetworkPolicy:

1. Crea due Deployment in un namespace e verifica che comunichino.
2. Applica `default-deny` e verifica che la comunicazione si interrompa, DNS compreso.
3. Aggiungi `allow-dns` e una policy che consenta solo il flusso necessario.
4. Se la Gateway API è installata, esponi un Service con un Gateway e una HTTPRoute e leggi le condizioni della rotta.

## Criteri di successo

- Sai prevedere quale traffico è consentito dato un insieme di policy.
- Le policy dell'esercitazione bloccano il traffico non previsto senza rompere il DNS.
- Sai spiegare quali responsabilità passano al team applicativo con la Gateway API.

## Autovalutazione

1. Perché una NetworkPolicy non può negare un flusso consentito da un'altra?
2. Cosa controlli per primo se un Gateway risponde 503?
3. Quali limiti di portabilità hanno le annotazioni degli Ingress controller?

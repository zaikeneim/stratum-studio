---
id: k8s-rbac-serviceaccount
kind: lesson
title: "RBAC e ServiceAccount: privilegi minimi nel cluster"
track: track-02
order: 8
level: intermedio
skill_level: L3
diataxis: how-to
tech: [kubernetes]
tags: [rbac, serviceaccount, security, authorization]
prerequisites: [k8s-control-plane]
links: [term-k8s-rbac, term-k8s-serviceaccount, term-k8s-secret]
objectives:
  - Costruire Role e RoleBinding con il minimo privilegio per un'applicazione o una pipeline
  - Verificare i permessi effettivi con kubectl auth can-i
  - Spiegare i token dei ServiceAccount e quando disattivarne il montaggio
compatible_versions:
  - "Kubernetes 1.24+ (nessun Secret di token creato automaticamente per i ServiceAccount)"
quiz:
  - question: Come si nega a un utente un'azione consentita da un altro ClusterRoleBinding?
    options:
      - Con un Role che contiene una regola deny
      - Non si può con RBAC, perché i permessi sono solo additivi; va rimosso o ristretto il binding che la concede
      - Con un RoleBinding a priorità più alta
      - Con una NetworkPolicy
    answer: 1
    explanation: RBAC non ha regole di negazione. I permessi effettivi sono l'unione di tutti i binding, quindi si riducono togliendo o restringendo i binding.
  - question: Un Pod non deve chiamare l'API di Kubernetes. Cosa conviene impostare?
    options:
      - automountServiceAccountToken false e un ServiceAccount dedicato senza permessi
      - Il ServiceAccount default con un ClusterRole view
      - Un Secret con un token a lunga durata
      - Niente, il token montato è innocuo
    answer: 0
    explanation: Un token non montato non può essere rubato da un container compromesso. Un ServiceAccount dedicato evita che permessi aggiunti in seguito al default arrivino anche a questo Pod.
  - question: Quale comando verifica se il ServiceAccount ci di un namespace può aggiornare i Deployment?
    options:
      - kubectl get rolebinding -n NS
      - kubectl auth can-i update deployments -n NS --as=system:serviceaccount:NS:ci
      - kubectl describe sa ci -n NS
      - kubectl get clusterrole
    answer: 1
    explanation: auth can-i con --as valuta i permessi effettivi, unione di tutti i binding. Leggere i singoli binding non basta, perché i permessi possono arrivare da più parti, gruppi compresi.
sources:
  - title: Kubernetes docs — Using RBAC Authorization
    url: https://kubernetes.io/docs/reference/access-authn-authz/rbac/
  - title: Kubernetes docs — Service Accounts
    url: https://kubernetes.io/docs/concepts/security/service-accounts/
  - title: Kubernetes docs — RBAC Good Practices
    url: https://kubernetes.io/docs/concepts/security/rbac-good-practices/
last_reviewed: 2026-12-17
---

## Concetti

- **Role** / **ClusterRole**: insiemi di regole (verbi su risorse di gruppi API). Il Role vale in un namespace, il ClusterRole a livello di cluster o come modello riusabile.
- **RoleBinding** / **ClusterRoleBinding**: assegnano un ruolo a soggetti (utenti, gruppi, ServiceAccount). Un RoleBinding può riferire un ClusterRole limitandolo al proprio namespace.
- **ServiceAccount**: l'identità con cui i Pod (e gli strumenti di automazione) si autenticano all'API server.

## Come funziona

RBAC è **solo additivo**: i permessi di un soggetto sono l'unione di tutti i binding che lo riguardano, inclusi quelli dei suoi gruppi. Non esistono regole di negazione.

I Pod ricevono un token del ServiceAccount come volume proiettato: è legato al Pod, ha una scadenza ed è ruotato dal kubelet. Dalla 1.24 non vengono più creati automaticamente Secret con token a lunga durata. Se il Pod non chiama l'API, `automountServiceAccountToken: false` evita di montarlo.

Alcuni permessi valgono più di quanto sembri:

- `create pods` nel namespace equivale a poter leggere tutti i Secret del namespace e usare tutti i suoi ServiceAccount;
- `get/list secrets` espone credenziali;
- `escalate`, `bind`, `impersonate` e i wildcard `*` consentono di ottenere altri permessi.

## Diagramma

```
ServiceAccount ci (NS shop)
   └─ RoleBinding deploy-ci (NS shop) ─> Role deployer:
         deployments: get, list, watch, patch, update
         replicasets, pods: get, list, watch
   (nessun accesso a secrets, nessun permesso fuori da shop)
```

## Esempio

```
apiVersion: rbac.authorization.k8s.io/v1
kind: Role
metadata: { name: deployer, namespace: shop }
rules:
  - apiGroups: [apps]
    resources: [deployments]
    verbs: [get, list, watch, patch, update]
  - apiGroups: ["", apps]
    resources: [pods, replicasets]
    verbs: [get, list, watch]
---
apiVersion: rbac.authorization.k8s.io/v1
kind: RoleBinding
metadata: { name: deploy-ci, namespace: shop }
subjects:
  - { kind: ServiceAccount, name: ci, namespace: shop }
roleRef:
  apiGroup: rbac.authorization.k8s.io
  kind: Role
  name: deployer
```

## Comandi

```
kubectl auth can-i --list -n shop --as=system:serviceaccount:shop:ci
kubectl auth can-i get secrets -n shop --as=system:serviceaccount:shop:ci
kubectl get rolebinding,clusterrolebinding -A -o wide
kubectl describe role deployer -n shop
```

## Errori comuni

- Dare `cluster-admin` alla pipeline "per far funzionare il deploy".
- Assegnare permessi al ServiceAccount `default`, ereditati da ogni Pod del namespace.
- Usare i wildcard (`resources: ["*"]`, `verbs: ["*"]`).
- Concedere `create pods` senza considerare l'accesso implicito ai Secret.
- Verificare i permessi leggendo un solo binding invece di usare `auth can-i`.

## Caso realistico

Un'analisi trova che l'account della pipeline di un team ha un ClusterRoleBinding a `cluster-admin`, introdotto mesi prima per un errore di permessi mai indagato. Con quel token, una dipendenza compromessa della pipeline avrebbe potuto leggere i Secret di tutti i namespace. La correzione: Role per namespace come nell'esempio, verifica con `auth can-i --list`, rotazione delle credenziali che la pipeline poteva leggere e una regola di revisione periodica dei binding a privilegio elevato.

## Esercitazione

1. Crea un ServiceAccount e il Role dell'esempio in un namespace di laboratorio.
2. Verifica con `auth can-i` che possa aggiornare i Deployment ma non leggere i Secret né agire in altri namespace.
3. Crea un Pod con `automountServiceAccountToken: false` e verifica che non esista il token in `/var/run/secrets/kubernetes.io/serviceaccount`.

## Criteri di successo

- I permessi effettivi corrispondono esattamente a quelli necessari.
- Sai spiegare perché `create pods` è un permesso sensibile.
- Nessun token o credenziale è stato stampato o salvato durante l'esercitazione.

## Autovalutazione

1. Perché RBAC non ha regole di negazione e che conseguenza ha sul modo di togliere permessi?
2. Che differenza c'è fra un token proiettato e un Secret di token a lunga durata?
3. Quali verbi RBAC consentono di ottenere permessi in più?

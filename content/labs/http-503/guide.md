## Scenario

Il servizio ordini è dietro un gateway. Dopo un rilascio che «uniforma le label» il gateway risponde **503 Service Unavailable** e i Pod risultano tutti `Running`.

Il gateway è HAProxy: come un ingress controller, risponde 503 quando il backend non ha istanze sane. La catena è la stessa della procedura RUN-K8S-023: gateway → Service → EndpointSlice → Pod.

## Esercizio

1. **Ambiente sano**: avvia la fase e verifica che il gateway risponda 200.
2. **Incidente**: applica il rilascio. Il controllo conferma il 503.
3. **Diagnosi**: segui RUN-K8S-023 con i comandi di diagnosi qui sotto (sola lettura). Annota a quale passo trovi la causa.
4. **Correzione**: correggi dal tuo terminale con il comando indicato e usa *Verifica la mia correzione*, oppure applica la soluzione di riferimento.

## Domande

- Perché i Pod sono `Running` e `READY` ma il traffico non arriva?
- Quale passo della procedura ha mostrato la causa? Ne serve uno in più?
- Quale controllo in CI o in review avrebbe fermato il rilascio? (Infrastructure Studio segnala già un Service che non seleziona nessun workload.)

## Cosa è simulato

kind non è EKS: rete, load balancer e ingress controller reali sono diversi. Il meccanismo Service → EndpointSlice è quello di Kubernetes e si comporta allo stesso modo.

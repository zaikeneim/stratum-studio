## Scenario

Il servizio report elabora i dati a blocchi. Una modifica di configurazione porta i blocchi da 16 a 160 MB per ridurre i tempi. Dopo il rilascio il nuovo Pod riparte in continuazione. Il vecchio Pod resta in servizio grazie al rolling update, ma il rilascio non si completa.

## Esercizio

1. **Servizio sano**: avvia la fase; il Deployment è disponibile.
2. **Incidente**: applica la nuova configurazione. Il controllo conferma un container terminato per `OOMKilled`.
3. **Diagnosi**: segui RUN-K8S-024 con i comandi qui sotto (sola lettura). Distingui `OOMKilled` (limite del container) da un errore applicativo (`Error`, codice di uscita diverso da 137).
4. **Correzione**: scegli tra alzare il limite e ridurre il batch. La soluzione di riferimento alza il limite a 256 Mi mantenendo i 160 MB. Verifica con *Verifica la mia correzione*.

## Domande

- Perché il servizio non è andato giù del tutto? Cosa sarebbe successo con una sola replica e `maxUnavailable: 1`?
- Quanto margine lasciare tra uso reale e limite? Da dove prendere il dato in produzione (metriche, non stime)?
- Il limite va cambiato nel chart o nei values per ambiente? Chi approva?

## Cosa è simulato

Il consumo di memoria è artificiale e prevedibile (`dd` con un buffer della dimensione del batch). In un'applicazione reale crescono anche heap, cache e buffer di rete: per dimensionare servono le metriche di produzione.

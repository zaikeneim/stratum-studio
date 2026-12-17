# Keycloak Operator (alternativa gestita su Kubernetes)

Quando il cluster dispone del **Keycloak Operator** ufficiale (`k8s.keycloak.org/v2alpha1`), è possibile gestire istanze e realm dichiarativamente tramite le Custom Resource `Keycloak` e `KeycloakRealmImport` documentate su https://www.keycloak.org/operator/installation.

- Verificare la compatibilità tra versione dell'Operator e versione dell'immagine Keycloak.
- Creare separatamente i Secret `db-credentials` e TLS tramite External Secrets / Vault / cert-manager: mai committare credenziali in chiaro.
- Non esporre la porta management `9000` sull'Ingress pubblico.
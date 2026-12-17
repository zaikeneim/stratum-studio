# Immagine Docker Keycloak (__NAME__)

Template multi-stage per costruire un'immagine Keycloak ottimizzata su distribuzione Quarkus.

## Separazione Build-time vs Runtime

- **Build-time** (`kc.sh build` nello stage `builder`): `KC_DB=postgres`, `KC_HEALTH_ENABLED=true`, `KC_METRICS_ENABLED=true`, provider SPI in `/opt/keycloak/providers/` e temi in `/opt/keycloak/themes/`.
- **Runtime** (`kc.sh start --optimized`): `KC_HOSTNAME`, `KC_PROXY_HEADERS=xforwarded`, `KC_DB_URL`, credenziali database iniettate da Kubernetes Secret / Vault / Secret Manager (mai hardcoded nel Dockerfile).

## Sicurezza

- Non utilizzare `start-dev` in produzione.
- Fissare il digest SHA-256 dell'immagine base prima della promozione in produzione.
- Non esporre pubblicamente la porta di management `9000` (`/health/*`, `/metrics`).
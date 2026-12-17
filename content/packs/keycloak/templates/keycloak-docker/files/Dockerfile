# Keycloak custom production image (__NAME__)
# Build-time options are compiled in stage 1; runtime secrets are NEVER baked into the image.
# Verify the target Keycloak release tag and digest against https://quay.io/repository/keycloak/keycloak before production use.

FROM quay.io/keycloak/keycloak:26.2 AS builder

# Build-time configuration (baked into optimized Quarkus augmentation)
ENV KC_DB=postgres
ENV KC_HEALTH_ENABLED=true
ENV KC_METRICS_ENABLED=true
ENV KC_HTTP_RELATIVE_PATH=/

# Optional: uncomment to copy custom SPI providers (.jar) and custom themes into the image
# COPY providers/*.jar /opt/keycloak/providers/
# COPY themes/ /opt/keycloak/themes/

WORKDIR /opt/keycloak
RUN /opt/keycloak/bin/kc.sh build

FROM quay.io/keycloak/keycloak:26.2

COPY --from=builder /opt/keycloak/ /opt/keycloak/

# Non-root user provided by official Keycloak image
USER 1000

EXPOSE 8080 9000

# Runtime options (KC_HOSTNAME, KC_PROXY_HEADERS, KC_DB_URL, credentials via Secret/Vault)
# MUST be supplied at runtime. Never use "start-dev" in production.
ENTRYPOINT ["/opt/keycloak/bin/kc.sh"]
CMD ["start", "--optimized"]
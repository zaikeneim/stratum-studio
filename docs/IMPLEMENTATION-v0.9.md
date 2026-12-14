# v0.9 — Additional read-only connectors

Continue SPEC §8 after the completed v0.8 release. Keep all existing Discovery, inventory, keychain and audit flows.

## Invariants

- A connection belongs to exactly one workspace; credentials are held only in its OS keychain entry.
- Only explicit execution connects to an external environment. Every remote operation is a fixed read operation; no user-supplied query or command is accepted.
- HTTPS/TLS is required for credentials on remote hosts; unencrypted connections are allowed only on loopback for local laboratories. HTTP redirects never receive credentials.
- Persist only allowlisted metadata. Never store database records, broker message payloads, kubeconfigs, certificates, connection passwords or unfiltered API responses.
- Snapshots are written only after a successful complete read. Import is explicit, uses stable source references and existing revision-protected document saves, and preserves ownership, criticality and handwritten content.

## Delivery

1. Extend the existing connection model and form with AWS/EKS, Rancher, PostgreSQL, MongoDB and RabbitMQ.
2. AWS/EKS uses the user's AWS CLI profile and region, with fixed list/describe commands. Rancher and RabbitMQ reuse the existing audited GET transport with explicit endpoint allowlists and bounded pagination.
3. PostgreSQL and MongoDB use official Rust drivers, bundled with the application. PostgreSQL queries run inside a read-only transaction with a statement timeout; MongoDB runs only hello, buildInfo and dbStats. Read catalog/health metadata only.
4. Reuse keychain storage and add a common sanitized resource snapshot for the five connectors. Import resources through the existing inventory save path; display read failures without fabricating data.
5. Verify connection boundaries and sanitization in Rust, import preservation in frontend tests, real PostgreSQL/MongoDB in owned local Docker containers, and native Tauri flows for the HTTP connectors. AWS and Rancher account access is not available; distinguish API fixtures from real-service verification.
6. Update SPEC, prerequisites and verification notes. Commit the verified release; leave v1.0 packaging/signing work on its existing roadmap.

# Operational remediation — 2026-11-09

The monitoring collector now checks DHCP pool capacity/conflicts, wired AP uplink speed, enabled campaign worker heartbeats, and the certificate actually served by the public portal. It reuses the existing collector lease, metric history, operational log queue and Zabbix integration. It never resets clients, clears a conflict, changes RF settings or scans APs over SSH.

| Evidence | Sampling | Alert |
| --- | --- | --- |
| Router DHCP pools and leases | Two GETs per router per 5 minutes | Free capacity below 20%; each conflict address, including newly observed addresses |
| Wired AP uplink | Existing controller device collection | Speed below 1 Gbps; existing availability monitoring retains offline alerts |
| Enabled session/roaming/prewarm workers | Existing Redis statuses each collector cycle | Missing heartbeat, age above 120 seconds, failed or blocked work |
| Portal certificate | One TLS handshake per hour, 5 second timeout | Expiry below 30 days or unavailable expiry observation |

Warnings enter the existing monitor log queue and repeat at most once per condition every 15 minutes. Zabbix receives separate metrics and triggers when configured; operational logs still work when Zabbix is unavailable. Certificate expiry observation does not validate a peer chain, so expired certificates remain measurable; it sends no HTTP request or credentials. Application HTTPS validation remains enabled. Missing counters and failed source reads never publish healthy capacity or zero conflicts. Low-frequency operational targets only receive triggers for metrics they actually supply, avoiding inherited 120 second availability alarms on hourly certificate observations.

`PORTAL_PUBLIC_URL` enables the certificate check. `CAMPAIGN_HOTSPOT_ENABLED=true` enables session and roaming heartbeat checks; `UNIFI_ROAMING_PREWARM_ENABLED=true` additionally enables prewarm checks. There is no separate timer or AP inventory loop.

## Verified live observations

At 11:34 UTC the DHCP pool had 676 of 919 addresses free (73.6%). Three quarantined conflict leases shared source MAC `8a:a6:3a:13:b4:ad`: `192.168.0.103`, `192.168.3.161`, and newly observed `192.168.3.187`. The client was absent from the controller station table and the first two ARP entries were failed. This does not establish that those addresses are safe to reallocate. Preserve their conflict quarantine; inspect the source client and upstream switching before considering an address-specific release.

At 11:39 UTC a pinned, authenticated, read-only SSH check on T3 - 305 (`192.168.0.42`, AP MAC `a4:f8:ff:30:62:8e`) found auto-negotiation enabled. The AP advertised 10/100/1000/2500 Mbps, while its link partner advertised only 10/100 Mbps. The link was 100 Mbps full duplex with six RX errors. Controller LLDP identified upstream MAC `d0:ea:11:d8:52:50`, port 1; that upstream device was absent from the managed controller device list. Inspect that port's configured speed, PoE injector and cable run. A forced AP speed cannot create unsupported partner modes and risks losing the link. No port or link state was changed.

The publicly served certificate validated successfully and expires on 2027-05-15 at 23:59:59 UTC (GeoTrust TLS RSA CA G1). Caddy uses an operator-managed static certificate. Monitoring makes expiry actionable; renewal still requires the certificate issuer's actual account or renewal mechanism. Replace the full chain and matching private key atomically, validate Caddy configuration, reload the proxy, and verify the served certificate. No renewal credential was discovered or invented.

## Source changes to deploy

MinIO API port 9000 and console 9001 bind to `127.0.0.1` in `docker-compose.yml`. On 2026-11-09 a read-only database inventory covered two campaigns, four templates (three published) and nineteen template revisions: none contained a direct port-9000 URL. Published assets use `/api/media/` or object references rendered to that route. The app accesses MinIO on loopback; the public media handler performs S3 reads on the server. Operators can forward the console through the existing server Tailscale SSH path, for example `ssh -L 9001:127.0.0.1:9001 <existing-server-login>`. Volumes, images and credentials are unchanged by these port bindings.

After recreating MinIO, verify its local health endpoint, a representative published portal image/video through HTTPS `/api/media/`, and console forwarding. Check that neither 9000 nor 9001 listens on the LAN. Application ports 3000/3001 have a separate loopback binding change and remain reachable to the local Caddy proxy.

## Management network isolation

The router HTTP service currently exposes REST/WebFig to the LAN /22 and an RFC1918 Docker range. A private, reviewable plan narrows only that service to the two observed management sources `192.168.1.253/32` and `192.168.0.253/32`; it includes expected current state and exact rollback state. SSH and WinBox ACLs remain unchanged until operator source identities are confirmed. The live server route to the router uses source `192.168.1.253`; its Tailscale address is `100.122.50.90`. Confirm the existing Tailscale SSH hop and establish timed rollback before applying any router ACL. The plan was subsequently applied and read back on2026-11-09 with an independent rollback guard; see the deployment follow-up below. MikroTik documents the service `address` property as the permitted source prefixes and REST `PATCH` as the update method ([IP services](https://help.mikrotik.com/docs/spaces/ROS/pages/103841820/Services), [REST API](https://help.mikrotik.com/docs/spaces/ROS/pages/47579162/REST%2BAPI)).

The guest network and management network currently share physical infrastructure/subnet. Full isolation requires an explicit VLAN and switch/AP uplink migration with a verified operator path. A router forward rule cannot isolate peers on the same bridge. Restricting server-local admin listeners and router service sources reduces exposure while that physical migration is planned.

## Historical session alerts

`classifyObsoleteSession` is a reporting-only helper. It marks a row historical only when it is at least a day old, the campaign is absent, its scope is not owned, and fresh source evidence confirms no station or native grant relevance. It retains a separate `cleanupPending` flag for AP cache obligations. Missing evidence keeps the row current or unverified. The helper performs no database mutation and is not automatically wired into expiry processing; worker integration requires current scope and source evidence. Existing rows are preserved.

Private investigation artifacts are under `.tmp/operations-remediation-20261109/` (directory mode 0700). They contain bounded read-only evidence and the prepared router ACL plan; do not publish raw controller settings or credential material.

## Deployment follow-up

On 2026-11-09 the MinIO and application loopback bindings were applied and verified: ports3000/3001/5432/6379/9000/9001 accept local connections and reject the server LAN address. Published WebP/JPEG assets still return200 through `/api/media/`; MinIO health is200. The reviewed router WWW ACL was applied, read back and checked through the application path; an independent180-second rollback guard exited after verification without reverting. SSH/WinBox and DHCP remain unchanged. See `rolling-reset-production-2026-11-09.md` for deployment evidence and remaining MFA/VLAN/management-TLS/hardware work.

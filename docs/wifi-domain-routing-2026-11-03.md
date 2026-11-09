# wifi.nxbctqg.net HTTPS routing

## Observed, read only

DNS A is `103.238.68.47`, also the server's current public egress IP.
Authoritative DNS is ZoneDNS (`ns1` through `ns4.zonedns.vn`).
ROUTER 1 (`192.168.0.2`) owns this public `/32` on `pppoe-out1`.
Its LAN gateway is `192.168.0.1/22`, and the application server is
`192.168.1.253` on that LAN. The server uses gateway `192.168.0.1`.

Router NAT currently has only the LAN-to-PPPoE masquerade. No destination NAT
or hairpin rules exist. Forward filtering ends with a default deny. HTTP 80
from this LAN to the public address reaches RouterOS, whose web service is
restricted to private address ranges; this LAN test does not establish WAN
exposure. Router HTTPS is disabled. Public-address TCP 443 currently refuses
connections from the server.

The server listens on `192.168.1.253:80` for the UniFi entry redirect,
`:3000` for frontend, and `:3001` for backend. There is no HTTPS listener.
The existing `solutionai.com.vn` Cloudflare tunnel remains active. Its
remotely managed token does not provide local DNS/account configuration;
no local account credentials for adding the new hostname were found.

## HTTPS proxy

`compose.wifi-domain.yml` adds an independent Caddy 2.11.7 container pinned
to the inspected image digest. It listens on HTTPS 443 and proxies the
whole hostname to `127.0.0.1:3000`, including `/api/monitor/health` and media.
Frontend continues to forward API requests to backend. Automatic redirect
listeners and HTTP ACME validation are disabled, preserving the UniFi port
80 listener. Certificates use TLS-ALPN validation over public TCP 443;
that route must remain reachable for renewal. Certificate data persists
in a dedicated Docker volume. Caddy's admin API is disabled.

Compose validation and isolated `caddy validate` both passed. The proxy was
started after explicit user approval of the three router rules below.

## Router rules — explicitly approved and applied

These additions enable WAN and same-LAN clients to use the existing public
DNS record. The unique final drop was verified as internal ID `*D` before
applying; the accept rule was inserted immediately before that ID.
Do not edit DHCP, PPPoE, bridge, or interface configuration.

```routeros
/ip firewall nat add chain=dstnat protocol=tcp dst-address=103.238.68.47 dst-port=443 action=dst-nat to-addresses=192.168.1.253 to-ports=443 comment="NXB: wifi domain HTTPS dstnat"
/ip firewall nat add chain=srcnat src-address=192.168.0.0/22 dst-address=192.168.1.253 protocol=tcp dst-port=443 out-interface=bridge action=masquerade comment="NXB: wifi domain HTTPS hairpin"
/ip firewall filter add chain=forward action=accept connection-nat-state=dstnat protocol=tcp dst-address=192.168.1.253 dst-port=443 place-before=[find where comment="NXB: forward default deny"] comment="NXB: wifi domain HTTPS forward"
```

The broad destination interface match intentionally covers both WAN and
LAN access to this exact public IP and TCP port. Hairpin source NAT is
necessary because clients and origin share the LAN; otherwise return
traffic bypasses the router's destination NAT mapping. These rules do not
forward HTTP 80 or application/database ports.

Rollback only these additions by their unique comments:

```routeros
/ip firewall filter remove [find where comment="NXB: wifi domain HTTPS forward"]
/ip firewall nat remove [find where comment="NXB: wifi domain HTTPS hairpin"]
/ip firewall nat remove [find where comment="NXB: wifi domain HTTPS dstnat"]
```

## Activation and verification

```bash
docker compose -f compose.wifi-domain.yml up -d
docker compose -f compose.wifi-domain.yml logs --tail=50 wifi-domain-proxy
curl --fail --show-error https://wifi.nxbctqg.net/api/monitor/health
curl --fail --show-error --head https://wifi.nxbctqg.net/admin
```

First verify a trusted certificate and backend health, including from a
network outside this LAN. Only then switch application runtime domain,
UniFi entry redirect, and campaign portal settings. Keep the old tunnel
available during verification. Stop only the new proxy to undo it:
`docker compose -f compose.wifi-domain.yml down` (preserve its data volumes).

At `2026-11-03 07:00:44 UTC`, trusted HTTPS health returned HTTP 200 with
`status:ok` and `mode:backend`; `/admin` returned HTTP/2 200 through Caddy.
The certificate issuer is Let's Encrypt YE1, SAN `wifi.nxbctqg.net`, valid
from `2026-11-03 06:02:03 UTC` through `2027-02-01 06:02:02 UTC`.
Successful TLS-ALPN challenges from multiple external ACME validators
confirmed inbound public TCP443 routing before certificate issuance.
Caddy was running with zero restarts. Existing Cloudflare-domain health
and local UniFi-entry `/health` also returned HTTP 200.

Readback found exactly one rule per owned comment, valid hairpin NAT,
and the new forward accept immediately before the unchanged final deny.
No other router rules or DHCP, PPPoE, bridge, or interface settings were
modified. Relevant before/after snapshots are under private directory
`.tmp/wifi-domain-infra` (0700; snapshot files 0600). Application runtime
origin and UniFi portal migration were completed after this TLS verification.
See [the application deployment report](ssid-portal-domain-2026-11-03.md)
for the final image, hostname cutover, preauthentication and test results.

References: [Caddy TLS issuer options](https://caddyserver.com/docs/caddyfile/directives/tls)
and [automatic HTTPS options](https://caddyserver.com/docs/caddyfile/options#auto-https).

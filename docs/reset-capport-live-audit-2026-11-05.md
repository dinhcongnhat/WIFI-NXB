# Reset and CAPPORT production audit — 5 November 2026

Read-only observations at 10:02–10:04 UTC (17:02–17:04 Vietnam). No authorization/revocation, kick, AP cache deletion, router change, host-pin write or T11 RF change was performed. API login created an authenticated read session. Temporary audit programs were removed from the backend afterward. Private evidence is under `.tmp/reset-capport-20261105/` (directory 0700, files 0600); raw credentials, cookies and full AP configuration are excluded from this report.

## Installed UniFi API, established from this installation

Authenticated `GET /api/s/default/stat/sysinfo` returns Network **10.6.109**, build **atag_10.6.109_36013**, timezone `Asia/Saigon`. The configured default connection is `https://100.122.50.90:8443`; the local controller is on server `192.168.1.253`.

The installed `/usr/lib/unifi/lib/internal/internal-dependencies.jar` contains:

| Class entry | Evidence |
|---|---|
| `com/ubnt/net/d/a/n/fjCmwuxWyFDHeILC.class` | `/v1/sites/{siteId}` |
| `com/ubnt/net/d/a/b/a/aoUDgXMlCqEvTSIrOtq.class` | `/clients/{clientId}/actions`, Spring `PostMapping`, description “Execute Client Action” |
| `com/ubnt/net/d/a/b/b/a/QdjEeOBh.class` | JSON action discriminator; `AUTHORIZE_GUEST_ACCESS`, **`UNAUTHORIZE_GUEST_ACCESS`** |
| `com/ubnt/net/d/b/PfwtrEhZ.class` | `/integration/v1/sites/{siteId}/**` security pattern |
| `com/ubnt/service/devmgr/HbbPiWRMjwyCNlRKri.class` | `authorize-guest`, `unauthorize-guest`, guest authorization service |

Thus this actual release includes the integration client-action revoke name `UNAUTHORIZE_GUEST_ACCESS`, under the installation's integration API route. This is installed-code evidence, **not a successful live integration revoke test**. API-key scope, connected-client UUID mapping, response shape and operational effect must still be validated before changing the production adapter. A MAC must not be substituted for its integration client UUID, nor the legacy `default` site slug assumed to be the integration site UUID.

The deployed application currently uses the legacy `POST /api/s/{site}/cmd/stamgr` with `{cmd:'unauthorize-guest',mac}` (`src/lib/unifi.ts:848`), not that integration action. Installed JAR `com/ubnt/ace/api/vFiJoQiuQjMZUx.class` contains the `stamgr` dispatcher name; `com/ubnt/service/devmgr/HbbPiWRMjwyCNlRKri.class` contains `unauthorize-guest`, `kick-sta` and `api.err.UnknownStation` in the same device-manager handler. This corroborates the currently used legacy path; no integration migration is necessary merely to obtain the revoke operation. No revoke request was issued during this audit. Safe extracted evidence: `jar-api-evidence.json`; copied installed JARs are private evidence.

## Work-session reset and native state

NXBST-2026 policy has work sessions enabled; code boundaries are **13:00 and 00:59 Asia/Ho_Chi_Minh** (`campaign-session-policy.ts:25–41`), corresponding to 06:00 and 17:59 UTC. Native timeout is rounded up to whole minutes; the worker owns the exact cutoff. WIFI PHÒNG HỌP retains its separate existing session policy. A native expiry up to 59 seconds after the work-session cutoff is compatible with that rounding, and is not independently proof that the worker revoked at the boundary.

At 10:04:29 UTC the default site's persisted state was:

| SSID | Active | Waiting | Revoked | Active non-exempt sessions authorized before today's 13:00 | Expired active non-exempt sessions |
|---|---:|---:|---:|---:|---:|
| NXBST-2026 | 127 | 84 | 43 | 0 | 0 |
| WIFI PHÒNG HỌP | 58 | 28 | 16 | 0 | 0 |

This establishes no surviving old active non-exempt NXBST application session in the sampled database. It does **not** prove all native forwarding stopped exactly at 13:00, or that endpoint captive assistants reopened. `stat/guest` contained 533 historical/current records at 10:02 and 350 expired historical records at the second read. Count current grants by MAC and expiry; presence of a historical grant row alone does not mean current access.

Fresh pinned SSH reads used only `mca-dump` and `ipset list guest_authorized_mac` and projected the relevant station fields:

| Client | AP | App/controller/native result |
|---|---|---|
| `32:68:e2:f8:34:f4` | T5-501-2 | App revoked; controller unauthorized; AP station unauthorized; absent from native authorized set; expired guest grant. Still associated on `rai0`, uptime about 13,508 s. |
| `78:2b:46:df:d4:ff` | T5 - 502 | App revoked; controller unauthorized; AP station unauthorized; absent from native authorized set; expired guest grant. Still associated on `rai1`, uptime about 13,311 s. |
| `b4:8c:9d:17:60:8f` | T9 - 907 | Active session authorized after 13:00; controller/AP authorized; native set contains MAC. Current grant ends at 17:59:04 UTC versus app deadline 17:59:00. Old pre13:00 grant is expired. |
| `0a:ac:c1:00:16:f8` | T7 - 705 | Transition during audit: initial controller snapshot unauthorized/app revoked, later AP authorized/member. Follow-up controller and DB show new active authorization at 10:02:34.863 UTC and current grant at 10:02:34; old grant expired. This is live user reauthorization between reads, not evidence of an unexplained stale grant. |

AP firmware sampled: **8.0.76.16823**. The two unauthorized associated examples demonstrate that revoked Internet access and physical association are different states. Their current association began after 13:00, so these samples alone do not establish a missed original boundary deauth.

At 10:02:21 Redis `campaign-session:status` was `needs-attention`, waiting 6, blocked 11, failed 1, reconnect failure 1, deferred 152. At 10:04:27 it remained `needs-attention`, waiting 7, blocked 11, failed 0, deferred 149. These are per-tick worker counters, not database totals. Persisted default-site waiting records total 112 across the two SSIDs; they retain 4–6 APs in `cachePending`. `campaign-hotspot:status` remains `needs-attention` with blockedOwnership 1, siteReady default true and zero DNS/setup failures. Roaming reports healthy but had pending 1 in the latter tick. Evidence: `live.json`, `live-later.json`, `ap.json`.

The saved 13:00-window backend log (`backend-1300.log`, 05:58–06:15 UTC) records server startup at 05:58:47 and portal authorizations/pending responses after 06:01, with several HTTP 502 outcomes. It contains no per-client native-revoke/deauth receipt at 06:00. Therefore exact boundary-wide enforcement cannot be reconstructed from this log alone. There is no new synthetic Reset test in this read-only audit.

## Existing UnknownStation fallback

`unifi-guest-reconnect.ts:29–44` falls back only on exact controller `api.err.UnknownStation`. `ap-ssh.ts:50–67` then validates AP identity, existing pinned SSH host key, unique MAC/VAP association, matching guest WLAN and BSSID/SSID/control socket, and native unauthorized station state before one-MAC `hostapd_cli ... deauthenticate`. The reconnect caller subsequently requires absence or a lower association uptime. This is implemented behavior, not proof every production reconnect succeeded.

Existing recorded production validation `.tmp/portal-stability-20261105/expiry-diagnostic-result.json`, at **05:38:29.663 UTC**, reports `kickError: api.err.UnknownStation`, duration 1620 ms, `deadlineUnchanged: true`, result waiting and persisted afterState revoked. Waiting reflects remaining cache work. That evidence predates 13:00 and does not replace a boundary test. This audit did not execute that diagnostic again.

## Actual MikroTik gateway and identity path

Read-only SSH to configured default management host `192.168.0.2` establishes **CCR2004-16G-2S+, RouterOS 7.24.5 stable**, build time 2026-09-29. The same router owns LAN gateway **192.168.0.1/22**, management address `192.168.0.2/22` and temporary recovery address `192.168.1.1/22` on bridge, and public `103.238.68.47/32` on PPPoE.

- DHCP server `dhcp-lan`, bridge, 8-hour leases; network `192.168.0.0/22`, gateway and DNS `192.168.0.1`. Network `dhcp-option` is empty.
- The only configured DHCP custom option is **43**, `nxb-unifi-controller-43`, bytes `0104c0a801fd`, force yes, option set `nxb-unifi-discovery`. This is UniFi controller discovery, not CAPPORT. **No option 114 exists.** Read individual lease/vendor matching before assuming option43 is delivered to every client.
- Router DNS allows LAN queries, upstreams 1.1.1.1/8.8.8.8; only static entry is `unifi` → `192.168.1.253`. There is **no split DNS record for the portal hostname**.
- NAT includes WAN masquerade, public TCP443 destination NAT `103.238.68.47` → `192.168.1.253:443`, and **LAN/22 → server:443 out bridge masquerade**. Filter allows this destination-NAT flow. Consequently a LAN client using the public portal address traverses hairpin SNAT; the server sees a router source address, not that client's original LAN address. The exact selected router source address was not packet-captured.
- MikroTik HotSpot `wmk-marketing` on bridge is **disabled**. Its saved HTTP/HTTPS walled-garden entries do not enforce the current UniFi guest policy; AP guest enforcement is the relevant preauthorization path.

**Current public hairpin source IP is unsuitable as a unique CAPPORT client identity.** A reverse proxy cannot reconstruct source IP erased upstream by NAT. For an IP-based CAPPORT endpoint, split DNS/direct LAN routing plus a trusted proxy chain must first preserve the client address, or identity must instead use an independently authenticated per-client mechanism. Do not trust arbitrary forwarded headers or caller-supplied MAC/IP. The existing masquerade rule also matches routed LAN traffic to server443, so a future distinct routed guest subnet must be checked against the actual rule/path too.

No DNS, DHCP, firewall, hotspot, AP or RF configuration was changed. DHCP option114 and split DNS remain proposed configuration work requiring an approved concrete plan, not completed installation.

## Exact RouterOS 7 read-only checklist

Run against `192.168.0.2`; the first command verifies the actual version. Never export with `show-sensitive`.

```routeros
/system resource print
/ip address print detail without-paging
/ip dhcp-server print detail without-paging
/ip dhcp-server network print detail without-paging
/ip dhcp-server option print detail without-paging
/ip dhcp-server option sets print detail without-paging
/ip dhcp-server matcher print detail without-paging
/ip dhcp-server lease print detail without-paging where address=192.168.2.252
/ip dns print
/ip dns static print detail without-paging
/ip dns cache print detail without-paging where name="wifi.nxbctqg.net"
/ip firewall nat print detail without-paging
/ip firewall nat print stats without-paging
/ip firewall filter print detail without-paging
/ip firewall filter print stats without-paging
/ip hotspot print detail without-paging
/ip hotspot profile print detail without-paging
/ip hotspot walled-garden print detail without-paging
/ip hotspot walled-garden ip print detail without-paging
/ip route print detail without-paging where dst-address=0.0.0.0/0
/ip firewall connection print detail without-paging where dst-address~"103.238.68.47:443"
```

The baseline sections above were executed and captured in `router.json`; matcher, individual lease, DNS cache, counters and conntrack lines are additional read-only corroboration commands. Conntrack can expose client metadata: retain output privately and project only the specific flow when sharing. Packet capture and endpoint popup/Auto-Join testing were not performed.

## DHCP REST transport verification

A subsequent read-only integration check confirmed the saved default MikroTik connection is `http://192.168.0.2` (HTTP port 80), with no `config.transport` override and `allowInsecure: true`. It is not an SSH-only connection. Authenticated `GET /rest/ip/dhcp-server/lease` with a field projection returned HTTP 200, JSON array of 474 rows, 469 bound. Therefore the current saved connection supports the native REST DHCP evidence reader. Only aggregate counts were printed, credentials stayed in memory, and the temporary backend check program was removed. Evidence: `rest-check.jsonl`.

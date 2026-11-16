# Campaign destination preauthorization

The backend campaign hotspot worker now reconciles campaign redirect destinations into UniFi `guest_access.allowed_subnet_N` entries. This uses the existing UniFi guest access enforcement path. It does not change the MikroTik router, DHCP configuration, firewall networks, or client authorization API.

The worker selects campaigns only after guest WLAN ownership has been persisted and the controller confirms the owned WLAN is a guest network. Existing campaign site, publication, enabled/open WLAN, schedule, and ambiguity checks still apply. It prepares the legacy `redirectUrl` when no policy is enabled, or every configured target in `redirectPolicy` (up to three targets), so schedule boundaries do not wait for another reconciliation pass. It runs in the existing backend worker, outside a guest's connect request.

**Scope:** UniFi's guest access preauthorization list applies to the whole site. Although destinations are acquired only from active owned campaign WLANs, other guest WLANs in that site can also reach these hosts before login. A destination requiring isolation from other guests needs a separate site or a different enforcement mechanism.

## Restrictions

- Exact HTTP/HTTPS destination hostnames only; no wildcard, subnet, IP literal, credential-bearing URL, unusual port, local hostname, captive probe host (or its parent domain), portal hostname, known controller origin, or admin/router/controller hostname.
- At most 24 distinct destination hosts per site. Existing entries are preserved, including portal domain/IP entries and manually maintained destinations. A full 64-slot controller list fails without a partial controller update.
- DNS validation rejects private, loopback, link-local, multicast, documentation, transition and reserved addresses. It requires at least one public answer and rejects mixed public/private answers. IPv6 validation deliberately accepts a conservative subset of global unicast space.
- DNS lookup has a two-second bound per hostname. Failed validation/readback retries on a later worker tick; it is never added to the guest click path.
- Resolved destination IP addresses are **not** added. A shared CDN IP allowance could open unrelated services. Linked assets, redirects to other hosts, APIs, embedded video, third-party login, and CDN domains are not crawled or automatically expanded.

## Ownership and recovery

Durable ownership lives in `SystemSetting` under `campaignHotspot:destinationDomains:<connectionId>:<site>`, separately from portal address ownership. Before a controller mutation the worker stores both the previous and proposed exact slot values. It checks the renewable hotspot lease, detects settings drift before writing, verifies controller readback, and then compacts ownership. An ambiguous controller timeout remains retryable after restart.

Retirement removes only a previously owned slot that still has its recorded value. Manual edits and preexisting identical rules remain independently owned. Cleanup remains eligible even after the last owned WLAN has been restored, so a transient cleanup failure can retry on later ticks. As with any controller API without compare-and-swap, an external administrator editing the same slot between the final drift check and the controller write is a residual race; avoid concurrent manual edits during reconciliation.

The hotspot worker heartbeat includes `destinationReady` by site and `destinationSyncFailures`. Destination errors mark the worker as needing attention but do not turn a successfully prepared guest WLAN into an authorization failure. These fields report controller configuration readback, not proof that every AP has applied its config or that a complete external website loaded.

Preauthorization can make the explicit destination hostname reachable while AP guest forwarding catches up. It cannot remove AP authorization propagation latency, prove client Internet access, or guarantee page speed when a page depends on other domains. Real-device acceptance remains required for destination load time, captive-browser behavior, and AP application of FQDN allowances. Production deployment and controller readback are recorded in `docs/portal-redirect-performance-2026-11-10.md`; these checks do not replace real-device acceptance.

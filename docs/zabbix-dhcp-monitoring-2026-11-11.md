# Zabbix and DHCP review — 2026-11-11

## Findings from live telemetry

- Zabbix 7.0.32 has 98 hosts in the WiFi Marketing group and zero unsupported items at review time.
- The latest DHCP server sample recorded 0 conflicting leases, 699 free addresses (76.06% of the pool), DHCP Alert enabled, and 0 unknown DHCP servers.
- Several bridge devices have no DHCP server. Their conflict metric is therefore `not-applicable`; they must not be provisioned as empty Zabbix hosts or reported as DHCP-server outages.
- Four DHCP service hosts failed provisioning because Zabbix rejects duplicate visible names such as “DHCP server alerts”, even when their technical host keys differ. A direct API reproduction returned the duplicate-name reason.
- The application host's `vm.memory.size[pused]` item measures the Agent2 container's memory limit rather than the host's RAM. This created a false active 80% memory problem. The host's `/hostfs/proc/meminfo` reports 24,534,200 kB total and 13,699,888 kB available (about 44.2% used).
- The other active Zabbix problem is AP `T3 - 305` at 100 Mbps uplink. The AP remains reachable. This is a physical link negotiation fault requiring cable, PoE port, and switch-port checks; do not force gigabit in software.
- The collector reports that no remote syslog records are configured. Syslog remains loopback-only; do not expose the unauthenticated UDP/TCP listener to the shared guest LAN. Enable TLS or an explicit management-address allowlist after confirming the management interface and device sources.

## Changes applied

- DHCP conflict collection now runs only on devices hosting an enabled DHCP server. DHCP Alert coverage is measured separately. Empty `not-applicable` observations no longer create Zabbix hosts.
- New Zabbix host display names include a stable key-derived suffix, so repeated service labels cannot collide.
- Host RAM monitoring now uses `vfs.file.contents[/hostfs/proc/meminfo]` as a master item and a dependent item that calculates `(MemTotal - MemAvailable) / MemTotal`. CPU, disk, uptime, and Agent2 availability remain separate measures.
- Resource alerts require fresh samples; historical missing data is presented as stale/degraded rather than a current device outage.

## Follow-up for full monitoring coverage

1. Check and replace the patch cable or PoE/switch port for `T3 - 305`, then verify the negotiated link is 1 Gbps and the alert clears.
2. Enable authenticated TLS syslog from approved management devices; retain source allowlisting and firewall restrictions.
3. Add SNMPv3 for switches/APs to monitor interface errors/discards, PoE state, radio retries, client count, and WAN/LAN utilization.
4. Add portal synthetic checks for CAPPORT discovery, grant latency percentiles, post-grant DNS/HTTPS reachability, and the 13:30 reset path.
5. Reconcile historical monitoring targets against current controller inventory, then archive retired devices with an audit trail rather than deleting records or treating stale imports as live outages.

## Validation

- `tests/monitor-*.test.ts`: 14 files, 86 tests passed.
- `tsc --noEmit`: passed.
- `git diff --check`: passed.
- Zabbix API: 98 managed hosts, 0 unsupported items; two active problems before the corrected RAM template is collected: false host-memory warning and the physical 100 Mbps T3-305 uplink.
- Live DHCP samples: 0 conflicts; current pool and DHCP Alert metrics are present.

## Follow-up verification

The RAM master/dependent items are supported and now report about 44% host usage. Existing RAM trigger expressions were migrated to `host.memory.percent`; the false active memory problems cleared. Trigger reconciliation now updates expressions as well as creating missing triggers.

Pinned SSH reads of T6 took 3381 ms for five read-only commands, exceeding the previous shared 3000 ms budget; T2 took 829 ms. The collector budget was raised to 10000 ms with regression coverage. This preserves host-key pinning and the background concurrency limits; no switch configuration or client access changes are involved.

Trigger readback now requests expanded expressions before comparing them; Zabbix returns function IDs by default, so comparing those IDs to source expressions caused redundant updates. Regression coverage verifies unchanged triggers are not rewritten. See the official [Zabbix trigger.get API](https://www.zabbix.com/documentation/7.0/en/manual/api/reference/trigger/get). The final production image is `reset1330-final2-20261111`; 91 combined monitoring/schedule tests passed.

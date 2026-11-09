# Live old-domain audit

Read-only audit after `wifi.nxbctqg.net` HTTPS activation. No database,
controller, or router changes were made during this audit.

## Application records

| Model | Rows inspected | Old-domain references |
|---|---:|---:|
| Templates | 2 | 0 |
| Template revisions | 5 | 0 |
| Campaigns | 1 | 0 |
| Announcements | 5 | 0 |
| Attendance sessions | 0 | 0 |
| Network connections | 6 | 0 |
| System settings | 54 | 2 ownership records |

Inspection recursively checked string values and reported field paths;
credentials were excluded from reporting. The two matching settings are
portal-address ownership records for UniFi connection
`6078932a-0d7c-4335-82e7-3f8fee087b36`: the obsolete site `m5npy6bn`
and the explicit `default:archive:solutionai.com.vn` record. The current
default-site ownership record already names `wifi.nxbctqg.net` and owns
`allowed_subnet_6=103.238.68.47/32`. Preserve archived history.

There are no campaign, template, media-link, or provider-origin URL fields
requiring database replacement in the inspected records. The external
homepage `www.nxbctqg.org.vn` must remain unchanged.

## UniFi controller

The controller lists only site `default`. Both configured WLANs have no
old-domain string fields. Guest access is enabled with custom portal IP
`192.168.1.253`.

| Preauthorization field | Current value | Proposed action |
|---|---|---|
| `allowed_subnet_1` | `192.168.1.253/32` | Preserve |
| `allowed_subnet_2` | `solutionai.com.vn` | Remove after new portal verification |
| `allowed_subnet_3` | `104.21.51.90/32` | Remove owned old-origin address |
| `allowed_subnet_4` | `172.67.177.252/32` | Remove owned old-origin address |
| `allowed_subnet_5` | `wifi.nxbctqg.net` | Preserve |
| `allowed_subnet_6` | `103.238.68.47/32` | Preserve |

Cleanup must read back these exact values before changing only the three
old slots. The two old IP slots match the archived ownership record.

## MikroTik portal resources

ROUTER 1 has disabled Hotspot server `wmk-marketing`, using profile
`wmk-hsprof` and directory `hotspot`. The active-use HTML resource
`hotspot/login.html` contains four old-domain references: RouterOS Location
header, HTML refresh, JavaScript redirect, and fallback link. Replace only
the exact hostname in that file, preserving all captive portal variables,
query parameters, and other HTML.

Two portal allow rules still name the old hostname:

- `/ip hotspot walled-garden`: comment `WMK: portal HTTP`, server
  `wmk-marketing`, destination host `solutionai.com.vn`.
- `/ip hotspot walled-garden ip`: comment `WMK: portal HTTPS`, server
  `wmk-marketing`, destination host `solutionai.com.vn`, TCP443.

Update only their `dst-host` to `wifi.nxbctqg.net`; leave the Hotspot server
disabled. Do not change profiles, DHCP, PPPoE, bridges, interfaces, or the
three independently approved HTTPS NAT/firewall rules.

Router files also contain old strings in historical `.rsc`/`.backup`
snapshots and the staged `wmk-hotspot-only-staged.rsc`; preserve these
artifacts and do not execute them. No other live router file was found
containing the old hostname.

## Authorized cleanup completed

After coordination with the application migration, the three old UniFi
preauthorization values were cleared under the shared renewable
`campaign-hotspot:lock` lease. The controller asynchronously compacted
the remaining slots: `allowed_subnet_1=192.168.1.253/32`,
`allowed_subnet_2=wifi.nxbctqg.net`, and
`allowed_subnet_3=103.238.68.47/32`. Portal authentication, custom IP,
and enabled state were preserved. The current default-site ownership
record was repaired under the same lease to track slot 3. Archived
ownership records were preserved.

The MARKETING AP (`a4:f8:ff:30:63:69`, `192.168.2.57`) confirms
`103.238.68.47` belongs to its `guest_pre_allow` IP set. The room AP is
not a guest WLAN target and was not changed. No AP configuration writes
or client disconnects were performed.

On ROUTER 1, comparison with the private before snapshot confirms that
the only `hotspot/login.html` content change was replacing the exact
hostname four times. Both owned WMK portal walled-garden rules now use
the new hostname. The file and these rules contain zero old-domain
references. The `wmk-marketing` Hotspot server remains disabled. No
other router settings, historical files, or backups were changed.

Post-cleanup new-domain backend health and local UniFi entry health
both returned HTTP 200. Raw controller and relevant router snapshots
are stored only under `.tmp/wifi-domain-infra`, with directory mode
0700 and private snapshot files.

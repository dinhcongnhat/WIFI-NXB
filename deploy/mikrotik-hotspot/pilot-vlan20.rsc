# ROUTER 1 (CCR2004 192.168.0.2) — MikroTik Hotspot pilot on VLAN 20.
# Additive only: does not modify any existing rule, DHCP server, pool or the
# disabled legacy hotspot `wmk-marketing`. Every object carries the comment
# prefix "NXB: VLAN20 pilot" so pilot-vlan20-rollback.rsc removes exactly these.
# Before running: /export file=router1-before-vlan20 ; /system backup save name=router1-before-vlan20
:if ([:len [/interface vlan find where name="vlan20-guest"]] > 0) do={ :error "vlan20-guest already exists; inspect before re-running" }
:if ([:len [/ip address find where address~"^192\\.168\\.(1[6-9]|2[0-3])\\."]] > 0) do={ :error "192.168.16.0/21 already in use" }

# L3: VLAN 20 on the existing bridge (switches pass tags: vlan-filtering=no, proven by VLAN 11).
/interface vlan add name=vlan20-guest vlan-id=20 interface=bridge comment="NXB: VLAN20 pilot guest"
/ip address add address=192.168.16.1/21 interface=vlan20-guest comment="NXB: VLAN20 pilot gateway"

# DHCP: ~2000 addresses, 4h lease, CAPPORT option 114 (same URL as today).
/ip pool add name=pool-guest ranges=192.168.16.10-192.168.23.250 comment="NXB: VLAN20 pilot pool"
/ip dhcp-server add name=dhcp-guest interface=vlan20-guest address-pool=pool-guest lease-time=4h comment="NXB: VLAN20 pilot DHCP"
/ip dhcp-server network add address=192.168.16.0/21 gateway=192.168.16.1 dns-server=192.168.16.1 dhcp-option=nxb-capport-114 comment="NXB: VLAN20 pilot network"

# Firewall input: DHCP + DNS from VLAN 20 only (hotspot adds its own dynamic hs-input rules).
/ip firewall filter add chain=input action=accept protocol=udp in-interface=vlan20-guest dst-port=67 comment="NXB: VLAN20 pilot DHCP" place-before=[find comment="NXB: input default deny"]
/ip firewall filter add chain=input action=accept protocol=udp src-address=192.168.16.0/21 in-interface=vlan20-guest dst-port=53 comment="NXB: VLAN20 pilot DNS UDP" place-before=[find comment="NXB: input default deny"]
/ip firewall filter add chain=input action=accept protocol=tcp src-address=192.168.16.0/21 in-interface=vlan20-guest dst-port=53 comment="NXB: VLAN20 pilot DNS TCP" place-before=[find comment="NXB: input default deny"]

# Firewall forward: guest traffic is accepted BEFORE the FastTrack rule so it is never
# fasttracked; otherwise established flows would bypass hotspot after a Reset/revoke.
/ip firewall filter add chain=forward action=accept connection-state=established,related src-address=192.168.16.0/21 comment="NXB: VLAN20 pilot no-fasttrack out" place-before=[find comment="NXB: fasttrack Internet"]
/ip firewall filter add chain=forward action=accept connection-state=established,related dst-address=192.168.16.0/21 comment="NXB: VLAN20 pilot no-fasttrack in" place-before=[find comment="NXB: fasttrack Internet"]
/ip firewall filter add chain=forward action=accept src-address=192.168.16.0/21 in-interface=vlan20-guest out-interface=pppoe-out1 comment="NXB: VLAN20 pilot to Internet" place-before=[find comment="NXB: forward default deny"]
/ip firewall filter add chain=forward action=accept protocol=tcp src-address=192.168.16.0/21 dst-address=192.168.1.253 in-interface=vlan20-guest dst-port=80,443 comment="NXB: VLAN20 pilot to portal" place-before=[find comment="NXB: forward default deny"]
# Everything else from VLAN 20 (LAN, VLAN 11, management) hits "NXB: forward default deny".

/ip firewall nat add chain=srcnat action=masquerade src-address=192.168.16.0/21 out-interface=pppoe-out1 comment="NXB: VLAN20 pilot PPPoE NAT"

# Hotspot: login only by the backend (HTTP PAP / API). No cookie, mac-cookie or trial,
# so after a Reset the device cannot silently log back in without the portal.
/ip hotspot user profile add name=wmk-guest shared-users=1 idle-timeout=none keepalive-timeout=none add-mac-cookie=no status-autorefresh=1m
/ip hotspot profile add name=wmk-gw-prof hotspot-address=192.168.16.1 dns-name="" html-directory=wmk-gw login-by=http-pap use-radius=no
/ip hotspot add name=hs-guest interface=vlan20-guest profile=wmk-gw-prof address-pool=none addresses-per-mac=1 idle-timeout=none keepalive-timeout=none login-timeout=none disabled=no

# Walled garden: portal (local DNS → 192.168.1.253) and the public IP used by Private-DNS clients.
/ip hotspot walled-garden ip add server=hs-guest action=accept protocol=tcp dst-address=192.168.1.253 dst-port=80 comment="NXB: VLAN20 pilot portal HTTP"
/ip hotspot walled-garden ip add server=hs-guest action=accept protocol=tcp dst-address=192.168.1.253 dst-port=443 comment="NXB: VLAN20 pilot portal HTTPS"
/ip hotspot walled-garden ip add server=hs-guest action=accept protocol=tcp dst-address=103.238.68.47 dst-port=443 comment="NXB: VLAN20 pilot portal public IP"
/ip hotspot walled-garden add server=hs-guest action=allow dst-host=wifi.nxbctqg.net comment="NXB: VLAN20 pilot portal HTTP"

# After running: upload deploy/mikrotik-hotspot/login.html to wmk-gw/login.html
# (scp login.html admin@192.168.0.2:wmk-gw/login.html) and check `/ip hotspot print`.

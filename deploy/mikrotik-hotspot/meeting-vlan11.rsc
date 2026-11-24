# ROUTER 1 — MikroTik Hotspot `hs-meeting` for WIFI PHÒNG HỌP on the existing VLAN 11.
# Additive only; every object is commented "NXB: VLAN11 hotspot". Reuses user profile
# wmk-guest and HTML directory wmk-gw created by pilot-vlan20.rsc.
:if ([:len [/ip hotspot find where name="hs-meeting"]] > 0) do={ :error "hs-meeting already exists" }

# Meeting traffic must never be fasttracked, or a revoked device keeps its open flows.
/ip firewall filter add chain=forward action=accept connection-state=established,related src-address=192.168.8.0/22 comment="NXB: VLAN11 hotspot no-fasttrack out" place-before=[find comment="NXB: fasttrack Internet"]
/ip firewall filter add chain=forward action=accept connection-state=established,related dst-address=192.168.8.0/22 comment="NXB: VLAN11 hotspot no-fasttrack in" place-before=[find comment="NXB: fasttrack Internet"]

/ip hotspot profile add name=wmk-meeting-prof hotspot-address=192.168.8.1 dns-name="" html-directory=wmk-gw login-by=http-pap use-radius=no
/ip hotspot add name=hs-meeting interface=vlan11-meeting profile=wmk-meeting-prof address-pool=none addresses-per-mac=1 idle-timeout=none keepalive-timeout=none login-timeout=none disabled=no

/ip hotspot walled-garden ip add server=hs-meeting action=accept protocol=tcp dst-address=192.168.1.253 dst-port=80 comment="NXB: VLAN11 hotspot portal HTTP"
/ip hotspot walled-garden ip add server=hs-meeting action=accept protocol=tcp dst-address=192.168.1.253 dst-port=443 comment="NXB: VLAN11 hotspot portal HTTPS"
/ip hotspot walled-garden ip add server=hs-meeting action=accept protocol=tcp dst-address=103.238.68.47 dst-port=443 comment="NXB: VLAN11 hotspot portal public IP"
/ip hotspot walled-garden add server=hs-meeting action=allow dst-host=wifi.nxbctqg.net comment="NXB: VLAN11 hotspot portal HTTP"

# Rollback:
# /ip hotspot active remove [find server=hs-meeting]; /ip hotspot remove [find name=hs-meeting]
# /ip hotspot profile remove [find name=wmk-meeting-prof]
# /ip hotspot walled-garden remove [find comment~"^NXB: VLAN11 hotspot"]; /ip hotspot walled-garden ip remove [find comment~"^NXB: VLAN11 hotspot"]
# /ip firewall filter remove [find comment~"^NXB: VLAN11 hotspot"]

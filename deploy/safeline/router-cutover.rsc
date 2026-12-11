# Router 1 (192.168.0.2): send ONLY Internet (pppoe-out1) HTTPS for wifi.nxbctqg.net through SafeLine.
# LAN staff and WiFi guests keep using the existing rule "NXB: wifi domain HTTPS dstnat" -> 192.168.1.253:443.
# Take an export first: /export file=router1-before-safeline-20261209
/ip firewall nat add action=dst-nat chain=dstnat comment="NXB: SafeLine WAN HTTPS dstnat" \
    in-interface=pppoe-out1 dst-address=103.238.68.47 dst-port=443 protocol=tcp \
    to-addresses=192.168.1.253 to-ports=8445 \
    place-before=[find where comment="NXB: wifi domain HTTPS dstnat"]
/ip firewall filter add action=accept chain=forward comment="NXB: SafeLine WAN HTTPS forward" \
    connection-nat-state=dstnat in-interface=pppoe-out1 dst-address=192.168.1.253 dst-port=8445 protocol=tcp \
    place-before=[find where comment="NXB: forward default deny"]

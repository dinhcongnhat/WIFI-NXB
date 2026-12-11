# Instant rollback: Internet HTTPS goes straight to Caddy :443 again (as before 09/12/2026).
/ip firewall nat remove [find where comment="NXB: SafeLine WAN HTTPS dstnat"]
/ip firewall filter remove [find where comment="NXB: SafeLine WAN HTTPS forward"]

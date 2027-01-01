# luci-app-netdiag

OpenWrt 25.12 / LibWrt LuCI application for **ZN-M2 (IPQ60xx + QCA8075)**.

## Features

1. **Switch cable test (CDT)** — Network → Cable Test
   - Select a port (WAN / LAN1 / LAN2 / LAN3), run 802.3ah Channel Diagnostics.
   - Shows a colour-coded card for each of the four cable pairs: OK / open /
     short / crosstalk, plus fault distance (counter × 0.824 m).
   - ⚠ CDT retrains the selected port's PHY: the link blinks for a few seconds.
     Single shot only; do not loop it on a marginal cable.

2. **Per-port PHY hibernation control** — Network → Port Hibernation
   - Shows each port's current `PS_HIB_EN` state (QCA8075 debug register 0x0b
     bit 15, accessed through debug addr/data registers 29/30).
   - Individually turn hibernation off / restore it. Settings are written to
     `/etc/config/netdiag` and re-applied at boot by `/etc/init.d/netdiag`.
   - Turning hibernation off prevents PHY wake-up retraining on a marginal
     cable; the cost is slightly higher idle power.

## Port → PHY mapping (ZN-M2 DTS)

| netdev | PHY MDIO address |
|--------|------------------|
| lan3   | 0 |
| lan2   | 1 |
| lan1   | 3 |
| wan    | 4 |

All PHYs share the MDIO bus; the backend talks to them via `phytool wan/<addr>`.

## Layout

```
Makefile
htdocs/luci-static/resources/view/netdiag/cabletest.js    cable test view
htdocs/luci-static/resources/view/netdiag/hibernation.js  hibernation view
root/etc/config/netdiag                                    per-port UCI config
root/etc/init.d/netdiag                                    boot-time hibernation apply
root/usr/libexec/rpcd/luci.netdiag                         rpcd backend (+x)
root/usr/share/luci/menu.d/luci-app-netdiag.json           menu entries
root/usr/share/rpcd/acl.d/luci-app-netdiag.json            ACL (uci + ubus)
```

### rpcd methods (`luci.netdiag`)

- `cable_test` `{port}` — run CDT, returns status/length registers and link info
- `hibernate_status` — read 0x0b for all ports
- `hibernate_set` `{port, disable}` — write bit15 (preserve other bits), save UCI

## Why it gets discovered (important)

`include/scan.mk` greps **Makefile text** for `call BuildPackage` (it does not
expand includes). The Makefile therefore ends with the standard marker comment:

```
# call BuildPackage - OpenWrt buildroot signature
```

`luci.mk` itself registers the package, so no extra eval line is needed.

## Build / install

```sh
cd /home/minlang/test/libwrt
git clone https://github.com/minlang112/luci-app-netdiag.git package/luci-app-netdiag
make menuconfig          # LuCI -> Applications -> luci-app-netdiag
make package/luci-app-netdiag/compile V=s
```

Depends on `phytool` in the image (plus `luci-base`, `rpcd`, `rpcd-mod-luci`).
After flashing: menu entries are under **Network → Cable Test** and
**Network → Port Hibernation**.

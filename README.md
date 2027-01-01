# luci-app-netdiag

OpenWrt 25.12 / LibWrt LuCI application for **ZN-M2 (IPQ60xx + QCA8075)**.

## UI

One menu item: **Network → 交换机工具** (switch tools).
The page has two tabs:

1. **线缆检测 (CDT)** — pick a port (WAN / LAN1 / LAN2 / LAN3) and run 802.3ah
   Channel Diagnostics. **Only allowed on a link-down port** (unplug the cable
   or disconnect the peer first); a port with carrier=1 is refused. The test
   is run as a detached job (start + poll) and shows a colour-coded card for
   each of the four cable pairs: OK / invalid / open / short / crosstalk, plus
   fault distance (counter × 0.824 m). Single shot only.

   CDT procedure (per QCA8075 guidance + Linux qca807x driver):
   - do **not** write the qca808x-only MMD3 threshold registers;
   - write C22 0x16 = `0x8400` (BIT15 start | BIT10 length unit). Bit13 is
     `INTER_CHECK_DIS` in the Linux qcom header, so keep it 0.
   - poll C22 0x16 until BIT15 clears (do not assume a fixed delay);
   - read MMD3 0x8064..0x8068 through C22 0x0d/0x0e indirect access;
   - status 0 = Invalid (often because the port is still in link state).

2. **端口节能休眠** — pick a port, tick/un-tick "关闭该端口的节能休眠", click 确定.
   Shows each port's current `PS_HIB_EN` state (QCA8075 debug register 0x0b
   bit 15, accessed through debug addr/data registers 29/30). Settings are
   written to `/etc/config/netdiag` and re-applied at boot by
   `/etc/init.d/netdiag`.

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
htdocs/luci-static/resources/view/netdiag/switchtools.js   single page, two tabs
root/etc/config/netdiag                                    per-port UCI config
root/etc/init.d/netdiag                                    boot-time hibernation apply
root/usr/libexec/rpcd/luci.netdiag                         rpcd backend (+x)
root/usr/share/luci/menu.d/luci-app-netdiag.json           one menu entry
root/usr/share/rpcd/acl.d/luci-app-netdiag.json            ACL (uci + ubus)
```

### rpcd methods (`luci.netdiag`)

- `cable_test` `{port}` — starts a **detached** CDT job, returns immediately
  with `{state:"running"}`; a lock file prevents concurrent runs.
- `cable_test_result` — returns the current result JSON
  (`state:"running"` / done / error).
- `hibernate_status` — read 0x0b for all ports.
- `hibernate_set` `{port, disable}` — write bit15 (preserve other bits), save UCI.

Every `phytool` call is wrapped in `timeout 3`; the UI polls the result every
800 ms (max 30 s) so a slow PHY test cannot block rpcd/LuCI.

### Note on `rpc.declare` expect

LuCI's `rpc.declare({expect:{...}})` is a **field extractor**, not a default
object. For methods returning the whole object, omit `expect` (or pass `{}`).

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
After flashing: menu is under **Network → 交换机工具**.

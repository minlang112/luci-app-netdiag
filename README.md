# luci-app-netdiag

OpenWrt 25.12 / LibWrt LuCI application for **ZN-M2 (IPQ60xx + QCA8075)**.

## UI

One menu item: **Network → 交换机工具** (switch tools).
The page has four tabs:

1. **线缆检测 (CDT)** — pick a port (WAN / LAN1 / LAN2 / LAN3) and run 802.3ah
   Channel Diagnostics. **Only allowed on a link-down port** (power off the
   peer device or bring the peer link down first); a port with carrier=1 is refused. The test
   is run as a detached job (start + poll) and shows a colour-coded card for
   each of the four cable pairs: OK / invalid / open / short / crosstalk.
   Open shows the cable length; short/crosstalk shows the fault distance
   (counter × 0.824 m). Single shot only.

   CDT procedure (per QCA8075 guidance + Linux qca807x driver):
   - do **not** write the qca808x-only MMD3 threshold registers;
   - write C22 0x16 = `0x8400` (BIT15 start | BIT10 length unit). Bit13 is
     `INTER_CHECK_DIS` in the Linux qcom header, so keep it 0.
   - poll C22 0x16 until BIT15 clears (do not assume a fixed delay);
   - read MMD3 0x8064..0x8068 through C22 0x0d/0x0e indirect access;
   - length bytes follow Linux `qca808x_cdt_fault_length()`: SAME_SHORT
     (code 3) uses the high byte; OPEN (code 2) and cross-short (code >= 4)
     use the low byte;
   - status 0 = Invalid (often because the port is still in link state).

2. **端口节能休眠** — pick a port, tick/un-tick "关闭该端口的节能休眠", click 确定.
   Shows each port's current `PS_HIB_EN` state (QCA8075 debug register 0x0b
   bit 15, accessed through debug addr/data registers 29/30). Settings are
   written to `/etc/config/netdiag` and re-applied at boot by
   `/etc/init.d/netdiag`.

3. **物理层健康** — visualize QCA8075 C22 register 0x0a (Linux `MII_STAT1000`)
   for all four ports. Linux `include/uapi/linux/mii.h` bit meanings:
   - bit15 `LPA_1000MSFAIL` — master/slave resolution failure
   - bit14 `LPA_1000MSRES` — 1 = Master, 0 = Slave (valid on an active link)
   - bit13 `LPA_1000LOCALRXOK` — local receiver OK
   - bit12 `LPA_1000REMRXOK` — remote receiver OK
   - bit11/10 `LPA_1000FULL` / `LPA_1000HALF` — link partner 1000BASE-T
     full/half-duplex capability
   - low 8 bits — Idle Error Count, **read-to-clear**

   High bits are only valid on a 1000BASE-T link. The idle-error low byte is
   read-to-clear and accumulates during idle gaps after gigabit link-up, so
   the sampler is the only reader of 0x0a and each logged value is the delta
   since the previous sample. `carrier_down_count` from sysfs is logged in
   each sample. Logs are memory-only at `/tmp/netdiag_phy_health.log`
   (tmpfs, cleared on reboot), sampled every 30 s by
   `/usr/share/netdiag/healthd.sh`; the UI shows badges, an incremental
   sparkline, window totals and the latest log rows.

   When a 1000BASE-T link resolves as **Slave** (`MSRES=0`, `MSFAIL=0`), the
   blue “主从：Slave · MSRES” badge is a button. After confirmation it sets
   `MII_CTRL1000` (`0x09`) to `CTL1000_ENABLE_MASTER|CTL1000_AS_MASTER`
   (clearing `PREFER_MASTER`) and restarts autonegotiation by setting
   `BMCR.ANENABLE|BMCR_ANRESTART` (clearing `ISOLATE`), matching Linux
   `genphy_setup_master_slave()` + `genphy_restart_aneg()`. This causes a brief
   disconnect.

4. **节能以太网 (802.3az EEE)** — shows the per-port EEE state from
   QCA803x/QCA8075 **MMD7 register 0x3c**: bit2 (`0x0004`) = 1000BASE-T EEE,
   bit1 (`0x0002`) = 100BASE-TX EEE; both set means enabled (as in QSDK
   `qca803x_phy_get_8023az`). A per-port 开启/关闭 button asks for confirmation
   because it triggers autonegotiation and a brief disconnect. The setting is
   stored in UCI as `netdiag.<port>.disable_eee` and re-applied at boot by
   `/etc/init.d/netdiag` (`apply_eee`); **a missing option defaults to 1
   (EEE off)**. EEE changes write MMD7 0x3c and restart autonegotiation via
   `BMCR.ANENABLE|BMCR.ANRESTART`.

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
htdocs/luci-static/resources/view/netdiag/switchtools.js   single page, four tabs
root/etc/config/netdiag                                    per-port UCI config
root/etc/init.d/netdiag                                    boot-time hibernation + EEE apply + healthd start
root/usr/libexec/rpcd/luci.netdiag                         rpcd backend (+x)
root/usr/share/luci/menu.d/luci-app-netdiag.json           one menu entry
root/usr/share/rpcd/acl.d/luci-app-netdiag.json            ACL (uci + ubus)
root/usr/share/netdiag/healthd.sh                         memory-only 0x0a sampler
```

### rpcd methods (`luci.netdiag`)

- `cable_test` `{port}` — starts a **detached** CDT job, returns immediately
  with `{state:"running"}`; a lock file prevents concurrent runs.
- `cable_test_result` — returns the current result JSON
  (`state:"running"` / done / error).
- `hibernate_status` — read 0x0b for all ports.
- `hibernate_set` `{port, disable}` — write bit15 (preserve other bits), save UCI.
- `phy_health` — return `{running, interval, log}` from the tmpfs health log
  (does not touch 0x0a itself because the low byte is read-to-clear).
- `phy_force_master` `{port}` — force 1000BASE-T Master via MII_CTRL1000 and
  restart autonegotiation.
- `eee_status` — read MMD7 0x3c EEE state for all ports.
- `eee_set` `{port, disable}` — set/clear the two EEE control bits, restart
  autonegotiation, save `disable_eee` to UCI, return updated `eee_status`.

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

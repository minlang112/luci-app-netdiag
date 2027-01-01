# luci-app-netdiag — OpenWrt 25.12 / LibWrt LuCI 开发模板

Minimal, working LuCI application skeleton (JS view + rpcd + ACL + UCI).
Use it as a starting point for new LuCI apps.

GitHub repo: <https://github.com/minlang112/luci-app-netdiag>

## Layout

```
Makefile
htdocs/luci-static/resources/view/netdiag/main.js   JS view (form + rpc)
root/etc/config/netdiag                              default UCI config
root/etc/uci-defaults/99_netdiag                     optional one-time setup
root/usr/libexec/rpcd/luci.netdiag                        rpcd backend (must be +x)
root/usr/share/luci/menu.d/luci-app-netdiag.json     menu registration
root/usr/share/rpcd/acl.d/luci-app-netdiag.json      ACL for uci + ubus methods
```

## Why it gets discovered (important)

`include/scan.mk` builds the package list by grepping **Makefile text** for
`call BuildPackage` (it does not expand includes). Packages that only
`include .../luci.mk` without that literal text are silently skipped by the
scan. Therefore the Makefile ends with the standard marker comment:

```
# call BuildPackage - OpenWrt buildroot signature
```

`luci.mk` itself registers the package (`$(eval $(call BuildPackage,...))` at
its end), so no extra `$(eval $(call BuildPackage,...))` line is needed.

## Install / test in the build tree

```sh
cd /home/minlang/test/libwrt
cp -r /path/to/luci-app-netdiag package/luci-app-netdiag
make menuconfig          # LuCI -> Applications -> luci-app-netdiag
make package/luci-app-netdiag/compile V=s
```

After flashing/installing: menu entry is under **Services -> Netdiag**.

## Rename to your app

Replace `netdiag` -> `yourapp` and `luci-app-netdiag` -> `luci-app-yourapp` across
file contents and file/directory names. Keep the `# call BuildPackage` line.

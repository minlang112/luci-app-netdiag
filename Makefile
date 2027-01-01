# SPDX-License-Identifier: Apache-2.0
#
# OpenWrt 25.12 LuCI application template.
#
# The trailing "call BuildPackage" comment is REQUIRED for discovery:
# include/scan.mk greps the Makefile text for "call BuildPackage" and
# does not expand include files. luci.mk itself performs the actual
# BuildPackage registration for $(PKG_NAME).

include $(TOPDIR)/rules.mk

PKG_NAME:=luci-app-netdiag
PKG_VERSION:=0.5.2
PKG_RELEASE:=1
PKG_LICENSE:=Apache-2.0

LUCI_TITLE:=LuCI support for Netdiag
LUCI_DESCRIPTION:=Switch cable test and per-port PHY hibernation control for ZN-M2 (QCA8075)
LUCI_PKGARCH:=all
LUCI_DEPENDS:=+luci-base +rpcd +rpcd-mod-luci +phytool

include $(TOPDIR)/feeds/luci/luci.mk

# call BuildPackage - OpenWrt buildroot signature

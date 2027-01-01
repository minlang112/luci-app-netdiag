#!/bin/sh
# Memory-only PHY health sampler for luci-app-netdiag.
#
# Log:   /tmp/netdiag_phy_health.log   (tmpfs, never written to flash)
# Lines: "<epoch> <port> <0x0a raw> <carrier_down> <speed>"
#
# 0x0a is the 1000BASE-T status register (MII_STAT1000). Its low 8 bits
# are the Idle Error Count and are READ-TO-CLEAR. This daemon is the only
# reader of 0x0a, so every logged low byte is the delta (new idle errors)
# since the previous sample. Keep it running continuously for logging.

LOG=/tmp/netdiag_phy_health.log
PIDFILE=/tmp/netdiag_healthd.pid
INTERVAL=30
BASE_IF=lan1
MAX_LINES=20000
KEEP_LINES=10000

port_addr() {
	case "$1" in
		wan) echo 4 ;;
		lan1) echo 3 ;;
		lan2) echo 1 ;;
		lan3) echo 0 ;;
		*) return 1 ;;
	esac
}

sample_once() {
	local ts p addr raw down speed
	ts=$(date +%s)

	for p in wan lan1 lan2 lan3; do
		addr=$(port_addr "$p") || continue
		raw=$(timeout 3 phytool read "$BASE_IF/$addr/0x0a" 2>/dev/null)
		[ -n "$raw" ] || raw=ERR
		down=$(cat "/sys/class/net/$p/carrier_down_count" 2>/dev/null)
		[ -n "$down" ] || down=-1
		speed=$(cat "/sys/class/net/$p/speed" 2>/dev/null)
		[ -n "$speed" ] || speed=-1
		echo "$ts $p $raw $down $speed" >> "$LOG"
	done
}

trim_log() {
	local lines
	lines=$(wc -l < "$LOG" 2>/dev/null)
	[ -n "$lines" ] || lines=0
	if [ "$lines" -gt "$MAX_LINES" ]; then
		tail -n "$KEEP_LINES" "$LOG" > "$LOG.tmp" 2>/dev/null && mv "$LOG.tmp" "$LOG"
	fi
}

start() {
	if [ -f "$PIDFILE" ] && kill -0 "$(cat "$PIDFILE")" 2>/dev/null; then
		return 0
	fi
	rm -f "$PIDFILE"
	(
		while true; do
			sample_once
			trim_log
			sleep "$INTERVAL"
		done
	) >/dev/null 2>&1 < /dev/null &
	echo $! > "$PIDFILE"
}

stop() {
	if [ -f "$PIDFILE" ]; then
		kill "$(cat "$PIDFILE")" 2>/dev/null
		rm -f "$PIDFILE"
	fi
}

case "$1" in
	start) start ;;
	stop) stop ;;
	sample) sample_once ;;
esac

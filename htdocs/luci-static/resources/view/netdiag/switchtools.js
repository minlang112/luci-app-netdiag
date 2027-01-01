'use strict';
'require view';
'require rpc';

var callCableTest = rpc.declare({
	object: 'luci.netdiag',
	method: 'cable_test',
	params: ['port']
});

var callCableTestResult = rpc.declare({
	object: 'luci.netdiag',
	method: 'cable_test_result'
});

var callHibernateStatus = rpc.declare({
	object: 'luci.netdiag',
	method: 'hibernate_status'
});

var callHibernateSet = rpc.declare({
	object: 'luci.netdiag',
	method: 'hibernate_set',
	params: ['port', 'disable']
});

var callPhyHealth = rpc.declare({
	object: 'luci.netdiag',
	method: 'phy_health'
});

var callEeeStatus = rpc.declare({
	object: 'luci.netdiag',
	method: 'eee_status'
});

var callEeeSet = rpc.declare({
	object: 'luci.netdiag',
	method: 'eee_set',
	params: ['port', 'disable']
});

var callForceMaster = rpc.declare({
	object: 'luci.netdiag',
	method: 'phy_force_master',
	params: ['port']
});

var PORTS = [
	{ id: 'wan', label: 'WAN', addr: 4 },
	{ id: 'lan1', label: 'LAN1', addr: 3 },
	{ id: 'lan2', label: 'LAN2', addr: 1 },
	{ id: 'lan3', label: 'LAN3', addr: 0 }
];

var PAIRS = [
	{ key: 'A', name: '橙线对', pins: '1-2', lenKey: 'lenA' },
	{ key: 'B', name: '绿线对', pins: '3-6', lenKey: 'lenB' },
	{ key: 'C', name: '蓝线对', pins: '4-5', lenKey: 'lenC' },
	{ key: 'D', name: '棕线对', pins: '7-8', lenKey: 'lenD' }
];

function errText(err) {
	if (err == null)
		return '未知错误';
	if (typeof err === 'string')
		return err;
	if (err.message)
		return err.message;
	try {
		var s = JSON.stringify(err);
		return (s && s !== '{}') ? s : String(err);
	} catch (e) {
		return String(err);
	}
}

/* Parse the memory log written by /usr/share/netdiag/healthd.sh.
 * Format per line: "<epoch> <port> <0x0a raw> <carrier_down> <speed>".
 * The low byte of 0x0a is read-to-clear, so each sample is the number of
 * idle errors accumulated since the previous sample. */
function parseHealthLog(text) {
	var result = { wan: [], lan1: [], lan2: [], lan3: [] };
	String(text || '').split(/\r?\n/).forEach(function(line) {
		var f = line.trim().split(/\s+/);
		if (f.length < 5 || !result[f[1]])
			return;
		var ts = parseInt(f[0], 10);
		if (isNaN(ts))
			return;
		var hex = String(f[2] || '').replace(/^0x/i, '');
		var n = /^[0-9a-fA-F]+$/.test(hex) ? parseInt(hex, 16) : NaN;
		var down = parseInt(f[3], 10);
		var speed = parseInt(f[4], 10);
		result[f[1]].push({
			ts: ts,
			rawText: f[2],
			raw: isNaN(n) ? null : n,
			idle: isNaN(n) ? null : (n & 0xff),
			down: isNaN(down) ? null : down,
			speed: isNaN(speed) ? null : speed
		});
	});
	return result;
}

function fmtHealthTime(ts) {
	var d = new Date(ts * 1000);
	function p(n) { return n < 10 ? '0' + n : '' + n; }
	return p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds());
}

function pairState(code) {
	if (code === 1)
		return { text: '正常', color: '#1a7f37', bg: '#f2fbf4', border: '#1a7f37' };
	if (code === 0)
		return { text: '无效（Invalid）', color: '#b3261e', bg: '#fff5f5', border: '#b3261e' };
	if (code === 2)
		return { text: '开路', color: '#b3261e', bg: '#fff5f5', border: '#b3261e' };
	if (code === 3)
		return { text: '短路', color: '#b3261e', bg: '#fff5f5', border: '#b3261e' };

	var mdi = (code >> 2) & 3;
	var kind = ({ 0: '正常', 2: '开路', 3: '短路' })[code & 3];
	var text = '串扰（对端 MDI' + (mdi || '?') + (kind ? '，' + kind : '') + '）';
	return { text: text, color: '#b3261e', bg: '#fff5f5', border: '#b3261e' };
}

function faultLength(raw, code) {
	var n = parseInt(String(raw || '').replace(/^0x/i, ''), 16);
	if (isNaN(n))
		return null;
	var count;
	/* Linux qcom-phy-lib.c qca808x_cdt_fault_length():
	 * only SAME_SHORT uses the high byte; OPEN and cross-short use
	 * the low byte (QCA808X_CDT_DIAG_LENGTH_CROSS_SHORT). */
	if (code === 3)
		count = (n >> 8) & 0xff;
	else if (code === 2 || code >= 4)
		count = n & 0xff;
	else
		return null;
	return (count * 0.824).toFixed(1) + ' 米';
}

return view.extend({
	load: function() {
		return callHibernateStatus().catch(function(err) {
			return { ok: false, error: errText(err) };
		});
	},

	render: function(initialStatus) {
		var hstate = initialStatus;
		var hibBody = E('div');
		var hibMsg = E('p', { 'style': 'min-height:1.2em;margin:6px 0;' });
		var hibSelected = 'wan';
		var hibBusy = false;

		var cablePanel = E('div');
		var hiberPanel = E('div');

		function setHibMessage(text, isError) {
			hibMsg.textContent = text || '';
			hibMsg.style.color = isError ? '#b3261e' : '#1a7f37';
		}

		/* ---------------- Cable test tab ---------------- */
		var cableSelect = E('select', { 'class': 'cbi-input-select', 'style': 'min-width:10em;' },
			[E('option', { 'value': '' }, '请选择端口…')].concat(PORTS.map(function(p) {
				return E('option', { 'value': p.id }, p.label);
			})));
		var cableBtn = E('button', { 'type': 'button', 'class': 'btn cbi-button cbi-button-action' }, '开始检测');
		cableBtn.disabled = true;
		var cableResultEl = E('div', { 'style': 'margin-top:16px;' },
			E('p', { 'style': 'color:#666;' }, '请选择端口后开始检测。'));
		var cableBusy = false;

		function setCableBusy(b) {
			cableBusy = b;
			cableSelect.disabled = b;
			cableBtn.disabled = b || !cableSelect.value;
			cableBtn.textContent = b ? '检测中…' : '开始检测';
		}

		cableSelect.addEventListener('change', function() {
			if (!cableBusy)
				cableBtn.disabled = !cableSelect.value;
		});

		function cableError(text) {
			while (cableResultEl.firstChild)
				cableResultEl.removeChild(cableResultEl.firstChild);
			cableResultEl.appendChild(E('div', { 'class': 'alert-message warning' }, text));
		}

		function renderCableResult(res, portId) {
			while (cableResultEl.firstChild)
				cableResultEl.removeChild(cableResultEl.firstChild);

			if (!res || res.ok !== true) {
				cableResultEl.appendChild(E('div', { 'class': 'alert-message warning' },
					'检测失败：' + (res && res.error ? res.error : '未知错误')));
				return;
			}

			var st = String(res.status || '').replace(/^0x/i, '');
			while (st.length < 4)
				st = '0' + st;
			var codes = [];
			for (var i = 0; i < 4; i++)
				codes.push(parseInt(st.charAt(i), 16) || 0);

			var grid = E('div', {
				'style': 'display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:12px;margin-top:12px;'
			});
			PAIRS.forEach(function(pair, idx) {
				var code = codes[idx];
				var ps = pairState(code);
				var len = faultLength(res[pair.lenKey], code);
				var lenText = len ? ((code === 2 ? '网线长度约 ' : '故障距离约 ') + len) : '';
				grid.appendChild(E('div', {
					'style': 'border:1px solid ' + ps.border + ';background:' + ps.bg +
						';border-radius:8px;padding:10px 12px;min-height:5.5em;'
				}, [
					E('div', { 'style': 'font-size:12px;color:#666;' }, pair.name + '（引脚 ' + pair.pins + '）'),
					E('div', { 'style': 'font-size:20px;font-weight:700;color:' + ps.color + ';margin:4px 0;' }, ps.text),
					E('div', { 'style': 'font-size:13px;color:#444;min-height:1.2em;' }, lenText)
				]));
			});

			var allFail = true;
			for (var j = 0; j < 4; j++)
				if (codes[j] !== 0)
					allFail = false;

			var nodes = [
				E('p', { 'style': 'margin:6px 0;' },
					'端口：' + portId.toUpperCase() + ' · PHY 地址：' + String(res.phy) +
					' · 速率：' + String(res.speed) + ' Mb/s' +
					' · carrier-down：' + String(res.carrier_down)),
				grid,
				E('p', { 'style': 'color:#666;font-size:12px;margin-top:8px;' },
					'原始状态：' + String(res.status) +
					' · 状态码：1=正常，0=无效(Invalid)，2=开路，3=短路，4+=串扰；长度 = 计数 × 0.824 米（开路为网线长度，短路/串扰为故障距离）。')
			];
			if (allFail)
				nodes.push(E('div', { 'class': 'alert-message warning', 'style': 'margin-top:8px;' },
					'四对线均为无效（0）：可能端口仍处于链路状态、没有链路伙伴或网线未接通；请先在无链路状态下重试。'));

			cableResultEl.appendChild(E('div', { 'class': 'cbi-section', 'style': 'margin-top:8px;' }, nodes));
		}

		function pollCableResult(portId, deadline) {
			callCableTestResult().then(function(res) {
				if (!res || res.ok !== true) {
					cableError('读取检测结果失败：' + (res && res.error ? res.error : '未知错误'));
					setCableBusy(false);
					return;
				}
				if (res.state === 'running') {
					if (Date.now() > deadline) {
						cableError('检测超时：PHY 未在预期时间内返回结果。请稍后刷新页面，必要时查看系统日志。');
						setCableBusy(false);
						return;
					}
					window.setTimeout(function() { pollCableResult(portId, deadline); }, 800);
					return;
				}
				renderCableResult(res, portId);
				setCableBusy(false);
			}, function(err) {
				cableError('读取检测结果失败：' + errText(err));
				setCableBusy(false);
			});
		}

		cableBtn.addEventListener('click', function() {
			var portId = cableSelect.value;
			if (!portId || cableBusy)
				return;

			var label = portId.toUpperCase();
			PORTS.forEach(function(p) { if (p.id === portId) label = p.label; });

			if (!window.confirm('确认对 ' + label + ' 运行线缆检测（CDT）？\n\n' +
				'检测会强制所选端口的 PHY 重新协商，链路可能闪断数秒；若该端口正在承载业务，会暂时中断。是否继续？'))
				return;

			setCableBusy(true);
			cableResultEl.innerHTML = '';
			cableResultEl.appendChild(E('p', { 'style': 'color:#666;' },
				'正在执行 CDT 线缆自检（后台任务，约需 1–3 秒）…'));

			callCableTest(portId).then(function(res) {
				if (!res || res.ok !== true) {
					cableError('检测启动失败：' + (res && res.error ? res.error : '未知错误'));
					setCableBusy(false);
					return;
				}
				pollCableResult(portId, Date.now() + 30000);
			}, function(err) {
				cableError('检测请求失败：' + errText(err));
				setCableBusy(false);
			});
		});

		cablePanel.appendChild(E('p', { 'style': 'color:#666;' },
			'通过 802.3ah CDT 对 QCA8075 交换机端口的网线逐对检测（开路 / 短路 / 串扰）。开路时显示网线长度，短路/串扰时显示故障距离。仅允许对无链路（link down）的端口测试；在线端口会被拒绝。'));
		cablePanel.appendChild(E('div', { 'class': 'alert-message warning', 'style': 'margin:12px 0;' },
			'警告：CDT 只应在无链路（link down）的端口上运行，请先关闭对端设备或关闭对端链路（link down），在线端口会被拒绝测试。'));
		cablePanel.appendChild(E('div', { 'class': 'cbi-section' }, [
			E('div', { 'class': 'cbi-value' }, [
				E('label', { 'class': 'cbi-value-title' }, '端口'),
				E('div', { 'class': 'cbi-value-field' }, [cableSelect, ' ', cableBtn])
			])
		]));
		cablePanel.appendChild(cableResultEl);

		/* ---------------- Port hibernation tab ---------------- */
		function drawHiber() {
			while (hibBody.firstChild)
				hibBody.removeChild(hibBody.firstChild);

			if (!hstate || hstate.ok !== true) {
				hibBody.appendChild(E('div', { 'class': 'alert-message warning' },
					'读取 PHY 休眠状态失败：' + (hstate && hstate.error ? hstate.error : '未知错误')));
				return;
			}

			var ports = hstate.ports || {};
			var sel = E('select', { 'class': 'cbi-input-select', 'style': 'min-width:20em;' });
			PORTS.forEach(function(p) {
				var info = ports[p.id] || {};
				sel.appendChild(E('option', { 'value': p.id },
					p.label + ' — ' + (info.hibernate ? '休眠开启' : '休眠已关闭') +
					(info.raw ? ' (' + info.raw + ')' : '')));
			});
			if (ports[hibSelected])
				sel.value = hibSelected;
			else
				hibSelected = sel.value;

			var chk = E('input', { 'type': 'checkbox' });
			var applyBtn = E('button', { 'type': 'button', 'class': 'btn cbi-button cbi-button-apply' }, '确定');
			var refreshBtn = E('button', { 'type': 'button', 'class': 'btn' }, '刷新状态');

			function syncCheck() {
				var info = ports[sel.value] || {};
				chk.checked = !info.hibernate;
			}
			syncCheck();

			sel.addEventListener('change', function() {
				hibSelected = sel.value;
				syncCheck();
			});

			refreshBtn.addEventListener('click', function() {
				if (hibBusy)
					return;
				setHibMessage('正在刷新状态…', false);
				callHibernateStatus().then(function(res) {
					if (!res || res.ok !== true) {
						setHibMessage('刷新失败：' + (res && res.error ? res.error : '未知错误'), true);
						return;
					}
					hstate = res;
					drawHiber();
					setHibMessage('状态已刷新。', false);
				}, function(err) {
					setHibMessage('刷新失败：' + errText(err), true);
				});
			});

			applyBtn.addEventListener('click', function() {
				if (hibBusy)
					return;
				hibBusy = true;
				applyBtn.disabled = true;
				var portId = sel.value;
				var disable = chk.checked ? '1' : '0';
				setHibMessage('正在应用…', false);
				callHibernateSet(portId, disable).then(function(res) {
					if (!res || res.ok !== true) {
						setHibMessage('操作失败：' + (res && res.error ? res.error : '未知错误'), true);
						applyBtn.disabled = false;
						return;
					}
					hstate = res;
					hibSelected = portId;
					drawHiber();
					setHibMessage(portId.toUpperCase() + (disable === '1' ? ' 节能休眠已关闭。' : ' 节能休眠已恢复。'), false);
				}, function(err) {
					setHibMessage('操作请求失败：' + errText(err), true);
					applyBtn.disabled = false;
				}).then(function() {
					hibBusy = false;
				});
			});

			hibBody.appendChild(E('p', { 'style': 'color:#666;' },
				'操作步骤：选择端口 → 勾选或取消“关闭该端口的节能休眠” → 点击“确定”。'));
			hibBody.appendChild(E('div', { 'class': 'cbi-section' }, [
				E('div', { 'class': 'cbi-value' }, [
					E('label', { 'class': 'cbi-value-title' }, '端口'),
					E('div', { 'class': 'cbi-value-field' }, [sel])
				]),
				E('div', { 'class': 'cbi-value' }, [
					E('label', { 'class': 'cbi-value-title' }, '操作'),
					E('div', { 'class': 'cbi-value-field' }, [
						E('label', {}, [chk, ' 关闭该端口的节能休眠'])
					])
				]),
				E('div', { 'class': 'cbi-value' }, [
					E('label', { 'class': 'cbi-value-title' }, ''),
					E('div', { 'class': 'cbi-value-field' }, [applyBtn, ' ', refreshBtn])
				])
			]));

			var tbody = E('tbody');
			PORTS.forEach(function(p) {
				var info = ports[p.id] || {};
				var on = info.hibernate === true || info.hibernate === 1 ||
					info.hibernate === '1' || info.hibernate === 'true';
				tbody.appendChild(E('tr', {}, [
					E('td', {}, p.label),
					E('td', {}, String(info.phy)),
					E('td', { 'style': 'color:' + (on ? '#b3261e' : '#1a7f37') + ';' },
						on ? '休眠开启' : '休眠已关闭'),
					E('td', {}, String(info.raw || '?'))
				]));
			});
			hibBody.appendChild(E('table', { 'class': 'table', 'style': 'width:100%;margin-top:12px;' }, [
				E('thead', {}, E('tr', {}, [
					E('th', {}, '端口'),
					E('th', {}, 'PHY 地址'),
					E('th', {}, '当前硬件状态'),
					E('th', {}, '0x0b 寄存器值')
				])),
				tbody
			]));
		}

		drawHiber();

		hiberPanel.appendChild(E('p', { 'style': 'color:#666;' },
			'关闭指定交换机端口的 PHY 节能休眠（QCA8075 调试寄存器 0x0b 的 PS_HIB_EN，bit15）。关闭后 PHY 在空闲时不再进入休眠，可避免边际线缆上唤醒重训练造成的链路抖动；代价是空闲功耗略增。'));
		hiberPanel.appendChild(E('div', { 'class': 'alert-message warning', 'style': 'margin:12px 0;' },
			'仅影响所选端口。点击“确定”立即写入 PHY 寄存器并保存到 UCI；开机时由 /etc/init.d/netdiag 自动恢复该设置。'));
		hiberPanel.appendChild(hibBody);
		hiberPanel.appendChild(hibMsg);

		/* ---------------- PHY health tab ---------------- */
		var healthPanel = E('div');
		var healthBusy = false;
		var healthTimer = null;
		var healthBody = E('div', { 'style': 'margin-top:10px;' },
			E('p', { 'style': 'color:#666;' }, '正在读取物理层健康数据…'));

		function healthBadge(text, bg) {
			return E('span', {
				'style': 'display:inline-block;padding:2px 8px;border-radius:10px;background:' + bg +
					';color:#fff;font-size:12px;margin:2px 4px 2px 0;'
			}, text);
		}

		function healthMasterButton(p) {
			var btn = E('button', {
				'type': 'button',
				'title': '点击重新协商，强制成为 Master · MSRES 状态',
				'style': 'display:inline-block;padding:2px 8px;border-radius:10px;border:0;background:#0969da;' +
					'color:#fff;font-size:12px;margin:2px 4px 2px 0;cursor:pointer;'
			}, '主从：Slave · MSRES');

			btn.addEventListener('click', function() {
				if (btn.disabled)
					return;
				if (!window.confirm('是否重新协商，强制成为 Master · MSRES 状态？\n\n' +
					'该操作会触发一次自协商，导致断连。'))
					return;

				btn.disabled = true;
				btn.textContent = '重新协商中…';
				callForceMaster(p.id).then(function(res) {
					if (!res || res.ok !== true) {
						btn.disabled = false;
						btn.textContent = '主从：Slave · MSRES';
						window.alert('操作失败：' + (res && res.error ? res.error : '未知错误'));
						return;
					}
					window.alert('已设置 ' + p.label + ' 强制为 Master，并重启自协商。\n链路将短暂中断，状态会在下次采样后更新。');
					window.setTimeout(refreshHealth, 4000);
				}, function(err) {
					btn.disabled = false;
					btn.textContent = '主从：Slave · MSRES';
					window.alert('操作请求失败：' + errText(err));
				});
			});
			return btn;
		}

		function healthBars(samples) {
			var vals = samples.slice(-60).map(function(s) { return s.idle == null ? 0 : s.idle; });
			var max = 1;
			vals.forEach(function(v) { if (v > max) max = v; });
			var bars = E('div', {
				'style': 'display:flex;align-items:flex-end;gap:2px;height:38px;margin-top:4px;'
			});
			vals.forEach(function(v) {
				var h = Math.max(2, Math.round(v * 36 / max));
				bars.appendChild(E('div', {
					'title': String(v),
					'style': 'flex:1;min-width:2px;height:' + h + 'px;background:' +
						(v > 0 ? '#d97706' : '#9cc3e6') + ';border-radius:1px;'
				}));
			});
			return bars;
		}

		function renderHealth(res) {
			while (healthBody.firstChild)
				healthBody.removeChild(healthBody.firstChild);

			if (!res || res.ok !== true) {
				healthBody.appendChild(E('div', { 'class': 'alert-message warning' },
					'读取物理层健康数据失败：' + (res && res.error ? res.error : '未知错误')));
				return;
			}

			var byPort = parseHealthLog(res.log);
			if (res.running !== true)
				healthBody.appendChild(E('div', { 'class': 'alert-message warning' },
					'后台采样守护未运行；当前没有常态化采样数据。可执行 /etc/init.d/netdiag start 启动。'));

			var cards = E('div', {
				'style': 'display:grid;grid-template-columns:repeat(auto-fit,minmax(310px,1fr));gap:12px;margin-top:12px;'
			});
			var any = false;

			PORTS.forEach(function(p) {
				var samples = byPort[p.id] || [];
				var last = samples.length ? samples[samples.length - 1] : null;
				var card = E('div', {
					'style': 'border:1px solid #ccc;border-radius:8px;padding:10px 12px;'
				});
				var title = E('div', { 'style': 'font-weight:700;font-size:16px;' },
					p.label + ' · PHY ' + p.addr);

				if (!last) {
					card.appendChild(title);
					card.appendChild(E('p', { 'style': 'color:#666;' }, '暂无采样数据'));
					cards.appendChild(card);
					return;
				}
				any = true;

				var speed = (last.speed != null) ? last.speed : -1;
				var noLink = (speed <= 0);
				var slowLink = (!noLink && speed < 100);

				if (noLink) {
					card.style.background = '#fff3cd';
					card.style.borderColor = '#d6b656';
					card.appendChild(title);
					card.appendChild(E('div', { 'style': 'color:#8a6d3b;font-size:13px;margin-top:6px;' },
						'链路速率：无链路'));
					cards.appendChild(card);
					return;
				}

				if (slowLink) {
					card.style.background = '#f8d7da';
					card.style.borderColor = '#d98b93';
					title.appendChild(E('span', {
						'style': 'margin-left:6px;color:#b3261e;',
						'title': '链路速率低于 100 Mb/s'
					}, '⚠'));
				}
				card.appendChild(title);

				card.appendChild(E('div', { 'style': 'color:#666;font-size:12px;margin-top:2px;' },
					'链路速率：' + (speed > 0 ? speed + ' Mb/s' : '无链路') +
					' · 最新采样：' + fmtHealthTime(last.ts) +
					' · carrier-down：' + (last.down == null ? '?' : last.down)));
				card.appendChild(E('div', { 'style': 'font-family:monospace;margin:6px 0;' },
					'C22 0x0a = ' + last.rawText));

				if (speed === 1000 && last.raw != null) {
					var n = last.raw;
					var badges = [
						healthBadge((n & 0x2000) ? '本地接收 OK · LOCALRXOK' : '本地接收异常 · LOCALRXOK=0',
							(n & 0x2000) ? '#1a7f37' : '#b3261e'),
						healthBadge((n & 0x1000) ? '远端接收 OK · REMRXOK' : '远端接收异常 · REMRXOK=0',
							(n & 0x1000) ? '#1a7f37' : '#b3261e')
					];
					if (n & 0x8000)
						badges.push(healthBadge('主从协商失败 · MSFAIL', '#b3261e'));
					else if (n & 0x4000)
						badges.push(healthBadge('主从：Master · MSRES', '#0969da'));
					else
						badges.push(healthMasterButton(p));
					if (n & 0x0800)
						badges.push(healthBadge('对端 1000BASE-T 全双工能力 · 1000FULL', '#1a7f37'));
					if (n & 0x0400)
						badges.push(healthBadge('对端 1000BASE-T 半双工能力 · 1000HALF', '#666'));
					card.appendChild(E('div', {}, badges));
				} else if (speed !== 1000) {
					card.appendChild(E('p', { 'style': 'color:#8a6d3b;font-size:13px;' },
						'当前不是 1000BASE-T 链路：0x0a 的高位状态位无效，仅记录原始寄存器与低 8 位采样值。'));
				}

				var total = 0;
				samples.forEach(function(s) { if (s.idle != null) total += s.idle; });
				card.appendChild(E('div', { 'style': 'font-size:13px;line-height:1.8em;margin-top:6px;' }, [
					E('div', {}, '空闲误码（本次采样，读清零）：' + (last.idle == null ? '?' : last.idle)),
					E('div', {}, '窗口累计空闲误码：' + total),
					E('div', {}, 'carrier-down 计数：' + (last.down == null ? '?' : last.down))
				]));

				card.appendChild(E('div', { 'style': 'font-size:12px;color:#666;margin-top:6px;' },
					'近期空闲误码增量（最近 ' + Math.min(samples.length, 60) + ' 次采样）'));
				card.appendChild(healthBars(samples));
				cards.appendChild(card);
			});

			if (!any) {
				healthBody.appendChild(E('div', { 'class': 'alert-message warning' },
					'暂无采样数据。后台采样守护启动后会在 /tmp 写入内存日志。'));
			}
			healthBody.appendChild(cards);

			var recent = [];
			PORTS.forEach(function(p) {
				byPort[p.id].slice(-12).forEach(function(s) { recent.push({ p: p, s: s }); });
			});
			recent.sort(function(a, b) { return b.s.ts - a.s.ts; });
			recent = recent.slice(0, 16);

			if (recent.length) {
				var tb = E('tbody');
				recent.forEach(function(r) {
					var s = r.s;
					tb.appendChild(E('tr', {}, [
						E('td', {}, fmtHealthTime(s.ts)),
						E('td', {}, r.p.label),
						E('td', { 'style': 'font-family:monospace;' }, s.rawText),
						E('td', {}, s.idle == null ? '?' : String(s.idle)),
						E('td', {}, s.down == null ? '?' : String(s.down)),
						E('td', {}, s.speed == null ? '?' : String(s.speed))
					]));
				});
				healthBody.appendChild(E('h4', { 'style': 'margin-top:16px;' }, '最近采样日志（内存）'));
				healthBody.appendChild(E('table', { 'class': 'table', 'style': 'width:100%;' }, [
					E('thead', {}, E('tr', {}, [
						E('th', {}, '时间'),
						E('th', {}, '端口'),
						E('th', {}, '0x0a'),
						E('th', {}, '空闲误码增量'),
						E('th', {}, 'carrier-down'),
						E('th', {}, '速率 Mb/s')
					])),
					tb
				]));
			}
		}

		function refreshHealth() {
			if (healthBusy)
				return;
			healthBusy = true;
			callPhyHealth().then(function(res) {
				healthBusy = false;
				renderHealth(res);
			}, function(err) {
				healthBusy = false;
				renderHealth({ ok: false, error: errText(err) });
			});
		}

		healthPanel.appendChild(E('p', { 'style': 'color:#666;' },
			'读取 QCA8075 的 1000BASE-T 状态寄存器（C22 0x0a / Linux MII_STAT1000），展示 4 个端口的本地/远端接收器（均衡器）状态、主从协商及空闲误码。'));
		healthPanel.appendChild(E('p', { 'style': 'color:#666;' },
			'位义（Linux include/uapi/linux/mii.h）：bit15 MSFAIL=主从协商失败；bit14 MSRES=1 Master / 0 Slave；bit13 LOCALRXOK=本地接收 OK；bit12 REMRXOK=远端接收 OK；bit11/10=对端 1000BASE-T 全/半双工能力；低 8 位=Idle Error Count。高位仅在 1000BASE-T 链路时有效。'));
		healthPanel.appendChild(E('div', {
			'style': 'margin:8px 0;padding:8px 10px;background:#fff8e1;border:1px solid #e0c97a;border-radius:6px;font-size:13px;'
		}, '定时记录在内存：/usr/share/netdiag/healthd.sh 每 30 秒采样一次，写入 /tmp/netdiag_phy_health.log（tmpfs；重启清空，不写闪存）。0x0a 低 8 位为读清零（Read-to-Clear），因此每次记录的是距上次采样的新增空闲误码，窗口累计为这些增量之和；carrier-down 来自 /sys/class/net/*/carrier_down_count（本次开机累计）。'));
		healthPanel.appendChild(healthBody);

		/* ---------------- 802.3az EEE tab ---------------- */
		var eeePanel = E('div');
		var eeeBody = E('div', { 'style': 'margin-top:10px;' },
			E('p', { 'style': 'color:#666;' }, '正在读取节能以太网状态…'));
		var eeeMsg = E('p', { 'style': 'min-height:1.2em;margin:6px 0;' });
		var eeeBusy = false;

		function setEeeMessage(text, isError) {
			eeeMsg.textContent = text || '';
			eeeMsg.style.color = isError ? '#b3261e' : '#1a7f37';
		}

		function renderEee(res) {
			while (eeeBody.firstChild)
				eeeBody.removeChild(eeeBody.firstChild);

			if (!res || res.ok !== true) {
				eeeBody.appendChild(E('div', { 'class': 'alert-message warning' },
					'读取节能以太网状态失败：' + (res && res.error ? res.error : '未知错误')));
				return;
			}

			var ports = res.ports || {};
			var cards = E('div', {
				'style': 'display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:12px;margin-top:12px;'
			});

			PORTS.forEach(function(p) {
				var info = ports[p.id] || {};
				var enabled = (info.enabled === true || info.enabled === 1 || info.enabled === '1');
				var eee1000 = (info.eee1000 === true || info.eee1000 === 1 || info.eee1000 === '1');
				var eee100 = (info.eee100 === true || info.eee100 === 1 || info.eee100 === '1');
				var speed = parseInt(info.speed, 10);
				var card = E('div', {
					'style': 'border:1px solid #ccc;border-radius:8px;padding:10px 12px;background:' +
						(enabled ? '#eef8f0' : '#f5f5f5') + ';'
				});

				card.appendChild(E('div', { 'style': 'font-weight:700;font-size:16px;' },
					p.label + ' · PHY ' + p.addr));
				card.appendChild(E('div', { 'style': 'margin-top:4px;' },
					healthBadge(enabled ? 'EEE 已开启' : 'EEE 已关闭', enabled ? '#1a7f37' : '#666')));
				card.appendChild(E('div', { 'style': 'font-family:monospace;margin:6px 0;' },
					'MMD7 0x3c = ' + String(info.raw || '?')));
				card.appendChild(E('div', { 'style': 'font-size:13px;line-height:1.7em;' }, [
					E('div', {}, '1000BASE-T EEE：' + (eee1000 ? '开' : '关') +
						' · 100BASE-TX EEE：' + (eee100 ? '开' : '关')),
					E('div', {}, '链路速率：' + (speed > 0 ? speed + ' Mb/s' : '无链路'))
				]));

				var btn = E('button', {
					'type': 'button',
					'class': 'btn ' + (enabled ? 'cbi-button-negative' : 'cbi-button-action'),
					'style': 'margin-top:6px;'
				}, enabled ? '关闭 EEE' : '开启 EEE');

				btn.addEventListener('click', function() {
					if (eeeBusy)
						return;
					var action = enabled ? '关闭' : '开启';
					if (!window.confirm('该操作会触发一次自协商，导致断连。\n\n确认' +
						action + ' ' + p.label + ' 的节能以太网（802.3az EEE）吗？'))
						return;

					eeeBusy = true;
					btn.disabled = true;
					btn.textContent = '处理中…';
					callEeeSet(p.id, enabled ? '1' : '0').then(function(res) {
						eeeBusy = false;
						if (!res || res.ok !== true) {
							setEeeMessage('操作失败：' + (res && res.error ? res.error : '未知错误'), true);
							renderEee(ports ? { ok: true, ports: ports } : res);
							return;
						}
						renderEee(res);
						setEeeMessage(p.label + (enabled ? ' 已关闭节能以太网（EEE）。' : ' 已开启节能以太网（EEE）。'), false);
					}, function(err) {
						eeeBusy = false;
						setEeeMessage('操作请求失败：' + errText(err), true);
						renderEee({ ok: true, ports: ports });
					});
				});

				card.appendChild(btn);
				cards.appendChild(card);
			});

			eeeBody.appendChild(cards);
		}

		function refreshEee() {
			callEeeStatus().then(function(res) {
				renderEee(res);
			}, function(err) {
				renderEee({ ok: false, error: errText(err) });
			});
		}

		var eeeRefreshBtn = E('button', { 'type': 'button', 'class': 'btn' }, '刷新状态');
		eeeRefreshBtn.addEventListener('click', function() {
			if (!eeeBusy) {
				setEeeMessage('正在刷新状态…', false);
				refreshEee();
			}
		});

		eeePanel.appendChild(E('p', { 'style': 'color:#666;' },
			'显示 QCA8075 各端口 IEEE 802.3az 节能以太网（EEE）状态。控制寄存器为 MMD7 0x3c：bit2（0x0004）=1000BASE-T EEE，bit1（0x0002）=100BASE-TX EEE；两位都置位时 EEE 启用。'));
		eeePanel.appendChild(E('div', { 'class': 'alert-message warning', 'style': 'margin:12px 0;' },
			'开启或关闭 EEE 会修改 MMD7 0x3c 并触发一次自协商，导致链路短暂断连；点击按钮后需再次确认。设置会写入 /etc/config/netdiag 的 disable_eee 选项（缺省 1=关闭 EEE），开机时由 /etc/init.d/netdiag 应用。'));
		eeePanel.appendChild(eeeBody);
		eeePanel.appendChild(eeeMsg);
		eeePanel.appendChild(E('p', {}, [eeeRefreshBtn]));

		/* ---------------- tab bar ---------------- */
		var tabDefs = [
			{ id: 'cabletest', label: '线缆检测', panel: cablePanel },
			{ id: 'hibernation', label: '端口节能休眠', panel: hiberPanel },
			{ id: 'health', label: '物理层健康', panel: healthPanel },
			{ id: 'eee', label: '节能以太网', panel: eeePanel }
		];
		var tabButtons = {};
		var tabBar = E('div', { 'style': 'display:flex;gap:8px;margin:12px 0;' });

		function showTab(id) {
			tabDefs.forEach(function(t) {
				var active = (t.id === id);
				t.panel.style.display = active ? '' : 'none';
				var b = tabButtons[t.id];
				b.style.fontWeight = active ? '700' : '400';
				b.style.borderBottom = active ? '3px solid #0969da' : '3px solid transparent';
				b.style.background = active ? '#f0f6ff' : '';
			});

			if (healthTimer) {
				window.clearInterval(healthTimer);
				healthTimer = null;
			}
			if (id === 'health') {
				refreshHealth();
				healthTimer = window.setInterval(refreshHealth, 5000);
			}
			if (id === 'eee')
				refreshEee();
		}

		tabDefs.forEach(function(t) {
			var b = E('button', {
				'type': 'button',
				'class': 'btn',
				'style': 'padding:6px 14px;border-radius:6px 6px 0 0;'
			}, t.label);
			b.addEventListener('click', function() { showTab(t.id); });
			tabButtons[t.id] = b;
			tabBar.appendChild(b);
		});

		var hashTab = window.location.hash.replace(/^#/, '');
		showTab((hashTab === 'hibernation' || hashTab === 'health' || hashTab === 'eee') ? hashTab : 'cabletest');

		return E('div', { 'class': 'cbi-map' }, [
			E('h2', {}, '交换机工具'),
			E('div', { 'class': 'cbi-map-descr' },
				'ZN-M2 / QCA8075 交换机端口工具：线缆检测（CDT）、端口 PHY 节能休眠、物理层健康与节能以太网（802.3az EEE）。'),
			tabBar,
			cablePanel,
			hiberPanel,
			healthPanel,
			eeePanel
		]);
	}
});

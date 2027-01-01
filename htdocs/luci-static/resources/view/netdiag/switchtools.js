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

var PORTS = [
	{ id: 'wan', label: 'WAN' },
	{ id: 'lan1', label: 'LAN1' },
	{ id: 'lan2', label: 'LAN2' },
	{ id: 'lan3', label: 'LAN3' }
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
	if (code === 2 || code === 3)
		count = (n >> 8) & 0xff;
	else if (code >= 4)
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
				grid.appendChild(E('div', {
					'style': 'border:1px solid ' + ps.border + ';background:' + ps.bg +
						';border-radius:8px;padding:10px 12px;min-height:5.5em;'
				}, [
					E('div', { 'style': 'font-size:12px;color:#666;' }, pair.name + '（引脚 ' + pair.pins + '）'),
					E('div', { 'style': 'font-size:20px;font-weight:700;color:' + ps.color + ';margin:4px 0;' }, ps.text),
					E('div', { 'style': 'font-size:13px;color:#444;min-height:1.2em;' }, len ? '故障距离约 ' + len : '')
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
					' · 状态码：1=正常，0=无效(Invalid)，2=开路，3=短路，4+=串扰；故障距离 = 计数 × 0.824 米。')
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
			'通过 802.3ah CDT 对 QCA8075 交换机端口的网线逐对检测（开路 / 短路 / 串扰与故障距离）。仅允许对无链路（link down）的端口测试；在线端口会被拒绝。'));
		cablePanel.appendChild(E('div', { 'class': 'alert-message warning', 'style': 'margin:12px 0;' },
			'警告：CDT 只应在无链路（link down）的端口上运行。请先拔掉网线或断开对端设备；在线端口会被拒绝。CDT 会强制 PHY 重新协商，链路可能闪断数秒；单次测试，切勿循环批量执行。'));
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

		/* ---------------- tab bar ---------------- */
		var tabDefs = [
			{ id: 'cabletest', label: '线缆检测', panel: cablePanel },
			{ id: 'hibernation', label: '端口节能休眠', panel: hiberPanel }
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

		showTab(window.location.hash === '#hibernation' ? 'hibernation' : 'cabletest');

		return E('div', { 'class': 'cbi-map' }, [
			E('h2', {}, '交换机工具'),
			E('div', { 'class': 'cbi-map-descr' },
				'ZN-M2 / QCA8075 交换机端口工具：线缆检测（CDT）与端口 PHY 节能休眠控制。'),
			tabBar,
			cablePanel,
			hiberPanel
		]);
	}
});

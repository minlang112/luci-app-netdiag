'use strict';
'require view';
'require rpc';

var callCableTest = rpc.declare({
	object: 'luci.netdiag',
	method: 'cable_test',
	params: ['port'],
	expect: { ok: false }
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

function pairState(code) {
	if (code === 1)
		return { text: '正常', color: '#1a7f37', bg: '#f2fbf4', border: '#1a7f37' };
	if (code === 0)
		return { text: '测试失败', color: '#b3261e', bg: '#fff5f5', border: '#b3261e' };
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
		return Promise.resolve();
	},

	render: function() {
		var select = E('select', { 'class': 'cbi-input-select', 'style': 'min-width:6em;' },
			PORTS.map(function(p) {
				return E('option', { 'value': p.id }, p.label);
			}));
		var button = E('button', { 'type': 'button', 'class': 'btn cbi-button cbi-button-action' }, '开始检测');
		var resultEl = E('div', { 'style': 'margin-top:16px;' },
			E('p', { 'style': 'color:#666;' }, '请选择端口后开始检测。'));

		function renderResult(res, portId) {
			while (resultEl.firstChild)
				resultEl.removeChild(resultEl.firstChild);

			if (!res || res.ok !== true) {
				resultEl.appendChild(E('div', { 'class': 'alert-message warning' },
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

			resultEl.appendChild(E('div', { 'class': 'cbi-section', 'style': 'margin-top:8px;' }, [
				E('p', { 'style': 'margin:6px 0;' },
					'端口：' + portId.toUpperCase() + ' · PHY 地址：' + String(res.phy) +
					' · 速率：' + String(res.speed) + ' Mb/s' +
					' · carrier-down：' + String(res.carrier_down)),
				grid,
				E('p', { 'style': 'color:#666;font-size:12px;margin-top:8px;' },
					'原始状态：' + String(res.status) +
					' · 状态码：1=正常，0=测试失败，2=开路，3=短路，4+=串扰；故障距离 = 计数 × 0.824 米。')
			]));
		}

		button.addEventListener('click', function() {
			if (button.disabled)
				return;
			var portId = select.value;
			button.disabled = true;
			button.textContent = '检测中…';
			resultEl.innerHTML = '';
			resultEl.appendChild(E('p', { 'style': 'color:#666;' }, '正在执行 CDT 线缆自检（约 1 秒）…'));

			callCableTest(portId).then(function(res) {
				renderResult(res, portId);
			}, function(err) {
				resultEl.innerHTML = '';
				resultEl.appendChild(E('div', { 'class': 'alert-message warning' },
					'检测请求失败：' + (err && err.message ? err.message : String(err))));
			}).then(function() {
				button.disabled = false;
				button.textContent = '开始检测';
			});
		});

		return E('div', { 'class': 'cbi-map' }, [
			E('h2', {}, '交换机线缆检测'),
			E('div', { 'class': 'cbi-map-descr' },
				'通过 802.3ah CDT 对 QCA8075 交换机端口的网线逐对检测（开路 / 短路 / 串扰与故障距离）。'),
			E('div', { 'class': 'alert-message warning', 'style': 'margin:12px 0;' },
				'警告：CDT 会强制所选端口的 PHY 重新协商，链路会闪断数秒。请避开正在承载关键业务的链路；检测为单次触发，请勿循环批量测试（对边际线缆反复 CDT 可能使链路需要重启才能恢复）。'),
			E('div', { 'class': 'cbi-section' }, [
				E('div', { 'class': 'cbi-value' }, [
					E('label', { 'class': 'cbi-value-title' }, '端口'),
					E('div', { 'class': 'cbi-value-field' }, [select, ' ', button])
				])
			]),
			resultEl
		]);
	}
});

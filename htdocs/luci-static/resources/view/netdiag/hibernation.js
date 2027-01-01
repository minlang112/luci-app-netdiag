'use strict';
'require view';
'require rpc';

var callStatus = rpc.declare({
	object: 'luci.netdiag',
	method: 'hibernate_status',
	expect: { ok: false }
});

var callSet = rpc.declare({
	object: 'luci.netdiag',
	method: 'hibernate_set',
	params: ['port', 'disable'],
	expect: { ok: false }
});

var PORTS = [
	{ id: 'wan', label: 'WAN' },
	{ id: 'lan1', label: 'LAN1' },
	{ id: 'lan2', label: 'LAN2' },
	{ id: 'lan3', label: 'LAN3' }
];

return view.extend({
	load: function() {
		return callStatus().catch(function(err) {
			return { ok: false, error: err && err.message ? err.message : String(err) };
		});
	},

	render: function(status) {
		var bodyEl = E('div', { 'class': 'cbi-section' });
		var messageEl = E('p', { 'style': 'min-height:1.2em;margin:6px 0;' });
		var busy = false;

		function setMessage(text, isError) {
			messageEl.textContent = text || '';
			messageEl.style.color = isError ? '#b3261e' : '#1a7f37';
		}

		function draw(st) {
			while (bodyEl.firstChild)
				bodyEl.removeChild(bodyEl.firstChild);

			if (!st || st.ok !== true) {
				bodyEl.appendChild(E('div', { 'class': 'alert-message warning' },
					'读取 PHY 休眠状态失败：' + (st && st.error ? st.error : '未知错误')));
				return;
			}

			var ports = st.ports || {};
			var tbody = E('tbody');
			PORTS.forEach(function(p) {
				var info = ports[p.id];
				if (!info)
					return;
				var on = info.hibernate === true || info.hibernate === 1 ||
					info.hibernate === '1' || info.hibernate === 'true';
				var btn = E('button', {
					'type': 'button',
					'class': 'btn cbi-button ' + (on ? 'cbi-button-action' : 'cbi-button-neutral')
				}, on ? '关闭节能休眠' : '恢复休眠');

				btn.addEventListener('click', function() {
					if (busy)
						return;
					busy = true;
					setMessage('正在处理…', false);
					callSet(p.id, on ? '1' : '0').then(function(res) {
						if (!res || res.ok !== true) {
							setMessage('操作失败：' + (res && res.error ? res.error : '未知错误'), true);
							return;
						}
						draw(res);
						setMessage(on ? '已关闭 ' + p.label + ' 的节能休眠，并保存配置。'
							: '已恢复 ' + p.label + ' 的休眠。', false);
					}, function(err) {
						setMessage('操作请求失败：' + (err && err.message ? err.message : String(err)), true);
					}).then(function() {
						busy = false;
					});
				});

				tbody.appendChild(E('tr', {}, [
					E('td', {}, p.label),
					E('td', {}, String(info.phy)),
					E('td', { 'style': 'color:' + (on ? '#b3261e' : '#1a7f37') + ';' }, [
						E('span', {}, on ? '休眠开启' : '休眠已关闭'),
						' ',
						E('small', { 'style': 'color:#666;' }, '(' + (info.raw || '?') + ')')
					]),
					E('td', {}, btn)
				]));
			});

			bodyEl.appendChild(E('table', { 'class': 'table', 'style': 'width:100%;' }, [
				E('thead', {}, E('tr', {}, [
					E('th', {}, '端口'),
					E('th', {}, 'PHY 地址'),
					E('th', {}, '当前硬件状态'),
					E('th', {}, '操作')
				])),
				tbody
			]));
		}

		draw(status);

		var refreshBtn = E('button', { 'type': 'button', 'class': 'btn' }, '刷新状态');
		refreshBtn.addEventListener('click', function() {
			callStatus().then(function(res) {
				draw(res);
				setMessage('状态已刷新。', false);
			}, function(err) {
				setMessage('刷新失败：' + (err && err.message ? err.message : String(err)), true);
			});
		});

		return E('div', { 'class': 'cbi-map' }, [
			E('h2', {}, '端口节能休眠'),
			E('div', { 'class': 'cbi-map-descr' },
				'关闭指定交换机端口的 PHY 节能休眠（QCA8075 调试寄存器 0x0b 的 PS_HIB_EN，bit15）。关闭后 PHY 在空闲时不再进入休眠，可避免边际线缆上唤醒重训练造成的链路抖动；代价是空闲功耗略增。'),
			E('div', { 'class': 'alert-message warning', 'style': 'margin:12px 0;' },
				'仅影响所选端口。点击按钮立即写入 PHY 寄存器并保存到 UCI；开机时由 /etc/init.d/netdiag 自动恢复该设置。'),
			bodyEl,
			messageEl,
			E('p', {}, refreshBtn)
		]);
	}
});

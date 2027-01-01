'use strict';
'require view';
'require form';
'require uci';
'require rpc';

const callStatus = rpc.declare({
	object: 'luci.netdiag',
	method: 'status',
	expect: { enabled: 0 }
});

const callReload = rpc.declare({
	object: 'luci.netdiag',
	method: 'reload'
});

return view.extend({
	load() {
		return Promise.all([
			uci.load('netdiag'),
			callStatus()
		]);
	},

	render([, status]) {
		const m = new form.Map('netdiag', _('Netdiag'), _('OpenWrt 25.12 LuCI App Template'));

		const s = m.section(form.TypedSection, 'netdiag', _('Settings'));
		s.anonymous = true;

		const o = s.option(form.Flag, 'enabled', _('Enable'));
		o.rmempty = false;

		const st = s.option(form.DummyValue, '_status', _('Runtime Status'));
		st.cfgvalue = () => status.enabled ? _('Running') : _('Stopped');

		return m.render();
	},

	handleSaveApply(ev, mode) {
		return this.handleSave(ev).then(() => callReload());
	}
});

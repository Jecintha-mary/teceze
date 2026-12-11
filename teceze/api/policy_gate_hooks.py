"""Hook settings for the Company Policies gate, used by teceze/hooks.py.

Frappe reads hooks only from hooks.py, so hooks.py still lists the settings,
but takes the policy gate's values from here:

	from teceze.api import policy_gate_hooks as _policy_gate

	app_include_css = [..., *_policy_gate.APP_INCLUDE_CSS]
	app_include_js = [..., *_policy_gate.APP_INCLUDE_JS]
	before_request = [..., *_policy_gate.BEFORE_REQUEST]

This module only uses the standard library: hooks.py imports it whenever the
app loads, so an error here would affect the whole site.
"""

import os

# apps/teceze/teceze (this file is in apps/teceze/teceze/api/)
_APP_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def asset_url(path):
	
	try:
		version = int(os.path.getmtime(os.path.join(_APP_DIR, "public", path)))
	except OSError:
		return f"/assets/teceze/{path}"
	return f"/assets/teceze/{path}?v={version}"


APP_INCLUDE_CSS = [asset_url("css/policy_gate.css")]

APP_INCLUDE_JS = [asset_url("js/policy_gate.js")]

BEFORE_REQUEST = ["teceze.api.policy_acceptance.enforce_policy_lock"]
package http.authz

import rego.v1

default allow := false

# Anyone may read what is public
allow if {
	input.method == "GET"
	input.path[0] == "public"
}

# People may see their own salary
allow if {
	input.method == "GET"
	input.path == ["salary", input.user]
}

# Managers may see the salary of those who report to them
allow if {
	some report in data.reports[input.user]
	input.path == ["salary", report]
}

reasons contains msg if {
	not allow
	msg := sprintf("%s may not %s /%s", [input.user, input.method, concat("/", input.path)])
}

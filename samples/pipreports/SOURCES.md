Both files are original synthetic examples, released under MIT with Muestro. The packages and environment are fictional.

- `inventory.json` follows the [pip inspect v1 specification](https://pip.pypa.io/en/stable/reference/inspect-report/). It includes a legacy package with no requested flag and an optional print requirement.
- `selection.json` follows the [pip installation report v1 specification](https://pip.pypa.io/en/stable/reference/installation-report/). It records a requested extra and a yanked dependency. The reserved URLs are placeholders.

Requirement names are compared using [Python package name normalization](https://packaging.python.org/en/latest/specifications/name-normalization/). The report alone cannot establish that a selection was installed or that a conditional requirement applies.

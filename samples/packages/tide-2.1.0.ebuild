# Copyright 2026 Harbour Works
# Distributed under the terms of the MIT licence

EAPI=8

PYTHON_COMPAT=( python3_{11..13} )
inherit desktop python-single-r1 xdg

DESCRIPTION="Tide times for the beach you are on"
HOMEPAGE="https://example.org/tide"
SRC_URI="https://example.org/${PN}/${P}.tar.xz"

LICENSE="MIT"
SLOT="0"
KEYWORDS="~amd64 ~arm64"
IUSE="+harbours"
REQUIRED_USE="${PYTHON_REQUIRED_USE}"

RDEPEND="${PYTHON_DEPS}
	media-fonts/inter"

src_install() {
	dobin tide
	domenu tide.desktop
	doicon -s 128 tide.png
	if use harbours; then
		insinto /usr/share/tide
		doins harbours.json
	fi
	einstalldocs
}

SUMMARY = "A small model of the planets"
DESCRIPTION = "Shows where the planets are today, on any screen."
HOMEPAGE = "https://example.org/orrery"
LICENSE = "MIT"
LIC_FILES_CHKSUM = "file://LICENSE;md5=0835ade698e0bcf8506ecda2f7b4f302"

DEPENDS = "cairo"
RDEPENDS:${PN} = "ttf-dejavu-sans"

SRC_URI = "git://example.org/orrery.git;protocol=https;branch=main \
           file://orrery.service \
           file://0001-use-framebuffer.patch \
           "
SRCREV = "4f1d5b6a0c3e2d7f8a9b0c1d2e3f4a5b6c7d8e9f"
S = "${WORKDIR}/git"

inherit meson pkgconfig systemd

PACKAGECONFIG ??= "${@bb.utils.filter('DISTRO_FEATURES', 'wayland', d)}"
PACKAGECONFIG[wayland] = "-Dwayland=true,-Dwayland=false,wayland"

SYSTEMD_SERVICE:${PN} = "orrery.service"

do_install:append() {
    install -d ${D}${systemd_system_unitdir}
    install -m 0644 ${WORKDIR}/orrery.service ${D}${systemd_system_unitdir}
}

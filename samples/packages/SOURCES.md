# Samples of packages, installers and app files

Bigger files, and files under licences that ask for more, are in remote.json.

## Real files

- box-breathing.apk: Box Breathing 1.0.12 from F-Droid (dev.cosmoslab.boxbreathing), MIT.
- dynamic-features.aab: from google/bundletool, test data `install-time-permanent-modules.aab`, Apache-2.0. Cut down: the compiled code and entries over 30 KB were left out; the manifests and resource tables are as they were.
- cJSON-1.7.19-r1.apk: from OpenWrt snapshots, in the third edition of the Alpine package format, MIT.
- TestAppxPackage_x64.appx: from microsoft/msix-packaging test data, MIT.
- dummy.dmg, dummy.msi: from sassoftware/relic, functional test packages, Apache-2.0.
- aws-dummy.box: `dummy.box` from mitchellh/vagrant-aws, MIT.
- cowpy-1.1.5.conda, cowpy-1.1.0-py_1.tar.bz2: from conda-forge, Apache-2.0.
- sl-5.02-1-x86_64.hpkg: from HaikuPorts, under the permissive licence of the program (Toyoda).
- FIGlet 2.2.5, BSD-3-Clause, as packed by Fedora (.rpm), Void Linux (.xbps), Solus (.eopkg), NetBSD (figlet-2.2.5nb2.tgz) and Tiny Core (.tcz).

## Made for the test

"Tide" is a make-believe app. Its packages were written for this project with a separate script that follows the published layouts and shares no code with the readers here. Free to use (CC0). The programs inside are stubs, and nothing in them is signed.

- With the tool that belongs to the format: tide_2.1.0-1_all.deb (dpkg-deb), tide-2.1.0-1.noarch.rpm (rpmbuild), org.example.Tide.flatpak (the variants written by GLib).
- By script: every other file whose name starts with tide, Tide, org.example or harbour, and windows10.0-kb0000001-x64.msu, PKGBUILD and APKBUILD.
- box-breathing.apks and box-breathing.xapk are the real app above, wrapped in the layout of each set.

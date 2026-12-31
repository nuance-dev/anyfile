Name: tide
Version: 2.1.0
Release: 1
Summary: Tide times for the beach you are on
License: MIT
URL: https://example.org/tide
Vendor: Harbour Works
BuildArch: noarch
Requires: python3

%description
Tide shows when the sea comes in and when it goes out, for the nearest
harbour, as one line you can read from across the room. It works
without a signal.

%prep

%build

%install
make install DESTDIR=%{buildroot} PREFIX=/usr

%files
/usr/bin/tide
/usr/share/applications/tide.desktop
/usr/share/icons/hicolor/128x128/apps/tide.png
/usr/share/tide
/usr/share/doc/tide

%changelog
* Thu Jan 01 2026 Harbour Works <hello@example.org> - 2.1.0-1
- Spring tides are marked

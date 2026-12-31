AUTOMAKE_OPTIONS = foreign subdir-objects
ACLOCAL_AMFLAGS = -I m4
SUBDIRS = . po doc

bin_PROGRAMS = orrery
orrery_SOURCES = \
	src/main.c \
	src/planets.c src/planets.h \
	src/draw.c src/draw.h
orrery_CPPFLAGS = -DDATADIR=\"$(pkgdatadir)\"
orrery_CFLAGS = $(CAIRO_CFLAGS) $(WARN_CFLAGS)
orrery_LDADD = $(CAIRO_LIBS) -lm

dist_pkgdata_DATA = data/planets.csv
dist_man_MANS = doc/orrery.1

check_PROGRAMS = tests/kepler
tests_kepler_SOURCES = tests/kepler.c src/planets.c
tests_kepler_LDADD = -lm
TESTS = $(check_PROGRAMS)

if ENABLE_ICONS
icondir = $(datadir)/icons/hicolor/scalable/apps
dist_icon_DATA = data/orrery.svg
endif

EXTRA_DIST = README.md autogen.sh
CLEANFILES = *.gcov

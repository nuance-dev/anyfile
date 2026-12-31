AC_PREREQ([2.69])
AC_INIT([orrery], [1.4.0], [bugs@example.org])
AC_CONFIG_SRCDIR([src/main.c])
AC_CONFIG_HEADERS([config.h])
AC_CONFIG_MACRO_DIRS([m4])
AM_INIT_AUTOMAKE([1.15 foreign])

AC_PROG_CC
AC_USE_SYSTEM_EXTENSIONS
PKG_PROG_PKG_CONFIG

AC_ARG_ENABLE([icons],
  [AS_HELP_STRING([--disable-icons], [do not install icons])],
  [], [enable_icons=yes])
AM_CONDITIONAL([ENABLE_ICONS], [test "x$enable_icons" = xyes])

PKG_CHECK_MODULES([CAIRO], [cairo >= 1.16])
AC_CHECK_HEADERS([sys/ioctl.h unistd.h])
AC_SEARCH_LIBS([sincos], [m], [], [
  AC_MSG_WARN([sincos is missing, using sin and cos])
])

WARN_CFLAGS="-Wall -Wextra"
AC_SUBST([WARN_CFLAGS])

AC_CONFIG_FILES([Makefile doc/Makefile po/Makefile.in])
AC_OUTPUT

AS_ECHO(["
  Install to:  $prefix
  Icons:       $enable_icons
"])

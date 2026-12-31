QT       += core gui widgets network
CONFIG   += c++17 release
TARGET    = tides
TEMPLATE  = app
VERSION   = 1.4.0

DEFINES  += QT_DEPRECATED_WARNINGS APP_VERSION=\\\"$$VERSION\\\"

SOURCES  += \
    main.cpp \
    mainwindow.cpp \
    tidemodel.cpp

HEADERS  += \
    mainwindow.h \
    tidemodel.h

FORMS     += mainwindow.ui
RESOURCES += icons.qrc
TRANSLATIONS = lang/tides_es.ts lang/tides_fi.ts

win32: RC_ICONS = icons/tides.ico
macx {
    ICON = icons/tides.icns
    QMAKE_INFO_PLIST = Info.plist
}
unix:!macx {
    target.path = $$PREFIX/bin
    INSTALLS += target
}

!exists(secrets.pri): warning("secrets.pri is missing, the map will be empty")

project('orrery', 'c',
  version : '1.4.0',
  license : 'MIT',
  meson_version : '>= 1.1.0',
  default_options : ['c_std=c17', 'warning_level=3', 'b_lto=true'])

cc = meson.get_compiler('c')
cairo = dependency('cairo', version : '>= 1.16')
math = cc.find_library('m', required : false)

conf = configuration_data()
conf.set_quoted('VERSION', meson.project_version())
conf.set('HAVE_SINCOS', cc.has_function('sincos', dependencies : math))
configure_file(output : 'config.h', configuration : conf)

planets = static_library('planets', 'src/planets.c', 'src/kepler.c', dependencies : math)

orrery = executable('orrery',
  'src/main.c', 'src/draw.c',
  link_with : planets,
  dependencies : [cairo, math],
  install : true)

if get_option('tests')
  foreach name : ['kepler', 'dates']
    exe = executable('test-' + name, 'tests' / name + '.c', link_with : planets)
    test(name, exe, timeout : 10)
  endforeach
endif

install_man('doc/orrery.1')
summary({'Cairo' : cairo.version(), 'Tests' : get_option('tests')}, section : 'Options')

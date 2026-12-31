cmake_minimum_required(VERSION 3.21)
project(orrery VERSION 1.4.0 DESCRIPTION "Planets on your desk" LANGUAGES CXX)

option(ORRERY_BUILD_TESTS "Build the tests" ${PROJECT_IS_TOP_LEVEL})

find_package(PkgConfig REQUIRED)
pkg_check_modules(CAIRO REQUIRED IMPORTED_TARGET cairo>=1.16)

add_library(planets src/planets.cpp src/kepler.cpp)
target_include_directories(planets PUBLIC include)
target_compile_features(planets PUBLIC cxx_std_20)

add_executable(orrery src/main.cpp src/draw.cpp)
target_link_libraries(orrery PRIVATE planets PkgConfig::CAIRO)

foreach(target planets orrery)
  if(MSVC)
    target_compile_options(${target} PRIVATE /W4)
  else()
    target_compile_options(${target} PRIVATE -Wall -Wextra -Wpedantic)
  endif()
endforeach()

if(ORRERY_BUILD_TESTS)
  enable_testing()
  include(FetchContent)
  FetchContent_Declare(Catch2
    GIT_REPOSITORY https://github.com/catchorg/Catch2.git
    GIT_TAG        v3.6.0)
  FetchContent_MakeAvailable(Catch2)
  add_executable(tests tests/kepler_test.cpp)
  target_link_libraries(tests PRIVATE planets Catch2::Catch2WithMain)
  add_test(NAME kepler COMMAND tests)
endif()

install(TARGETS orrery RUNTIME DESTINATION bin)

workspace "Orrery"
   configurations { "Debug", "Release" }
   platforms { "x64" }
   startproject "orrery"

   filter "configurations:Debug"
      defines { "DEBUG" }
      symbols "On"

   filter "configurations:Release"
      defines { "NDEBUG" }
      optimize "Speed"

project "planets"
   kind "StaticLib"
   language "C"
   files { "src/planets*.c", "include/**.h" }
   includedirs { "include" }

project "orrery"
   kind "ConsoleApp"
   language "C"
   targetdir "bin/%{cfg.buildcfg}"
   files { "src/main.c", "src/draw.c" }
   links { "planets", "cairo" }

   filter "system:linux"
      links { "m" }
   filter "system:windows"
      files { "data/orrery.rc" }

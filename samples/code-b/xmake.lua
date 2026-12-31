set_project("orrery")
set_version("1.4.0")
set_languages("c17")
add_rules("mode.debug", "mode.release")

add_requires("cairo >=1.16", "catch2")

option("icons")
    set_default(true)
    set_showmenu(true)
    set_description("Install icons")
option_end()

target("planets")
    set_kind("static")
    add_files("src/planets*.c")
    add_includedirs("include", {public = true})

target("orrery")
    set_kind("binary")
    add_deps("planets")
    add_files("src/main.c", "src/draw.c")
    add_packages("cairo")
    if is_plat("linux", "macosx") then
        add_syslinks("m")
    end
    after_build(function (target)
        cprint("${green}built${clear} %s", target:targetfile())
    end)

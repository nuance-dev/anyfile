# Samples of programs

Bigger files, and files whose licence does not allow a copy here, are in remote.json. They are only fetched for tests. Nothing here is ever run by the app.

## Made for this project with real compilers (free to use, CC0)

- LLVM 18 (clang, lld, llvm-rc, llvm-dlltool): Moon Lander.exe, Moon Lander.res, lander.dll, lander.obj, user32.lib (an import library with 17 names), hello.efi, liblander.so, ship-riscv.o, count.bpf.o, greeting-mac, greeting-universal, heat.wasm
- NASM: hello-card.rom
- javac: demo/*.class
- Python 3.13: cafe.cpython-313.pyc
- Lua 5.4: lander.luac

## Made for the test, from the public description of the format (free to use, CC0)

The machine code inside comes from clang or NASM. The file around it was written by a separate script. None of these was tried on the machine it is for.

- hello-os2.exe (LX), hello-dos32.exe (LE), lander.out (a.out), lander.dol, lander.nro, lander.3dsx, lander.xbe, lander.xex (neither packed nor locked), hello.fd (a UEFI volume)
- hello.ljbc (LuaJIT 2.1) and hello.hbc (Hermes 96): the bytecode itself was put together by hand

## From others

- LIB.EXE, LIBH.LIB (MS-DOS 4.0), SORT.EXE, MORE.COM, PROFIL.OBJ (MS-DOS 2.0): https://github.com/microsoft/MS-DOS, MIT, Copyright Microsoft Corporation
- QRCoder.dll: https://www.nuget.org/packages/QRCoder/1.4.3, MIT, Copyright Raffael Herrmann
- elixir_overridable.beam: Elixir 1.17.3, https://github.com/elixir-lang/elixir, Apache-2.0
- mntgfx.card: https://github.com/mntmn/amiga2000-gfxcard, MIT
- subsdk9.nso: https://github.com/skyline-dev/skyline, MIT, Copyright 2020 The Skyline Project

{ pkgs ? import <nixpkgs> { } }:

let
  python = pkgs.python3.withPackages (ps: with ps; [ numpy matplotlib ]);
in
pkgs.mkShell {
  name = "plotting";

  buildInputs = [
    python
    pkgs.ffmpeg
    pkgs.git
  ] ++ pkgs.lib.optionals pkgs.stdenv.isLinux [ pkgs.inotify-tools ];

  shellHook = ''
    export PYTHONDONTWRITEBYTECODE=1
    echo "Python ${python.version} is ready"
  '';
}

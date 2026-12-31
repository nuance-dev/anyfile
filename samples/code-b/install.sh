#!/bin/sh
# Installs the program for this computer
set -eu

base="https://example.org/releases/latest"
bin="${BIN_DIR:-$HOME/.local/bin}"

fail() {
    echo "install: $1" >&2
    exit 1
}

case "$(uname -s)" in
    Linux)  os=linux ;;
    Darwin) os=mac ;;
    *)      fail "this system is not supported" ;;
esac

case "$(uname -m)" in
    x86_64 | amd64)  cpu=x64 ;;
    arm64 | aarch64) cpu=arm64 ;;
    *)               fail "this processor is not supported" ;;
esac

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

curl -fsSL "$base/tides-$os-$cpu.tar.gz" -o "$tmp/tides.tar.gz" || fail "could not download"
tar -xzf "$tmp/tides.tar.gz" -C "$tmp"
mkdir -p "$bin"
mv "$tmp/tides" "$bin/tides"

case ":$PATH:" in
    *":$bin:"*) ;;
    *) echo "Add $bin to your PATH to use it from anywhere." ;;
esac
echo "Installed $("$bin/tides" --version)"

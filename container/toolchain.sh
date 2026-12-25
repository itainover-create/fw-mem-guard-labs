#!/bin/sh
set -eu
# Run in the pinned Debian amd64 root after installing the versioned packages.
# Optional arguments are a local cache for the two verified upstream tarballs.
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
cd "$tmp"
if [ "$#" -eq 2 ]; then
  cp "$1" node.tar.xz
  cp "$2" bloaty.tar.bz2
else
  curl -fsSL --retry 3 https://nodejs.org/dist/v24.22.3/node-v24.22.3-linux-x64.tar.xz -o node.tar.xz
  curl -fsSL --retry 3 https://github.com/google/bloaty/releases/download/v1.1/bloaty-1.1.tar.bz2 -o bloaty.tar.bz2
fi
echo '4f2b175a6d53a5c617a80dba2676238a0688cef28c6da4eba35c7d844e66fcfb  node.tar.xz' | sha256sum -c -
echo 'a308d8369d5812aba45982e55e7c3db2ea4780b7496a5455792fb3dcba9abd6f  bloaty.tar.bz2' | sha256sum -c -
tar --no-same-owner -xJf node.tar.xz --strip-components=1 -C /usr/local node-v24.22.3-linux-x64/bin/node
tar -xjf bloaty.tar.bz2 --no-same-owner
cmake -S bloaty-1.1 -B build -DCMAKE_BUILD_TYPE=Release -DBLOATY_ENABLE_CMAKETARGETS=OFF '-DCMAKE_CXX_COMPILER_ARG1=-include limits'
cmake --build build --target bloaty -j4
install -m755 build/bloaty /usr/local/bin/bloaty
node --version
bloaty --version

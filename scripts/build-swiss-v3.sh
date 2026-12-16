#!/bin/bash
# Rebuild from an unmodified checkout of aloistr/swisseph3 v3.01.01.
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
src="${1:?Pass the upstream Swiss Ephemeris source checkout}"
dest="${2:-$root/packages/swisseph-wasm/wasm}"
mkdir -p "$dest"
dest="$(cd "$dest" && pwd)"
cd "$src"
test "$(git rev-parse HEAD)" = ac39b3302b400b2b5f5de15cb288e338379bd501
git diff --quiet HEAD --
emcc --version | grep -F '7.0.5 '
emcc -Oz -flto -DSE3_NOBUILTIN -sMODULARIZE -sEXPORT_ES6 -sENVIRONMENT=web,worker \
  -sINCOMING_MODULE_JS_API=wasmBinary -sALLOW_MEMORY_GROWTH -sFILESYSTEM=1 -sFORCE_FILESYSTEM -sMALLOC=emmalloc \
  -sEXPORTED_RUNTIME_METHODS=ccall,UTF8ToString,HEAPF64,FS \
  -sEXPORTED_FUNCTIONS=_malloc,_free,_swe_calc_ut,_swe_calc,_swe_julday,_swe_revjul,_swe_sidtime,_swe_deltat,_swe_version,_swe_set_ephe_path,_swe_houses,_swe_azalt,_swe_close,_swe_sol_eclipse_where,_swe_sol_eclipse_how,_swe_lun_eclipse_how,_swe_sol_eclipse_when_glob,_swe_lun_eclipse_when \
  swecl.c sweph.c swephlib.c swejpl.c swemmoon.c swemplan.c swedate.c swehouse.c swehel.c \
  -o "$dest/swisseph.js"
cp ephe/sepl_18.se3 "$dest/swisseph.data"
cp ephe/sepl_{12,24}.se3 "$dest/"
sed 's/[[:blank:]]*$//' LICENSE > "$dest/LICENSE"

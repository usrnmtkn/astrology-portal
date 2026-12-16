# Swiss Ephemeris runtime

The private npm workspace package version is 3.1.1. The underlying
[Swiss Ephemeris engine is 3.01.01](https://github.com/aloistr/swisseph3/tree/ac39b3302b400b2b5f5de15cb288e338379bd501).
See wasm/LICENSE for upstream terms. This workspace replaces the former
0.0.5 wrapper with the subset of the C API used by the reader, Studio and Node.

Use Emscripten 7.0.5 and run bash scripts/build-swiss-v3.sh with an unmodified
upstream checkout at the pinned tag. The loader verifies every asset before use.
After reviewing any changed digest, run node scripts/build-web-swisseph-data.mjs
and its --check mode. Both browser builds use a content-addressed folder.
The primary data file is the exact public DE441 sepl_18.se3 renamed to
swisseph.data. Node mounts both adjacent files at startup. The browser requests
the appropriate neighbour for 1800–1801 and 2398–2399. The accepted date range
remains 1800 through 2399.

To reconstruct legacy subscription identifiers, install swisseph-wasm@0.0.5
in an isolated temporary directory and pass its package folder to
node scripts/build-swiss-calendar-migration.mjs. This checks both options for
void-of-course intervals, including adjacent UTC years. Retain the mapping
across later releases. Changing a published ID can break a saved reading and
create a duplicate subscription entry.

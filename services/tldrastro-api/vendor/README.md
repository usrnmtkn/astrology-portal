# Python calculation build

The source archive contains unmodified public source files only. The service
does not download or select a different core during wheel installation.

* [Swiss Ephemeris 3.01.01](https://github.com/aloistr/swisseph3/tree/ac39b3302b400b2b5f5de15cb288e338379bd501) supplies the root headers, the nine C compilation units listed in the WebAssembly build script, and ephe/sepl_12.se3, sepl_18.se3 and sepl_24.se3. The last three files ship in the wheel and are checked against data.sha256. See SWISS-LICENSE.txt.
* [PySwissEph 2.10.3.2](https://pypi.org/project/pyswisseph/2.10.3.2/) supplies pyswisseph.c and PYSWISSEPH-LICENSE.txt. The source archive SHA-256 from PyPI is c54c305e83dbd5d2b71e58d8a69d8ee41de24c4d3328ce09e2af860a3537624d.

The build removes the exports of SE_FNAME_DFT2, SIMULATE_VICTORVB and SE_TIDAL_MOSEPH from a temporary copy and disables the optional swephelp module. Those constants are absent from the v3 header. The service uses the returned Swiss engine flags. It never selects the legacy Moshier engine.

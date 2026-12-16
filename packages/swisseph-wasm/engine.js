import createModule from "./wasm/swisseph.js";

// All calls use the v3 C API. Keep the obsolete v2 fallback bit separate
// from SEFLG_SWIEPH even though the v3 compatibility header aliases them.
const assets = {
  "swisseph.wasm": "17edee5df2efcbf3006820d8afe87b0944144a9e3c2305f866a7673e6ecc218d",
  "swisseph.data": "1aa2a53de02b896743a13d34d6c652a2d2116621e3ab3776d37118e08ea96f78",
  "sepl_12.se3": "124515f165ed17fe4c02fdd032792393273f6bee45cac8ce1578ba5f82896993",
  "sepl_24.se3": "ccdcf99934a4b210796947317454e3372a9fe61b4cdbd7cd4448b2255b583030"
};

export default class Swiss {
  loads = new Map();

  async verified(name) {
    const bytes = await this.readAsset(name);
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
    if (Array.from(digest, b => b.toString(16).padStart(2, "0")).join("") !== assets[name]) {
      throw new Error("Swiss Ephemeris asset integrity mismatch: " + name);
    }
    return bytes;
  }

  async initSwissEph() {
    const [wasmBinary, data] = await Promise.all([this.verified("swisseph.wasm"), this.verified("swisseph.data")]);
    const m = this.SweModule = await createModule({ wasmBinary });
    if (this.version() !== "3.01.01") throw new Error("Unexpected Swiss Ephemeris engine");
    m.FS.mkdir("/sweph");
    m.FS.writeFile("/sweph/sepl_18.se3", data);
    m.ccall("swe_set_ephe_path", null, ["string"], ["/sweph"]);
  }

  async ensureCoverage(...dates) {
    const needs = [];
    for (const date of dates) {
      const year = date.getUTCFullYear();
      if (year <= 1801) needs.push("sepl_12.se3");
      if (year >= 2398) needs.push("sepl_24.se3");
    }
    await Promise.all(needs.map(name => {
      if (!this.loads.has(name)) {
        const pending = this.verified(name).then(data => {
          this.SweModule.FS.writeFile("/sweph/" + name, data);
          // Drop any file-selection cache retained by a previous search.
          this.SweModule.ccall("swe_set_ephe_path", null, ["string"], ["/sweph"]);
        }).catch(error => { this.loads.delete(name); throw error; });
        this.loads.set(name, pending);
      }
      return this.loads.get(name);
    }));
  }

  version() {
    const m = this.SweModule, address = m._malloc(256);
    try { m._swe_version(address); return m.UTF8ToString(address); }
    finally { m._free(address); }
  }
  close() { this.SweModule._swe_close(); }
  julday(year,month,day,hour,calendar=1) { return this.SweModule._swe_julday(year,month,day,hour,calendar); }
  sidtime(jd) { return this.SweModule._swe_sidtime(jd); }
  deltat(jd) { return this.SweModule._swe_deltat(jd); }
  revjul(jd,calendar=1) {
    const m=this.SweModule, p=m._malloc(24);
    try {
      m._swe_revjul(jd,calendar,p,p+4,p+8,p+16);
      const [year,month,day]=new Int32Array(m.HEAPF64.buffer,p,3);
      return {year,month,day,hour:m.HEAPF64[p/8+2]};
    } finally { m._free(p); }
  }
  calc_ut(jd,body,flags=2) {
    const m=this.SweModule, p=m._malloc(48+256);
    try {
      const returned=m._swe_calc_ut(jd,body,flags,p,p+48);
      if (returned<0 || (returned & 7)!==2) throw new Error("Swiss calculation failed: "+m.UTF8ToString(p+48));
      return m.HEAPF64.slice(p/8,p/8+6);
    } finally { m._free(p); }
  }
  houses(jd,latitude,longitude,system) {
    const m=this.SweModule, p=m._malloc(47*8);
    try {
      const rc=m._swe_houses(jd,latitude,longitude,system.charCodeAt(0),p,p+37*8);
      if (rc < 0) throw new Error("Swiss house calculation failed");
      return {cusps:m.HEAPF64.slice(p/8,p/8+13),ascmc:m.HEAPF64.slice(p/8+37,p/8+47)};
    } finally { m._free(p); }
  }
  azalt(jd,flag,geo,pressure,temperature,coordinates) {
    const m=this.SweModule, p=m._malloc(9*8);
    try {
      m.HEAPF64.set(geo,p/8);
      m.HEAPF64.set(Array.from(coordinates).slice(0,3),p/8+3);
      m._swe_azalt(jd,flag,p,pressure,temperature,p+24,p+48);
      const [azimuth,trueAltitude,apparentAltitude]=m.HEAPF64.slice(p/8+6,p/8+9);
      return {azimuth,trueAltitude,apparentAltitude};
    } finally { m._free(p); }
  }
}

Object.assign(Swiss.prototype, {
  SE_SUN:0, SE_MOON:1, SE_MERCURY:2, SE_VENUS:3, SE_MARS:4, SE_JUPITER:5,
  SE_SATURN:6, SE_URANUS:7, SE_NEPTUNE:8, SE_PLUTO:9, SE_MEAN_NODE:10,
  SE_TRUE_NODE:11, SE_MEAN_APOG:12, SE_OSCU_APOG:13, SE_CHIRON:15,
  SEFLG_SWIEPH:2, SEFLG_MOSEPH:4, SEFLG_SPEED:256, SEFLG_EQUATORIAL:2048,
  SE_ECL2HOR:0, SE_GREG_CAL:1, SE_ECL_TOTAL:4, SE_ECL_ANNULAR:8,
  SE_ECL_PARTIAL:16, SE_ECL_ANNULAR_TOTAL:32, SE_ECL_PENUMBRAL:64,
  SE_ECL_ALLTYPES_SOLAR:63, SE_ECL_ALLTYPES_LUNAR:84
});

import { readFile } from "node:fs/promises";
import Swiss from "./engine.js";

export default class NodeSwiss extends Swiss {
  readAsset(name) {
    return readFile(new URL("./wasm/" + name, import.meta.url));
  }
  async initSwissEph() {
    await super.initSwissEph();
    // Server-side searches can cross an ephemeris boundary synchronously.
    await this.ensureCoverage(new Date("1800-01-01Z"), new Date("2399-12-31Z"));
  }
}

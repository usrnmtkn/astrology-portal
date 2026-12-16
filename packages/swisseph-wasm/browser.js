import Swiss from "./engine.js";

const assetRoot = "/wasm/";
export default class BrowserSwiss extends Swiss {
  async readAsset(name) {
    const response = await fetch(assetRoot + name);
    if (!response.ok) throw new Error(`Swiss Ephemeris asset ${name} returned ${response.status}`);
    return new Uint8Array(await response.arrayBuffer());
  }
}

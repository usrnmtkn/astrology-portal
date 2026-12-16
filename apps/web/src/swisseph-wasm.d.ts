declare module "swisseph-wasm" {
  export default class SwissEph {
    readonly SE_SUN: number;
    readonly SE_MOON: number;
    readonly SE_MERCURY: number;
    readonly SE_VENUS: number;
    readonly SE_MARS: number;
    readonly SE_JUPITER: number;
    readonly SE_SATURN: number;
    readonly SE_URANUS: number;
    readonly SE_NEPTUNE: number;
    readonly SE_PLUTO: number;
    readonly SE_MEAN_NODE: number;
    readonly SE_TRUE_NODE: number;
    readonly SEFLG_SWIEPH: number;
    readonly SEFLG_MOSEPH: number;
    readonly SEFLG_SPEED: number;
    readonly SEFLG_EQUATORIAL: number;
    readonly SE_ECL2HOR: number;

    readonly SweModule: {
      _malloc(size: number): number;
      _free(pointer: number): void;
      ccall(
        name: string,
        returnType: string,
        argumentTypes: string[],
        arguments_: number[]
      ): number;
      UTF8ToString(pointer: number): string;
      HEAPF64: Float64Array;
    };

    initSwissEph(): Promise<void>;
    ensureCoverage(...dates: Date[]): Promise<void>;
    version(): string;
    julday(year: number, month: number, day: number, hour: number): number;
    calc_ut(jd: number, planet: number, flags: number): Float64Array;
    sidtime(jd: number): number;
    azalt(jd: number, flag: number, geopos: number[], pressure: number, temperature: number, coordinates: ArrayLike<number>): {
      azimuth: number;
      trueAltitude: number;
      apparentAltitude: number;
    };
    houses(jd: number, latitude: number, longitude: number, hsys: string): {
      cusps: Float64Array;
      ascmc: Float64Array;
    };
  }
}

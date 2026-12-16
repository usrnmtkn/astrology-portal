import type {HoroscopePeriod, HoroscopeWindow} from '../../../../src/shared/horoscopeWindow.mjs';
export type {HoroscopePeriod, HoroscopeWindow} from '../../../../src/shared/horoscopeWindow.mjs';
export {HOROSCOPE_SIGNS, HOROSCOPE_PERIODS, validateHoroscopeWindow} from '../../../../src/shared/horoscopeWindow.mjs';
export type HoroscopePassage = {sign:string; headline:string; body:string};
export type HoroscopeEdition = {schema:string; window:HoroscopeWindow; passages:HoroscopePassage[]};
export const HOROSCOPE_EDITION_PREFIX:string;
export const HOROSCOPE_EDITION_SCHEMA:string;
export function horoscopeCanonicalJson(value:unknown):string;
export function horoscopeSignLabel(sign:string):string;
export function horoscopeEditionKey(window:HoroscopeWindow):string;
export function isHoroscopeEditionKey(key:string,window:HoroscopeWindow):boolean;
export function validHoroscopeTimeZone(value:unknown):boolean;
export function canonicalHoroscopeTimeZone(value:string):string;
export function horoscopeReaderTimeZones(period:HoroscopePeriod,timeZone:string):string[];
export function validateHoroscopeEdition(value:unknown, complete?:boolean):HoroscopeEdition;
export function emptyHoroscopeEdition(window:HoroscopeWindow):HoroscopeEdition;
export function horoscopeEditionBody(edition:HoroscopeEdition):string;
export function horoscopeEditionFromRow(row:unknown):HoroscopeEdition|null;
export function horoscopeEditionAt(rows:unknown[],period:HoroscopePeriod,at:string,timeZone?:string):HoroscopeEdition|null;
export function horoscopeReadingEdition<T extends { id: string }>(
  rows: T[],
  period: HoroscopePeriod,
  at: string,
  timeZone: string,
  editionId: string | null
): { edition: HoroscopeEdition; row: T | undefined } | null;
export function horoscopeWindowLabel(window:HoroscopeWindow):string;

export function horoscopeReadingSigns(edition:HoroscopeEdition):string[];
export function horoscopeOverviewHeadline(window:HoroscopeWindow):string;

export function horoscopeRejectionPassage(rejection: any, sign: string): {sign: string; headline: string; body: string} | null;
export function validHoroscopeSign(value?:string|null):string|null;
export function horoscopeReaderRoute(defaultSign:string,hash?:string):{period:HoroscopePeriod;sign:string;at:string|null;view:string;planet:string|null;placement:string|null;editionId:string|null};

import {test,expect} from '@playwright/test';
import {emptyHoroscopeEdition,horoscopeEditionKey,horoscopeEditionBody,HOROSCOPE_SIGNS} from '../../apps/web/src/content/horoscopeEditions.mjs';
import {monthlyTimeZoneFixture} from '../helpers/monthly-timezone-fixture.mts';
import {readerResponse} from '../helpers/reader-response';
import {READER_ROW_SCHEMA} from '../../apps/web/src/content/readerRowSchema.mjs';

const edition=emptyHoroscopeEdition({period:'weekly',audience:'rising',timeZone:'America/New_York',startsAt:'2026-09-21T04:00:00.000Z',endsAt:'2026-09-28T04:00:00.000Z'});
edition.passages=edition.passages.map(p=>({...p,headline:`${p.sign[0].toUpperCase()+p.sign.slice(1)} & ${p.sign[0].toUpperCase()+p.sign.slice(1)} Rising`,body:`The ${p.sign} weekly opening stays complete.\n\nThe ${p.sign} weekly ending stays complete.`}));
const row={id:'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',content_key:horoscopeEditionKey(edition.window),surface:'sky',mode:'article',status:'LIVE',lane:'serving',review_state:null,body:horoscopeEditionBody(edition),sections:{horoscopeEdition:edition}};

for(const [width,theme] of [[390,'light'],[390,'dark'],[1440,'light'],[1440,'dark']] as const){
 test(`Saved location, published edition timing and SVG sign navigation ${width} ${theme}`,async({browser,baseURL,storageState})=>{
  const context=await browser.newContext({baseURL,storageState,timezoneId:'Australia/Sydney',viewport:{width,height:1100}});
  try{
   const page=await context.newPage();const errors:string[]=[];page.on('pageerror',error=>errors.push(error.message));
   await page.clock.setFixedTime(new Date('2026-09-27T23:52:00Z'));
   await page.addInitScript(theme=>{
    localStorage.setItem('tldrastro:theme',theme);
    if(!localStorage.getItem('tldrastro:selectedLocation'))localStorage.setItem('tldrastro:selectedLocation',JSON.stringify({label:'New York',latitude:40.7,longitude:-74,timeZone:'America/New_York'}));
    localStorage.setItem('tldrastro:horoscopeLocation',JSON.stringify(theme==='dark'?{mode:'device'}:{label:'Selected time zone',latitude:0,longitude:0,timeZone:'UTC'}));
   },theme);
   const queries:any[]=[];let mode:'normal'|'empty'|'failed'='normal';
   await page.route('**/api/content-reader',route=>{
    const query=route.request().postDataJSON();if(query.horoscope)queries.push(query.horoscope);
    if(mode==='failed'&&(query.ids?.includes(row.id)||query.horoscope))return route.fulfill({status:503,json:{error:'Fixture reading unavailable'}});
    const matches=query.ids?.includes(row.id)||query.horoscope?.period==='weekly';
    return route.fulfill({json:{schema:READER_ROW_SCHEMA,rows:mode!=='empty'&&matches?[row]:[],publications:[],nextCursor:null}});
   });
   await page.goto('/#horoscopes?period=seasonal&sign=gemini');
   await expect(page.getByRole('heading',{name:'No seasonal reading yet'})).toBeVisible();
   await expect(page.getByRole('region',{name:'Explore signs',exact:true})).toHaveCount(0);
   await expect(page.getByRole('button',{name:'Seasonal',exact:true})).toHaveAttribute('aria-pressed','true');
   await expect(page.locator('.horoscope-location')).toHaveCount(0);
   await expect(page.locator('.horoscope-empty')).toHaveText(/haven’t been published yet\./);
   await page.getByRole('button',{name:'Weekly',exact:true}).click();
   await expect(page.getByRole('article')).toContainText('The gemini weekly ending stays complete.');
   await expect(page.locator('.horoscope-location')).toHaveCount(0);
   await expect(page.locator('.horoscope-timing-note')).toHaveCount(0);
   // A shared city changes the timing note only. The same edition stays available.
   await page.evaluate(()=>localStorage.setItem('tldrastro:selectedLocation',JSON.stringify({label:'Sydney',latitude:-33.87,longitude:151.21,timeZone:'Australia/Sydney'})));
   await page.reload();
   await expect(page.getByRole('article')).toContainText('The gemini weekly ending stays complete.');
   await expect(page.locator('.horoscope-timing-note')).toContainText('Australia/Sydney');
   await page.goto(`/#horoscopes?period=weekly&sign=gemini&edition=${row.id}`);
   await expect(page.getByRole('article')).toContainText('The gemini weekly ending stays complete.');
   await expect(page.locator('.horoscope-timing-note')).toContainText('Some events may fall on a different day in Australia/Sydney');
   await expect(page.getByText('Be sure to check both your Sun sign and your rising sign.',{exact:true})).toHaveCSS('text-align','center');
   const nav=page.getByRole('group',{name:'Zodiac signs',exact:true});
   await expect(nav.getByRole('button')).toHaveCount(12);
   expect(await nav.locator('img').evaluateAll(images=>images.map(image=>image.getAttribute('src')?.split('?')[0]))).toEqual(HOROSCOPE_SIGNS.map(sign=>`/zodiac/${sign}.svg`));
   await expect.poll(()=>nav.locator('img').evaluateAll(images=>images.every(image=>(image as HTMLImageElement).complete&&(image as HTMLImageElement).naturalWidth>0))).toBe(true);
   for(const sign of HOROSCOPE_SIGNS){
    const button=nav.getByRole('button').nth(HOROSCOPE_SIGNS.indexOf(sign));
    await button.focus();await page.keyboard.press('Enter');
    await expect(button).toHaveAttribute('aria-pressed','true');
    await expect(page.getByRole('article')).toContainText(`The ${sign} weekly opening stays complete.`);
    await expect(page.getByRole('article')).toContainText(`The ${sign} weekly ending stays complete.`);
   }
   await page.screenshot({path:`test-results/horoscope-glyphs-${width}-${theme}.png`,fullPage:true,animations:'disabled'});
   expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
   await page.goBack();await expect(nav.getByRole('button',{name:'Aquarius & Aquarius Rising',exact:true})).toHaveAttribute('aria-pressed','true');
   mode='failed';await page.reload();await expect(page.getByRole('alert')).toContainText('could not load');
   mode='normal';await page.getByRole('button',{name:'Try again',exact:true}).click();
   await expect(page.getByRole('article')).toContainText('The aquarius weekly ending stays complete.');
   mode='empty';await page.reload();
   await expect(page.getByRole('heading',{name:'Find another reading',exact:true})).toBeVisible();
   await expect(page.getByRole('article')).toHaveCount(0);
   expect(queries.some(q=>q.period==='weekly')).toBe(true);
   expect(queries.every(q=>!('timeZone' in q))).toBe(true);
   expect(errors).toEqual([]);
  }finally{await context.close();}
 });
}

test('Worldwide selection is independent of visitor, row order and overlapping zones',async({page})=>{
 await page.clock.setFixedTime(new Date('2026-10-29T16:00:00Z'));
 const ny=monthlyTimeZoneFixture(1,'daily','America/New_York','2026-10-29T04:00:00.000Z','2026-10-30T04:00:00.000Z','New York');
 const tokyo=monthlyTimeZoneFixture(2,'daily','Asia/Tokyo','2026-10-28T15:00:00.000Z','2026-10-29T15:00:00.000Z','Expired');
 const london=monthlyTimeZoneFixture(3,'daily','Europe/London','2026-10-29T00:00:00.000Z','2026-10-30T00:00:00.000Z','London');
 const la=monthlyTimeZoneFixture(4,'daily','America/Los_Angeles','2026-10-29T07:00:00.000Z','2026-10-30T07:00:00.000Z','Los Angeles');
 let rows=[la,ny,tokyo,london];
 await page.route('**/api/content-reader',route=>route.fulfill({json:readerResponse(route.request().postDataJSON().horoscope?.period==='daily'?rows:[])}));
 await page.goto('/#horoscopes?period=daily&sign=gemini');
 await expect(page.getByRole('article')).toContainText('The complete New York fixture ends here.');
 for(const [candidates,label] of [[[ny,tokyo,london,la],'New York'],[[la,london,tokyo],'Los Angeles'],[[tokyo,london,la],'Los Angeles']] as const){
  rows=[...candidates];
  await page.reload();
  await expect(page.getByRole('article')).toContainText(`The complete ${label} fixture opens here.`);
 }
 const overlap=monthlyTimeZoneFixture(5,'daily','America/New_York','2026-10-29T05:00:00.000Z','2026-10-30T05:00:00.000Z','Overlapping');
 rows=[la,ny,overlap];
 await page.reload();
 // The resolver rejects conflicting editions. The public error boundary keeps
 // the internal reason private and offers a retry once the conflict is gone.
 await expect(page.getByRole('alert')).toContainText("Today's horoscope could not load.");
 await expect(page.getByRole('article')).toHaveCount(0);
 rows=[ny];
 await page.getByRole('button',{name:'Try again',exact:true}).click();
 await expect(page.getByRole('article')).toContainText('The complete New York fixture ends here.');
});

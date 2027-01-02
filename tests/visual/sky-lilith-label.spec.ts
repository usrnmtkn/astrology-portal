import {studioApiStore} from "../helpers/studio-api-store";
import {routeStudioInventoryApi} from "../helpers/studio-inventory-route";
import {studioOwnerApproval} from "../../api/_lib/studio-owner-publication";
import { expect, test } from '@playwright/test';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import skyHandler from '../../api/sky';
import { skyPointDisplayName } from '../../apps/web/src/services/astrologyDisplay';
import { bundledPublications } from '../helpers/bundled-publications';
import { createApiStore } from '../helpers/calendar-review-api.mjs';
import { installSyntheticNetworkGuard } from '../helpers/synthetic-network-guard';

test('Lilith input aliases share one display name', () => {
  for (const alias of ['Lilith', 'Black Moon Lilith', 'True Black Moon Lilith']) {
    expect(skyPointDisplayName(alias)).toBe('Lilith');
  }
  expect(skyPointDisplayName('True Node')).toBe('North Node');
});

for (const width of [390, 1440]) for (const theme of ['light', 'dark']) for (const published of [false, true]) {
  test(`True Black Moon Lilith label ${width} ${theme} ${published ? 'published' : 'bundled'}`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width, height: 1000 });
    await page.clock.setFixedTime(new Date('2026-11-04T17:21:35Z'));
    await bundledPublications(page);
    const passage = 'Published label fixture opening.\n\nPublished label fixture final sentence.';
    const what = 'Published label fixture complete TLDR premise.';
    const takeaway = 'Published label fixture complete TLDR takeaway.';
    if (published) {
      const key = 'sky-lilith/article/sagittarius';
      const store = await createApiStore([]);
      let readerPayload: any;
      try {
        const saved = await store.invoke('POST', { contentKey: key, surface: 'sky', mode: 'in_depth',
          status: 'DRAFT', lane: 'serving', reviewState: 'EDITORIAL_REVIEW_REQUIRED',
          provider: 'manual-admin', eventType: 'manual-content', blockType: 'essay',
          headline: 'Synthetic owner Lilith source', body: passage, summary: `${what}\n\n${takeaway}`,
          sections: {}, facts: {}, sourceSnapshot: { contentType: 'essay', content_role: 'authored-content',
            contentSystem: 'authored', authoringSource: 'admin-dashboard' } });
        expect(saved.status).toBe(200);
        const draft = saved.payload.rows[0];
        const publication = await store.invoke('PATCH', { id: draft.id, expectedUpdatedAt: draft.updated_at,
          ownerAction: 'publish-owner-content' });
        expect(publication.status).toBe(200);
        const read = await store.invoke('POST', { keys: [key] }, '/api/content-reader');
        expect(read.status).toBe(200);
        expect(read.payload.rows[0].body).toBe(passage);
        readerPayload = read.payload;
      } finally { await store.close(); }
      await page.route('**/api/content-reader', route => route.fulfill({ json: readerPayload }));
      await page.route('**/rest/v1/**', route => route.fulfill({ json: new URL(route.request().url()).pathname.endsWith('/content_runtime_revision')
        ? readerPayload.rows[0].updated_at : readerPayload.publications }));
    }
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(theme => {
      localStorage.setItem('tldrastro:theme', theme);
      localStorage.setItem('tldrastro:pageAnimations', 'off');
      localStorage.setItem('tldrastro:selectedLocation', JSON.stringify({
        label: 'New York', latitude: 40.7, longitude: -74, timeZone: 'America/New_York'
      }));
    }, theme);
    await page.route('**/api/sky?**', async route => {
      const response = {
        statusCode: 200,
        setHeader() {},
        end(body: string) {
          void route.fulfill({ status: this.statusCode, contentType: 'application/json', body });
        }
      };
      await skyHandler({ method: 'GET', url: route.request().url() } as IncomingMessage,
        response as unknown as ServerResponse);
    });

    await page.goto('/?date=2026-11-04#sky');
    const card = page.getByRole('button', {
      name: 'Read more about Lilith in Sagittarius', exact: true
    });
    const title = card.locator('.planet-placement-row__title');
    await expect(title).toHaveText('Lilith in Sagittarius', { timeout: 60_000 });
    await expect(card.locator('.placement-progress > span')).toHaveText('3 days left');
    await expect(card.locator('.planet-placement-row__status')).toHaveCount(0);
    await expect(card.locator('h1,h2,h3,h4,h5,h6')).toHaveCount(0);

    const typography = (element: Element) => {
      const style = getComputedStyle(element);
      return [style.fontFamily, style.fontSize, style.fontWeight, style.lineHeight,
        style.letterSpacing, style.margin, style.textTransform, style.textAlign];
    };
    const sunTitle = page.getByRole('button', { name: 'Read more about Sun in Scorpio', exact: true })
      .locator('.planet-placement-row__title');
    expect(await title.evaluate(typography)).toEqual(await sunTitle.evaluate(typography));
    expect(await card.locator('.planet-placement-row__topline').evaluate(element =>
      element.scrollWidth <= element.clientWidth)).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await card.screenshot({ path: `test-results/true-black-moon-lilith-${width}-${theme}.png` });

    await card.click();
    await expect(page.locator('.sky-detail-article :is(h1,h2,h3,h4,h5,h6)').first())
      .toHaveAttribute('id', 'sky-detail-title');
    await expect(page.locator('h1#sky-detail-title')).toHaveText('Lilith in Sagittarius');
    const publishedParagraphs = page.locator('.article-body-inner p').filter({ hasText: /^Published label fixture (?:opening|final sentence)\.$/ });
    if (published) await expect(publishedParagraphs).toHaveText(passage.split('\n\n'));
    if (published) {
      await expect(page.locator('.article-card.sky-detail-card')).toContainText(what);
      await expect(page.locator('.article-card.sky-detail-card')).toContainText(takeaway);
    }
    await page.reload();
    await expect(page.locator('#sky-detail-title')).toHaveText('Lilith in Sagittarius');
    if (published) await expect(publishedParagraphs).toHaveText(passage.split('\n\n'));
    if (published) {
      await expect(page.locator('.article-card.sky-detail-card')).toContainText(what);
      await expect(page.locator('.article-card.sky-detail-card')).toContainText(takeaway);
    }
    await page.getByRole('button', { name: 'Close detail', exact: true }).click();
    await expect(title).toHaveText('Lilith in Sagittarius');
    await page.reload();
    await expect(title).toHaveText('Lilith in Sagittarius', { timeout: 60_000 });
    expect(errors).toEqual([]);
  });
}


test('original fast Lilith reader navigation preserves labels without pageerrors', async ({ page }, info) => {
 test.setTimeout(180_000);
 const sourceSha = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
 const expected = process.env.EXPECTED_APP_SOURCE_SHA;
 if (expected) expect(sourceSha).toBe(expected);
 const errors: string[] = [], denied: string[] = [], snapshots: { positionCount: number; lilithSign?: string }[] = [];
 const { unhandledExternal, finishStaticFonts } = await installSyntheticNetworkGuard(page.context(), new URL(String(info.project.use.baseURL)).origin);
 page.on('pageerror', error => errors.push(error.message));
 await page.route('**/*', route => {
  const request = route.request(), url = new URL(request.url());
  if (['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) && ['GET', 'HEAD', 'OPTIONS'].includes(request.method())) return route.continue();
  // The shared guard validates exact static-font paths and drains transfers.
  if (request.method() === 'GET' && ['https://fonts.googleapis.com', 'https://fonts.gstatic.com'].includes(url.origin)) return route.fallback();
  denied.push(`${request.method()} ${url.origin}${url.pathname}`); return route.abort('blockedbyclient');
 });
 await bundledPublications(page);
 await page.clock.setFixedTime(new Date('2026-11-04T17:21:35Z'));
 await page.addInitScript(() => {
  localStorage.setItem('tldrastro:theme', 'light'); localStorage.setItem('tldrastro:pageAnimations', 'off');
  localStorage.setItem('tldrastro:selectedLocation', JSON.stringify({ label:'New York', latitude:40.7, longitude:-74, timeZone:'America/New_York' }));
 });
 await page.route(/\/api\/sky(?:-reader)?\?/, async route => {
  let payload = '';
  const response = { statusCode:200, setHeader() {}, end(body:string) { payload = body; } };
  await skyHandler({ method:'GET', url:route.request().url() } as IncomingMessage, response as unknown as ServerResponse);
  const sky = JSON.parse(payload).sky;
  if (sky) snapshots.push({ positionCount:sky.positions.length, lilithSign:sky.positions.find((position:any)=>position.planet==='Lilith')?.sign });
  await route.fulfill({ status:response.statusCode, contentType:'application/json', body:payload });
 });
 await page.goto('/?date=2026-11-04#sky');await expect(page.locator('html')).toHaveAttribute('data-theme','light');
 const card=page.getByRole('button',{name:'Read more about Lilith in Sagittarius',exact:true});await expect(card.locator('.planet-placement-row__title')).toHaveText('Lilith in Sagittarius',{timeout:60000});
 await expect.poll(()=>snapshots.some(s=>s.positionCount===14&&s.lilithSign==='Sagittarius'),{timeout:60000}).toBe(true);
 expect(await card.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);await card.click();await expect(page).toHaveURL(/#sky\/placement\/lilith\/sagittarius$/);await expect(page.locator('#sky-detail-title')).toHaveText('Lilith in Sagittarius',{timeout:60000});await expect(page.locator('.sky-placement-key-dates > summary')).toContainText('Key dates',{timeout:60000});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await page.screenshot({path:info.outputPath('live-lilith-sky-heading.png')});const lilithBody=page.locator('.article-body-inner').first();await expect(lilithBody).toContainText('Black Moon Lilith');const completeLilithBody=await lilithBody.innerText();
 await page.locator('.sky-placement-article__previous').click();await expect(page.locator('#sky-detail-title')).toHaveText('South Node in Leo',{timeout:60000});await expect(page).toHaveURL(/#sky\/placement\/south-node\/leo$/);await expect(page.locator('.sky-placement-article__next')).toContainText('Lilith in Sagittarius');await page.locator('.sky-placement-article__next').click();await expect(page).toHaveURL(/#sky\/placement\/lilith\/sagittarius$/);await expect(page.locator('#sky-detail-title')).toHaveText('Lilith in Sagittarius');await expect.poll(()=>lilithBody.innerText(),{timeout:60000}).toBe(completeLilithBody);await page.reload();await expect(page.locator('#sky-detail-title')).toHaveText('Lilith in Sagittarius',{timeout:60000});await expect.poll(()=>lilithBody.innerText(),{timeout:60000}).toBe(completeLilithBody);await page.getByRole('button',{name:'Close detail',exact:true}).click();await expect(page.locator('#sky-detail-title')).toHaveText('South Node in Leo',{timeout:60000});await expect(page).toHaveURL(/#sky\/placement\/south-node\/leo$/);await page.goto('/?date=2026-11-04#sky');await expect(card).toBeVisible({timeout:60000});
 await page.goto('/?date=2026-11-04#horoscopes?period=monthly&sign=gemini&view=planets');const lilith=page.getByRole('link',{name:'Lilith in Sagittarius · Read horoscope',exact:true});await expect(lilith).toBeVisible({timeout:60000});await expect(lilith).toHaveAttribute('href',/#horoscopes\?.*&planet=lilith&placement=sagittarius$/);await lilith.click();
 const article=page.getByRole('article',{name:'Lilith in Sagittarius horoscope',exact:true});await expect(article.locator('.horoscope-reading-date')).toHaveText('Lilith in Sagittarius');await page.getByRole('button',{name:'Previous Chiron Rx in Aries',exact:true}).click();await page.getByRole('button',{name:'Next Lilith in Sagittarius',exact:true}).click();await page.reload();await expect(article.locator('.horoscope-reading-date')).toHaveText('Lilith in Sagittarius');await expect(page.locator('html')).toHaveAttribute('data-theme','light');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await finishStaticFonts();expect(unhandledExternal).toEqual([]);expect(denied).toEqual([]);expect(errors).toEqual([]);await page.screenshot({path:info.outputPath('live-lilith-label.png')});writeFileSync(info.outputPath('original-fast-local-evidence.json'),JSON.stringify({sourceSha,scope:'fresh local App; real Swiss Sky handler and bundled synthetic reader transport',snapshots,denied,errors},null,2));
});

for (const width of [390,1440]) for (const status of ['DRAFT','ARCHIVED'] as const) {
  test(`Native Lilith Publish control reaches the reader ${width} ${status}`, async ({page}) => {
    test.setTimeout(120_000);
    const key='sky-lilith/article/sagittarius';
    const passage='Synthetic native-button owner opening.\n\nSynthetic native-button complete final paragraph.';
    const row:any={id:'10000000-0000-4000-8000-000000000099',content_key:key,surface:'sky',mode:'in_depth',status,
      lane:'serving',review_state:null,target_date:null,provider:'manual-admin',event_type:'manual-content',block_type:'essay',
      headline:'Synthetic native-button Lilith source',summary:'',body:passage,sections:{},facts:{},
      source_snapshot:{contentType:'essay',content_role:'authored-content',contentSystem:'authored',authoringSource:'admin-dashboard'},
      updated_at:'2026-11-04T12:00:00.000Z',created_at:'2026-11-03T12:00:00.000Z',flags:[]};
    if(status==='ARCHIVED')row.source_snapshot={...row.source_snapshot,review_status:'approved',
      studioOwnerApproval:studioOwnerApproval({...row,updated_at:'2026-11-03T12:00:00.000Z'},'2026-11-03T13:00:00.000Z')};
    const store=await studioApiStore([row],{publicationDb:true});
    try {
      await page.setViewportSize({width,height:1000});
      await page.addInitScript(()=>{
        localStorage.setItem('tldrastro:contentAdminSecret','qa-secret');
        localStorage.setItem('tldrastro:selectedLocation',JSON.stringify({label:'New York',latitude:40.7,longitude:-74,timeZone:'America/New_York'}));
      });
      await page.route('**/rest/v1/**',async route=>{
        const url=new URL(route.request().url());
        if(url.pathname==='/rest/v1/content_publications'){
          const result=await store.call({method:'publication-page',url:url.pathname+url.search});
          return route.fulfill({status:result.status,json:result.payload});
        }
        return route.fulfill({json:url.pathname.endsWith('/content_runtime_revision')?'2026-11-04T12:00:00.000Z':[]});
      });
      await routeStudioInventoryApi(page,{actualDocumentRoute:true,call:store.call,answer:async(route,url)=>{
        if(url.pathname==='/api/sky'){
          const response:any={statusCode:200,setHeader(){},end(body:string){void route.fulfill({status:this.statusCode,contentType:'application/json',body});}};
          await skyHandler({method:'GET',url:route.request().url()} as IncomingMessage,response as ServerResponse);return true;
        }
        if(!['/api/admin/content-live-status','/api/content-publications','/api/admin/content-history','/api/content-reader'].includes(url.pathname))return false;
        const request=route.request();const result=await store.call({method:request.method(),url:url.pathname+url.search,
          ...(request.method()==='GET'?{}:{body:request.postDataJSON()})});
        await route.fulfill({status:result.status,json:result.payload});return true;
      }});
      await page.goto('/admin/content#sky-writeups?view=catalog&date=2026-11-07&timeZone=America%2FNew_York&editSource='+encodeURIComponent(key)+'&from=library');
      const editor=page.getByRole('dialog',{name:'Generated content editor'});
      await editor.getByRole('button',{name:'Publish to app',exact:true}).click();
      await expect.poll(async()=>{
        const saved=(await store.call({method:'rows'})).find((r:any)=>r.id===row.id);
        return saved?.sections?.packageRecord?.LilithArticle;
      }).toBe(passage);
      const saved=(await store.call({method:'rows'})).find((r:any)=>r.id===row.id);
      expect(saved.status).toBe('LIVE');expect(saved.body).toBe(passage);
      await page.goto('/?date=2026-11-04#sky/placement/lilith/sagittarius');
      await expect(page.locator('#sky-detail-title')).toHaveText('Lilith in Sagittarius');
      await expect.poll(()=>page.locator('.article-body-inner').first().innerText()).toBe(passage);
    } finally {store.close();}
  });
}

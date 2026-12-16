import {showSavedHoroscopeEditions} from '../helpers/horoscope-edition-navigation';
import {test,expect,type Page} from '@playwright/test';
import {fork} from 'node:child_process';
import path from 'node:path';
import {routeStudioInventoryApi} from '../helpers/studio-inventory-route';
import {getLunarCalendarMonth} from '../../apps/web/src/services/ephemeris';
import {createSeasonalPublicationFixture} from '../helpers/horoscope-publication-fixture.mts';

test.use({timezoneId:'America/New_York'});

async function monthlyFixture(page:Page,width:number,theme:string,advanceTimers=false){
  const child=fork(path.resolve('tests/helpers/sky-article-save-api.mts'),[],{env:{...process.env,HOROSCOPE_WRITER_FIXTURE:'1',ZODIAC_TEMPLATE_FIXTURE:'1'},execArgv:['--import','tsx'],stdio:['ignore','pipe','pipe','ipc']});
  let sequence=0,stderr='';const pending=new Map<number,{resolve:(v:any)=>void;reject:(e:Error)=>void}>();
  child.stderr?.on('data',value=>stderr+=value);
  const ready=new Promise<void>((resolve,reject)=>{child.on('message',(m:any)=>{if(m.ready)return resolve();const task=pending.get(m.id);if(task){pending.delete(m.id);m.error?task.reject(new Error(m.error)):task.resolve(m.result);}});child.on('exit',code=>{const error=new Error(`Fixture exited ${code}: ${stderr}`);reject(error);pending.forEach(t=>t.reject(error));});});
  const call=(m:any)=>new Promise<any>((resolve,reject)=>{const id=++sequence;pending.set(id,{resolve,reject});child.send({...m,id});});
  try{
   const location={label:'New York',latitude:40.7,longitude:-74,timeZone:'America/New_York'};
   const calendar=await getLunarCalendarMonth(location,new Date('2026-10-10T16:00:00Z'));
   await ready;await page.setViewportSize({width,height:1000});
   const time=new Date('2026-10-10T12:00:00Z');
   if(advanceTimers)await page.clock.install({time});
   else await page.clock.setFixedTime(time);
   await page.addInitScript(theme=>{localStorage.setItem('tldrastro:contentAdminSecret','calendar-api-fixture');localStorage.setItem('tldrastro:studio-theme',theme);localStorage.setItem('tldrastro:theme',theme);localStorage.setItem('tldrastro:selectedLocation',JSON.stringify({label:'New York',latitude:40.7,longitude:-74,timeZone:'America/New_York'}));if(!localStorage.getItem('tldrastro:horoscopeLocation'))localStorage.setItem('tldrastro:horoscopeLocation',JSON.stringify({label:'New York',latitude:40.7,longitude:-74,timeZone:'America/New_York'}));},theme);
   const reader={mode:'normal',release:()=>{},hold:false};
   await routeStudioInventoryApi(page,{call,answer:async(route,url)=>{
    if(url.pathname==='/api/calendar'){await route.fulfill({json:{ok:true,calendar}});return true;}
    const method=url.pathname==='/api/admin/horoscope-writing'?'writing':url.pathname==='/api/content-reader'?'reader':null;
    if(!method)return false;
    if(method==='reader'&&route.request().postDataJSON().horoscope&&reader.mode==='error'){await route.fulfill({status:503,json:{error:'Fixture unavailable'}});return true;}
    if(method==='reader'&&reader.hold){await new Promise<void>(r=>reader.release=r);reader.hold=false;}
    const result=await call({method,body:route.request().postDataJSON()});
    await route.fulfill({status:result.status,json:reader.mode==='empty'&&method==='reader'?{...result.payload,rows:[]}:result.payload});return true;
   }});

   return {child,call,reader};
  }catch(error){child.kill();throw error;}
}

for(const [width,theme] of [[390,'light'],[390,'dark'],[1440,'light'],[1440,'dark']] as const){
 test(`Monthly overview: create, recover, review, publish, reload and seasonal navigation ${width} ${theme}`,async({page})=>{
  test.setTimeout(120000);
  const {child,call,reader}=await monthlyFixture(page,width,theme);
  try{
   await page.goto('/admin/content#ai-writing');
   const profiles=page.getByRole('region',{name:'Horoscope writing profiles',exact:true});
   await expect(profiles.getByRole('heading',{name:'Weekly instructions',exact:true})).toBeVisible();
   await profiles.getByRole('button',{name:'Monthly',exact:true}).click();
   await expect(profiles.getByRole('heading',{name:'Monthly instructions',exact:true})).toBeVisible();
   const monthlyVoice=profiles.getByRole('textbox',{name:'Voice guidance',exact:true});
   await monthlyVoice.fill('Synthetic shared monthly voice instructions.');
   await profiles.getByRole('button',{name:'Save writing profile',exact:true}).click();
   await expect(profiles.getByText('Saved Monthly profile, revision 1.',{exact:true})).toBeVisible();
   await page.reload();await profiles.getByRole('button',{name:'Monthly',exact:true}).click();
   await expect(monthlyVoice).toHaveValue('Synthetic shared monthly voice instructions.');
   await page.goto('/admin/content#horoscopes');
   const studio=page.getByRole('region',{name:'Horoscope editions'});
   await studio.getByRole('button',{name:'Monthly',exact:true}).click();
   // Retain coverage of the historical one-unit workflow, including saved synthesis recovery.
   const includeSigns=studio.getByRole('checkbox',{name:'Include all twelve rising-sign readings with the overview'});
   await expect(includeSigns).toBeChecked();
   await includeSigns.uncheck();
   await expect(studio.getByText('One shared overview covers the first through the last day of this calendar month, for all zodiac signs.')).toBeVisible();
   await studio.getByLabel('Reference date').fill('2026-10-01');
   await studio.getByRole('button',{name:'Continue to writing plan',exact:true}).click();
   await expect(studio.getByRole('heading',{name:'Overview writing plan',exact:true})).toBeVisible();
   await expect(studio.getByText('0/1 readings ready',{exact:false})).toBeVisible();
   // An older unfinished edition should adopt a profile saved in another tab
   // when reopened. There is no extra refresh-profile action or prompt entry.
   const library=await call({method:'GET',url:'/api/admin/generated-content?writingProfiles=true'});
   const before=library.payload.profiles.find((p:any)=>p.profile.period==='monthly');
   const changed=await call({method:'POST',url:'/api/admin/generated-content?writingProfiles=true',body:{profile:{...before.profile,voiceGuidance:'Latest monthly instructions from the owner.'},expectedUpdatedAt:before.updatedAt}});
   expect(changed.status).toBe(200);
   await page.reload();await showSavedHoroscopeEditions(page,studio);await studio.getByRole('button',{name:/^Monthly horoscopes/}).click();
   await expect(studio.getByRole('heading',{name:'Overview writing plan',exact:true})).toBeVisible();
   await studio.getByText('Writing instructions · optional',{exact:true}).click();
   await expect(studio.getByText('Edition plan: monthly profile, revision 2.',{exact:true})).toBeVisible();
   await expect(studio.getByRole('button',{name:'Use latest saved instructions',exact:true})).toHaveCount(0);
   const refreshed=(await call({method:'rows'})).find((r:any)=>r.content_key.startsWith('horoscope/monthly/'));
   expect(refreshed.source_snapshot.studioWritingProfile).toEqual(changed.payload.profile);
   expect((await call({method:'writer-state'})).calls).toBe(0);
   await expect(studio.getByRole('button',{name:'Generate overview',exact:true})).toBeDisabled();
   await studio.getByLabel('I approve this writing plan for generation.').check();
   await expect(studio.getByText('Up to 3 paid AI requests: plan, draft and prose check. Matching saved plans are reused. No automatic rewrites or paid retries. You approve wording.')).toBeVisible();
   {
    // Recover a completed plan rejected by the older single-planet validator.
    // The real handler must retrieve it without another planning/prose charge.
    const initial=(await call({method:'rows'})).find((r:any)=>r.content_key.startsWith('horoscope/monthly/'));
    let step=await call({method:'writing',body:{action:'prepare',id:initial.id,expectedUpdatedAt:initial.updated_at}});
    let current=step.payload.rows[0];
    step=await call({method:'writing',body:{action:'generate',id:current.id,expectedUpdatedAt:current.updated_at,sign:'overview',approvedPlanHash:step.payload.plan.planHash}});
    current=step.payload.rows[0];
    await call({method:'legacy-monthly-plan-failure',body:{id:current.id}});
    await page.reload();await showSavedHoroscopeEditions(page,studio);await studio.getByRole('button',{name:/^Monthly horoscopes/}).click();
    await expect(studio.getByRole('alert')).toHaveCount(0);
    const history=studio.locator('details').filter({has:page.locator('summary',{hasText:/^Previous attempt$/})});
    await expect(history).not.toHaveAttribute('open','');
    await history.locator('summary').click();
    await expect(history).toContainText('Previous attempt: The monthly plan was incomplete');
    await studio.getByRole('button',{name:'Check saved progress',exact:true}).click();
    await expect(studio.getByText(/Previous attempt: The monthly plan was incomplete/)).toHaveCount(0);
    await expect(studio.getByText('Plan saved. Resume generation to write the overview without another planning charge.',{exact:true})).toBeVisible();
    await expect(studio.getByRole('button',{name:'Resume generation',exact:true})).toBeEnabled();
    expect((await call({method:'writer-state'})).calls).toBe(1);
    await page.reload();await showSavedHoroscopeEditions(page,studio);await studio.getByRole('button',{name:/^Monthly horoscopes/}).click();
    await expect(studio.getByText('Plan saved. Resume generation to write the overview without another planning charge.',{exact:true})).toBeVisible();
    expect((await call({method:'writer-state'})).calls).toBe(1);
    await call({method:'writer-state',body:{nextResult:{status:'incomplete',incomplete_details:{reason:'max_output_tokens'},usage:{input_tokens:50000,output_tokens:12000,output_tokens_details:{reasoning_tokens:11302}},output:[{type:'message',content:[{type:'output_text',text:'{"headline":"Incomplete fixture'}]}]}}});
    await studio.getByRole('button',{name:'Resume generation',exact:true}).click();
    const error=studio.getByRole('alert');
    await expect(error).toBeVisible();
    const failed=(await call({method:'rows'})).find((r:any)=>r.content_key.startsWith('horoscope/monthly/'));
    const failedAt=failed.source_snapshot.horoscopeGeneration.lastError.failedAt;
    const timestamp=new Intl.DateTimeFormat('en-US',{dateStyle:'medium',timeStyle:'short',timeZone:'America/New_York'}).format(new Date(failedAt));
    await expect(error).toContainText(`Attempt ended ${timestamp}.`);
    expect(failed.sections.horoscopeEdition.passages[0].body).toBe('');
    await studio.getByRole('button',{name:'Check saved progress',exact:true}).click();
    await expect(error).toHaveCount(0);
    await expect(history).not.toHaveAttribute('open','');
    await history.locator('summary').click();
    await expect(history).toContainText(`Attempt ended ${timestamp}.`);
    expect((await call({method:'rows'})).find((r:any)=>r.id===failed.id)).toEqual(failed);
    expect((await call({method:'writer-state'})).calls).toBe(2);
    const profilesNow=await call({method:'GET',url:'/api/admin/generated-content?writingProfiles=true'});
    const latest=profilesNow.payload.profiles.find((p:any)=>p.profile.period==='monthly');
    expect((await call({method:'POST',url:'/api/admin/generated-content?writingProfiles=true',body:{profile:{...latest.profile,voiceGuidance:'Updated synthetic instructions after the failed attempt.'},expectedUpdatedAt:latest.updatedAt}})).status).toBe(200);
    await page.reload();await showSavedHoroscopeEditions(page,studio);await studio.getByRole('button',{name:/^Monthly horoscopes/}).click();
    await expect(error).toHaveCount(0);
    await expect(history).not.toHaveAttribute('open','');
    await expect(history.locator('p')).not.toBeVisible();
    await history.locator('summary').click();
    await expect(history).toContainText(`Attempt ended ${timestamp}.`);
    await history.locator('summary').click();
    await expect(studio.getByText('Check the plan approval box to retry.',{exact:true})).toBeVisible();
    await page.screenshot({path:`test-results/monthly-recovery-history-${width}-${theme}.png`,fullPage:true});
    await expect(studio.getByRole('button',{name:'Retry Overview',exact:true})).toBeDisabled();
    expect((await call({method:'writer-state'})).calls).toBe(2);
    await studio.getByLabel('I approve this writing plan for generation.').check();
    await studio.getByRole('button',{name:'Retry Overview',exact:true}).click();
   }
   const summary='You can read the complete monthly summary fixture.\n\nYour summary ends here.';
   const generated=`**TLDR**\n\n${summary}\n\n**The month ahead**\n\nYou can read the complete overview fixture opening.\n\nYour saved fixture ends here.`;
   const edited=generated.replace('You can read the complete overview fixture opening.','You can read the exact monthly fixture opening.').replace('Your saved fixture ends here.','Your complete monthly fixture ends here.');
   // The real staged writer polls planning, drafting and prose review. Allow
   // that lifecycle, as the twelve-sign reader test does, before editing it.
   await expect(studio.getByLabel('Complete reading')).toHaveValue(generated,{timeout:60000});
   expect((await call({method:'writer-state'})).calls).toBe(4);
   await studio.getByLabel('Complete reading').fill(edited);
   await studio.getByRole('button',{name:'Continue to publish',exact:true}).click();
   await expect(studio.getByRole('button',{name:'Publish edition',exact:true})).toBeDisabled();
   await expect(studio.locator('strong').filter({hasText:/^(TLDR|The month ahead)$/})).toHaveText(['TLDR','The month ahead']);
   await expect(studio).toContainText('Your summary ends here.');
   const saved=(await call({method:'rows'})).find((r:any)=>r.content_key.startsWith('horoscope/monthly/'));
   expect(saved.status).toBe('DRAFT');
   await page.reload();await showSavedHoroscopeEditions(page,studio);await studio.getByRole('button',{name:/^Monthly horoscopes/}).click();
   await expect(studio.getByLabel('Complete reading')).toHaveValue(edited);
   await studio.getByRole('button',{name:'Continue to publish',exact:true}).click();
   await studio.getByLabel('I have reviewed and approve the exact wording of every saved reading in this edition.').check();
   await studio.getByRole('button',{name:'Publish edition',exact:true}).click();
   const link=studio.getByRole('link',{name:'Read published edition',exact:true});await expect(link).toBeVisible();
   const href=await link.getAttribute('href');expect(href).toContain('period=monthly');
   const season=await createSeasonalPublicationFixture(call);expect(season.status).toBe(200);
   const seasonalRow=season.payload.rows[0];
   expect((await call({method:'PATCH',body:{id:seasonalRow.id,expectedUpdatedAt:seasonalRow.updated_at,status:'LIVE'}})).status).toBe(200);
   await page.goto(href!);
   const overview=page.getByRole('article',{name:'Monthly overview',exact:true});
   await expect(overview.locator('strong')).toHaveText(['TLDR','The month ahead']);
   const paragraphs=overview.locator('p');
   await expect(paragraphs).toContainText(['TLDR','You can read the complete monthly summary fixture.','Your summary ends here.','The month ahead','You can read the exact monthly fixture opening.','Your complete monthly fixture ends here.']);
   // Section labels reuse the existing bold-paragraph treatment; they do not
   // create extra page headings or a new typography scale.
   const labels=await overview.locator('strong').evaluateAll(els=>els.map(el=>{const s=getComputedStyle(el);return[s.fontFamily,s.fontSize,s.fontWeight,s.lineHeight,s.letterSpacing,s.margin,s.textTransform,s.textAlign];}));
   expect(labels[0]).toEqual(labels[1]);
   const bodyStyle=await paragraphs.filter({hasText:'Your summary ends here.'}).evaluate(el=>{const s=getComputedStyle(el);return[s.fontFamily,s.fontSize,s.lineHeight,s.letterSpacing];});
   expect([labels[0][0],labels[0][1],labels[0][3],labels[0][4]]).toEqual(bodyStyle);
   await expect(overview).toContainText('You can read the exact monthly fixture opening.');await expect(overview).toContainText('Your complete monthly fixture ends here.');
   await expect(page.getByRole('group',{name:'Zodiac signs',exact:true})).toHaveCount(0);
   await expect(page.getByRole('button',{name:'Monthly',exact:true})).toHaveAttribute('aria-pressed','true');
   await expect(overview.locator('.horoscope-reading-date')).toHaveText('October');
   await expect(overview.locator('.horoscope-year')).toHaveText('2026');
   await page.reload();await expect(overview.locator('strong')).toHaveText(['TLDR','The month ahead']);await expect(overview).toContainText('Your complete monthly fixture ends here.');
   await page.screenshot({path:`test-results/monthly-overview-${width}-${theme}.png`,fullPage:true});
   await expect(page.getByRole('group',{name:'Horoscope period',exact:true}).getByRole('button')).toHaveText(['Daily','Weekly','Monthly','Seasonal','Planets']);
   await page.getByRole('button',{name:'Seasonal',exact:true}).click();
   await expect(page.getByRole('article',{name:'Season introduction'})).toContainText('Your fixture reading ends here.');
   await page.getByRole('button',{name:'Gemini & Gemini Rising',exact:true}).click();
   const gemini=page.getByRole('article',{name:'Gemini horoscope'});await expect(gemini).toContainText('You can read your gemini fixture opening.');
   await expect(gemini.locator('.horoscope-reading-date')).toHaveCSS('font-family',/Newsreader/);
   await expect(gemini.getByRole('heading',{name:'gemini fixture',exact:true})).toBeVisible();
   await expect(page.getByRole('article',{name:'Season introduction'}).getByRole('heading',{name:'overview fixture',exact:true})).toBeVisible();
   expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
   await page.screenshot({path:`test-results/season-introduction-${width}-${theme}.png`,fullPage:true});
   reader.mode='error';await page.getByRole('button',{name:'Monthly',exact:true}).click();await expect(page.getByRole('alert')).toContainText('could not load');
   reader.mode='normal';await page.getByRole('button',{name:'Try again',exact:true}).click();await expect(overview).toContainText('Your complete monthly fixture ends here.');
   await page.getByRole('button',{name:'Daily',exact:true}).click();await expect(page.getByRole('heading',{name:'No daily reading yet'})).toBeVisible();
   await expect(page.getByRole('button',{name:'Seasonal',exact:true})).toBeVisible();
   await expect(page.getByRole('button',{name:'Monthly',exact:true})).toBeVisible();
   reader.hold=true;await page.getByRole('button',{name:'Monthly',exact:true}).click();
   await expect(page.getByText('Loading your horoscope…',{exact:true})).toBeVisible();reader.release();
   await expect(overview).toContainText('Your complete monthly fixture ends here.');
   await page.goto('/?date=2026-10-10#calendar?view=month&date=2026-10-10');
   const calendarOverview=page.getByRole('region',{name:'October 2026 Overview',exact:true});
   await expect(calendarOverview.locator('.lunar-month-overview__label')).toHaveText('TLDR');
   await expect(calendarOverview.locator('p')).toHaveText(summary.split('\n\n'));
   await expect(page.getByText('You can read the exact monthly fixture opening.',{exact:true})).toHaveCount(0);
   await expect(page.getByText('Your complete monthly fixture ends here.',{exact:true})).toHaveCount(0);
   const grid=page.locator('.lunar-calendar-grid-panel');
   const gridBox=await grid.boundingBox(),cardBox=await calendarOverview.boundingBox();
   expect(cardBox!.y).toBeGreaterThanOrEqual(gridBox!.y+gridBox!.height);
   expect(await calendarOverview.locator('p').nth(1).evaluate(el=>{const s=getComputedStyle(el);return[s.fontFamily,s.fontSize,s.lineHeight,s.letterSpacing];})).toEqual([bodyStyle[0],'19px','28.5px','normal']);
   await expect(calendarOverview.getByRole('heading')).toHaveText(['October 2026 Overview']);
   const readMore=calendarOverview.getByRole('link',{name:'Read more: October 2026 Overview',exact:true});
   await expect(readMore).toHaveAttribute('href',`/#horoscopes?period=monthly&edition=${saved.id}`);
   expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
   await calendarOverview.scrollIntoViewIfNeeded();
   await page.screenshot({path:`test-results/calendar-monthly-${width}-${theme}.png`,fullPage:true});
   await readMore.click();
   await expect(overview).toContainText('You can read the exact monthly fixture opening.');
   await expect(overview).toContainText('Your complete monthly fixture ends here.');
   await page.reload();await expect(overview).toContainText('Your complete monthly fixture ends here.');
   await page.goBack();await expect(calendarOverview.locator('p')).toHaveText(summary.split('\n\n'));
   await page.goForward();await expect(overview).toContainText('Your complete monthly fixture ends here.');
   await page.goBack();await page.reload();await expect(calendarOverview.locator('p')).toHaveText(summary.split('\n\n'));
   const calendarOverviewError=page.getByRole('region',{name:'The monthly overview could not load.',exact:true});
   reader.mode='error';await page.reload();await expect(calendarOverviewError.getByRole('alert')).toBeVisible();
   await expect(calendarOverview).toHaveCount(0);await expect(grid).toBeVisible();
   reader.mode='normal';await calendarOverviewError.getByRole('button',{name:'Try again',exact:true}).click();
   await expect(calendarOverview.locator('p')).toHaveText(summary.split('\n\n'));
   reader.mode='empty';await page.reload();
   await expect(grid).toBeVisible();await expect(page.getByText('Loading the monthly overview…',{exact:true})).toHaveCount(0);
   await expect(calendarOverview).toHaveCount(0);await expect(page.getByRole('link',{name:/^Read more: October/})).toHaveCount(0);
   reader.mode='normal';
   expect((await call({method:'writer-state'})).calls).toBe(4);
   // Current navigation follows the reader's civil month, while a saved edition
   // keeps its own month after the calendar rolls forward.
   await page.clock.setFixedTime(new Date('2026-11-01T03:30:00Z'));
   await page.goto('/#horoscopes?period=monthly');
   await expect(page.getByRole('button',{name:'Monthly',exact:true})).toHaveAttribute('aria-pressed','true');
   await page.clock.setFixedTime(new Date('2026-11-01T05:00:00Z'));
   await page.reload();
   await expect(page.getByRole('button',{name:'Monthly',exact:true})).toHaveAttribute('aria-pressed','true');
   await expect(page.getByRole('heading',{name:'No monthly reading yet'})).toBeVisible();
   expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
   // A historical calendar month must link to its own edition even when the
   // reader's current month and preferred time zone differ.
   await page.goto('/?date=2026-10-10#calendar?view=month&date=2026-10-10');
   await expect(readMore).toHaveAttribute('href',`/#horoscopes?period=monthly&edition=${saved.id}`);
   await page.evaluate(()=>localStorage.setItem('tldrastro:horoscopeLocation',JSON.stringify({label:'Selected time zone',latitude:0,longitude:0,timeZone:'Asia/Tokyo'})));
   await page.reload();
   await readMore.click();
   await expect(overview).toContainText('You can read the exact monthly fixture opening.');
   await expect(overview).toContainText('Your complete monthly fixture ends here.');
   await expect(overview.locator('.horoscope-timing-note')).toContainText('America/New York');
   await page.reload();await expect(overview).toContainText('Your complete monthly fixture ends here.');
   await page.goto(href!);
   await expect(overview).toContainText('Your complete monthly fixture ends here.');
   await expect(page.getByRole('button',{name:'Monthly',exact:true})).toHaveAttribute('aria-pressed','true');
   if(width===390&&theme==='light'){
    await page.goto('/admin/content#horoscopes?edition='+saved.id);
    await studio.getByRole('button',{name:'Add twelve sign readings',exact:true}).click();
    await expect(studio.getByText('1/13 readings ready',{exact:false})).toBeVisible();
    await expect(studio.getByText(/Up to 24 paid AI requests for 12 readings/)).toBeVisible();
    const versions=await call({method:'rows'});
    const revision=versions.find((r:any)=>r.source_snapshot?.targetRowId===saved.id&&r.status==='DRAFT');
    expect(revision.sections.horoscopeEdition.passages[0]).toEqual(saved.sections.horoscopeEdition.passages[0]);
    expect(versions.find((r:any)=>r.id===saved.id).sections.horoscopeEdition).toEqual(saved.sections.horoscopeEdition);
    await page.reload();await expect(studio.getByText('1/13 readings ready',{exact:false})).toBeVisible();
    await page.goto(href!);await expect(overview).toContainText('Your complete monthly fixture ends here.');
    await expect(page.getByRole('group',{name:'Zodiac signs'})).toHaveCount(0);
   }
  }finally{child.kill();}
 });
}

for(const [width,theme] of [[390,'dark'],[1440,'light'],[390,'light'],[1440,'dark']] as const){
 test(`Monthly sign readings: plan, publish, switch and reload ${width} ${theme}`,async({page})=>{
  const {child}=await monthlyFixture(page,width,theme,true);
  try{
   await page.goto('/admin/content#horoscopes');
   const studio=page.getByRole('region',{name:'Horoscope editions'});
   const button=(name:string)=>studio.getByRole('button',{name,exact:true});
   await button('Monthly').click();
   await expect(studio.getByRole('checkbox',{name:'Include all twelve rising-sign readings with the overview'})).toBeChecked();
   await studio.getByLabel('Reference date').fill('2026-10-01');
   await button('Continue to writing plan').click();
   await expect(studio.getByText('0/13 readings ready',{exact:false})).toBeVisible();
   await expect(studio.getByRole('group',{name:'Writing plans by sign'}).getByRole('button')).toHaveCount(13);
   await expect(studio.getByText(/Up to 27 paid AI requests for 13 readings/)).toBeVisible();
   await expect(button('Generate 13 drafts')).toBeDisabled();
   await studio.getByLabel('I approve this writing plan for generation.').check();
   await button('Generate 13 drafts').click();
   // Advance the browser clock through provider polling. The UI still makes
   // every request, saves each review and renders all thirteen completed rows.
   const completed=studio.getByText('13/13 readings ready',{exact:false});
   await expect.poll(async()=>{
    await page.clock.fastForward(3100);
    return completed.isVisible();
   },{intervals:[200],timeout:120000}).toBe(true);
   await expect(completed).toBeVisible();
   await studio.getByRole('group',{name:'Readings by sign'}).getByRole('button',{name:'Pisces'}).click();
   await button('Continue to publish').click();
   await expect(button('Publish edition')).toBeDisabled();
   await studio.getByLabel('I have reviewed and approve the exact wording of every saved reading in this edition.').check();
   await button('Publish edition').click();
   const link=studio.getByRole('link',{name:'Read published edition',exact:true});
   await expect(link).toBeVisible();await page.goto((await link.getAttribute('href'))!);
   const overview=page.getByRole('article',{name:'Monthly overview',exact:true});
   await expect(overview).toContainText('Your summary ends here.');
   const jump=overview.getByRole('button',{name:'Read your sign'});
   await expect(jump).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
   await expect(jump).toHaveCSS('text-decoration-line','underline');
   await jump.click();
   const picker=page.getByRole('group',{name:'Zodiac signs',exact:true});
   await expect(picker.getByRole('button')).toHaveCount(12);
   for(const sign of ['Aries','Taurus','Gemini','Cancer','Leo','Virgo','Libra','Scorpio','Sagittarius','Capricorn','Aquarius','Pisces']){
    await picker.getByRole('button',{name:sign+' & '+sign+' Rising',exact:true}).click();
    await expect(page.getByRole('article',{name:sign+' horoscope',exact:true})).toContainText('complete '+sign.toLowerCase()+' fixture opening.');
    await expect(overview).toContainText('Your summary ends here.');
   }
   await page.reload();
   await expect(page.getByRole('article',{name:'Pisces horoscope'})).toContainText('complete pisces fixture opening.');
   expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
   await page.screenshot({path:`test-results/monthly-signs-${width}-${theme}.png`,fullPage:true});
   await page.goto('/?date=2026-10-10#calendar?view=month&date=2026-10-10');
   const card=page.getByRole('region',{name:'October 2026 Overview',exact:true});
   await expect(card.locator('p')).toHaveText(['You can read the complete monthly summary fixture.','Your summary ends here.']);
   await card.getByRole('link',{name:'Read more: October 2026 Overview'}).click();
   await expect(picker.getByRole('button')).toHaveCount(12);
  }finally{child.kill();}
 });
}

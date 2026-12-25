import { expect, test } from '../helpers/polish-test';
import { build } from 'esbuild';
import { readFileSync } from 'node:fs';
import { expectReadableTheme } from '../helpers/theme-contrast';

async function componentHarness() {
  const result = await build({ stdin: { contents: `
    import React from 'react'; import {createRoot} from 'react-dom/client';
    import {SkyDebilityCard} from './apps/web/src/features/sky/SkyDebilityCard';
    import {ProfileAvatar} from './apps/web/src/components/ProfileAvatar';
    import {SkyPlacementSection,SkyPlacementList} from './apps/web/src/features/sky/SkyToday';
    import {PlanetPlacementRow} from './apps/web/src/components/charts/PlacementRows';
    import {installContentPublications} from './apps/web/src/content/contentPublicationState';
    import {skyDebilityInterpretationKey} from './apps/web/src/content/skyDebilityInterpretation';
    const names=['Sun','Moon','Mercury','Venus','Mars','Jupiter','Saturn'];
    const qualified=['Libra','Scorpio','Pisces','Scorpio','Cancer','Gemini','Aries'];
    const neutral=['Leo','Cancer','Gemini','Taurus','Aries','Sagittarius','Capricorn'];
    const root=createRoot(document.getElementById('root'));
    const positions=n=>names.map((planet,i)=>({planet,sign:i<n?qualified[i]:neutral[i],motion:['Mercury','Venus','Saturn'].includes(planet)?'retrograde':'direct'}));
    let revision=0;
    window.renderCount=n=>root.render(<main className='app-shell'><section data-fixture-revision={revision} className='portal-grid page-shell sky-page sky-layout chart-layout'>
      <SkyDebilityCard positions={positions(n)}/>
      <SkyPlacementSection><section className='sky-placement-group' aria-label='Planets'><h3>Planets</h3>
        <SkyPlacementList><PlanetPlacementRow variant='sky' glyph='☉' pointName='Sun' title='Sun in Leo' sign='Leo' degree='0°' description='Preserved fixture placement.'/></SkyPlacementList>
      </section></SkyPlacementSection>
    </section></main>);
    window.renderMissingCopy=state=>{
      const key=skyDebilityInterpretationKey(positions(2));
      if(!key)throw new Error('The synthetic qualified positions need an exact interpretation key.');
      installContentPublications([{content_key:key,state,revision:++revision,row_id:state==='live'?'synthetic-missing-reading':null,row_updated_at:state==='live'?'2026-10-13T12:00:00Z':null,updated_at:'2026-10-13T12:00:00Z'}]);
      window.renderCount(2);
    };
    window.renderAvatars=()=>root.render(<main className='app-shell friends-page'><div className='friends-timing-card'><span className='friends-timing-card__avatar'><ProfileAvatar name='Fixture Reader' email='' avatarUrl='data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg" width="52" height="52"%3E%3Crect width="52" height="52" fill="tan"/%3E%3C/svg%3E' aspect='square'/></span></div></main>);
    window.renderCount(0);
  `, resolveDir: process.cwd(), loader: 'tsx' }, bundle: true, write: false, format: 'iife', jsx: 'automatic', loader: { '.css': 'empty' }, define: { 'import.meta.env': JSON.stringify({ MODE: 'test', DEV: false }) } });
  const manifest = JSON.parse(readFileSync(`${process.env.PLAYWRIGHT_DIST_ROOT ?? 'apps/web/dist'}/.vite/manifest.json`, 'utf8'));
  const css = [...new Set<string>([manifest['src/styles.css'].file, ...(manifest['src/routes/FriendsRoute.tsx'].css ?? []), ...(manifest['src/features/friends/FriendsWorkspaceShell.tsx'].css ?? []), ...Object.values(manifest).filter((entry: any) => entry.isEntry || entry.name === 'App').flatMap((entry: any) => entry.css ?? [])])];
  return { script: result.outputFiles[0].text, links: css.map(path => `<link rel="stylesheet" href="/${path}">`).join('') };
}

for (const width of [390, 1440]) for (const theme of ['light', 'dark']) test(`Handoff v4 dignity zero through seven ${width} ${theme}`, async ({ page }) => {
  await page.setViewportSize({ width, height: 1100 }); const { script, links } = await componentHarness();
  await page.route('**/__dignity-handoff', route => route.fulfill({ contentType: 'text/html', body: `<html data-theme="${theme}"><head><meta name="viewport" content="width=device-width,initial-scale=1">${links}</head><body><div id="root"></div><script>${script}</script></body></html>` }));
  await page.goto('/__dignity-handoff'); await page.evaluate(() => document.fonts.ready);
  await expect(page.locator('.placements-heading h2')).toHaveText('Placements'); await expect(page.locator('.sky-debility-ledger')).toHaveCount(0);
  await page.evaluate(() => (window as any).renderCount(1));
  await expect(page.locator('.sky-debility-ledger')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'What is dignity?', exact: true })).toHaveCount(0);
  for (let count = 2; count <= 7; count++) {
    await page.evaluate(value => (window as any).renderCount(value), count);
    const effort = page.locator('.sky-debility-ledger'), cards = effort.locator('.sky-debility-card');
    // Mercury in Pisces is one planet but has a link under each condition.
    const detriment = ['Mercury Rx in Pisces','Venus Rx in Scorpio','Jupiter in Gemini'].filter((_, i) => count >= [3,4,6][i]);
    const fall = ['Sun in Libra','Moon in Scorpio','Mercury Rx in Pisces','Mars in Cancer','Saturn Rx in Aries'].filter((_, i) => count >= [1,2,3,5,7][i]);
    await expect(effort.locator('h3')).toHaveText('What may take more effort');
    await expect(effort.locator('h3')).toHaveCSS('font-size', width <= 800 ? '30px' : '36px');
    await expect(effort.locator('h4')).toHaveText(['In detriment', 'In fall']);
    for (const [name, expected] of [['In detriment', detriment], ['In fall', fall]] as const) {
      const group = effort.getByRole('region', { name, exact: true });
      await expect(group.getByRole('link').locator('strong')).toHaveText(expected);
      if (!expected.length) await expect(group.locator('.sky-debility-empty')).toHaveText('None on this date.');
      await expect(group.locator('p:not(.sky-debility-empty)')).toHaveCount(0);
      if (expected.length) await expect(group.locator('.sky-debility-card__topic').first()).toHaveCSS('font-size','14px');
    }
    await expect(effort.locator('mark')).toHaveCount(0);
    const grid = (await effort.locator('.sky-today-ledger__copy').boundingBox())!, first = (await cards.first().boundingBox())!;
    const [left, right] = await effort.locator('.sky-debility-group').evaluateAll(nodes => nodes.map(el => el.getBoundingClientRect().toJSON()));
    await expect(effort.locator('.sky-debility-card__topic')).toHaveCount(detriment.length + fall.length);
    for (const group of await effort.locator('.sky-debility-group').all()) {
      await expect(group.locator(':scope > h4 + :is(ul, .sky-debility-empty):last-child')).toHaveCount(1);
    }
    if (width === 1440) {
      expect(left.y).toBeCloseTo(right.y, 0);
      expect(right.x - left.right).toBeCloseTo(16, 0);
      const fallRows = await effort.getByRole('list', { name: 'In fall' }).getByRole('link').evaluateAll(links => links.map(link => link.getBoundingClientRect().toJSON()));
      if (detriment.length <= 1) {
        expect(right.width).toBeCloseTo(2 * left.width + 16, 0);
        expect(fallRows[1].y).toBeCloseTo(fallRows[0].y, 0);
        expect(fallRows[1].left - fallRows[0].right).toBeCloseTo(16, 0);
        expect(fallRows[0].width).toBeCloseTo(left.width, 0);
        expect(fallRows[1].width).toBeCloseTo(left.width, 0);
        if (fallRows.length > 2) expect(fallRows[2].top).toBeGreaterThan(fallRows[0].bottom);
      } else {
        expect(left.width).toBeCloseTo(right.width, 0);
        expect(fallRows[1].top - fallRows[0].bottom).toBeCloseTo(16, 0);
      }
      expect(first.width).toBeCloseTo(left.width, 0);
      const surfaces = await effort.evaluate(node => {
        const groups = Array.from(node.querySelectorAll('.sky-debility-group'));
        const links = Array.from(node.querySelectorAll('.sky-debility-card'));
        return {
          clearGroups: groups.every(group => getComputedStyle(group).backgroundColor === 'rgba(0, 0, 0, 0)'),
          separateCards: links.every(link => {
            const style = getComputedStyle(link);
            const rect = link.getBoundingClientRect();
            const slot = link.parentElement!.getBoundingClientRect();
            return style.backgroundColor !== 'rgba(0, 0, 0, 0)' && parseFloat(style.borderRadius) > 0
              && rect.width === slot.width && rect.height === slot.height;
          })
        };
      });
      expect(surfaces).toEqual({ clearGroups: true, separateCards: true });
      const title = (await effort.locator('h3').boundingBox())!; expect(Math.abs(title.x - grid.x)).toBeLessThan(1);
      await expect(effort).toHaveCSS('padding', '24px 0px 32px');
      const titleColor = await cards.first().locator('strong').evaluate(node => getComputedStyle(node).color); await cards.first().hover(); await expect(cards.first().locator('strong')).toHaveCSS('color', titleColor);
      if (fall.length >= 4) {
        const fallLinks = effort.getByRole('list', { name: 'In fall' }).getByRole('link');
        expect((await fallLinks.nth(3).boundingBox())!.y).toBeGreaterThan((await fallLinks.first().boundingBox())!.y);
      }
    } else {
      expect(right.x).toBeCloseTo(left.x, 0);
      expect(right.y).toBeGreaterThan(left.bottom);
      expect((await cards.nth(1).boundingBox())!.y).toBeGreaterThan(first.y + first.height);
      const explain = (await effort.getByRole('button', { name: 'What is dignity?', exact: true }).boundingBox())!; expect(explain.y + explain.height).toBeLessThanOrEqual(grid.y);
    }
    await expectReadableTheme(page, '.sky-debility-ledger h3, .sky-today-ledger__copy p, .sky-debility-card strong, .sky-debility-card__copy > span');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
  await page.screenshot({ path: `test-results/handoff-v4-seven-${width}-${theme}.png`, fullPage: true });
  await page.evaluate(() => (window as any).renderCount(1));
  await expect(page.locator('.sky-debility-ledger')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'What is dignity?', exact: true })).toHaveCount(0);
});

for (const width of [390, 1440]) for (const theme of ['light', 'dark']) test(`Dignity missing copy preserves surrounding placements ${width} ${theme}`, async ({ page }) => {
  await page.setViewportSize({ width, height: 1100 });
  const { script, links } = await componentHarness();
  await page.route('**/__dignity-missing-copy', route => route.fulfill({ contentType: 'text/html', body: `<html data-theme="${theme}"><head><meta name="viewport" content="width=device-width,initial-scale=1">${links}</head><body><div id="root"></div><script>${script}</script></body></html>` }));
  await page.goto('/__dignity-missing-copy');
  const placements = page.getByRole('region', { name: 'Placements', exact: true });
  await expect(placements).toBeVisible();
  const heading = placements.locator('.placements-heading h2');
  await expect(heading).toHaveText('Placements');
  if (width <= 800) await expect(heading).toBeHidden();
  else await expect(heading).toBeVisible();
  const row = placements.locator('.planet-placement-row--sky');
  await expect(row).toBeVisible();
  const placementCopy = await row.innerText();
  // A snapshot with no qualifying planet never leaves an empty effort card.
  await expect(page.locator('.sky-debility-ledger')).toHaveCount(0);
  await page.evaluate(() => document.fonts.ready);
  const before = await placements.boundingBox();
  for (const [index, state] of ['live', 'retired'].entries()) {
    // Neither a missing nor a retired legacy interpretation suppresses the calculated list.
    await page.evaluate(value => (window as any).renderMissingCopy(value), state);
    await expect(page.locator('.sky-page')).toHaveAttribute('data-fixture-revision', String(index + 1));
    const section = page.locator('.sky-debility-ledger');
    await expect(section.getByRole('list', { name: 'In fall' }).getByRole('link').locator('strong')).toHaveText(['Sun in Libra','Moon in Scorpio']);
    await expect(section.getByRole('button', { name: 'What is dignity?', exact: true })).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(placements).toBeVisible();
    await expect(row).toBeVisible();
    expect(await row.innerText()).toEqual(placementCopy);
    const after = await placements.boundingBox();
    expect(after?.width).toEqual(before?.width);
    expect(after?.x).toEqual(before?.x);
    expect(after!.y).toBeGreaterThan(before!.y);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: test.info().outputPath(`dignity-copy-${state}-${width}-${theme}.png`) });
  }
});

for (const width of [390, 1440]) for (const theme of ['light', 'dark']) test(`Handoff v4 shared avatar badge ${width} ${theme}`, async ({ page }) => {
  await page.setViewportSize({ width, height: 1000 }); const { script, links } = await componentHarness();
  await page.route('**/__avatar-handoff', route => route.fulfill({ contentType: 'text/html', body: `<html data-theme="${theme}"><head>${links}</head><body><div id="root"></div><script>${script}</script></body></html>` }));
  await page.goto('/__avatar-handoff'); await page.evaluate(() => (window as any).renderAvatars());
  const avatar = page.locator('.profile-avatar'), badge = avatar.locator('.profile-avatar__aspect');
  await expect(avatar).toHaveCSS('width', '52px'); await expect(avatar).toHaveCSS('overflow', 'visible');
  await expect(badge).toHaveCSS('width', '22px'); await expect(badge).toHaveCSS('height', '22px');
  await expect(badge).toHaveCSS('right', '-6px'); await expect(badge).toHaveCSS('bottom', '-6px'); await expect(badge).toHaveCSS('font-size', '13px');
  await expect(avatar.locator('img')).toHaveCSS('border-radius', '50%');
  const photo = (await avatar.boundingBox())!, pip = (await badge.boundingBox())!;
  expect(pip.x).toBeGreaterThan(photo.x + photo.width / 2); expect(pip.y).toBeGreaterThan(photo.y + photo.height / 2);
  expect(pip.x + pip.width).toBeGreaterThan(photo.x + photo.width);
  await page.screenshot({ path: `test-results/handoff-v4-avatar-${width}-${theme}.png` });
});

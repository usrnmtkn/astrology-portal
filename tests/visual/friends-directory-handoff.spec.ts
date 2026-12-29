import {seed, authenticate, insightPreview, now} from '../helpers/synthetic-member-sources';
import {test, expect, type Page} from '../helpers/polish-test';
import {friendSafeNatalChart} from '../../apps/web/src/services/friendSafeNatalChart';
import {readerResponse} from '../helpers/reader-response';

for (const width of [390, 1440]) for (const theme of ['light', 'dark']) {
  test(`Friends directory handoff ${width} ${theme}`, async ({page}, info) => {
    test.setTimeout(90_000);
    await page.setViewportSize({width, height:1100});
    const natal = await seed(page, theme);
    await authenticate(page);
    await page.addInitScript(() => {
      const key='tldrastro:manualCharts:design-reader';
      if (sessionStorage.getItem('directoryFixtureSeeded')) return;
      const charts=JSON.parse(localStorage.getItem(key) ?? '[]');
      const chart=charts[0];
      localStorage.setItem(key, JSON.stringify([
        {...chart, id:'fixture-unknown', displayName:'Fixture Unknown', birthTime:null, birthTimeUnknown:true},
        {...chart, id:'fixture-known', displayName:'Fixture Known'}
      ]));
      sessionStorage.setItem('directoryFixtureSeeded','true');
    });
    await page.route('**/rest/v1/rpc/list_social_friends', route => route.fulfill({json:[{
      friendship_id:'directory-friendship', user_id:'directory-connected', display_name:'Connected Fixture',
      handle:'directory_fixture', natal_chart:natal, viewer_shares_chart:true, friend_shares_chart:true, accepted_at:now
    }]}));
    await page.goto('/#friends?tab=charts');
    const unknown=page.locator('.manual-chart-row').filter({has:page.getByRole('button',{name:'Open Fixture Unknown',exact:true})});
    const known=page.locator('.manual-chart-row').filter({has:page.getByRole('button',{name:'Open Fixture Known',exact:true})});
    await expect(unknown).toBeVisible();await expect(known).toBeVisible();
    const header=page.locator('.friends-workspace-heading');
    await expect(page.locator('.friends-page')).toHaveCSS('padding-top','0px');
    const headingTop=await header.evaluate(node=>node.getBoundingClientRect().top+scrollY);
    expect(headingTop).toBe(width < 800 ? 104 : 144);
    const addTime=unknown.getByRole('button',{name:'Add birth time',exact:true});
    await expect(addTime).toHaveCSS('border-width','0px');
    const {row, select, action}=await unknown.evaluate(node => {
      const box=(element:Element)=>{const r=element.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height};};
      return {row:box(node), select:box(node.querySelector('.crb')!), action:box(node.querySelector('.manual-chart-birth-time-button')!)};
    });
    if (width > 800) {
      expect(action.x).toBeGreaterThanOrEqual(select.x+select.width);
      expect(Math.abs(action.y+action.height/2-row.y-row.height/2)).toBeLessThan(1);
      expect(row.height).toBeLessThanOrEqual(100);
      await expect(unknown).toHaveCSS('border-radius','16px');
    } else {
      await expect(unknown).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
      await expect(unknown).toHaveCSS('box-shadow','none');
      expect(action.y).toBeGreaterThanOrEqual(select.y+select.height);
    }
    await expect(known.getByRole('button',{name:'Add birth time',exact:true})).toHaveCount(0);
    await page.screenshot({path:info.outputPath('charts.png'),fullPage:true});
    await addTime.click();await expect(page.getByRole('dialog')).toBeVisible();await page.keyboard.press('Escape');
    await known.getByRole('button',{name:'Open Fixture Known',exact:true}).click();
    await expect(page.locator('.friend-profile-heading h1')).toHaveText('Fixture Known');
    const menu=page.getByRole('button',{name:'More actions for Fixture Known',exact:true});
    await menu.focus();
    await expect(page.locator('.friend-profile-heading .chart-download-trigger')).toHaveCount(1);
    await expect(menu).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('menuitem',{name:width === 390 ? 'Download chart' : 'Edit',exact:true})).toBeFocused();
    await page.getByRole('menuitem',{name:'Edit',exact:true}).click();
    await expect(page.getByRole('dialog',{name:'Edit chart',exact:true})).toBeVisible();
    await page.keyboard.press('Escape');await expect(menu).toBeFocused();
    await menu.click();await page.getByRole('menuitem',{name:'Delete',exact:true}).click();
    await expect(page.getByRole('heading',{name:'Delete Fixture Known?',exact:true})).toBeVisible();
    await page.getByRole('button',{name:'Cancel',exact:true}).click();await expect(menu).toBeFocused();
    await menu.click();await page.getByRole('menuitem',{name:'Delete',exact:true}).click();
    await page.getByRole('button',{name:'Delete chart',exact:true}).click();
    await expect(page.getByRole('button',{name:'Open Fixture Known',exact:true})).toHaveCount(0);
    await expect(page.getByRole('button',{name:'Open Fixture Unknown',exact:true})).toBeVisible();
    await page.reload();
    await expect(page.getByRole('button',{name:'Open Fixture Known',exact:true})).toHaveCount(0);
    await expect(page.getByRole('button',{name:'Open Fixture Unknown',exact:true})).toBeVisible();
    await page.getByRole('tab',{name:/^Circle/}).click();
    const connected=page.locator('.friends-person-row').filter({hasText:'Connected Fixture'});
    await expect(connected.getByText('Connected Fixture',{exact:true})).toBeVisible();
    await info.attach('directory-position', {contentType:'application/json',body:JSON.stringify(await header.evaluate(node=>{
      const rows=[];for(let e:Element|null=node;e;e=e.parentElement){const s=getComputedStyle(e);rows.push({tag:e.tagName,className:e.className,view:e.getAttribute('data-view'),y:e.getBoundingClientRect().y+scrollY,margin:s.marginTop,padding:s.paddingTop,transform:s.transform});}
      return {scrollY,rows};
    }))});
    await expect.poll(()=>header.evaluate(node=>node.getBoundingClientRect().top+scrollY)).toBeCloseTo(headingTop,0);
    if (width < 800) {
      const geometry=await connected.evaluate(row=>{
        const identity=row.querySelector('.friends-person-identity')!, name=identity.querySelector('strong')!, handle=identity.querySelector('small')!;
        return {name:name.getBoundingClientRect().bottom,handle:handle.getBoundingClientRect().top,copy:row.querySelector('.friends-person-copy')!.getBoundingClientRect().right,arrow:row.querySelector('.friends-row-arrow')!.getBoundingClientRect().left};
      });
      expect(geometry.handle).toBeGreaterThanOrEqual(geometry.name);
      expect(geometry.arrow).toBeGreaterThanOrEqual(geometry.copy);
    }
    await page.screenshot({path:info.outputPath('circle.png'),fullPage:true});
    await page.getByRole('tab',{name:/^Requests/}).click();
    await page.screenshot({path:info.outputPath('requests.png'),fullPage:true});
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  });
}

const [opening, ...rest] = insightPreview.split("\n\n");
const ending = rest.at(-1)!;
const warning = /A known birth time is needed/u;
const direct = (kind: string) => `/friends/social%3Adirectory-connected/natal/${kind}`;

async function setupNatalReading(page: Page, period: "day" | "night" = "day") {
  const natal = await seed(page, "light", "off", {}, period);
  await authenticate(page, period);
  const friend = {
    friendship_id: "directory-friendship", user_id: "directory-connected", display_name: "Connected Fixture",
    handle: "directory_fixture", natal_chart: friendSafeNatalChart(natal, true),
    viewer_shares_chart: true, friend_shares_chart: true, accepted_at: now
  };
  const keys = [
    "cms/natal-twelfth-ruler/they/introduction",
    ...Array.from({ length: 12 }, (_, i) => `cms/natal-twelfth-ruler/they/ruler-house/${i + 1}`),
    `cms/natal-chart-context/they/sect/${period}`
  ];
  const rows = keys.map((contentKey, index) => ({
    id: `cccccccc-cccc-4ccc-bccc-${String(index).padStart(12, "0")}`, content_key: contentKey,
    surface: "natal", mode: "article", status: "LIVE", lane: "serving", review_state: null, body: insightPreview, updated_at: now
  }));
  await page.route("**/api/content-reader", route => {
    const requested = route.request().postDataJSON().keys;
    return route.fulfill({ json: readerResponse(rows.filter(row => requested?.includes(row.content_key))) });
  });
  return { friend, natal };
}

for (const kind of ["twelfth-ruler", "sect"]) {
  test(`Friends ${kind} loads its shared chart on direct entry and reload`, async ({ page }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: kind === "sect" ? 1440 : 390, height: 1000 });
    const period = kind === "sect" ? "night" : "day";
    const { friend } = await setupNatalReading(page, period);
    let release!: () => void;
    const pending = new Promise<void>(resolve => { release = resolve; });
    let requests = 0;
    await page.route("**/rest/v1/rpc/list_social_friends", async route => {
      requests++;
      await pending;
      await route.fulfill({ json: [{ ...friend, user_id: "other", display_name: "Fixture Friend" }, friend] });
    });
    await page.goto(direct(kind));
    const article = page.locator(".natal-sect-article");
    try {
      await expect.poll(() => requests).toBeGreaterThan(0);
      await expect(article.locator('[aria-busy="true"]').first()).toBeVisible();
      await expect(page.getByText(warning)).toHaveCount(0);
    } finally { release(); }
    const check = async () => {
      await expect(article).toContainText(friend.display_name);
      await expect(article.locator("p")).toContainText([opening, ending]);
      await expect(article.getByRole("heading", { level: kind === "sect" ? 1 : 2 })).toContainText(
        kind === "sect" ? "Night chart" : "Twelfth-house ruler"
      );
      await expect(page.getByText(warning)).toHaveCount(0);
    };
    await check();
    const beforeReload = requests;
    await page.reload();
    await check();
    expect(requests).toBeGreaterThan(beforeReload);
    await page.getByRole("button", { name: "Back", exact: true }).click();
    await expect(page.getByRole("tab", { name: "Natal", exact: true })).toHaveAttribute("aria-selected", "true");
    await page.getByRole("region", { name: kind === "sect" ? "Chart sect" : "Insights", exact: true }).getByRole("link").click();
    await check();
  });

  test(`Friends ${kind} distinguishes unavailable sharing from unknown birth time`, async ({ page }) => {
    test.setTimeout(60_000);
    const { friend, natal } = await setupNatalReading(page);
    let shared = false;
    await page.route("**/rest/v1/rpc/list_social_friends", route => route.fulfill({ json: [
      shared ? { ...friend, natal_chart: friendSafeNatalChart(natal, false) } : { ...friend, friend_shares_chart: false }
    ] }));
    await page.goto(direct(kind));
    await expect(page.getByRole("link", { name: "Go to Charts" })).toBeVisible();
    await expect(page.getByText(warning)).toHaveCount(0);
    await expect(page.getByText(friend.display_name, { exact: false })).toHaveCount(0);
    shared = true;
    await page.reload();
    await expect(page.getByText(warning)).toBeVisible();
    await expect(page.locator(".natal-sect-meta")).toContainText(friend.display_name);
  });

  test(`Friends ${kind} reloads a saved manual chart`, async ({ page }) => {
    await setupNatalReading(page);
    await page.goto(`/friends/fixture-friend/natal/${kind}`);
    const article = page.locator(".natal-sect-article");
    await expect(article.locator("p")).toContainText([opening, ending]);
    await page.reload();
    await expect(article.locator("p")).toContainText([opening, ending]);
    await expect(article).toContainText("Fixture Friend");
    await expect(page.getByText(warning)).toHaveCount(0);
  });
}

test("Friends retries a failed shared chart request without reporting an unknown birth time", async ({ page }) => {
  const { friend } = await setupNatalReading(page);
  let fail = true;
  await page.route("**/rest/v1/rpc/list_social_friends", route => fail
    ? route.fulfill({ status: 503, json: {} })
    : route.fulfill({ json: [friend] }));
  await page.goto(direct("twelfth-ruler"));
  const retry = page.getByRole("button", { name: "Try again", exact: true });
  await expect(retry).toBeVisible();
  await expect(page.getByText(warning)).toHaveCount(0);
  fail = false;
  await retry.click();
  await expect(page.locator(".natal-sect-article p")).toContainText([opening, ending]);
});

test("Shared Friends profile tabs retain the selected chart after reload", async ({ page }) => {
  test.setTimeout(120_000);
  const { friend } = await setupNatalReading(page);
  await page.route("**/rest/v1/rpc/list_social_friends", route => route.fulfill({ json: [friend] }));
  for (const view of ["Natal", "Transits", "Compatibility", "Synastry", "Composite"]) {
    await test.step(view, async () => {
      const tab = page.getByRole("tab", { name: view, exact: true });
      await page.goto(`/${friend.handle}/${view.toLowerCase()}`);
      await expect(tab).toHaveAttribute("aria-selected", "true");
      await page.reload();
      await expect(tab).toHaveAttribute("aria-selected", "true");
      await expect(page.getByRole("heading", { name: friend.display_name, exact: true })).toBeVisible();
      await expect(page.getByText(warning)).toHaveCount(0);
    });
  }
});

import { expect, test } from '@playwright/test';
import { askOwnerToken, askPreviewInput, createAskTldrStudioFixture } from '../helpers/ask-tldr-studio-fixture.mjs';
import { expectReadableTheme } from '../helpers/theme-contrast';

for (const [width, theme] of [[390, 'dark'], [390, 'light'], [1440, 'dark'], [1440, 'light']] as const) {
  test(`Ask TLDR owner preview, catalog, and saved review at ${width}px ${theme}`, async ({ page }, info) => {
    const fixture = createAskTldrStudioFixture();
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript(({ token, theme }) => {
      localStorage.setItem('sb-visual-smoke-auth-token', JSON.stringify({ access_token: token, expires_at: 4102444800 }));
      localStorage.setItem('tldrastro:studio-theme', theme);
    }, { token: askOwnerToken, theme });
    await page.route('**/*', route => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.pathname === '/api/admin/ask-tldr') {
        const method = request.method();
        return fixture.invoke({ method, url: url.pathname + url.search, token: request.headers()['x-content-admin-session'] ?? '',
          ...(method === 'POST' ? { body: request.postDataJSON() } : {})
        }).then(result => route.fulfill({ status: result.status, json: result.body }));
      }
      if (url.hostname === '127.0.0.1' && url.pathname.startsWith('/api/admin/') && request.method() === 'GET') {
        return route.fulfill({ json: { ok: true, rows: [], records: [], statuses: [], nextCursor: null } });
      }
      if (url.hostname === '127.0.0.1' && !url.pathname.startsWith('/api/') && ['GET', 'HEAD'].includes(request.method())) return route.continue();
      return route.abort();
    });

    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto('/admin/content#review-queue');
    await expect(page.getByRole('heading', { level: 1, name: 'Review Queue', exact: true })).toBeVisible();
    const menu = page.getByRole('button', { name: 'Open Content Studio navigation', exact: true });
    if (await menu.isVisible()) await menu.click();
    await page.getByRole('navigation', { name: 'Content operations' }).getByRole('button', { name: 'Ask TLDR', exact: true }).click();
    await expect(page).toHaveURL(/\/admin\/content\/ask-tldr$/u);
    await expect(page.getByRole('heading', { level: 1, name: 'Ask TLDR', exact: true })).toBeVisible();
    await expect(page.getByText('Owner preview only', { exact: true })).toBeVisible();
    await expect(page.getByText('54 questions · 9 pillars')).toBeVisible();
    await page.getByRole('button', { name: 'Calibration', exact: true }).click();
    const calibration = page.getByRole('region', { name: 'Answer calibration' });
    await expect(calibration.getByText(/of 54 questions have enough governed evidence/u)).toBeVisible();
    await calibration.getByText('Internal natal Ascendant authority', { exact: true }).click();
    await expect(calibration.getByText('This approval covers the generic natal Ascendant meaning only.')).toBeVisible();

    await page.getByRole('button', { name: 'Questions (54)', exact: true }).click();
    await page.getByRole('textbox', { name: 'Search questions' }).fill(askPreviewInput.questionId);
    const question = page.getByRole('textbox', { name: 'Reader-facing question' });
    await expect(question).toHaveCount(1);
    await question.fill('How can I ask for recognition for this work?');
    await page.getByRole('button', { name: 'Save wording', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Reset to package', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Reset to package', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Reset to package', exact: true })).toHaveCount(0);

    await page.getByRole('button', { name: 'Preview', exact: true }).click();
    await page.getByRole('button', { name: 'Test chart', exact: true }).click();
    for (const [label, value] of [
      ['Chart name', askPreviewInput.testChart.name], ['Birth date', askPreviewInput.testChart.birthDate],
      ['Birth time', askPreviewInput.testChart.birthTime], ['Time zone', askPreviewInput.testChart.timeZone],
      ['Location', askPreviewInput.testChart.locationLabel], ['Latitude', String(askPreviewInput.testChart.latitude)],
      ['Longitude', String(askPreviewInput.testChart.longitude)]
    ]) await page.getByLabel(label, { exact: true }).fill(value);
    const generate = page.getByRole('button', { name: 'Generate owner preview', exact: true });
    await expect(generate).toBeEnabled();
    await generate.click();
    await expect(page.getByText('Rewritten once after the first judge block.', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Draft review (1)', exact: true }).click();
    await expect(page.locator('article > .studio-text[data-size=body]').filter({ hasText: /Ask for the credit attached to work/u })).toBeVisible();
    await page.getByRole('textbox', { name: 'Owner notes' }).fill('Use a concrete request for recognition.');
    await page.getByRole('button', { name: 'Reject preview', exact: true }).click();
    await expect(page.getByText(/^rejected ·/u)).toBeVisible();
    await page.reload();
    const draftReview = page.getByRole('button', { name: 'Draft review (1)', exact: true });
    await draftReview.click();
    await expect(page.getByText(/^rejected ·/u)).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'Owner notes' })).toHaveValue('Use a concrete request for recognition.');
    await expect(page.locator('article > .studio-text[data-size=body]').filter({ hasText: /Ask for the credit attached to work/u })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
    expect(errors).toEqual([]);
    await expect(draftReview).toHaveAttribute('aria-pressed', 'true');
    const sectionButtons = 'nav[aria-label="Ask TLDR Studio sections"] > button';
    await expectReadableTheme(page, sectionButtons);
    await page.mouse.move(0, 0);
    await expectReadableTheme(page, sectionButtons);
    await page.screenshot({ path: info.outputPath('ask-tldr-draft-review.png') });
  });
}

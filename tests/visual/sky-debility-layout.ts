import { expect, type Locator } from "@playwright/test";

/** Assert the rendered gap, not just the source declaration, on both builds and production. */
export async function expectEffortCardSpacing(card: Locator) {
  await card.page().evaluate(() => document.fonts.ready);
  const copy = card.locator(".sky-today-ledger__copy");
  await expect(copy).toHaveCSS("padding-top", "0px");
  await expect(copy.locator(".sky-debility-group > h4 + ul").first()).toHaveCSS("margin-top", "0px");
  const layout = await card.evaluate(el => {
    const header = el.querySelector<HTMLElement>(".sky-today-ledger__head")!;
    const heading = header.querySelector<HTMLElement>("h3")!;
    const body = el.querySelector<HTMLElement>(".sky-today-ledger__copy")!;
    const groups = body.querySelectorAll<HTMLElement>(".sky-debility-group");
    const subheading = groups[0].querySelector("h4")!;
    const placements = groups[0].querySelector("ul, .sky-debility-empty")!;
    const headerStyle = getComputedStyle(header);
    const bodyStyle = getComputedStyle(body);
    const probe = document.createElement("span");
    probe.style.cssText = "position:absolute;visibility:hidden;width:var(--space-3);height:0;font-family:var(--font-body);font-size:var(--text-body);font-weight:var(--weight-regular);line-height:var(--leading-body);letter-spacing:var(--tracking-body)";
    body.append(probe);
    const expected = getComputedStyle(probe);
    const paragraphStyle = getComputedStyle(body);
    const bodyTypography = ["fontFamily", "fontSize", "fontWeight", "lineHeight", "letterSpacing"].every(key => paragraphStyle[key as any] === expected[key as any]);
    probe.style.cssText = "position:absolute;visibility:hidden;width:var(--space-3);height:0;font-family:var(--font-display);font-size:var(--type-small-display-size);font-weight:var(--weight-regular);line-height:var(--leading-section-heading);letter-spacing:var(--tracking-body);margin:0 0 var(--space-3);text-align:inherit";
    if (innerWidth > 800) {
      probe.style.width = "var(--space-4)";
      probe.style.marginBottom = "var(--space-4)";
    }
    const headingTypography = Array.from(groups).every(group => {
      const style = getComputedStyle(group.querySelector("h4")!);
      return ["fontFamily", "fontSize", "fontWeight", "lineHeight", "letterSpacing", "margin", "textAlign", "textTransform"].every(key => style[key as any] === expected[key as any]);
    });
    const expectedPlacementGap = parseFloat(expected.width);
    const help = el.querySelector(".sky-debility-explain")?.getBoundingClientRect();
    const linkLabels = Array.from(el.querySelectorAll(".sky-debility-card strong"));
    probe.style.cssText = "position:absolute;visibility:hidden;height:0;font-family:var(--font-ui);font-size:var(--type-compact-row-size);font-weight:var(--weight-semibold);line-height:var(--leading-row-title);letter-spacing:var(--tracking-body)";
    const labelTypography = linkLabels.every(label => {
      const style = getComputedStyle(label);
      return ["fontFamily", "fontSize", "fontWeight", "lineHeight", "letterSpacing"].every(key => style[key as any] === expected[key as any]);
    });
    const metrics = {
      headingGap: groups[0].getBoundingClientRect().top - heading.getBoundingClientRect().bottom,
      headerBottomPadding: parseFloat(headerStyle.paddingBottom),
      expectedHeadingGap: parseFloat(getComputedStyle(el).rowGap) + Math.max(0, (el.querySelector('.sky-debility-explain')?.getBoundingClientRect().height ?? 0) - heading.getBoundingClientRect().height) / 2,
      sidePadding: [bodyStyle.paddingLeft, bodyStyle.paddingRight, headerStyle.paddingLeft, headerStyle.paddingRight],
      bottomPadding: bodyStyle.paddingBottom,
      expectedInset: expected.height,
      placementGap: placements.getBoundingClientRect().top - subheading.getBoundingClientRect().bottom,
      helpSize: help ? [help.width, help.height] : null,
      expectedPlacementGap,
      helpGap: help ? help.left - heading.getBoundingClientRect().right : null,
      plainHeadings: Array.from(groups).every(group => getComputedStyle(group.querySelector("h4")!, "::after").content === "none"),
      bodyTypography, headingTypography, labelTypography,
    };
    probe.remove();
    return metrics;
  });
  expect(layout.headerBottomPadding).toBe(0);
  expect(layout.headingGap).toBeCloseTo(layout.expectedHeadingGap, 1);
  expect(layout.sidePadding).toEqual(Array(4).fill(layout.expectedInset));
  expect(layout.bottomPadding).toBe(layout.expectedInset);
  expect(layout.placementGap).toBeCloseTo(layout.expectedPlacementGap, 1);
  if (layout.helpSize) expect(Math.min(...layout.helpSize)).toBeGreaterThanOrEqual(44);
  if (layout.helpGap !== null) expect(layout.helpGap).toBeCloseTo(8, 1);
  expect(layout.labelTypography).toBe(true);
  expect(layout.bodyTypography).toBe(true);
  expect(layout.headingTypography).toBe(true);
  expect(layout.plainHeadings).toBe(true);
  // Cancel smooth scrolling before capture so the phone screenshot includes the
  // title instead of using a clip rectangle from an earlier scroll position.
  await card.evaluate(el => el.scrollIntoView({ behavior: "instant", block: "center" }));
  await expect(card).toBeInViewport();
  await expect(card.getByRole("heading", { level: 3 })).toBeInViewport({ ratio: 1 });
  return layout;
}

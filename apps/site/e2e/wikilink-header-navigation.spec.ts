import { expect, test, type Locator, type Page } from '@playwright/test';

// Only links that are part of the page content are intercepted by the viewer,
// so these tests click the links of the fixtures and never inject their own.
const content = (page: Page): Locator => page.locator('[data-testid="viewer-content"]');

async function expectNearTop(heading: Locator): Promise<void> {
  await expect(heading).toBeInViewport();
  await expect.poll(async () => (await heading.boundingBox())?.y).toBeLessThan(400);
}

test.describe('Wikilink Header Navigation', () => {
  test('should navigate to header anchor when clicking wikilink with subpath', async ({ page }) => {
    await page.goto('/wikilink-source');

    await content(page).locator('a.wikilink[href="/page-with-anchor#section-two"]').click();

    await expect(page).toHaveURL(/\/page-with-anchor#section-two$/);
    await expectNearTop(page.locator('#section-two'));
  });

  test('should handle fragment-only links on same page', async ({ page }) => {
    await page.goto('/page-with-anchor');
    const heading = page.locator('#section-three');
    await expect(heading).toBeVisible();
    await expect(heading).not.toBeInViewport();

    await content(page).locator('a[href="#section-three"]').click();

    await expect(page).toHaveURL(/\/page-with-anchor#section-three$/);
    await expectNearTop(heading);
  });

  test('should handle direct URL with fragment (deep link)', async ({ page }) => {
    await page.goto('/page-with-anchor#section-three');

    await expectNearTop(page.locator('#section-three'));
  });

  test('should reach the fragment of a deep link when the page is slow to arrive', async ({
    page,
  }) => {
    // Longer than the two seconds during which the viewer looks for the target
    await page.route(/\/page-with-anchor\.html/, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 3000));
      await route.continue();
    });
    const delayed = page.waitForResponse(/\/page-with-anchor\.html/);
    await page.goto('/page-with-anchor#section-three');
    await delayed;
    await expectNearTop(page.locator('#section-three'));
  });
});

import { expect, test } from '@playwright/test';

test.describe('Backlinks', () => {
  test('lists the linking pages on demand and navigates to them', async ({ page }) => {
    const requested: string[] = [];
    page.on('request', (request) => requested.push(request.url()));
    await page.goto('/test-page');
    const panel = page.getByTestId('backlinks-panel');
    await expect(panel).toBeVisible();
    expect(requested.some((url) => url.includes('_backlinks.json'))).toBe(false);

    await panel.getByRole('button', { name: 'Rétroliens' }).click();
    await panel.getByRole('listitem').getByRole('link', { name: 'Page With Anchors' }).click();

    await expect(page).toHaveURL(/\/page-with-anchor$/);
  });
});

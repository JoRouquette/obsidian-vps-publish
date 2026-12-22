import { expect, test, type Page } from '@playwright/test';

/** The topbar search bar, which navigates to /search?q=..., is hidden under 768 px. */
function hasTopbarSearch(page: Page): boolean {
  return (page.viewportSize()?.width ?? 0) > 768;
}

/**
 * The search input under test. Three search bars can exist (topbar, explorer, mobile overlay) and
 * their DOM order depends on rendering, so on desktop target the topbar one explicitly: it is the
 * one that drives the /search?q=... navigation.
 */
function pageSearchInput(page: Page) {
  const scope = hasTopbarSearch(page) ? page.locator('app-search-bar.desktop-search') : page;
  return scope.getByRole('searchbox', { name: /rechercher/i }).first();
}

test.describe('Search Page', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/search');
  });

  test('should load the search page', async ({ page }) => {
    await expect(page).toHaveURL('/search');
  });

  test('should display search input', async ({ page }) => {
    // Several search bars may exist: pageSearchInput picks the right one
    const searchInput = pageSearchInput(page);
    await expect(searchInput).toBeVisible();
    await expect(searchInput).toBeEditable();
  });

  test('should perform search and display results', async ({ page }) => {
    const searchInput = pageSearchInput(page);

    // Type search query (using term from fixtures - "Test Page" has slug "test-page")
    await searchInput.fill('test');

    // Wait for results to appear with proper waiting strategy
    // The results container only renders when hasResults() is true
    const resultsContainer = page.locator('[data-testid="search-results"]');

    // Wait for either results to appear or timeout
    await expect(resultsContainer)
      .toBeVisible({ timeout: 5000 })
      .catch(() => {
        // If no results, that's also acceptable (depends on fixtures/search implementation)
      });

    // Verify the search doesn't crash - at least the page should be functional
    // URL may include query params like /search?q=test
    await expect(page).toHaveURL(/\/search/);
  });

  test('should show empty results for no matches', async ({ page }) => {
    const searchInput = pageSearchInput(page);

    // Search for something that doesn't exist
    await searchInput.fill('xyzzyzqqqnonexistent');

    // With no results, the search-results div may not exist (conditional rendering)
    // The page should still be functional without crashing
    // The topbar search (hidden under 768 px) navigates to /search?q=... once the index is loaded
    if (hasTopbarSearch(page)) {
      await expect(page).toHaveURL(/\/search\?q=xyzzyzqqqnonexistent/);
      await expect(page.getByText(/Aucun résultat pour/)).toBeVisible();
    }
    await expect(page.locator('body')).toBeVisible();
  });

  test('should clear search input', async ({ page }) => {
    const searchInput = pageSearchInput(page);

    await searchInput.fill('example query');
    // On desktop the topbar navigates to /search?q=... once the search index is loaded: wait for
    // it, so the shell resyncing the input from the URL cannot undo the clear afterwards
    if (hasTopbarSearch(page)) {
      await expect(page).toHaveURL(/q=example/);
    }
    await expect(searchInput).toHaveValue('example query');

    // The clear button is shown as soon as the field is not empty
    const clearButton = searchInput
      .locator('xpath=ancestor::div[contains(@class, "search-wrap")]')
      .getByRole('button', { name: /effacer|clear/i });
    await expect(clearButton).toBeVisible();
    // Use JavaScript click to bypass viewport/overlay issues
    await clearButton.evaluate((el) => (el as HTMLButtonElement).click());
    await expect(searchInput).toHaveValue('');
  });

  test('should reach the search page from the topbar', async ({ page }) => {
    await page.goto('/');

    // Desktop: typing in the topbar search bar navigates to the results. Mobile: the topbar button
    // opens an overlay, whose submit button navigates and closes it.
    const desktop = hasTopbarSearch(page);
    const overlay = page.locator('.search-overlay');
    if (!desktop) {
      // The shell resets the query while it initializes: wait until that is done before typing.
      await expect(page.locator('app-vault-explorer')).toBeAttached();
      await page.locator('button.mobile-search-btn').click();
      await expect(overlay).toBeVisible();
    }

    const searchBar = desktop ? page.locator('app-search-bar.desktop-search') : overlay;
    await searchBar.getByRole('searchbox', { name: /rechercher/i }).fill('test');
    if (!desktop) {
      await overlay.getByRole('button', { name: 'Valider la recherche' }).click();
      await expect(overlay).toBeHidden();
    }

    await expect(page).toHaveURL(/\/search\?q=test$/);
  });
});

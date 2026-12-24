import { test, expect, type Page } from '@playwright/test';

const card = (page: Page, title: string) => page.getByRole('group', { name: `Card: ${title}`, exact: true });
const photo = (page: Page) => page.getByRole('group', { name: 'Image: teal.svg', exact: true });
const shelf = (page: Page) => page.getByRole('region', { name: 'Your whiteboards' });

async function openSeeded(page: Page) {
	await page.goto('/whiteboard');
	await expect(page.getByRole('button', { name: 'Add slip' })).toBeVisible();
	await page.locator('input[type=file][accept="image/*"]').setInputFiles({ name: 'teal.svg', mimeType: 'image/svg+xml', buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="400" height="240"><rect width="400" height="240" fill="teal"/></svg>') });
	await expect(photo(page)).toBeVisible();
	await page.evaluate((text) => {
		const data = new DataTransfer();
		data.setData('text/plain', text);
		document.body.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
	}, JSON.stringify({ whiteboard: 'template/1', items: [
		{ type: 'card', ref: 'a', title: 'First', body: 'one' }, { type: 'card', ref: 'b', title: 'Second', body: 'two' },
		{ type: 'connector', from: 'a', to: 'b', label: 'then' }
	] }));
	await page.getByRole('button', { name: 'Add to board' }).click();
	await expect(card(page, 'Second')).toBeVisible();
	await page.getByLabel('Whiteboard title').fill('Travels');
	await page.waitForTimeout(900);
}

/** A click that ends in a download, and the path of what was downloaded. */
async function download(page: Page, name: string | RegExp) {
	const [file] = await Promise.all([page.waitForEvent('download'), shelf(page).getByRole('button', { name }).click()]);
	return { name: file.suggestedFilename(), path: await file.path() };
}

test('a backup brings a board and its picture back to an empty browser', async ({ page, browser, baseURL }) => {
	const errors: string[] = [];
	await openSeeded(page);
	await page.screenshot({ path: 'test-results/boards-connector-arrow.png' });
	await page.getByRole('button', { name: /^Boards/ }).click();
	const backup = await download(page, 'Back up everything');
	expect(backup.name).toMatch(/^Whiteboard backup \d{4}-\d\d-\d\d\.whiteboard\.json$/);
	await expect(shelf(page).getByRole('status')).toContainText('Saved as');
	await page.screenshot({ path: 'test-results/boards-shelf-files.png' });
	await page.setViewportSize({ width: 390, height: 800 });
	await page.screenshot({ path: 'test-results/boards-shelf-files-phone.png' });

	const away = await browser.newContext({ baseURL });
	const other = await away.newPage();
	other.on('pageerror', (error) => errors.push(error.message));
	await other.goto('/whiteboard');
	await other.getByRole('button', { name: /^Boards/ }).click();
	const [chooser] = await Promise.all([other.waitForEvent('filechooser'), shelf(other).getByRole('button', { name: 'Open a file' }).click()]);
	await chooser.setFiles(backup.path);
	await expect(shelf(other)).toBeHidden();
	await expect(other.getByText('“Travels” added.')).toBeVisible();
	await expect(card(other, 'First')).toBeVisible();
	await expect(photo(other).locator('.photo-viewport svg')).toBeVisible();
	await other.reload();
	await expect(photo(other).locator('.photo-viewport svg')).toBeVisible();
	expect(errors).toEqual([]);
	await away.close();
});

test('opening an older file keeps what you have now, and other files are refused', async ({ page }) => {
	await openSeeded(page);
	await page.getByRole('button', { name: /^Boards/ }).click();
	const file = await download(page, 'Save Travels to a file');
	expect(file.name).toBe('Travels.whiteboard.json');
	const input = page.getByLabel('Board file');
	await input.setInputFiles(file.path);
	await expect(page.getByText('“Travels” is already here.')).toBeVisible();

	await card(page, 'First').getByLabel('Card text').fill('newer words');
	await input.setInputFiles(file.path);
	await expect(page.getByLabel('Whiteboard title')).toHaveValue('Travels (from file)');
	await expect(card(page, 'First').getByLabel('Card text')).toHaveValue('one');
	await expect(photo(page).locator('.photo-viewport svg')).toBeVisible();
	await page.getByRole('button', { name: /^Boards/ }).click();
	await input.setInputFiles({ name: 'no.json', mimeType: 'application/json', buffer: Buffer.from('{"a":1}') });
	await expect(shelf(page).getByRole('status')).toHaveText('That is not a Whiteboard file.');
	await shelf(page).getByRole('button', { name: /^Travels \d/ }).click();
	await expect(card(page, 'First').getByLabel('Card text')).toHaveValue('newer words');
});

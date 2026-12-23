import { test, expect, type Page } from '@playwright/test';

const card = (page: Page, title: string) => page.getByRole('group', { name: `Card: ${title}`, exact: true });

async function paste(page: Page, text: string) {
	await page.evaluate((text) => {
		const data = new DataTransfer();
		data.setData('text/plain', text);
		document.body.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
	}, text);
}

/** A board seeded through the template itself: a frame, and two status columns. */
async function openSeeded(page: Page) {
	const errors: string[] = [];
	page.on('pageerror', (error) => errors.push(error.message));
	await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
	await page.goto('/whiteboard');
	await expect(page.getByRole('button', { name: 'Add slip' })).toBeVisible();
	await paste(page, JSON.stringify({ whiteboard: 'template/1', items: [
		{ type: 'frame', title: 'Plan', items: [{ type: 'card', title: 'One', body: 'first' }, { type: 'card', title: 'Two', body: 'second' }] },
		{ type: 'stack', title: 'Doing', behavior: 'status', cards: [{ title: 'A' }, { title: 'B' }] },
		{ type: 'stack', title: 'Done', behavior: 'status', cards: [] }
	] }));
	await page.getByRole('button', { name: 'Add to board' }).click();
	await expect(card(page, 'One')).toBeVisible();
	return errors;
}

async function copyForEditing(page: Page) {
	await page.keyboard.press('ControlOrMeta+a');
	await page.locator('.board-item.frame').first().click({ button: 'right', position: { x: 12, y: 12 } });
	await page.getByRole('menuitem', { name: 'Copy for editing' }).click();
	await expect(page.getByText('Copied for editing.')).toBeVisible();
	const text = await page.evaluate(() => navigator.clipboard.readText());
	return JSON.parse(text.split('```json')[1].split('```')[0]);
}

test('an edited copy is reviewed, applied in part, and undone in one step', async ({ page }) => {
	const errors = await openSeeded(page);
	const json = await copyForEditing(page);
	const frame = json.items.find((item: { type: string }) => item.type === 'frame');
	const [doing, done] = ['Doing', 'Done'].map((title) => json.items.find((item: { title: string }) => item.title === title));
	frame.items[0].body = 'rewritten by an agent';
	frame.items[1] = { id: frame.items[1].id, remove: true };
	frame.items.push({ type: 'card', title: 'Three', body: 'new' });
	done.cards.push(doing.cards.shift());

	await paste(page, 'Here you go:\n```json\n' + JSON.stringify(json) + '\n```');
	const dialog = page.getByRole('dialog', { name: 'Board template' });
	await expect(dialog.getByRole('heading', { name: 'Review changes' })).toBeVisible();
	await expect(dialog.getByRole('checkbox', { name: /^One/ })).toBeChecked();
	await expect(dialog.getByRole('checkbox', { name: /^Two/ })).not.toBeChecked();
	await expect(dialog.locator('ins', { hasText: 'rewritten by an agent' })).toBeVisible();
	await page.screenshot({ path: 'test-results/boards-review.png' });
	await dialog.getByRole('button', { name: 'Apply 3 changes' }).click();

	await expect(dialog).toBeHidden();
	await expect(card(page, 'One').getByLabel('Card text')).toHaveValue('rewritten by an agent');
	await expect(card(page, 'Two')).toBeVisible();
	await expect(card(page, 'Three')).toBeVisible();
	await expect(card(page, 'A').locator('.status-chip')).toHaveText('Done');
	await page.waitForTimeout(900);
	await page.screenshot({ path: 'test-results/boards-revised.png' });

	await page.keyboard.press('ControlOrMeta+z');
	await expect(card(page, 'Three')).toHaveCount(0);
	await expect(card(page, 'One').getByLabel('Card text')).toHaveValue('first');
	await expect(card(page, 'A').locator('.status-chip')).toHaveText('Doing');
	expect(errors).toEqual([]);
});

test('an accepted removal goes, and survives a reload', async ({ page }) => {
	const errors = await openSeeded(page);
	const json = await copyForEditing(page);
	const frame = json.items.find((item: { type: string }) => item.type === 'frame');
	await paste(page, JSON.stringify({ whiteboard: 'template/1', items: [{ id: frame.items[1].id, remove: true }] }));
	const apply = page.getByRole('button', { name: /^Apply/ });
	await expect(apply).toBeDisabled();
	await page.getByRole('checkbox', { name: /^Two/ }).check();
	await apply.click();
	await expect(card(page, 'Two')).toHaveCount(0);
	await expect(page.getByText('saved here')).toBeAttached();
	await page.reload();
	await expect(card(page, 'One')).toBeVisible();
	await expect(card(page, 'Two')).toHaveCount(0);
	expect(errors).toEqual([]);
});

test('an unchanged copy has nothing to apply', async ({ page }) => {
	await openSeeded(page);
	await paste(page, JSON.stringify(await copyForEditing(page)));
	await expect(page.getByText('Nothing here differs from the board.')).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(page.getByRole('dialog', { name: 'Board template' })).toBeHidden();
});

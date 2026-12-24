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
	await page.locator('.board-item.stack').last().click({ button: 'right', position: { x: 60, y: 150 } });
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

const box = async (page: Page, title: string) => (await card(page, title).boundingBox())!;

test('connected things are laid out along their lines, and can be arranged again', async ({ page }) => {
	const errors: string[] = [];
	page.on('pageerror', (error) => errors.push(error.message));
	await page.goto('/whiteboard');
	await expect(page.getByRole('button', { name: 'Add slip' })).toBeVisible();
	const spokes = ['One', 'Two', 'Three', 'Four', 'Five'];
	await paste(page, JSON.stringify({ whiteboard: 'template/1', items: [
		{ type: 'card', ref: 'hub', title: 'Hub', body: 'middle' },
		...spokes.map((title) => ({ type: 'card', ref: title, title, body: 'spoke' })),
		...spokes.map((title) => ({ type: 'connector', from: 'hub', to: title, label: 'leads to' }))
	] }));
	await page.getByRole('button', { name: 'Add to board' }).click();
	await expect(card(page, 'Five')).toBeVisible();
	await page.waitForTimeout(900);
	const hub = await box(page, 'Hub');
	for (const title of spokes) expect((await box(page, title)).x).toBeGreaterThan(hub.x + hub.width);
	await page.screenshot({ path: 'test-results/boards-layout-flow.png' });

	await page.keyboard.press('ControlOrMeta+a');
	await page.getByRole('button', { name: 'Arrange', exact: true }).click();
	const panel = page.getByRole('dialog', { name: 'Arrange selection' });
	await panel.getByRole('button', { name: 'Tree', exact: true }).click();
	await page.waitForTimeout(900);
	const top = await box(page, 'Hub');
	for (const title of spokes) expect((await box(page, title)).y).toBeGreaterThan(top.y + top.height);
	await page.screenshot({ path: 'test-results/boards-layout-tree.png' });
	await panel.getByRole('button', { name: 'Close arrange' }).click();
	await page.keyboard.press('ControlOrMeta+z');
	await page.waitForTimeout(900);
	expect((await box(page, 'One')).x).toBeGreaterThan((await box(page, 'Hub')).x);
	expect(errors).toEqual([]);
});

test('a selection is saved as a template, and its blanks are filled in on another board', async ({ page }) => {
	const errors: string[] = [];
	page.on('pageerror', (error) => errors.push(error.message));
	await page.goto('/whiteboard');
	await expect(page.getByRole('button', { name: 'Add slip' })).toBeVisible();
	await paste(page, JSON.stringify({ whiteboard: 'template/1', items: [
		{ type: 'frame', title: 'Trip to {{place}}', items: [{ type: 'card', title: 'Pack', body: 'for {{place}}, {{days}} days' }, { type: 'card', title: 'Book', body: 'trains' }] }
	] }));
	await page.getByRole('button', { name: 'Add to board' }).click();
	await expect(card(page, 'Pack')).toBeVisible();
	await page.keyboard.press('ControlOrMeta+a');
	await card(page, 'Pack').click({ button: 'right', position: { x: 60, y: 10 } });
	await page.getByRole('menuitem', { name: 'Save as template' }).click();
	const dialog = page.getByRole('dialog', { name: 'Board template' });
	await expect(dialog.getByText('It will ask for: place, days.')).toBeVisible();
	await dialog.getByLabel('Name').fill('Trip');
	await page.screenshot({ path: 'test-results/boards-kit-save.png' });
	await dialog.getByRole('button', { name: 'Save template' }).click();
	await expect(dialog).toBeHidden();

	await page.reload();
	await expect(card(page, 'Pack')).toBeVisible();
	await page.getByRole('button', { name: 'Template', exact: true }).click();
	await page.screenshot({ path: 'test-results/boards-kit-home.png' });
	await dialog.getByRole('button', { name: 'Trip', exact: true }).click();
	await dialog.getByLabel('place').fill('Lisbon');
	await page.screenshot({ path: 'test-results/boards-kit-fill.png' });
	await dialog.getByRole('button', { name: 'Add to board' }).click();
	await expect(dialog).toBeHidden();
	await expect(card(page, 'Pack')).toHaveCount(2);
	await expect(card(page, 'Pack').last().getByLabel('Card text')).toHaveValue('for Lisbon, {{days}} days');
	await page.keyboard.press('ControlOrMeta+z');
	await expect(card(page, 'Pack')).toHaveCount(1);

	await page.getByRole('button', { name: 'Template', exact: true }).click();
	await dialog.getByRole('button', { name: 'Rename Trip' }).click();
	await dialog.getByLabel('New name for Trip').fill('Journey');
	await page.keyboard.press('Enter');
	await dialog.getByRole('button', { name: 'Delete Journey' }).click();
	await expect(dialog.getByRole('button', { name: 'Journey', exact: true })).toBeVisible();
	await dialog.getByRole('button', { name: 'Really delete Journey' }).click();
	await expect(dialog.getByRole('button', { name: 'Journey', exact: true })).toHaveCount(0);
	expect(errors).toEqual([]);
});

test('every starter lands whole', async ({ page }) => {
	const errors: string[] = [];
	page.on('pageerror', (error) => errors.push(error.message));
	for (const [name, title] of [['Weekly review', 'One thing to keep'], ['Project kickoff', 'The problem'], ['Decision', 'What we chose']]) {
		await page.goto('/whiteboard');
		await page.getByRole('button', { name: 'Template', exact: true }).click();
		const dialog = page.getByRole('dialog', { name: 'Board template' });
		await dialog.getByRole('button', { name }).click();
		await dialog.getByRole('button', { name: 'Add to board' }).click();
		await expect(card(page, title)).toBeVisible();
		await page.waitForTimeout(900);
		await page.screenshot({ path: `test-results/boards-starter-${name.split(' ')[0].toLowerCase()}.png` });
		await page.keyboard.press('ControlOrMeta+z');
		await expect(card(page, title)).toHaveCount(0);
	}
	expect(errors).toEqual([]);
});

test('a saved template keeps its picture after its board is deleted', async ({ page }) => {
	await page.goto('/whiteboard');
	await expect(page.getByRole('button', { name: 'Add slip' })).toBeVisible();
	await page.locator('input[type=file][accept="image/*"]').setInputFiles({ name: 'teal.svg', mimeType: 'image/svg+xml', buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="400" height="240"><rect width="400" height="240" fill="teal"/></svg>') });
	const photo = page.getByRole('group', { name: 'Image: teal.svg', exact: true });
	await expect(photo).toBeVisible();
	await photo.click({ button: 'right' });
	await page.getByRole('menuitem', { name: 'Save as template' }).click();
	const dialog = page.getByRole('dialog', { name: 'Board template' });
	await dialog.getByLabel('Name').fill('Teal');
	await dialog.getByRole('button', { name: 'Save template' }).click();
	await expect(dialog).toBeHidden();

	await page.getByRole('button', { name: /^Boards/ }).click();
	await page.getByRole('button', { name: 'Delete', exact: true }).click();
	await page.getByRole('button', { name: 'Delete for good' }).click();
	await expect(photo).toHaveCount(0);
	await page.waitForTimeout(500);
	await page.reload();
	await page.getByRole('button', { name: 'Template', exact: true }).click();
	await dialog.getByRole('button', { name: 'Teal', exact: true }).click();
	await expect(photo).toBeVisible();
	await expect(photo.locator('.photo-viewport svg')).toBeVisible();
	await expect(photo.locator('.missing-image')).toHaveCount(0);
});

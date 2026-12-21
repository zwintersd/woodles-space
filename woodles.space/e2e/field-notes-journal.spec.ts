import { expect, test, type Page } from '@playwright/test';

// Field Notes' journal page writes into Carillon's own ledger from the static
// landing page, and reads three other things (Carillon's settings, Thinking
// About's shelf, Data's collections). The proof that they meet is here, against
// the built site, rather than in either side's unit tests.

const LEDGER = 'planner.observations.v1';
const NOW = new Date('2026-10-18T12:03:20');

const shelf = {
	version: 1,
	publishedAt: '2026-10-18T09:00:00.000Z',
	entries: Array.from({ length: 14 }, (_, index) => ({
		id: `entry-${index}`,
		title: `Shelf thing ${index + 1}`,
		columnKey: 'reading',
		sectionKey: 'book',
		color: '#3f51b5',
		lastSessionDate: null
	}))
};

const tag = (id: string, name: string, color: string) => ({ id, name, color, kind: id });

async function open(page: Page, seed: Record<string, unknown> = {}, options: { reducedMotion?: boolean } = {}) {
	await page.clock.setFixedTime(NOW);
	if (options.reducedMotion ?? true) await page.emulateMedia({ reducedMotion: 'reduce' });
	await page.route(/^https?:\/\/(?!127\.0\.0\.1)/, (route) => route.fulfill({ status: 200, body: '' }));
	await page.addInitScript((entries) => {
		if (sessionStorage.getItem('journal-seeded')) return;
		sessionStorage.setItem('journal-seeded', '1');
		localStorage.setItem('woodles-landing-scene-v1', 'field-notes');
		for (const [key, value] of Object.entries(entries)) localStorage.setItem(key, typeof value === 'string' ? value : JSON.stringify(value));
	}, { 'planner.settings.v1': { samplingIntervalMinutes: 15 }, 'thinking-about.shelf.v1': shelf, ...seed });
	await page.goto('/');
	await expect(page.locator('#fn-journal')).toBeVisible();
}

const ledger = (page: Page) => page.evaluate((key) => JSON.parse(localStorage.getItem(key) || '[]'), LEDGER);

test('a moment is written into Carillon’s ledger under the id Carillon would give it', async ({ page }) => {
	const errors: string[] = [];
	page.on('pageerror', (error) => errors.push(error.message));
	await open(page);
	await expect(page.locator('#fn-moment-time')).toHaveText('12:00 pm–12:15 pm');
	await expect(page.locator('#fn-log-empty')).toBeVisible();
	await expect(page.locator('#fn-moment-save')).toBeDisabled();

	await page.fill('#fn-moment-text', 'sorting the garden notes');
	await page.getByRole('button', { name: 'building' }).click();
	await page.locator('#fn-moment-save').click();

	await expect(page.locator('#fn-moment-status')).toHaveText('Moment saved.');
	const [saved, ...rest] = await ledger(page);
	expect(rest).toEqual([]);
	expect(saved).toMatchObject({
		id: 'observation-2026-10-18@12:00',
		date: '2026-10-18',
		intervalStart: '12:00',
		source: 'live',
		kind: 'build',
		label: 'sorting the garden notes',
		sampleTag: tag('build', 'building', '#467f92'),
		intervalMinutes: 15
	});
	await expect(page.locator('.fn-entry')).toHaveCount(1);
	await expect(page.locator('.fn-entry')).toContainText('sorting the garden notes');
	await expect(page.locator('#fn-log-count')).toHaveText('1 moment');

	// The same interval is edited in place — one interval, one record.
	await expect(page.locator('#fn-moment-save')).toHaveText(/save changes/i);
	await page.fill('#fn-moment-text', 'sorting the garden notes, then lunch');
	await page.locator('#fn-moment-save').click();
	await expect(page.locator('#fn-moment-status')).toHaveText('Changes saved.');
	const edited = await ledger(page);
	expect(edited).toHaveLength(1);
	expect(edited[0].label).toBe('sorting the garden notes, then lunch');
	expect(edited[0].capturedAt).toBe(saved.capturedAt);
	expect(errors).toEqual([]);
});

test('it keeps what Carillon already holds for a moment, and uses Carillon’s own labels', async ({ page }) => {
	await open(page, {
		'planner.settings.v1': { samplingIntervalMinutes: 15, sampleTags: [tag('rest', 'sitting still', '#112233')] },
		[LEDGER]: [{
			id: 'observation-2026-10-18@12:00', date: '2026-10-18', intervalStart: '12:00', source: 'recall', kind: 'writing',
			label: 'from the planner', sampleTag: tag('writing', 'writing', '#8061a8'), details: { energy: 'steady' },
			capturedAt: '2026-10-18T12:01:00.000Z', updatedAt: '2026-10-18T12:01:00.000Z'
		}]
	});
	// An untouched form takes on the moment already in the interval.
	await expect(page.locator('#fn-moment-text')).toHaveValue('from the planner');
	await expect(page.getByRole('button', { name: 'sitting still' })).toBeVisible();
	await expect(page.getByRole('button', { name: 'building' })).toHaveCount(0);
	await page.getByRole('button', { name: 'sitting still' }).click();
	await page.locator('#fn-moment-save').click();
	const [moment] = await ledger(page);
	expect(moment).toMatchObject({ source: 'recall', details: { energy: 'steady' }, capturedAt: '2026-10-18T12:01:00.000Z', kind: 'rest', sampleTag: tag('rest', 'sitting still', '#112233') });
});

test('a rapid-fire round refills each pick in place and saves what was endorsed', async ({ page }) => {
	await open(page);
	await page.locator('#fn-rapid-open').click();
	const chips = page.locator('#fn-rapid-grid .fn-chip');
	await expect(chips).toHaveCount(12);
	await expect(page.locator('#fn-rapid-tally')).toHaveText('2 more behind these');

	const before = await chips.allInnerTexts();
	await chips.nth(3).click();
	const after = await chips.allInnerTexts();
	expect(after[3]).not.toBe(before[3]);
	expect(after.filter((_, index) => index !== 3)).toEqual(before.filter((_, index) => index !== 3));
	await expect(page.locator('#fn-rapid-picked')).toContainText(before[3]);

	// A mis-tap goes back behind the grid.
	await page.getByRole('button', { name: `Put ${before[3]} back` }).click();
	await expect(page.locator('#fn-rapid-picked')).toBeHidden();

	await chips.nth(0).click();
	await chips.nth(1).click();
	await page.locator('#fn-rapid-done').click();

	const [moment] = await ledger(page);
	expect(moment.label).toBe(`${before[0]}, ${before[1]}`);
	expect(moment.endorsement).toMatchObject({ source: { kind: 'thinking-about', title: 'Thinking About' }, shown: 14, pool: 14 });
	expect(moment.endorsement.picks.map((pick: { label: string }) => pick.label)).toEqual([before[0], before[1]]);
	await expect(page.locator('.fn-entry-meta')).toContainText('picked 2 of 14 shown · Thinking About');
});

test('the page follows the ledger when Carillon changes it, and pages back through days', async ({ page }) => {
	await open(page);
	await page.evaluate((key) => {
		localStorage.setItem(key, JSON.stringify([
			{ id: 'observation-2026-10-18@09:15', date: '2026-10-18', intervalStart: '09:15', source: 'live', kind: 'care', label: 'tea', sampleTag: null, capturedAt: 'x', updatedAt: 'x' },
			{ id: 'observation-2026-10-17@21:00', date: '2026-10-17', intervalStart: '21:00', source: 'live', kind: 'rest', label: 'the night before', sampleTag: null, capturedAt: 'x', updatedAt: 'x' }
		]));
		window.dispatchEvent(new StorageEvent('storage', { key }));
	}, LEDGER);
	await expect(page.locator('.fn-entry')).toHaveCount(1);
	await expect(page.locator('.fn-entry')).toContainText('9:15 am');
	await expect(page.locator('#fn-day-next')).toBeDisabled();

	await page.locator('#fn-day-prev').click();
	await expect(page.locator('#fn-log-title')).toHaveText('yesterday');
	await expect(page.locator('.fn-entry')).toContainText('the night before');
	await page.locator('#fn-day-next').click();
	await expect(page.locator('#fn-log-title')).toHaveText('today');
});

test('a ledger it cannot read is never written over', async ({ page }) => {
	await open(page, { [LEDGER]: '{not json' });
	await page.fill('#fn-moment-text', 'should not land');
	await page.locator('#fn-moment-save').click();
	await expect(page.locator('#fn-moment-status')).toContainText('nothing was written');
	expect(await page.evaluate((key) => localStorage.getItem(key), LEDGER)).toBe('{not json');
});

test('outside Carillon’s sampling hours the page says so and holds still', async ({ page }) => {
	await open(page, { 'planner.settings.v1': { samplingIntervalMinutes: 15, wakeAnchor: '13:00', sleepAnchor: '21:00' } });
	await expect(page.locator('#fn-moment-text')).toBeDisabled();
	await expect(page.locator('#fn-moment-save')).toBeDisabled();
	await expect(page.locator('#fn-moment-status')).toContainText('Outside sampling hours');
});

test('window light is paint only: it never takes a click, is hidden from assistive tech, and can be put out', async ({ page }) => {
	await open(page, {}, { reducedMotion: false });
	const glass = page.locator('#fn-glass');
	await expect(glass).toBeVisible();
	await expect(glass).toHaveAttribute('aria-hidden', 'true');
	await expect(glass).toHaveCSS('pointer-events', 'none');
	// The light actually travels.
	const place = () => page.locator('.fn-glass-lattice-a').evaluate((node) => getComputedStyle(node).transform);
	const first = await place();
	await page.waitForTimeout(2500);
	expect(await place()).not.toBe(first);

	await page.getByRole('button', { name: 'window light' }).click();
	await expect(glass).toBeHidden();
	await expect(page.getByRole('button', { name: 'window light' })).toHaveAttribute('aria-pressed', 'false');
	await page.reload();
	await expect(page.locator('#fn-glass')).toBeHidden();
});

test('under reduced motion the light is still', async ({ page }) => {
	await open(page);
	await expect(page.locator('.fn-glass-lattice-a')).toHaveCSS('animation-name', 'none');
	await expect(page.locator('.fn-glass-glow')).toHaveCSS('animation-name', 'none');
});

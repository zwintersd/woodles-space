import { expect, test } from '@playwright/test';

test('the desktop still starts with every app unpinned', async ({ page }) => {
	const errors: string[] = [];
	page.on('pageerror', (error) => errors.push(error.message));
	await page.addInitScript(() => localStorage.setItem('woodles-desk', JSON.stringify({ pins: [] })));
	await page.goto('/');

	await expect(page.locator('#w-clock')).toHaveText(/^\d{2}:\d{2}$/);
	await page.getByRole('button', { name: 'Start', exact: true }).click();
	await expect(page.locator('body')).toHaveClass(/start-open/);
	expect(errors).toEqual([]);
});

test('the snowflake is honest about changing the theme', async ({ page }) => {
	await page.goto('/');
	const before = await page.locator('html').getAttribute('data-theme');
	await page.getByRole('button', { name: 'Next theme' }).click();
	await expect(page.locator('html')).not.toHaveAttribute('data-theme', before ?? '');
	await expect(page.getByRole('button', { name: 'Next wallpaper' })).toHaveCount(0);
});

test('a modified click opens an app in a new tab and leaves the desktop be', async ({ page, context }) => {
	await page.goto('/');
	const opened = context.waitForEvent('page');
	await page.locator('.icon[data-id="piano"]').click({ modifiers: ['ControlOrMeta'] });
	const tab = await opened;
	await expect(tab).toHaveURL(/\/piano$/);

	await expect(page).toHaveURL(/\/$/);
	await expect(page.locator('#launch')).not.toHaveClass(/go/);
	const recents = await page.evaluate(() => JSON.parse(localStorage.getItem('woodles-recents') ?? '[]'));
	expect(recents[0]).toBe('piano');
});

test('closed menus and windows stay out of the tab order', async ({ page }) => {
	await page.goto('/');
	for (const id of ['#start', '#flyout', '#ctx', '#pwin', '#window']) {
		await expect(page.locator(id)).toBeHidden();
	}
});

test('a window takes focus, keeps it, and gives it back', async ({ page }) => {
	await page.goto('/');
	const start = page.getByRole('button', { name: 'Start', exact: true });
	await start.focus();
	await page.keyboard.press('Enter');
	await page.locator('#pers-btn').focus();
	await page.keyboard.press('Enter');

	const personalize = page.getByRole('dialog', { name: 'Personalize' });
	await expect(personalize).toBeVisible();
	await expect(personalize.getByRole('button', { name: 'Close' })).toBeFocused();

	const stops = await personalize.locator('button, input').count();
	for (let i = 0; i < stops + 2; i++) await page.keyboard.press('Tab');
	expect(await personalize.evaluate((win) => win.contains(document.activeElement))).toBe(true);

	await personalize.getByRole('button', { name: 'midnight theme' }).focus();
	await page.keyboard.press('Enter');
	await expect(page.locator('html')).toHaveAttribute('data-theme', 'midnight');

	// the button that opened it went away with the start menu, so focus lands on Start
	await page.keyboard.press('Escape');
	await expect(personalize).toBeHidden();
	await expect(start).toBeFocused();
});

test('the context menu takes focus and hands it back to the icon', async ({ page }) => {
	await page.goto('/');
	const icon = page.locator('.icon[data-id="hygge"]');
	await icon.focus();
	await icon.click({ button: 'right' });
	await expect(page.getByRole('button', { name: /open hygge/ })).toBeFocused();
	await page.keyboard.press('Escape');
	await expect(page.locator('#ctx')).toBeHidden();
	await expect(icon).toBeFocused();
});

test('a sticky note grows to fit its words instead of scrolling', async ({ page }) => {
	const text = Array.from({ length: 12 }, (_, i) => `line ${i + 1} of a longer note`).join('\n');
	await page.addInitScript((note) => {
		localStorage.setItem(
			'woodles-widgets',
			JSON.stringify([{ id: 'wsticky', type: 'sticky', x: 400, y: 80, data: { text: note } }])
		);
	}, text);
	await page.goto('/');

	const note = page.locator('.dw-sticky textarea');
	await expect(note).toHaveValue(text);
	await expect
		.poll(() => note.evaluate((ta) => ta.scrollHeight - ta.clientHeight))
		.toBeLessThanOrEqual(1);
	expect(await note.evaluate((ta) => ta.clientHeight)).toBeGreaterThan(96);
});

test('desktop icons describe themselves on hover', async ({ page }) => {
	await page.goto('/');
	await expect(page.locator('.icon[data-id="planner"]')).toHaveAttribute(
		'title',
		'your day in shapes, and a bell that asks what is happening now'
	);
});

test('the default desktop is banded, and a moved icon takes its band label with it', async ({ page }) => {
	await page.goto('/');
	const labels = page.locator('.band-label');
	await expect(labels).toHaveText(['write', 'tend', 'read', 'play']);

	const left = (selector: string) => page.locator(selector).evaluate((el) => (el as HTMLElement).offsetLeft);
	expect(await left('.icon[data-id="homesuite"]')).toBe(await left('.band-label:text-is("write")'));
	expect(await left('.icon[data-id="planner"]')).toBe(await left('.band-label:text-is("tend")'));
	expect(await left('.icon[data-id="hygge"]')).toBe(await left('.band-label:text-is("play")'));

	const hygge = page.locator('.icon[data-id="hygge"]');
	const box = (await hygge.boundingBox())!;
	await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
	await page.mouse.down();
	await page.mouse.move(box.x + 500, box.y + 300, { steps: 8 });
	await page.mouse.up();
	await expect(page.locator('.band-label:text-is("play")')).toBeHidden();
	await expect(page.locator('.band-label:text-is("tend")')).toBeVisible();
});

test('the prime counter steps back and forth by hand while paused', async ({ page }) => {
	await page.addInitScript(() => {
		localStorage.setItem('woodles-widgets', JSON.stringify([{ id: 'p', type: 'primes', x: 500, y: 80, data: { n: 1, found: 0, lastPrime: null, recent: [], running: false, mode: 'ambient' } }]));
	});
	await page.goto('/');
	const widget = page.locator('.dw-primes');
	await expect(widget.locator('.pc-back')).toBeDisabled();
	for (let i = 0; i < 12; i++) await widget.locator('.pc-fwd').click();
	await expect(widget.locator('.pc-n')).toHaveText('13');
	await expect(widget.locator('.pc-found')).toContainText('6 found');
	for (let i = 0; i < 4; i++) await widget.locator('.pc-back').click();
	await expect(widget.locator('.pc-n')).toHaveText('9');
	await expect(widget.locator('.pc-found')).toContainText('4 found · largest 7');
	await expect(widget.locator('.pc-ambient .pc-bead')).toHaveText(['2', '3', '5', '7']);
	await widget.locator('.pc-toggle').click();
	await expect(widget.locator('.pc-back')).toBeDisabled();
	await expect(widget.locator('.pc-fwd')).toBeDisabled();
});

test('the homesuite widget lists what HomeSuite last showed, each a way back in', async ({ page }) => {
	await page.addInitScript(() => {
		localStorage.setItem('woodles-widgets', JSON.stringify([{ id: 'hs', type: 'homesuite', x: 500, y: 80, data: {} }]));
		localStorage.setItem('homesuite.recent.v1', JSON.stringify({
			version: 1,
			publishedAt: new Date().toISOString(),
			counts: { document: 2, board: 1, collection: 1 },
			recent: [
				{ kind: 'document', id: 'doc 1', title: 'letter to the moth', updatedAt: new Date().toISOString() },
				{ kind: 'collection', id: 'c1', title: 'Bestiary + Marginalia', updatedAt: '2026-09-01T10:00:00Z', recordCount: 42 }
			]
		}));
	});
	await page.goto('/');
	const widget = page.locator('.dw-homesuite');
	await expect(widget.locator('.hs-counts')).toHaveText('2 documents · 1 board · 1 collection');
	await expect(widget.getByRole('link', { name: /letter to the moth/ })).toHaveAttribute('href', '/homesuite?document=doc%201');
	await expect(widget.getByRole('link', { name: /Bestiary \+ Marginalia/ })).toContainText('42 records');
	await expect(widget.getByRole('link', { name: /open homesuite/ })).toHaveAttribute('href', '/homesuite');
});

test('the homesuite widget waits kindly for a first visit, then follows HomeSuite', async ({ page }) => {
	await page.addInitScript(() => {
		localStorage.setItem('woodles-widgets', JSON.stringify([{ id: 'hs', type: 'homesuite', x: 500, y: 80, data: {} }]));
	});
	await page.goto('/');
	const widget = page.locator('.dw-homesuite');
	await expect(widget).toContainText('open homesuite once');

	// HomeSuite republishing from another tab reaches this one as a storage event
	await page.evaluate(() => {
		const value = JSON.stringify({
			version: 1, publishedAt: new Date().toISOString(), counts: { document: 0, board: 1, collection: 0 },
			recent: [{ kind: 'board', id: 'b1', title: 'world map', updatedAt: new Date().toISOString() }]
		});
		localStorage.setItem('homesuite.recent.v1', value);
		dispatchEvent(new StorageEvent('storage', { key: 'homesuite.recent.v1', newValue: value }));
	});
	await expect(widget.getByRole('link', { name: /world map/ })).toHaveAttribute('href', '/homesuite?board=b1');
});

test('the tray flyout is a calendar, not a fourth clock', async ({ page }) => {
	await page.goto('/');
	await page.locator('.tray-clock').click();
	const flyout = page.locator('#flyout');
	await expect(flyout.locator('.mo-today')).toHaveText(String(new Date().getDate()));
	await expect(flyout.locator('#fly-moon')).toContainText('% lit');
	await expect(flyout).not.toContainText(await page.locator('#w-note').innerText());
});

test('with no theme chosen, the desktop follows a dark system; a choice then sticks', async ({ page }) => {
	await page.emulateMedia({ colorScheme: 'dark' });
	await page.goto('/');
	await expect(page.locator('html')).toHaveAttribute('data-theme', 'dusk');
	expect(await page.evaluate(() => localStorage.getItem('woodles-theme'))).toBeNull();

	await page.getByRole('button', { name: 'Next theme' }).click();
	await page.emulateMedia({ colorScheme: 'light' });
	await page.reload();
	await expect(page.locator('html')).not.toHaveAttribute('data-theme', 'cream');
});

test('what’s new: a dot for a returning visitor, gone once the changelog is opened', async ({ page }) => {
	await page.addInitScript(() => {
		if (!sessionStorage.getItem('seeded')) {
			localStorage.setItem('woodles-changelog-seen', '2000-01-01');
			sessionStorage.setItem('seeded', '1');
		}
	});
	await page.goto('/');
	const tray = page.getByRole('link', { name: /What's new/ });
	await expect(tray).toHaveClass(/unseen/);
	await tray.click();
	await expect(page).toHaveURL(/\/changelog$/);
	await page.goto('/');
	await expect(page.getByRole('link', { name: /What's new/ })).not.toHaveClass(/unseen/);
});

test('a first visit starts caught up on what’s new', async ({ page }) => {
	await page.goto('/');
	await expect.poll(() => page.evaluate(() => localStorage.getItem('woodles-changelog-seen'))).toMatch(/^\d{4}-\d{2}-\d{2}$/);
	await expect(page.getByRole('link', { name: /What's new/ })).not.toHaveClass(/unseen/);
});

test('the today widget reads Carillon’s plan and the Thinking About shelf', async ({ page }) => {
	await page.addInitScript(() => {
		const d = new Date();
		const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
		localStorage.setItem('woodles-widgets', JSON.stringify([{ id: 't', type: 'today', x: 500, y: 80, data: {} }]));
		localStorage.setItem('planner.commitments.v1', JSON.stringify({ version: 1, publishedAt: '', commitments: [
			{ entryId: 'e1', taskId: 't1', title: 'read two chapters', date: today, time: '19:00', blockTitle: null, status: 'open' },
			{ entryId: 'e2', taskId: 't2', title: 'finish the level', date: today, time: '08:30', blockTitle: null, status: 'done' },
			{ entryId: 'e3', taskId: 't3', title: 'another day', date: '1999-01-01', time: null, blockTitle: null, status: 'open' }
		] }));
		localStorage.setItem('thinking-about.shelf.v1', JSON.stringify({ version: 1, publishedAt: '', entries: [
			{ id: 'e1', title: 'The Left Hand of Darkness', columnKey: 'read', sectionKey: 'now', color: '#9b77a6', lastSessionDate: '2026-09-27' },
			{ id: 'e4', title: 'Outer Wilds', columnKey: 'play', sectionKey: 'now', color: 'not a colour', lastSessionDate: null,
				standing: { weekdays: [0, 1, 2, 3, 4, 5, 6], startTime: '21:00', endTime: '22:00' } }
		] }));
	});
	await page.goto('/');
	const plan = page.locator('.dw-today .td-plan .td-item');
	await expect(plan).toHaveCount(3);
	await expect(plan.nth(0)).toContainText('finish the level');
	await expect(plan.nth(0)).toHaveClass(/td-done/);
	await expect(plan.nth(1)).toHaveAttribute('href', '/planner?thinking-about-entry=e1');
	await expect(plan.nth(2)).toContainText('21:00Outer Wilds');
	const shelf = page.locator('.dw-today .td-shelf .td-item');
	await expect(shelf.first()).toHaveAttribute('href', '/thinking-about?entry=e1');
	await expect(shelf).toHaveCount(2);
});

test('the today widget is honest on a device that has neither', async ({ page }) => {
	await page.addInitScript(() => localStorage.setItem('woodles-widgets', JSON.stringify([{ id: 't', type: 'today', x: 500, y: 80, data: {} }])));
	await page.goto('/');
	await expect(page.locator('.dw-today')).toContainText("carillon hasn't planned anything");
});

test('taskbar icons carry no “running” dot', async ({ page }) => {
	await page.addInitScript(() => localStorage.setItem('woodles-recents', JSON.stringify(['hygge'])));
	await page.goto('/');
	await expect(page.locator('.tb-app.recent')).toHaveCount(0);
});

test('a widget comes back on screen when the window shrinks, and home when it grows', async ({ page }) => {
	await page.addInitScript(() => localStorage.setItem('woodles-widgets', JSON.stringify([{ id: 's', type: 'sticky', x: 1100, y: 500, data: { text: 'hi' } }])));
	await page.setViewportSize({ width: 1280, height: 720 });
	await page.goto('/');
	const note = page.locator('.dw-sticky');
	const home = await note.evaluate((el) => el.style.left);
	await page.setViewportSize({ width: 800, height: 600 });
	await expect.poll(async () => (await note.boundingBox())!.x + (await note.boundingBox())!.width).toBeLessThanOrEqual(800);
	await page.setViewportSize({ width: 1280, height: 720 });
	await expect.poll(() => note.evaluate((el) => el.style.left)).toBe(home);
});

test('a theme brings its whole look; cream keeps the one the desk always had', async ({ page }) => {
	const html = page.locator('html');
	await page.goto('/');
	await expect(html).toHaveAttribute('data-theme', 'cream');
	await expect(html).toHaveAttribute('data-material', 'glass');
	await expect(html).toHaveAttribute('data-type', 'classic');

	await page.getByRole('button', { name: 'Start', exact: true }).click();
	await page.locator('#pers-btn').click();
	await page.getByRole('dialog', { name: 'Personalize' }).getByRole('button', { name: 'signal theme' }).click();
	await expect(html).toHaveAttribute('data-theme', 'signal');
	await expect(html).toHaveAttribute('data-material', 'flat');
	await expect(html).toHaveAttribute('data-shape', 'square');
	await expect(html).toHaveAttribute('data-type', 'modern');
	await expect(html).toHaveAttribute('data-ground', 'plain');
	await expect(page.locator('.widget')).toHaveCSS('backdrop-filter', 'none');
});

test('the snowflake changes the colors and holds the form; a swatch takes a whole look', async ({ page }) => {
	await page.addInitScript(() => {
		if (!sessionStorage.getItem('seeded')) {
			localStorage.setItem('woodles-theme', 'typewriter');
			sessionStorage.setItem('seeded', '1');
		}
	});
	const html = page.locator('html');
	await page.goto('/');
	await expect(html).toHaveAttribute('data-material', 'paper');

	await page.getByRole('button', { name: 'Next theme' }).click();
	await expect(html).toHaveAttribute('data-theme', 'blossom');
	await expect(html).toHaveAttribute('data-material', 'paper');
	// the cycle follows the theme's typeface (blossom: glaze) and holds the rest of the look
	await expect(html).toHaveAttribute('data-type', 'glaze');
	// held across a reload, before first paint
	await page.reload();
	await expect(html).toHaveAttribute('data-material', 'paper');

	await page.locator('.tray-clock').click();
	await page.locator('#themes').getByRole('button', { name: 'blossom theme' }).click();
	await expect(html).toHaveAttribute('data-material', 'glass');
	await expect(html).toHaveAttribute('data-ground', 'bloom');
});

test('the held form is named, and one press gives the theme its own look back', async ({ page }) => {
	await page.addInitScript(() => {
		if (!sessionStorage.getItem('seeded')) {
			localStorage.setItem('woodles-theme', 'glacier');
			sessionStorage.setItem('seeded', '1');
		}
	});
	const html = page.locator('html');
	await page.goto('/');
	const snowflake = page.getByRole('button', { name: 'Next theme' });
	await page.locator('.tray-clock').click();
	const note = page.locator('#flyout .held-note');
	await expect(note).toBeHidden();

	await snowflake.click();
	await expect(html).toHaveAttribute('data-theme', 'signal');
	await expect(html).toHaveAttribute('data-material', 'glass');
	await expect(snowflake).toHaveClass(/held/);
	await expect(note).toBeVisible();

	await note.getByRole('button', { name: 'use signal’s own look' }).click();
	await expect(html).toHaveAttribute('data-material', 'flat');
	await expect(note).toBeHidden();
	await expect(snowflake).not.toHaveClass(/held/);
});

test('snappy shortens entrances and leaves the wallpaper drifting at its own pace', async ({ page }) => {
	await page.addInitScript(() => localStorage.setItem('woodles-theme', 'typewriter'));
	await page.goto('/');
	await expect(page.locator('html')).toHaveAttribute('data-motion', 'snappy');
	await expect(page.locator('.wash')).toHaveCSS('animation-duration', '34s');
	await expect(page.locator('.icon').first()).toHaveCSS('animation-duration', '0.3s');
	// nothing that loops forever may be caught by the 0.3s entrance rule
	const hurried = await page.evaluate(() =>
		[...document.querySelectorAll<HTMLElement>('*')]
			.filter((el) => {
				const style = getComputedStyle(el);
				return style.animationName !== 'none' && style.animationIterationCount === 'infinite' && parseFloat(style.animationDuration) < 1;
			})
			.map((el) => el.className)
	);
	expect(hurried).toEqual([]);
});

test('each part of a look can be set by hand, and stays when the theme changes', async ({ page }) => {
	const html = page.locator('html');
	await page.goto('/');
	await page.getByRole('button', { name: 'Start', exact: true }).click();
	await page.locator('#pers-btn').click();
	const personalize = page.getByRole('dialog', { name: 'Personalize' });

	await personalize.locator('#p-type').getByRole('button', { name: 'fell', exact: true }).click();
	await personalize.locator('#p-shape').getByRole('button', { name: 'square', exact: true }).click();
	await personalize.locator('#p-material').getByRole('button', { name: 'paper', exact: true }).click();
	await personalize.locator('#p-motion').getByRole('button', { name: 'still', exact: true }).click();
	await personalize.locator('#p-wallpaper').getByRole('button', { name: 'scanlines', exact: true }).click();
	await personalize.locator('#p-weather').getByRole('button', { name: 'snow', exact: true }).click();
	for (const [axis, value] of Object.entries({ type: 'fell', shape: 'square', material: 'paper', motion: 'still', ground: 'scanlines', weather: 'snow' }))
		await expect(html).toHaveAttribute(`data-${axis}`, value);

	// a swatch brings the theme's look for everything not set by hand
	await personalize.getByRole('button', { name: 'sugar theme' }).click();
	await expect(html).toHaveAttribute('data-theme', 'sugar');
	await expect(html).toHaveAttribute('data-type', 'fell');
	await expect(html).toHaveAttribute('data-material', 'paper');
	await personalize.locator('#p-shape').getByRole('button', { name: /^theme’s/ }).click();
	await expect(html).toHaveAttribute('data-shape', 'round');

	// and so does the snowflake
	await personalize.locator('.win-close').click();
	await page.getByRole('button', { name: 'Next theme' }).click();
	await expect(html).toHaveAttribute('data-theme', 'fog');
	await expect(html).toHaveAttribute('data-type', 'fell');
	await page.reload();
	await expect(html).toHaveAttribute('data-material', 'paper');
});

test('every theme’s tile glyphs read against their own tile', async ({ page }) => {
	await page.goto('/');
	const worst = await page.evaluate(() => {
		const looks = (window as unknown as { woodlesLooks: { THEMES: string[]; apply(t: string): void } }).woodlesLooks;
		const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
		const rgb = (color: string) => {
			ctx.clearRect(0, 0, 1, 1);
			ctx.fillStyle = color;
			ctx.fillRect(0, 0, 1, 1);
			return [...ctx.getImageData(0, 0, 1, 1).data].slice(0, 3);
		};
		const lum = (c: number[]) => {
			const [r, g, b] = c.map((v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
			return 0.2126 * r + 0.7152 * g + 0.0722 * b;
		};
		const out: Record<string, number> = {};
		for (const theme of looks.THEMES) {
			looks.apply(theme);
			let min = Infinity;
			for (const tile of document.querySelectorAll<HTMLElement>('.icons .tile')) {
				const probe = document.createElement('i');
				probe.style.color = 'var(--tile-mid)';
				tile.appendChild(probe);
				const [a, b] = [lum(rgb(getComputedStyle(tile).color)), lum(rgb(getComputedStyle(probe).color))].sort((x, y) => y - x);
				probe.remove();
				min = Math.min(min, (a + 0.05) / (b + 0.05));
			}
			out[theme] = Math.round(min * 100) / 100;
		}
		return out;
	});
	for (const [theme, ratio] of Object.entries(worst)) expect(ratio, theme).toBeGreaterThanOrEqual(3);
});

test('an old wallpaper and sparkles-off carry over as the look’s ground and weather', async ({ page }) => {
	await page.addInitScript(() => {
		if (!sessionStorage.getItem('seeded')) {
			localStorage.setItem('woodles-desk', JSON.stringify({ name: 'z', wallpaper: 'ruled', sparkles: false }));
			sessionStorage.setItem('seeded', '1');
		}
	});
	const html = page.locator('html');
	await page.goto('/');
	await expect(html).toHaveAttribute('data-ground', 'ruled');
	await expect(html).toHaveAttribute('data-weather', 'none');
	const desk = JSON.parse((await page.evaluate(() => localStorage.getItem('woodles-desk'))) ?? '{}');
	expect(desk).toEqual({ name: 'z' });
	await expect(page.locator('#greet-name')).toHaveText('z');

	await page.getByRole('button', { name: 'Toggle sparkles' }).click();
	await expect(html).toHaveAttribute('data-weather', 'sparkles');
});

test('a scene preview can be cancelled without disturbing saved Desktop icon positions', async ({ page }) => {
	const savedLayout = { planner: { x: 402, y: 146 }, hygge: { x: 650, y: 280 } };
	await page.addInitScript((positions) => {
		if (!sessionStorage.getItem('scene-layout-seeded')) {
			localStorage.setItem('woodles-icon-layout', JSON.stringify(positions));
			sessionStorage.setItem('scene-layout-seeded', '1');
		}
	}, savedLayout);
	await page.goto('/');

	const html = page.locator('html');
	await expect(html).toHaveAttribute('data-scene', 'desktop');
	const iconPositions = () => page.locator('#icons .icon[data-id="planner"], #icons .icon[data-id="hygge"]')
		.evaluateAll((icons) => icons.map((icon) => ({
			id: (icon as HTMLElement).dataset.id,
			left: (icon as HTMLElement).style.left,
			top: (icon as HTMLElement).style.top
		})));
	const before = await iconPositions();
	expect(before).toEqual([
		{ id: 'planner', left: '402px', top: '146px' },
		{ id: 'hygge', left: '650px', top: '280px' }
	]);

	await page.getByRole('button', { name: 'Start', exact: true }).click();
	await page.locator('#pers-btn').click();
	const personalize = page.getByRole('dialog', { name: 'Personalize' });
	await expect(personalize.locator('#p-wallpaper')).toBeVisible();
	await personalize.locator('[data-scene-choice="field-notes"]').click();
	await expect(html).toHaveAttribute('data-scene', 'field-notes');
	await expect(page.locator('#field-notes-home')).toBeVisible();
	await expect(personalize.locator('#p-wallpaper')).toBeHidden();
	await expect(personalize.locator('#p-weather')).toBeHidden();
	expect(await page.evaluate(() => localStorage.getItem('woodles-landing-scene-v1'))).toBeNull();

	await personalize.getByRole('button', { name: 'Cancel preview' }).click();
	await expect(html).toHaveAttribute('data-scene', 'desktop');
	await expect(page.locator('#icons .icon[data-id="planner"]')).toBeVisible();
	expect(await iconPositions()).toEqual(before);
	expect(await page.evaluate(() => localStorage.getItem('woodles-icon-layout'))).toBe(JSON.stringify(savedLayout));

	await expect(personalize).toBeHidden();
	await page.getByRole('button', { name: 'Start', exact: true }).click();
	await page.locator('#pers-btn').click();
	await personalize.locator('[data-scene-choice="field-notes"]').click();
	await personalize.getByRole('button', { name: 'Apply scene' }).click();
	await page.reload();
	await expect(html).toHaveAttribute('data-scene', 'field-notes');
	expect(await page.evaluate(() => localStorage.getItem('woodles-landing-scene-v1'))).not.toBeNull();
	expect(await page.evaluate(() => localStorage.getItem('woodles-icon-layout'))).toBe(JSON.stringify(savedLayout));
});

test('Field Notes offers every Desktop app and its search opens the selected route', async ({ page }) => {
	await page.emulateMedia({ reducedMotion: 'reduce' });
	await page.goto('/');
	const desktopRoutes = await page.locator('#icons .icon').evaluateAll((icons) =>
		icons.map((icon) => icon.getAttribute('href')).sort());

	await page.getByRole('button', { name: 'Start', exact: true }).click();
	await page.locator('#pers-btn').click();
	await page.getByRole('dialog', { name: 'Personalize' })
		.locator('[data-scene-choice="field-notes"]').click();
	const fieldNotes = page.locator('#field-notes-home');
	await expect(fieldNotes).toBeVisible();
	const fieldNotesRoutes = await fieldNotes.locator('a.fn-app').evaluateAll((cards) =>
		cards.map((card) => card.getAttribute('href')).sort());
	expect(fieldNotesRoutes).toEqual(desktopRoutes);

	await page.getByRole('dialog', { name: 'Personalize' }).getByRole('button', { name: 'Apply scene' }).click();
	await page.locator('#fn-search').fill('hygge');
	await expect(fieldNotes.locator('a.fn-app[href="/hygge"]')).toBeVisible();
	await expect(fieldNotes.locator('a.fn-app[href="/homesuite"]')).toBeHidden();
	await fieldNotes.locator('a.fn-app[href="/hygge"]').click();
	await expect(page).toHaveURL(/\/hygge$/);
});

test('a phone can keep Field Notes across a reload and switch back to Desktop', async ({ page }) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto('/');
	const html = page.locator('html');
	await expect(html).toHaveAttribute('data-scene', 'desktop');
	await expect(page.locator('#phone')).toBeVisible();

	await page.getByRole('button', { name: 'Personalize', exact: true }).click();
	const personalize = page.getByRole('dialog', { name: 'Personalize' });
	await personalize.locator('[data-scene-choice="field-notes"]').click();
	await expect(html).toHaveAttribute('data-scene', 'field-notes');
	await expect(page.locator('#field-notes-home')).toBeVisible();
	await personalize.getByRole('button', { name: 'Apply scene' }).click();
	await page.reload();
	await expect(html).toHaveAttribute('data-scene', 'field-notes');
	await expect(page.locator('#field-notes-home .fn-app').first()).toBeVisible();

	await page.getByRole('button', { name: 'Personalize', exact: true }).click();
	await personalize.locator('[data-scene-choice="desktop"]').click();
	await expect(html).toHaveAttribute('data-scene', 'desktop');
	await personalize.getByRole('button', { name: 'Apply scene' }).click();
	await page.reload();
	await expect(html).toHaveAttribute('data-scene', 'desktop');
	await expect(page.locator('#phone #app-grid .app-cell').first()).toBeVisible();
});

test('Field Notes can pin and unpin rooms from its own catalog', async ({ page }) => {
	await page.addInitScript(() => {
		localStorage.setItem('woodles-landing-scene-v1', 'field-notes');
		if (!sessionStorage.getItem('field-pin-seeded')) {
			localStorage.setItem('woodles-desk', JSON.stringify({ pins: [] }));
			sessionStorage.setItem('field-pin-seeded', '1');
		}
	});
	await page.goto('/');
	const pin = page.locator('.fn-pin-toggle[data-id="hygge"]');
	const pinnedRoom = page.locator('#fn-pins a[href="/hygge"]');
	await expect(pin).toHaveAttribute('aria-pressed', 'false');
	await pin.click();
	await expect(pin).toHaveAttribute('aria-pressed', 'true');
	await expect(pinnedRoom).toBeVisible();
	await page.reload();
	await expect(pin).toHaveAttribute('aria-pressed', 'true');
	await expect(pinnedRoom).toBeVisible();
	await pin.click();
	await expect(pin).toHaveAttribute('aria-pressed', 'false');
	await expect(pinnedRoom).toHaveCount(0);
});

test('Field Notes keeps an editable widget and its Desktop position', async ({ page }) => {
	await page.addInitScript(() => {
		localStorage.setItem('woodles-widgets', JSON.stringify([
			{ id: 'kept-note', type: 'sticky', x: 440, y: 120, data: { text: 'a thought to keep' } }
		]));
	});
	await page.goto('/');
	await page.getByRole('button', { name: 'Start', exact: true }).click();
	await page.locator('#pers-btn').click();
	const personalize = page.getByRole('dialog', { name: 'Personalize' });
	await personalize.locator('[data-scene-choice="field-notes"]').click();
	await personalize.getByRole('button', { name: 'Apply scene' }).click();
	const note = page.locator('#fn-widget-host .dw-sticky textarea');
	await expect(note).toHaveValue('a thought to keep');
	await note.fill('a thought revised');

	await page.locator('#fn-personalize').click();
	await personalize.locator('[data-scene-choice="desktop"]').click();
	await personalize.getByRole('button', { name: 'Apply scene' }).click();
	const desktopNote = page.locator('body > .dw-sticky');
	await expect(desktopNote).toBeVisible();
	await expect(desktopNote.locator('textarea')).toHaveValue('a thought revised');
	expect(await desktopNote.evaluate((el) => ({ left: (el as HTMLElement).style.left, top: (el as HTMLElement).style.top })))
		.toEqual({ left: '440px', top: '120px' });
	const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('woodles-widgets') ?? '[]'));
	expect(stored[0]).toMatchObject({ id: 'kept-note', x: 440, y: 120, data: { text: 'a thought revised' } });
});

test('new widgets take free spots, and a removed one can be brought back', async ({ page }) => {
	await page.goto('/');
	await page.getByRole('button', { name: 'Start', exact: true }).click();
	await page.locator('#pers-btn').click();
	await page.locator('#p-widgets').click();
	const picker = page.getByRole('dialog', { name: 'Widgets' });
	for (const name of ['sticky note', 'the moon', 'a little streak', 'take a break', 'this month', 'sticky note'])
		await picker.getByRole('button', { name: new RegExp('^' + name) }).click();
	// the picker stays open and says what is out
	await expect(picker.getByRole('button', { name: /^sticky note/ })).toContainText('2 on the desk');
	await picker.getByRole('button', { name: 'Close' }).click();

	const overlaps = await page.evaluate(() => {
		const rects = [...document.querySelectorAll('body > .dwidget, body > .widget, .icons .icon')].map((el) => el.getBoundingClientRect());
		let count = 0;
		for (let a = 0; a < rects.length; a++)
			for (let b = a + 1; b < rects.length; b++)
				if (rects[a].left < rects[b].right && rects[b].left < rects[a].right && rects[a].top < rects[b].bottom && rects[b].top < rects[a].bottom) count++;
		return count;
	});
	expect(overlaps).toBe(0);

	// the screensaver's design is behind one button
	const rest = page.locator('.dw-break');
	await expect(rest.getByRole('button', { name: 'starfield' })).toBeHidden();
	await rest.getByRole('button', { name: 'customize' }).click();
	await expect(rest.getByRole('button', { name: 'starfield' })).toBeVisible();

	const note = page.locator('.dw-sticky').first();
	await note.locator('textarea').fill('keep me');
	await note.getByRole('button', { name: 'Remove widget' }).click();
	await expect(page.locator('.dw-sticky')).toHaveCount(1);
	await page.locator('#desk-toast').getByRole('button', { name: 'undo' }).click();
	await expect(page.locator('.dw-sticky')).toHaveCount(2);
	await expect(page.locator('.dw-sticky textarea').last()).toHaveValue('keep me');
});

test('a focused widget moves with the arrow keys, and a streak can mark yesterday', async ({ page }) => {
	await page.addInitScript(() => {
		if (!sessionStorage.getItem('seeded')) {
			localStorage.setItem('woodles-widgets', JSON.stringify([{ id: 'h', type: 'habit', x: 600, y: 200, data: { label: 'stretch', dates: [] } }]));
			sessionStorage.setItem('seeded', '1');
		}
	});
	await page.goto('/');
	const streak = page.getByRole('group', { name: 'a little streak widget' });
	await streak.focus();
	await page.keyboard.press('ArrowRight');
	await page.keyboard.press('ArrowDown');
	await expect(streak).toHaveCSS('left', '616px');
	await expect(streak).toHaveCSS('top', '216px');

	await streak.getByRole('button', { name: /^yesterday/ }).click();
	await streak.getByRole('button', { name: /^today/ }).click();
	await expect(streak.locator('.hb-streak-num')).toHaveText('2');
	await page.reload();
	await expect(page.locator('.dw-habit')).toHaveCSS('left', '616px');
	await expect(page.locator('.hb-streak-num')).toHaveText('2');
});

test('on a phone the widgets stack under the apps', async ({ page }) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await page.addInitScript(() =>
		localStorage.setItem('woodles-widgets', JSON.stringify([{ id: 'h', type: 'habit', x: 600, y: 200, data: { label: 'stretch', dates: [] } }]))
	);
	await page.goto('/');
	const streak = page.locator('#phone-widget-host .dw-habit');
	await streak.scrollIntoViewIfNeeded();
	await expect(streak).toBeVisible();
	await streak.getByRole('button', { name: 'mark today' }).click();
	await expect(streak.locator('.hb-streak-num')).toHaveText('1');
});

test('widgets follow a connected device: the newest edit wins and a removal holds', async ({ page }) => {
	const now = Date.now();
	let server = {
		version: 3,
		blob: {
			version: 1,
			widgets: [
				{ id: 'shared', type: 'sticky', at: now + 60_000, data: { text: 'written on the other device' } },
				{ id: 'theirs', type: 'count', at: now, data: { label: 'the trip', date: '2030-01-01' } },
				{ id: 'removed-here', type: 'sticky', at: now - 60_000, data: { text: 'old' } }
			],
			gone: { 'removed-there': now + 60_000 }
		}
	};
	const pushes: Array<{ blob: typeof server.blob; baseVersion: number }> = [];
	await page.route('**/api/sync**', async (route) => {
		const request = route.request();
		if (request.method() === 'GET') {
			const app = new URL(request.url()).searchParams.get('app');
			return route.fulfill({ json: app === 'landing-widgets' ? server : { blob: null, version: 0 } });
		}
		const body = request.postDataJSON();
		if (body.app !== 'landing-widgets') return route.fulfill({ json: { ok: true, version: 1 } });
		pushes.push(body);
		server = { version: server.version + 1, blob: body.blob };
		return route.fulfill({ json: { ok: true, version: server.version } });
	});
	await page.addInitScript((at) => {
		localStorage.setItem('woodles_sync_passphrase', 'a passphrase');
		localStorage.setItem('woodles-widgets', JSON.stringify([
			{ id: 'shared', type: 'sticky', x: 500, y: 100, at, data: { text: 'written here, earlier' } },
			{ id: 'removed-there', type: 'sticky', x: 760, y: 100, at, data: { text: 'gone elsewhere' } },
			{ id: 'mine', type: 'moon', x: 500, y: 320, at, data: {} }
		]));
		localStorage.setItem('woodles-widgets-gone', JSON.stringify({ 'removed-here': at }));
	}, now);
	await page.goto('/');

	await expect(page.locator('.dw-sticky')).toHaveCount(1);
	await expect(page.locator('.dw-sticky textarea')).toHaveValue('written on the other device');
	await expect(page.locator('.dw-sticky')).toHaveCSS('left', '500px');
	await expect(page.locator('.dw-count .cd-label')).toHaveValue('the trip');
	await expect(page.locator('.dw-moon')).toHaveCount(1);

	// what only this device had goes up, merged
	await expect.poll(() => pushes.length).toBeGreaterThan(0);
	const sent = pushes[pushes.length - 1];
	expect(sent.baseVersion).toBe(3);
	expect(sent.blob.widgets.map((w) => w.id).sort()).toEqual(['mine', 'shared', 'theirs']);
	expect(Object.keys(sent.blob.gone).sort()).toEqual(['removed-here', 'removed-there']);
	expect(JSON.stringify(sent.blob)).not.toContain('"x"');
});

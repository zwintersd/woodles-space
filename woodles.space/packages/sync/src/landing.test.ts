import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
	CARILLON_COMMITMENTS_STORAGE_KEY,
	CARILLON_COMMITMENTS_VERSION,
	THINKING_ABOUT_SHELF_STORAGE_KEY,
	THINKING_ABOUT_SHELF_VERSION
} from './crossAppBlobs';

const ROOT = dirname(dirname(dirname(dirname(fileURLToPath(import.meta.url)))));

describe('the static landing page', () => {
	const page = readFileSync(join(ROOT, 'apps/landing/index.html'), 'utf8');

	// The desktop's today widget reads two ledgers. apps/landing has no build
	// step and can't import this package, so — as with apps/letter — assert
	// the page and the contract agree rather than make them import each other.
	it('reads the same localStorage keys Carillon and Thinking About write', () => {
		expect(page).toContain(`'${CARILLON_COMMITMENTS_STORAGE_KEY}'`);
		expect(page).toContain(`'${THINKING_ABOUT_SHELF_STORAGE_KEY}'`);
	});

	it('accepts only the ledger version it was written against', () => {
		expect(CARILLON_COMMITMENTS_VERSION).toBe(1);
		expect(THINKING_ABOUT_SHELF_VERSION).toBe(1);
		expect(page).toContain('blob.version === 1');
	});
});

describe('the Field Notes journal page', () => {
	// field-journal.js is the second thing on the static landing that touches
	// Carillon's data — and the only one that writes. It can't import the
	// planner, so what it must agree on is pinned here, from the planner's source.
	const journal = readFileSync(join(ROOT, 'apps/landing/field-journal.js'), 'utf8');
	const planner = (file: string) => readFileSync(join(ROOT, 'apps/planner/src/lib', file), 'utf8');
	const store = planner('store.svelte.ts');

	it('writes to the ledger and reads the settings Carillon keeps, under the same keys', () => {
		for (const key of ['planner.observations.v1', 'planner.settings.v1']) {
			expect(store).toContain(`'${key}'`);
			expect(journal).toContain(`'${key}'`);
		}
		expect(journal).toContain(`'${THINKING_ABOUT_SHELF_STORAGE_KEY}'`);
		expect(readFileSync(join(ROOT, 'packages/collections/src/index.ts'), 'utf8')).toContain("'woodles.data.collections.v1'");
		expect(journal).toContain("'woodles.data.collections.v1'");
	});

	it('gives a moment the id Carillon would, so one interval is one record', () => {
		expect(store).toContain('`observation-${intervalKey(date, input.intervalStart)}`');
		expect(planner('instrument.ts')).toContain('`${date}@${intervalStart}`');
		expect(journal).toContain("'observation-' + date + '@' + start");
	});

	it('knows the same kinds, labels and colours as the sampler', () => {
		const kinds = /export type IntervalKind =([^;]+);/.exec(planner('types.ts'))![1].match(/'(\w+)'/g)!.map((k) => k.slice(1, -1));
		for (const kind of kinds) expect(journal).toContain(`'${kind}'`);
		const options = [...planner('instrument.ts').matchAll(/kind: '(\w+)',\s+label: '([^']+)'/g)].filter((m) => m[1] !== 'elsewhere');
		expect(options).toHaveLength(6);
		for (const [, kind, label] of options) expect(journal).toContain(`{ kind: '${kind}', name: '${label}'`);
		const sampler = readFileSync(join(ROOT, 'apps/planner/src/lib/components/MomentarySample.svelte'), 'utf8');
		const colors = /const colors = \[([^\]]+)\]/.exec(sampler)![1].match(/#[0-9a-f]{6}/gi)!;
		expect(colors.length).toBeGreaterThanOrEqual(6);
		for (const color of colors) expect(journal).toContain(`'${color}'`);
	});

	it('refuses to write over a ledger it cannot read', () => {
		expect(journal).toContain('never write over it');
	});
});

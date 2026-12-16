import { describe, expect, it } from 'vitest';
import { OPTION_SWATCHES, optionSwatch, optionTint, type SelectOption } from './collections';
import { chipsThatFit, creatableLabel, filterOptions, railFits, toggleOption } from './multiSelect';

const opt = (id: string, label: string, index = 0): SelectOption => ({ id, label, tint: optionTint(index) });
const options = [opt('a', 'New', 0), opt('b', 'Heard', 1), opt('c', 'Explain', 2)];

describe('option swatches', () => {
	it('finds a swatch by its stored fill', () => {
		expect(optionSwatch(OPTION_SWATCHES[3].fill)).toBe(OPTION_SWATCHES[3]);
	});
	it('maps the old pastels onto swatches, and anything else by place', () => {
		expect(optionSwatch('#E0ECE5')).toBe(OPTION_SWATCHES[2]);
		expect(optionSwatch('#123456', 7)).toBe(OPTION_SWATCHES[1]);
	});
});

describe('multi-select layout', () => {
	it('uses the rail only for a few options that fit the column', () => {
		expect(railFits(options, 300)).toBe(true);
		expect(railFits(options, 120)).toBe(false);
		expect(railFits([options[0]], 600)).toBe(false);
		expect(railFits([...options, ...options], 900)).toBe(false);
	});
	it('folds chips that do not fit, but always shows one', () => {
		expect(chipsThatFit(['Heard of it', 'Want to study'], 400)).toBe(2);
		expect(chipsThatFit(['Heard of it', 'Want to study', 'Used it'], 220)).toBe(1);
		expect(chipsThatFit(['A very long option label indeed'], 60)).toBe(1);
		expect(chipsThatFit([], 60)).toBe(0);
	});
});

describe('multi-select editing', () => {
	it('toggles in option order and drops ids the field no longer has', () => {
		expect(toggleOption(options, ['c'], 'a')).toEqual(['a', 'c']);
		expect(toggleOption(options, ['a', 'c', 'gone'], 'a')).toEqual(['c']);
	});
	it('filters by label and offers to create only a new label', () => {
		expect(filterOptions(options, 'ea').map((entry) => entry.id)).toEqual(['b']);
		expect(creatableLabel(options, ' heard ')).toBeNull();
		expect(creatableLabel(options, 'Could teach')).toBe('Could teach');
		expect(creatableLabel(options, '  ')).toBeNull();
	});
});

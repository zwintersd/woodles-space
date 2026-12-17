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

describe('adding options', () => {
	it('adds a named option, or the next free "Option N", to a select field only', async () => {
		const { addField, addOption, createCollection } = await import('./collections');
		let collection = addField(createCollection('Concepts'), 'Familiarity', 'multi-select', ['Option 1', 'Option 2']);
		const field = collection.fields.at(-1)!;
		const named = addOption(collection, field.id, '  Could teach ');
		expect(named.option?.label).toBe('Could teach');
		collection = named.collection;
		const blank = addOption(collection, field.id);
		expect(blank.option?.label).toBe('Option 4');
		expect(blank.collection.fields.at(-1)!.config?.options?.map((entry) => entry.label)).toEqual(['Option 1', 'Option 2', 'Could teach', 'Option 4']);
		expect(addOption(collection, collection.fields[0].id).option).toBeNull();
	});
});

describe('removing options', () => {
	it('drops the option and clears it from every record that chose it', async () => {
		const { addField, addRecord, createCollection, removeOption, setCellValue } = await import('./collections');
		let collection = addField(createCollection('Concepts'), 'Familiarity', 'multi-select', ['Heard', 'Taught']);
		const field = collection.fields.at(-1)!;
		const [first, second] = field.config!.options!;
		collection = addRecord(addRecord(collection));
		collection = setCellValue(collection, collection.records[0].id, field.id, [first.id, second.id]);
		collection = setCellValue(collection, collection.records[1].id, field.id, [second.id]);
		const removed = removeOption(collection, field.id, first.id);
		expect(removed.cleared).toBe(1);
		expect(removed.collection.fields.at(-1)!.config?.options?.map((entry) => entry.id)).toEqual([second.id]);
		expect(removed.collection.records.map((record) => record.values[field.id])).toEqual([[second.id], [second.id]]);
		expect(removeOption(collection, field.id, 'missing').collection).toBe(collection);
	});
});

describe('arranging options', () => {
	it('starts a select field with the options given, trimmed and without repeats', async () => {
		const { addField, createCollection } = await import('./collections');
		const labels = (type: 'select' | 'text', options?: string[]) => addField(createCollection('C'), 'F', type, options).fields.at(-1)!.config?.options?.map((entry) => entry.label);
		expect(labels('select')).toEqual([]);
		expect(labels('select', [' Reading', 'Done ', '', 'Reading'])).toEqual(['Reading', 'Done']);
		expect(labels('text', ['x'])).toBeUndefined();
	});
	it('moves an option within the list, and cycles its color', async () => {
		const { addField, createCollection, cycleOptionTint, moveOption } = await import('./collections');
		const collection = addField(createCollection('C'), 'F', 'select', ['A', 'B', 'C']);
		const field = collection.fields.at(-1)!;
		const [a, b, c] = field.config!.options!;
		const order = (next: typeof collection) => next.fields.at(-1)!.config!.options!.map((entry) => entry.label).join('');
		expect(order(moveOption(collection, field.id, c.id, -1))).toBe('ACB');
		expect(order(moveOption(collection, field.id, a.id, 1))).toBe('BAC');
		expect(moveOption(collection, field.id, a.id, -1)).toBe(collection);
		const tinted = cycleOptionTint(collection, field.id, b.id).fields.at(-1)!.config!.options![1];
		expect(tinted.tint).toBe(OPTION_SWATCHES[2].fill);
		const wrapped = cycleOptionTint({ ...collection, fields: collection.fields.map((entry) => entry.id === field.id ? { ...entry, config: { options: [{ ...b, tint: OPTION_SWATCHES[5].fill }] } } : entry) }, field.id, b.id);
		expect(wrapped.fields.at(-1)!.config!.options![0].tint).toBe(OPTION_SWATCHES[0].fill);
	});
});

describe('changing a field type', () => {
	async function setup() {
		const { addField, addRecord, createCollection, setCellValue } = await import('./collections');
		let collection = addField(createCollection('C'), 'F', 'text');
		const field = collection.fields.at(-1)!;
		for (const value of ['3', 'Mar 4, 2026', 'Reading, Done', '']) {
			collection = addRecord(collection);
			collection = setCellValue(collection, collection.records.at(-1)!.id, field.id, value);
		}
		return { collection, field };
	}
	const values = (collection: { records: { values: Record<string, unknown> }[] }, id: string) => collection.records.map((record) => record.values[id]);

	it('carries text into numbers and dates, clearing what cannot follow', async () => {
		const { changeFieldType } = await import('./paste');
		const { collection, field } = await setup();
		const asNumber = changeFieldType(collection, field.id, 'number');
		expect(values(asNumber.collection, field.id)).toEqual([3, null, null, null]);
		expect(asNumber.lost).toBe(2);
		const asDate = changeFieldType(collection, field.id, 'date');
		expect(values(asDate.collection, field.id)).toEqual([null, '2026-03-04', null, null]);
	});
	it('turns text into options, and options back into their labels', async () => {
		const { changeFieldType } = await import('./paste');
		const { collection, field } = await setup();
		const multi = changeFieldType(collection, field.id, 'multi-select');
		const options = multi.collection.fields.at(-1)!.config!.options!;
		// Commas split options, as when pasting, so a date with a comma becomes two.
		expect(options.map((entry) => entry.label)).toEqual(['3', 'Mar 4', '2026', 'Reading', 'Done']);
		expect(multi.lost).toBe(0);
		const single = changeFieldType(multi.collection, field.id, 'select');
		expect(single.collection.fields.at(-1)!.config!.options).toEqual(options);
		// A select keeps each record's first choice; the second of a pair is what's lost.
		expect(values(single.collection, field.id)).toEqual([options[0].id, options[1].id, options[3].id, null]);
		expect(single.lost).toBe(2);
		expect(values(changeFieldType(single.collection, field.id, 'multi-select').collection, field.id)).toEqual([[options[0].id], [options[1].id], [options[3].id], []]);
		const back = changeFieldType(multi.collection, field.id, 'text');
		expect(values(back.collection, field.id)).toEqual(['3', 'Mar 4, 2026', 'Reading, Done', '']);
		expect(back.collection.fields.at(-1)!.config).toBeUndefined();
	});
	it('leaves the Primary and Relations alone', async () => {
		const { changeFieldType } = await import('./paste');
		const { addField } = await import('./collections');
		const { collection } = await setup();
		expect(changeFieldType(collection, collection.fields[0].id, 'number').collection).toBe(collection);
		const related = addField(collection, 'R', 'relation');
		expect(changeFieldType(related, related.fields.at(-1)!.id, 'text').collection).toBe(related);
	});
});

describe('number formats', () => {
	it('shows, edits, and reads numbers in each format', async () => {
		const { editText, formatNumber, parseNumberInput } = await import('./numberFormat');
		expect(formatNumber(0.455, 'percent')).toBe('45.5%');
		expect(formatNumber(1200.5, 'currency')).toBe('$1,200.50');
		expect(formatNumber(1200.5)).toBe('1200.5');
		expect(formatNumber(null, 'currency')).toBe('');
		expect(editText(0.455, 'percent')).toBe('45.5%');
		expect(parseNumberInput('45', 'percent')).toBe(0.45);
		expect(parseNumberInput('45.5%', 'percent')).toBe(0.455);
		expect(parseNumberInput('$1,200.50', 'currency')).toBe(1200.5);
		expect(parseNumberInput('(30)')).toBe(-30);
		expect(parseNumberInput('')).toBeNull();
		expect(parseNumberInput('-')).toBeUndefined();
		expect(parseNumberInput('1.2.3')).toBeUndefined();
	});
	it('stores only a format other than plain', async () => {
		const { addField, createCollection, setNumberFormat } = await import('./collections');
		const collection = addField(createCollection('C'), 'Cost', 'number');
		const id = collection.fields.at(-1)!.id;
		const currency = setNumberFormat(collection, id, 'currency');
		expect(currency.fields.at(-1)!.config).toEqual({ format: 'currency' });
		expect(setNumberFormat(currency, id, 'plain').fields.at(-1)!.config).toBeUndefined();
		expect(setNumberFormat(collection, collection.fields[0].id, 'percent')).toBe(collection);
	});
});

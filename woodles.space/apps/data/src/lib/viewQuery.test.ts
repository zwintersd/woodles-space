import { describe, expect, it } from 'vitest';
import { addField, addRecord, createCollection, deleteField, isCollection, setCellValue, setFilters, setGroup, setSort, type Collection, type CollectionField, type CollectionRecord, type FilterRule } from './collections';
import { defaultFilter, groupRecords, isActive, queryRecords, type DisplayText } from './viewQuery';

function build() {
	let collection = createCollection('Concepts');
	collection = addField(collection, 'Pages', 'number');
	collection = addField(collection, 'Stage', 'select', ['Reading', 'Practising', 'Done']);
	collection = addField(collection, 'Tags', 'multi-select', ['ABA', 'RFT']);
	collection = addField(collection, 'Read', 'checkbox');
	collection = addField(collection, 'Due', 'date');
	const [name, pages, stage, tags, read, due] = collection.fields;
	const opt = (field: CollectionField, label: string) => field.config!.options!.find((entry) => entry.label === label)!.id;
	const rows: [string, number | null, string | null, string[], boolean, string | null][] = [
		['matching law', 12, 'Done', ['ABA'], true, '2026-03-01'],
		['Behavioral cusps', null, 'Reading', [], false, null],
		['Relational frame theory', 3, 'Practising', ['RFT', 'ABA'], false, '2026-01-15'],
		['Item 10', 40, null, ['RFT'], true, '2026-02-02'],
		['Item 9', 40, 'Reading', [], false, '2025-12-24']
	];
	for (const [title, count, stageLabel, tagLabels, done, date] of rows) {
		collection = addRecord(collection);
		const id = collection.records.at(-1)!.id;
		collection = setCellValue(collection, id, name.id, title);
		collection = setCellValue(collection, id, pages.id, count);
		collection = setCellValue(collection, id, stage.id, stageLabel ? opt(stage, stageLabel) : null);
		collection = setCellValue(collection, id, tags.id, tagLabels.map((label) => opt(tags, label)));
		collection = setCellValue(collection, id, read.id, done);
		collection = setCellValue(collection, id, due.id, date);
	}
	return { collection, name, pages, stage, tags, read, due, opt };
}

const text: DisplayText = (record, field) => {
	const value = record.values[field.id];
	if (field.type === 'select') return field.config?.options?.find((entry) => entry.id === value)?.label ?? '';
	return typeof value === 'string' ? value : typeof value === 'number' ? String(value) : '';
};
const titles = (collection: Collection, records: CollectionRecord[]) => records.map((record) => record.values[collection.fields[0].id]);
const run = (collection: Collection, held?: CollectionRecord) => titles(collection, queryRecords(collection.records, collection.fields, collection.views.table, text, held));
const rule = (fieldId: string, op: FilterRule['op'], value?: string): FilterRule => ({ id: `f-${fieldId}-${op}`, fieldId, op, ...(value !== undefined ? { value } : {}) });

describe('sorting a view', () => {
	it('sorts text naturally and case-blind, numbers numerically, with blanks last either way', () => {
		const { collection, name, pages } = build();
		expect(run(setSort(collection, [{ fieldId: name.id, direction: 'asc' }]))).toEqual(['Behavioral cusps', 'Item 9', 'Item 10', 'matching law', 'Relational frame theory']);
		expect(run(setSort(collection, [{ fieldId: pages.id, direction: 'asc' }]))).toEqual(['Relational frame theory', 'matching law', 'Item 10', 'Item 9', 'Behavioral cusps']);
		expect(run(setSort(collection, [{ fieldId: pages.id, direction: 'desc' }]))).toEqual(['Item 10', 'Item 9', 'matching law', 'Relational frame theory', 'Behavioral cusps']);
	});
	it('sorts options in the order the field lists them, then breaks ties by the next rule', () => {
		const { collection, stage, name } = build();
		expect(run(setSort(collection, [{ fieldId: stage.id, direction: 'asc' }, { fieldId: name.id, direction: 'desc' }]))).toEqual(['Item 9', 'Behavioral cusps', 'Relational frame theory', 'matching law', 'Item 10']);
	});
	it('keeps no more than three rules, and skips a rule whose field is gone', () => {
		const { collection, name } = build();
		const many = setSort(collection, [1, 2, 3, 4].map(() => ({ fieldId: name.id, direction: 'asc' as const })));
		expect(many.views.table.sort).toHaveLength(3);
		expect(run(setSort(collection, [{ fieldId: 'gone', direction: 'asc' }]))).toEqual(run(collection));
	});
});

describe('filtering a view', () => {
	it('matches each kind of field', () => {
		const { collection, name, pages, stage, tags, read, due, opt } = build();
		const only = (filters: FilterRule[]) => run(setFilters(collection, filters));
		expect(only([rule(name.id, 'contains', 'THEORY')])).toEqual(['Relational frame theory']);
		expect(only([rule(pages.id, 'gte', '12')])).toEqual(['matching law', 'Item 10', 'Item 9']);
		expect(only([rule(pages.id, 'empty')])).toEqual(['Behavioral cusps']);
		expect(only([rule(stage.id, 'is', opt(stage, 'Reading'))])).toEqual(['Behavioral cusps', 'Item 9']);
		expect(only([rule(tags.id, 'has', opt(tags, 'ABA'))])).toEqual(['matching law', 'Relational frame theory']);
		expect(only([rule(read.id, 'checked')])).toEqual(['matching law', 'Item 10']);
		expect(only([rule(due.id, 'before', '2026-02-01')])).toEqual(['Relational frame theory', 'Item 9']);
	});
	it('needs every filter to match, and ignores one still waiting for a value', () => {
		const { collection, pages, read } = build();
		expect(run(setFilters(collection, [rule(pages.id, 'gt', '10'), rule(read.id, 'unchecked')]))).toEqual(['Item 9']);
		const waiting = defaultFilter(pages);
		expect(isActive(waiting, pages)).toBe(false);
		expect(run(setFilters(collection, [waiting]))).toHaveLength(5);
	});
	it('holds the record being edited where it was, even once it stops matching', () => {
		const { collection, name, pages } = build();
		const filtered = setFilters(setSort(collection, [{ fieldId: pages.id, direction: 'asc' }]), [rule(pages.id, 'gt', '5')]);
		const held = filtered.records[0];
		const edited = setCellValue(filtered, held.id, pages.id, 1);
		expect(run(edited)).not.toContain('matching law');
		expect(run(edited, held)).toEqual(['matching law', 'Item 10', 'Item 9']);
		void name;
	});
	it('saves sort and filters with the Collection, and drops them when cleared', () => {
		const { collection, pages } = build();
		const viewed = setFilters(setSort(collection, [{ fieldId: pages.id, direction: 'desc' }]), [rule(pages.id, 'empty')]);
		expect(isCollection(JSON.parse(JSON.stringify(viewed)))).toBe(true);
		const cleared = setFilters(setSort(viewed, []), []);
		expect(cleared.views.table.sort).toBeUndefined();
		expect(cleared.views.table.filters).toBeUndefined();
	});
});

describe('grouping a view', () => {
	const grouped = (collection: Collection, field: CollectionField, direction: 'asc' | 'desc' = 'asc', held?: CollectionRecord) =>
		groupRecords(collection.records, field, direction, text, held).map((group) => [group.label, titles(collection, group.records)]);

	it('gathers records under each option in its set order, with blanks last', () => {
		const { collection, stage } = build();
		expect(grouped(collection, stage)).toEqual([
			['Reading', ['Behavioral cusps', 'Item 9']],
			['Practising', ['Relational frame theory']],
			['Done', ['matching law']],
			['No Stage', ['Item 10']]
		]);
		expect(grouped(collection, stage, 'desc').map(([label]) => label)).toEqual(['Done', 'Practising', 'Reading', 'No Stage']);
	});
	it('groups a multi-select by the exact set chosen, ordered like words in a dictionary', () => {
		const { collection, tags } = build();
		const groups = groupRecords(collection.records, tags, 'asc', text);
		expect(groups.map((group) => group.options?.length ?? 0)).toEqual([1, 2, 1, 0]);
		expect(groups.map((group) => titles(collection, group.records))).toEqual([['matching law'], ['Relational frame theory'], ['Item 10'], ['Behavioral cusps', 'Item 9']]);
	});
	it('splits a checkbox into checked and not, and keeps the sort inside each group', () => {
		const { collection, read, name } = build();
		const sorted = setSort(collection, [{ fieldId: name.id, direction: 'desc' }]);
		const records = queryRecords(sorted.records, sorted.fields, sorted.views.table, text);
		expect(groupRecords(records, read, 'desc', text).map((group) => [group.label, titles(sorted, group.records)])).toEqual([
			['Checked', ['matching law', 'Item 10']],
			['Not checked', ['Relational frame theory', 'Item 9', 'Behavioral cusps']]
		]);
	});
	it('keeps a record being edited in the group it started in', () => {
		const { collection, stage, opt } = build();
		const before = collection.records[1];
		const moved = setCellValue(collection, before.id, stage.id, opt(stage, 'Done'));
		expect(grouped(moved, stage, 'asc', before)[0]).toEqual(['Reading', ['Behavioral cusps', 'Item 9']]);
		expect(grouped(moved, stage)[0]).toEqual(['Reading', ['Item 9']]);
	});
	it('saves with the view, drops an empty collapsed list, and goes when its field does', () => {
		const { collection, stage, opt } = build();
		const withGroup = setGroup(collection, { fieldId: stage.id, direction: 'asc', collapsed: [opt(stage, 'Done')] });
		expect(isCollection(withGroup)).toBe(true);
		expect(setGroup(withGroup, { fieldId: stage.id, direction: 'asc', collapsed: [] }).views.table.group).toEqual({ fieldId: stage.id, direction: 'asc' });
		expect('group' in setGroup(withGroup, null).views.table).toBe(false);
		expect(deleteField(withGroup, stage.id).views.table.group).toBeUndefined();
		expect(isCollection({ ...withGroup, views: { table: { ...withGroup.views.table, group: { fieldId: stage.id } } } })).toBe(false);
	});
});

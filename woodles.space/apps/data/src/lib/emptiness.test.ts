import { describe, expect, it } from 'vitest';
import { addField, addRecord, createCollection, isCollection, setCellValue, type Collection } from './collections';
import { emptyFieldIds, emptyRecordIds, isEmptyValue, removeFields, removeRecords } from './emptiness';

/** Name / Notes / Done / Score, with a filled row, a blank row, and a row with only a 0 score. */
function sample(): Collection {
	let collection = createCollection('Sample', 'blank');
	collection = addField(addField(addField(collection, 'Notes', 'text'), 'Done', 'checkbox'), 'Score', 'number');
	const [name, , , score] = collection.fields;
	for (let i = 0; i < 3; i++) collection = addRecord(collection);
	const [filled, , zero] = collection.records;
	collection = setCellValue(collection, filled.id, name.id, 'Kept');
	collection = setCellValue(collection, zero.id, score.id, 0);
	return collection;
}

const ids = (collection: Collection) => ({ records: collection.records.map((r) => r.id), fields: collection.fields.map((f) => f.id) });

describe('empty values', () => {
	it('treats blanks, unticked boxes, and empty choices as empty, but not 0', () => {
		for (const value of [null, undefined, '', '   ', false, []]) expect(isEmptyValue(value)).toBe(true);
		for (const value of [0, 'x', true, ['a']]) expect(isEmptyValue(value)).toBe(false);
	});
});

describe('empty rows and fields', () => {
	it('finds only the blank row', () => {
		const collection = sample();
		expect(emptyRecordIds(collection, ids(collection).records)).toEqual([collection.records[1].id]);
	});

	it('finds fields nobody filled, never the Primary field', () => {
		const collection = sample();
		const [, notes, done] = collection.fields;
		expect(emptyFieldIds(collection, ids(collection).fields)).toEqual([notes.id, done.id]);
	});

	it('keeps referenced records and synced fields', () => {
		let collection = addRecord(sample(), { app: 'whiteboard', kind: 'board', id: 'b1' });
		collection = { ...collection, fields: collection.fields.map((f) => f.name === 'Notes' ? { ...f, sourceKey: 'notes' } : f) };
		expect(emptyRecordIds(collection, ids(collection).records)).toEqual([collection.records[1].id]);
		expect(emptyFieldIds(collection, ids(collection).fields).map((id) => collection.fields.find((f) => f.id === id)?.name)).toEqual(['Done']);
	});

	it('only looks among the ids it is given', () => {
		const collection = sample();
		expect(emptyRecordIds(collection, [collection.records[0].id])).toEqual([]);
	});

	it('removes them and leaves a valid Collection', () => {
		const collection = sample();
		const next = removeFields(removeRecords(collection, emptyRecordIds(collection, ids(collection).records)), emptyFieldIds(collection, ids(collection).fields));
		expect(next.records).toHaveLength(2);
		expect(next.fields.map((f) => f.name)).toEqual(['Name', 'Score']);
		expect(isCollection(next)).toBe(true);
	});
});

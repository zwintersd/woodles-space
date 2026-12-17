import { beforeEach, describe, expect, it } from 'vitest';
import { createVersionedStorage, type StorageLike } from '@woodles/persistence';
import {
	addField, addRecord, createCollection, createCollectionStore, deleteField, duplicateField, duplicateRecord, importCollections, insertRecord, isCollection, moveRecords,
	isCollectionLibrary, removeRecord, renameField, resizeColumn, setCellValue, setFrozen, setHidden, showAllHidden, type CollectionLibrary
} from './collections';

class MemoryStorage implements StorageLike {
	values = new Map<string, string>();
	getItem(key: string) { return this.values.get(key) ?? null; }
	setItem(key: string, value: string) { this.values.set(key, value); }
	removeItem(key: string) { this.values.delete(key); }
}

describe('Collection model', () => {
	it('creates one stable, required Primary field and protects it from deletion', () => {
		const collection = createCollection('Media', 'media');
		const primary = collection.fields.filter((entry) => entry.primary);
		expect(primary).toHaveLength(1);
		expect(primary[0].name).toBe('Title');
		expect(deleteField(collection, primary[0].id).fields).toHaveLength(collection.fields.length);
		expect(renameField(collection, primary[0].id, 'Film').fields[0].id).toBe(primary[0].id);
		expect(renameField(collection, primary[0].id, 'Film').fields[0].name).toBe('Film');
	});

	it('keeps table state separate from record values and rejects data corruption', () => {
		const collection = createCollection();
		const withRecord = addRecord(collection);
		const record = withRecord.records[0];
		const primary = collection.fields[0];
		const edited = setCellValue(withRecord, record.id, primary.id, 'A title');
		const resized = resizeColumn(edited, primary.id, 320);
		expect(resized.records[0].values[primary.id]).toBe('A title');
		expect(resized.views.table.columnWidths[primary.id]).toBe(320);
		const corrupted = structuredClone(resized) as any;
		corrupted.fields.push({ ...primary, id: 'second-primary' });
		expect(isCollection(corrupted)).toBe(false);
	});

	it('freezes and hides rows and fields as view state, and keeps the Primary field visible', () => {
		let next = addRecord(addRecord(addRecord(createCollection('Projects', 'projects'))));
		const [first, second, third] = next.records;
		const [primary, status] = next.fields;
		next = setFrozen(setFrozen(next, 'rows', 2), 'columns', 99);
		expect(next.views.table.frozenRows).toBe(2);
		expect(next.views.table.frozenColumns).toBe(next.fields.length);
		next = setHidden(setHidden(next, 'rows', second.id, true), 'columns', status.id, true);
		expect(setHidden(next, 'columns', primary.id, true)).toBe(next);
		expect(next.views.table.hiddenRecords).toEqual([second.id]);
		expect(next.views.table.hiddenFields).toEqual([status.id]);
		expect(isCollection(next)).toBe(true);
		// Removing inside the frozen block keeps the edge on the same row and field.
		const trimmed = deleteField(removeRecord(next, first.id), status.id);
		expect(trimmed.views.table.frozenRows).toBe(1);
		expect(trimmed.views.table.frozenColumns).toBe(trimmed.fields.length);
		expect(trimmed.views.table.hiddenFields).toBeUndefined();
		expect(removeRecord(next, third.id).views.table.frozenRows).toBe(2);
		const shown = showAllHidden(setFrozen(next, 'rows', 0), 'rows');
		expect(shown.views.table.hiddenRecords).toBeUndefined();
		expect('frozenRows' in shown.views.table).toBe(false);
		expect(isCollection({ ...next, views: { table: { ...next.views.table, frozenRows: -1 } } })).toBe(false);
	});

	it('keeps referenced membership and local values independent of its source', () => {
		const collection = createCollection('Research');
		const sourceRef = { app: 'thinking-about', kind: 'entry', id: 'entry-1' };
		let next = addRecord(collection, sourceRef);
		const record = next.records[0];
		next = addField(next, 'Priority', 'text');
		const localField = next.fields.at(-1)!;
		next = setCellValue(next, record.id, localField.id, 'High');
		expect(next.records[0].sourceRef).toEqual(sourceRef);
		expect(next.records[0].values[localField.id]).toBe('High');
		const removed = removeRecord(next, record.id);
		expect(removed.records).toHaveLength(0);
		expect(sourceRef.id).toBe('entry-1');
	});

	it('duplicates membership identity while preserving a referenced source and local values', () => {
		let collection = addRecord(createCollection(), { app: 'write', kind: 'draft', id: 'draft-1' });
		const record = collection.records[0];
		collection = setCellValue(collection, record.id, collection.fields[0].id, 'Note');
		collection = duplicateRecord(collection, record.id);
		expect(collection.records).toHaveLength(2);
		expect(collection.records[1].id).not.toBe(record.id);
		expect(collection.records[1].sourceRef).toEqual(record.sourceRef);
		expect(collection.records[1].values[collection.fields[0].id]).toBe('Note');
	});

	it('stores WoodlesRef relations as local fields and retains cold references', () => {
		let collection = addRecord(createCollection('Projects'));
		const record = collection.records[0];
		collection = addField(collection, 'Source', 'relation');
		const relation = collection.fields.at(-1)!;
		const ref = { app: 'thinking-about', kind: 'entry', id: 'gone-cold' };
		collection = setCellValue(collection, record.id, relation.id, ref);
		expect(collection.records[0].values[relation.id]).toEqual(ref);
		const parsed = JSON.parse(JSON.stringify({ collections: [collection] }));
		expect(isCollectionLibrary(parsed)).toBe(true);
		expect(parsed.collections[0].records[0].values[relation.id]).toEqual(ref);
		expect(setCellValue(collection, record.id, relation.id, 'not-a-reference')).toBe(collection);
	});
});

describe('Collection persistence', () => {
	let storage: MemoryStorage;
	let persistence: ReturnType<typeof createVersionedStorage<CollectionLibrary>>;
	beforeEach(() => {
		storage = new MemoryStorage();
		persistence = createVersionedStorage({ key: 'test.collections', version: 1, storage, fallback: () => ({ collections: [] }), validate: isCollectionLibrary, migrate: (value) => Array.isArray(value) ? { collections: value } : value });
	});

	it('round trips native and referenced records through JSON export/import', () => {
		const collection = addRecord(addRecord(createCollection(), { app: 'thinking-about', kind: 'entry', id: 'e1' }));
		const library = { collections: [collection] };
		const text = persistence.exportText(library);
		const imported = persistence.importText(text);
		expect(imported.ok).toBe(true);
		expect(imported.value).toEqual(library);
	});

	it('migrates a v0 collection list and rejects malformed imported collections', () => {
		const collection = createCollection();
		storage.setItem('test.collections', JSON.stringify({ woodles: 'woodles-persistence', schemaVersion: 0, savedAt: new Date().toISOString(), data: [collection] }));
		const migrated = persistence.load();
		expect(migrated.value.collections).toEqual([collection]);
		expect(migrated.migrated).toBe(true);
		expect(persistence.load().migrated).toBe(false);
		expect(persistence.importText(JSON.stringify({ collections: [{ id: 'bad', fields: [], records: [] }] })).ok).toBe(false);
	});

	it('recovers a corrupt saved library from the last-known-good backup', () => {
		const first = { collections: [createCollection('First')] };
		const second = { collections: [createCollection('Second')] };
		expect(persistence.save(first).ok).toBe(true);
		expect(persistence.save(second).ok).toBe(true);
		storage.setItem('test.collections', '{broken');
		const recovered = persistence.load();
		expect(recovered.source).toBe('backup');
		expect(recovered.value).toEqual(first);
	});
});

describe('Collection store', () => {
	const KEY = 'woodles.data.collections.v1';
	let storage: MemoryStorage;
	let store: ReturnType<typeof createCollectionStore>;
	beforeEach(() => {
		storage = new MemoryStorage();
		store = createCollectionStore(storage);
	});

	function storedTitles(): unknown[] {
		return JSON.parse(storage.getItem(KEY)!).data.collections.map((entry: { title?: unknown }) => entry.title);
	}

	it('sets aside one unreadable Collection and never writes over it', () => {
		const good = createCollection('Reading list');
		const bad = { ...createCollection('Garden beds'), records: [{ id: 'r', values: { nope: 1 }, createdAt: 'x', updatedAt: 'x' }] };
		storage.setItem(KEY, JSON.stringify({ woodles: 'woodles-persistence', schemaVersion: 1, savedAt: new Date().toISOString(), data: { collections: [good, bad] } }));

		const loaded = store.load();
		expect(loaded.collections.map((collection) => collection.title)).toEqual(['Reading list']);
		expect(loaded.quarantined).toBe(1);
		expect(loaded.issue?.message).toMatch(/set aside/);

		expect(store.save(createCollection('New')).ok).toBe(true);
		expect(storedTitles()).toEqual(['Reading list', 'Garden beds', 'New']);
		expect(JSON.parse(storage.getItem(KEY)!).data.collections[1]).toEqual(bad);
	});

	it('writes only its own Collection, so two open copies do not undo each other', () => {
		const first = createCollection('First');
		store.save(first);
		const otherTab = createCollectionStore(storage);
		otherTab.save(createCollection('Made elsewhere'));
		expect(store.save({ ...first, title: 'First, renamed' }).ok).toBe(true);
		expect(storedTitles()).toEqual(['First, renamed', 'Made elsewhere']);

		expect(store.remove(first.id).ok).toBe(true);
		expect(storedTitles()).toEqual(['Made elsewhere']);
	});

	it('refuses to write over a library it cannot read', () => {
		const text = JSON.stringify({ woodles: 'woodles-persistence', schemaVersion: 99, savedAt: new Date().toISOString(), data: { collections: [createCollection('From the future')] } });
		storage.setItem(KEY, text);
		const loaded = store.load();
		expect(loaded.writable).toBe(false);
		expect(loaded.collections).toEqual([]);
		const saved = store.save(createCollection('Would overwrite'));
		expect(saved.ok).toBe(false);
		expect(saved.issue?.message).toMatch(/Nothing was saved/);
		expect(store.remove('anything').ok).toBe(false);
		expect(storage.getItem(KEY)).toBe(text);
	});

	it('refuses to save a Collection that does not validate', () => {
		const collection = createCollection();
		expect(store.save({ ...collection, fields: [] }).ok).toBe(false);
		expect(storage.getItem(KEY)).toBeNull();
	});

	it('imports the readable Collections in a file and skips the rest', () => {
		const good = createCollection('Keep me');
		const text = JSON.stringify({ woodles: 'woodles-persistence', schemaVersion: 1, savedAt: new Date().toISOString(), data: { collections: [{ id: 'bad' }, good] } });
		expect(importCollections(text).collections.map((collection) => collection.title)).toEqual(['Keep me']);
		expect(importCollections(JSON.stringify({ collections: [{ id: 'bad' }] })).collections).toEqual([]);
	});
});

describe('duplicating fields and records', () => {
	it('copies a field right after the original with every value, as a local field', () => {
		let collection = addField(addField(createCollection('T', 'tracker'), 'Amount', 'number'), 'Due', 'date');
		collection = addRecord(addRecord(collection));
		const amount = collection.fields.find((entry) => entry.name === 'Amount')!;
		collection = setCellValue(collection, collection.records[0].id, amount.id, 12);
		const next = duplicateField(collection, amount.id);
		const copy = next.fields.at(-1)!;
		expect(copy).toMatchObject({ name: 'Amount copy', type: 'number', primary: false });
		expect(copy.id).not.toBe(amount.id);
		const order = next.views.table.columnOrder;
		expect(order[order.indexOf(amount.id) + 1]).toBe(copy.id);
		expect(next.records[0].values[copy.id]).toBe(12);
		expect(next.records[1].values[copy.id]).toBeNull();
		expect(next.views.table.columnWidths[copy.id]).toBe(160);
		expect(isCollection(next)).toBe(true);
		expect(duplicateField(collection, 'missing')).toBe(collection);
	});

	it('copies a select field with its options, a Primary field as an ordinary one, and a synced column as local', () => {
		const tracker = addRecord(createCollection('T', 'tracker'));
		const status = tracker.fields[1];
		const withStatus = setCellValue(tracker, tracker.records[0].id, status.id, status.config!.options![1].id);
		const copied = duplicateField(withStatus, status.id);
		expect(copied.fields.at(-1)!.config!.options).toEqual(status.config!.options);
		expect(copied.fields.at(-1)!.config).not.toBe(status.config);
		expect(copied.records[0].values[copied.fields.at(-1)!.id]).toBe(status.config!.options![1].id);
		const primary = duplicateField(tracker, tracker.fields[0].id);
		expect(primary.fields.filter((entry) => entry.primary)).toHaveLength(1);
		expect(isCollection(primary)).toBe(true);
		const synced = createCollection('Apps', 'woodles-apps');
		const local = duplicateField(synced, synced.fields[1].id);
		expect(local.fields.at(-1)!.sourceKey).toBeUndefined();
		expect(isCollection(local)).toBe(true);
	});

	it('keeps the frozen edge where it was when a copy lands inside the frozen block', () => {
		let collection = setFrozen(createCollection('T', 'tracker'), 'columns', 3);
		collection = duplicateField(collection, collection.fields[0].id);
		expect(collection.views.table.frozenColumns).toBe(4);
		collection = setFrozen(addRecord(addRecord(addRecord(collection))), 'rows', 2);
		collection = duplicateRecord(collection, collection.records[0].id);
		expect(collection.views.table.frozenRows).toBe(3);
		expect(isCollection(collection)).toBe(true);
	});

	it('puts a duplicated record directly under the original', () => {
		let collection = addRecord(addRecord(createCollection()));
		const [first, second] = collection.records;
		collection = duplicateRecord(collection, first.id);
		expect(collection.records.map((record) => record.id)[0]).toBe(first.id);
		expect(collection.records[2].id).toBe(second.id);
		expect(collection.records[1].id).not.toBe(first.id);
	});
});

describe('moving and inserting records', () => {
	function rows(count: number) {
		let collection = createCollection('Order');
		const name = collection.fields[0];
		for (let at = 1; at <= count; at++) {
			collection = addRecord(collection);
			collection = setCellValue(collection, collection.records.at(-1)!.id, name.id, `r${at}`);
		}
		const names = (next: typeof collection) => next.records.map((record) => record.values[name.id] ?? '');
		const id = (label: string) => collection.records.find((record) => record.values[name.id] === label)!.id;
		return { collection, names, id };
	}

	it('moves records before or after another, keeping their own order', () => {
		const { collection, names, id } = rows(5);
		expect(names(moveRecords(collection, [id('r4')], id('r2'), 'before'))).toEqual(['r1', 'r4', 'r2', 'r3', 'r5']);
		expect(names(moveRecords(collection, [id('r4'), id('r1')], id('r5'), 'after'))).toEqual(['r2', 'r3', 'r5', 'r1', 'r4']);
	});
	it('leaves the collection alone when nothing would change', () => {
		const { collection, id } = rows(3);
		expect(moveRecords(collection, [id('r2')], id('r2'), 'before')).toBe(collection);
		expect(moveRecords(collection, [id('r2')], id('r3'), 'before')).toBe(collection);
		expect(moveRecords(collection, [id('r2')], 'gone', 'after')).toBe(collection);
	});
	it('keeps the frozen block the same size as records move through it', () => {
		const { collection, names, id } = rows(4);
		const frozen = setFrozen(collection, 'rows', 2);
		const moved = moveRecords(frozen, [id('r4')], id('r1'), 'before');
		expect(names(moved).slice(0, moved.views.table.frozenRows)).toEqual(['r4', 'r1']);
	});
	it('inserts an empty record above or below, growing the frozen block when it lands inside', () => {
		const { collection, names, id } = rows(3);
		expect(names(insertRecord(collection, id('r2'), 'before'))).toEqual(['r1', '', 'r2', 'r3']);
		expect(names(insertRecord(collection, id('r2'), 'after'))).toEqual(['r1', 'r2', '', 'r3']);
		const frozen = setFrozen(collection, 'rows', 2);
		expect(insertRecord(frozen, id('r1'), 'after').views.table.frozenRows).toBe(3);
		expect(insertRecord(frozen, id('r2'), 'after').views.table.frozenRows).toBe(2);
	});
});

import { deleteField, removeRecord, type Collection, type FieldValue } from './collections';

/** Blank text, an unticked box, no choices, no reference: nothing a person put there. A 0 is a value. */
export function isEmptyValue(value: FieldValue | undefined): boolean {
	if (value === null || value === undefined || value === false) return true;
	if (typeof value === 'string') return !value.trim();
	if (Array.isArray(value)) return value.length === 0;
	return false;
}

/**
 * Native records with nothing in any field, hidden fields included, so a value
 * tucked out of view keeps its row. A referenced record is never empty: its
 * source is its content. Only ids in `among` are considered.
 */
export function emptyRecordIds(collection: Collection, among: readonly string[]): string[] {
	const wanted = new Set(among);
	return collection.records
		.filter((record) => wanted.has(record.id) && !record.sourceRef && collection.fields.every((field) => isEmptyValue(record.values[field.id])))
		.map((record) => record.id);
}

/**
 * Fields with no value in any record, hidden records included. The Primary
 * field stays, and a synced field is empty only until its source fills it, so
 * neither is offered. Returned in `among`'s order.
 */
export function emptyFieldIds(collection: Collection, among: readonly string[]): string[] {
	return among.filter((id) => {
		const field = collection.fields.find((entry) => entry.id === id);
		return !!field && !field.primary && !field.sourceKey && collection.records.every((record) => isEmptyValue(record.values[id]));
	});
}

export function removeRecords(collection: Collection, recordIds: readonly string[]): Collection {
	return recordIds.reduce((next, id) => removeRecord(next, id), collection);
}

export function removeFields(collection: Collection, fieldIds: readonly string[]): Collection {
	return fieldIds.reduce((next, id) => deleteField(next, id), collection);
}

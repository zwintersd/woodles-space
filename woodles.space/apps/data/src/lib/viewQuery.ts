import type { CollectionField, CollectionRecord, FieldType, FilterOp, FilterRule, SortRule } from './collections';

/** How a value reads to a person: option labels, a reference's name. Sorting and text filters go by this. */
export type DisplayText = (record: CollectionRecord, field: CollectionField) => string;

type OpInfo = { op: FilterOp; label: string; needsValue: boolean };
const EMPTY_OPS: OpInfo[] = [{ op: 'empty', label: 'is empty', needsValue: false }, { op: 'not-empty', label: 'is not empty', needsValue: false }];
const OPS: Record<FieldType, OpInfo[]> = {
	text: [{ op: 'contains', label: 'contains', needsValue: true }, { op: 'not-contains', label: 'does not contain', needsValue: true }, { op: 'is', label: 'is', needsValue: true }, ...EMPTY_OPS],
	url: [{ op: 'contains', label: 'contains', needsValue: true }, { op: 'not-contains', label: 'does not contain', needsValue: true }, ...EMPTY_OPS],
	number: [{ op: 'eq', label: '=', needsValue: true }, { op: 'ne', label: '≠', needsValue: true }, { op: 'gt', label: '>', needsValue: true }, { op: 'lt', label: '<', needsValue: true }, { op: 'gte', label: '≥', needsValue: true }, { op: 'lte', label: '≤', needsValue: true }, ...EMPTY_OPS],
	date: [{ op: 'is', label: 'is', needsValue: true }, { op: 'before', label: 'is before', needsValue: true }, { op: 'after', label: 'is after', needsValue: true }, ...EMPTY_OPS],
	checkbox: [{ op: 'checked', label: 'is checked', needsValue: false }, { op: 'unchecked', label: 'is not checked', needsValue: false }],
	select: [{ op: 'is', label: 'is', needsValue: true }, { op: 'is-not', label: 'is not', needsValue: true }, ...EMPTY_OPS],
	'multi-select': [{ op: 'has', label: 'has', needsValue: true }, { op: 'has-not', label: 'does not have', needsValue: true }, ...EMPTY_OPS],
	relation: [{ op: 'contains', label: 'contains', needsValue: true }, ...EMPTY_OPS]
};

export function filterOps(field: CollectionField): OpInfo[] { return OPS[field.primary ? 'text' : field.type]; }

export function needsValue(field: CollectionField, op: FilterOp): boolean { return filterOps(field).find((entry) => entry.op === op)?.needsValue ?? false; }

/** A new filter on a field: its first comparison, waiting for a value. */
export function defaultFilter(field: CollectionField): FilterRule {
	const [first] = filterOps(field);
	return { id: `filter-${Math.random().toString(36).slice(2, 10)}`, fieldId: field.id, op: first.op, ...(first.needsValue ? { value: '' } : {}) };
}

/** A rule still being written (no value yet), or one its field's type no longer offers, filters nothing. */
export function isActive(rule: FilterRule, field: CollectionField | undefined): field is CollectionField {
	if (!field || !filterOps(field).some((entry) => entry.op === rule.op)) return false;
	return !needsValue(field, rule.op) || (rule.value ?? '').trim() !== '';
}

function isBlank(record: CollectionRecord, field: CollectionField, text: DisplayText): boolean {
	const value = record.values[field.id];
	if (field.primary || field.type === 'relation') return !text(record, field).trim();
	return value === null || value === undefined || value === '' || value === false || (Array.isArray(value) && !value.length);
}

export function matches(record: CollectionRecord, field: CollectionField, rule: FilterRule, text: DisplayText): boolean {
	const value = record.values[field.id];
	const wanted = (rule.value ?? '').trim();
	switch (rule.op) {
		case 'empty': return isBlank(record, field, text);
		case 'not-empty': return !isBlank(record, field, text);
		case 'checked': return value === true;
		case 'unchecked': return value !== true;
		case 'contains': return text(record, field).toLowerCase().includes(wanted.toLowerCase());
		case 'not-contains': return !text(record, field).toLowerCase().includes(wanted.toLowerCase());
		case 'is':
			if (field.type === 'select' && !field.primary) return value === wanted;
			return text(record, field).trim().toLowerCase() === wanted.toLowerCase();
		case 'is-not': return value !== wanted;
		case 'has': return Array.isArray(value) && value.includes(wanted);
		case 'has-not': return !(Array.isArray(value) && value.includes(wanted));
		case 'before': return typeof value === 'string' && value < wanted;
		case 'after': return typeof value === 'string' && value > wanted;
	}
	if (typeof value !== 'number') return false;
	const number = Number(wanted);
	if (!Number.isFinite(number)) return true;
	switch (rule.op) {
		case 'eq': return value === number;
		case 'ne': return value !== number;
		case 'gt': return value > number;
		case 'lt': return value < number;
		case 'gte': return value >= number;
		case 'lte': return value <= number;
	}
	return true;
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

/** What a value sorts by; null sorts after everything, whichever the direction. */
function sortKey(record: CollectionRecord, field: CollectionField, text: DisplayText): string | number | null {
	if (isBlank(record, field, text)) return field.type === 'checkbox' ? 0 : null;
	const value = record.values[field.id];
	if (field.primary) return text(record, field);
	switch (field.type) {
		case 'number': return typeof value === 'number' ? value : null;
		case 'checkbox': return value === true ? 1 : 0;
		// Options sort in the order the field lists them, which is the order you chose.
		case 'select': { const at = (field.config?.options ?? []).findIndex((entry) => entry.id === value); return at === -1 ? null : at; }
		case 'multi-select': {
			const order = (field.config?.options ?? []).map((entry) => entry.id);
			const places = (Array.isArray(value) ? value : []).map((id) => order.indexOf(id)).filter((at) => at !== -1);
			return places.length ? Math.min(...places) : null;
		}
		default: return text(record, field);
	}
}

export function compare(a: CollectionRecord, b: CollectionRecord, field: CollectionField, direction: SortRule['direction'], text: DisplayText): number {
	const x = sortKey(a, field, text), y = sortKey(b, field, text);
	if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1;
	const order = typeof x === 'number' && typeof y === 'number' ? x - y : collator.compare(String(x), String(y));
	return direction === 'desc' ? -order : order;
}

/**
 * The records a view shows, in its order: those passing every filter, sorted
 * by each rule in turn and then by their place in the Collection. `held` is a
 * record being edited: it is judged by the values it had when editing began,
 * and it stays visible, so it does not jump or vanish under the cursor.
 */
export function queryRecords(
	records: readonly CollectionRecord[],
	fields: readonly CollectionField[],
	view: { sort?: SortRule[]; filters?: FilterRule[] },
	text: DisplayText,
	held?: CollectionRecord | null
): CollectionRecord[] {
	const byId = new Map(fields.map((entry) => [entry.id, entry]));
	const filters = (view.filters ?? []).filter((rule) => isActive(rule, byId.get(rule.fieldId)));
	const sorts = (view.sort ?? []).filter((rule) => byId.has(rule.fieldId));
	const judged = (record: CollectionRecord) => (held && record.id === held.id ? held : record);
	const place = new Map(records.map((record, index) => [record.id, index]));
	const kept = records.filter((record) => (held && record.id === held.id) || filters.every((rule) => matches(record, byId.get(rule.fieldId)!, rule, text)));
	if (!sorts.length) return kept;
	return [...kept].sort((a, b) => {
		for (const rule of sorts) {
			const result = compare(judged(a), judged(b), byId.get(rule.fieldId)!, rule.direction, text);
			if (result) return result;
		}
		return place.get(a.id)! - place.get(b.id)!;
	});
}

export type RecordGroup = {
	/** Stable across edits: an option id (or ids), "checked", the value itself; "" for blank. */
	key: string;
	label: string;
	/** Option ids for select fields, so the header can show their chips. */
	options?: string[];
	records: CollectionRecord[];
};

/** Which group a record falls in; a multi-select groups by the exact set it has, in option order. */
export function groupKey(record: CollectionRecord, field: CollectionField, text: DisplayText): string {
	const value = record.values[field.id];
	if (!field.primary && field.type === 'checkbox') return value === true ? 'checked' : 'unchecked';
	if (isBlank(record, field, text)) return '';
	if (field.primary) return text(record, field).trim().toLowerCase();
	switch (field.type) {
		case 'select': return typeof value === 'string' && (field.config?.options ?? []).some((entry) => entry.id === value) ? value : '';
		case 'multi-select': return groupOptions(field, value).join('|');
		case 'number': return typeof value === 'number' ? String(value) : '';
		case 'date': return typeof value === 'string' ? value : '';
		default: return text(record, field).trim().toLowerCase();
	}
}

function groupOptions(field: CollectionField, value: unknown): string[] {
	const chosen = new Set(Array.isArray(value) ? value : []);
	return (field.config?.options ?? []).map((entry) => entry.id).filter((id) => chosen.has(id));
}

function groupLabel(record: CollectionRecord, field: CollectionField, key: string, text: DisplayText): string {
	if (!field.primary && field.type === 'checkbox') return key === 'checked' ? 'Checked' : 'Not checked';
	if (!key) return `No ${field.name}`;
	return text(record, field).trim();
}

/**
 * Splits records, already filtered and sorted, into groups by one field,
 * keeping their order inside each. Groups run in the field's sort order
 * (options in their set order), blanks last; a held record goes by the
 * values it had when editing began, so it does not jump groups mid-edit.
 */
export function groupRecords(
	records: readonly CollectionRecord[],
	field: CollectionField,
	direction: SortRule['direction'],
	text: DisplayText,
	held?: CollectionRecord | null
): RecordGroup[] {
	const groups = new Map<string, RecordGroup & { first: CollectionRecord }>();
	for (const record of records) {
		const judged = held && record.id === held.id ? held : record;
		const key = groupKey(judged, field, text);
		let group = groups.get(key);
		if (!group) {
			group = { key, label: groupLabel(judged, field, key, text), records: [], first: judged };
			if (key && !field.primary && (field.type === 'select' || field.type === 'multi-select')) group.options = key.split('|');
			groups.set(key, group);
		}
		group.records.push(record);
	}
	const ordered = [...groups.values()];
	const arrival = new Map(ordered.map((group, index) => [group.key, index]));
	ordered.sort((a, b) => {
		if (!a.key !== !b.key && !(field.type === 'checkbox' && !field.primary)) return a.key ? -1 : 1;
		const order = field.type === 'multi-select' && !field.primary ? optionSets(a.key, b.key, field) * (direction === 'desc' ? -1 : 1) : compare(a.first, b.first, field, direction, text);
		return order || arrival.get(a.key)! - arrival.get(b.key)!;
	});
	return ordered.map(({ first: _, ...group }) => group);
}

/** Option sets in option order, the way a dictionary orders words: A, A+B, A+C, B. */
function optionSets(a: string, b: string, field: CollectionField): number {
	const order = (field.config?.options ?? []).map((entry) => entry.id);
	const x = a.split('|').map((id) => order.indexOf(id)), y = b.split('|').map((id) => order.indexOf(id));
	for (let at = 0; at < Math.min(x.length, y.length); at++) if (x[at] !== y[at]) return x[at] - y[at];
	return x.length - y.length;
}

import { createVersionedStorage, type PersistenceIssue, type SaveResult, type StorageLike } from '@woodles/persistence';
type WoodlesRef = { app: string; kind: string; id: string };

export type FieldType = 'text' | 'number' | 'checkbox' | 'date' | 'select' | 'multi-select' | 'url' | 'relation';
export type SelectOption = { id: string; label: string; tint: string };
export type FieldConfig = { options?: SelectOption[]; format?: 'plain' | 'percent' | 'currency' };
export type FieldValue = string | number | boolean | string[] | WoodlesRef | null;
export type CollectionSource =
	| 'woodles-apps'
	| 'bestiary-creatures'
	| 'mycelium-people'
	| 'thinking-about-shelf'
	| 'marginalia-life'
	| 'marginalia-field-notes'
	| 'marginalia-arcade-games'
	| 'marginalia-arcade-primitives'
	| 'marginalia-arcade-copy'
	| 'whiteboard-stack';
/** The Whiteboard Stack a Collection mirrors; the board owns the notes. */
export type StackLink = { boardId: string; stackId: string };
export type CollectionField = {
	id: string;
	name: string;
	type: FieldType;
	primary: boolean;
	config?: FieldConfig;
	/** Source-owned columns are refreshed from their app; ordinary fields stay local. */
	sourceKey?: string;
	createdAt: string;
};
export type CollectionRecord = {
	id: string;
	sourceRef?: WoodlesRef;
	values: Record<string, FieldValue>;
	createdAt: string;
	updatedAt: string;
};
export type SortRule = { fieldId: string; direction: 'asc' | 'desc' };
export type FilterOp =
	| 'contains' | 'not-contains' | 'is' | 'is-not' | 'empty' | 'not-empty'
	| 'eq' | 'ne' | 'gt' | 'lt' | 'gte' | 'lte' | 'before' | 'after' | 'checked' | 'unchecked' | 'has' | 'has-not';
/** One condition; a view shows records meeting all of them. `value` is text, a number as typed, a date, or an option id. */
export type FilterRule = { id: string; fieldId: string; op: FilterOp; value?: string };
/** Records gather under each value of one field; `collapsed` holds the group keys folded shut. */
export type GroupRule = { fieldId: string; direction: 'asc' | 'desc'; collapsed?: string[] };
export type TableViewState = {
	columnOrder: string[];
	columnWidths: Record<string, number>;
	/** Leading entries of `columnOrder` pinned beside the row numbers. */
	frozenColumns?: number;
	/** Leading records pinned under the header. */
	frozenRows?: number;
	/** Ids may outlive their field or record; readers skip the missing ones. */
	hiddenFields?: string[];
	hiddenRecords?: string[];
	/** Applied in order; ties fall back to the Collection's own order. Rules for a deleted field are skipped. */
	sort?: SortRule[];
	filters?: FilterRule[];
	group?: GroupRule;
};
export type Collection = {
	id: string;
	title: string;
	fields: CollectionField[];
	records: CollectionRecord[];
	views: { table: TableViewState };
	createdAt: string;
	updatedAt: string;
	sources?: CollectionSource[];
	/** When a source pull last changed this Collection — not every time one ran. */
	sourceSyncedAt?: string;
	/** Source-backed rows the user removed here; sync must not re-add them. */
	excludedRefs?: WoodlesRef[];
	/** Set on a Collection spawned from a Stack: its rows follow that Stack. */
	stackLink?: StackLink;
};
export type CollectionLibrary = { collections: Collection[] };

const SCHEMA_VERSION = 1;
const STORAGE_KEY = 'woodles.data.collections.v1';
const FIELD_TYPES: FieldType[] = ['text', 'number', 'checkbox', 'date', 'select', 'multi-select', 'url', 'relation'];
const COLLECTION_SOURCES: readonly CollectionSource[] = [
	'woodles-apps',
	'bestiary-creatures', 'marginalia-life', 'marginalia-field-notes',
	'mycelium-people', 'thinking-about-shelf',
	'marginalia-arcade-games', 'marginalia-arcade-primitives', 'marginalia-arcade-copy',
	'whiteboard-stack'
];
/** Pastels options were given before swatches; each maps to the swatch at its index. */
const LEGACY_TINTS = ['#e8dff0', '#f5e5d9', '#e0ece5', '#e5eafa', '#f4ebc9'];

export type OptionShape = 'circle' | 'triangle' | 'square' | 'diamond' | 'star' | 'hex';
/** An option's colors: soft `fill` behind deep `ink` text, `solid` for its mark and `on` for text set on `solid`. The shape tells options apart without color. */
export type OptionSwatch = { fill: string; solid: string; ink: string; on: string; shape: OptionShape };
export const OPTION_SWATCHES: readonly OptionSwatch[] = [
	{ fill: '#e9dcf7', solid: '#6d3fc0', ink: '#4a2a73', on: '#ffffff', shape: 'star' },
	{ fill: '#fde2cf', solid: '#b04a15', ink: '#7a3412', on: '#ffffff', shape: 'hex' },
	{ fill: '#d6efdf', solid: '#23794a', ink: '#1f5132', on: '#ffffff', shape: 'diamond' },
	{ fill: '#dbe6ff', solid: '#2f5bd3', ink: '#1e3a8a', on: '#ffffff', shape: 'square' },
	{ fill: '#fbeeb0', solid: '#d9a900', ink: '#5e4400', on: '#3d2c00', shape: 'triangle' },
	{ fill: '#fbd9e3', solid: '#c22f63', ink: '#7d1d42', on: '#ffffff', shape: 'circle' }
];

/** The tint stored on the option at `index`: a swatch's fill. */
export function optionTint(index: number): string { return OPTION_SWATCHES[index % OPTION_SWATCHES.length].fill; }

/** The swatch an option's stored tint names; an unknown tint falls back to the option's place in the field. */
export function optionSwatch(tint: string, index = 0): OptionSwatch {
	const wanted = tint.toLowerCase();
	const found = OPTION_SWATCHES.find((swatch) => swatch.fill === wanted);
	if (found) return found;
	const legacy = LEGACY_TINTS.indexOf(wanted);
	return OPTION_SWATCHES[(legacy === -1 ? index : legacy) % OPTION_SWATCHES.length];
}

export function isWoodlesRef(value: unknown): value is WoodlesRef {
	if (!isRecord(value)) return false;
	return typeof value.app === 'string' && !!value.app && typeof value.kind === 'string' && !!value.kind && typeof value.id === 'string' && !!value.id;
}

export function isCollection(value: unknown): value is Collection {
	if (!isRecord(value) || typeof value.id !== 'string' || typeof value.title !== 'string' || !Array.isArray(value.fields) || !Array.isArray(value.records)) return false;
	if (!isStamp(value.createdAt) || !isStamp(value.updatedAt)) return false;
	if (value.sources !== undefined && (!Array.isArray(value.sources) || !value.sources.every((source) => COLLECTION_SOURCES.includes(source)))) return false;
	if (value.sourceSyncedAt !== undefined && !isStamp(value.sourceSyncedAt)) return false;
	if (value.excludedRefs !== undefined && (!Array.isArray(value.excludedRefs) || !value.excludedRefs.every(isWoodlesRef))) return false;
	if (value.stackLink !== undefined && !(isRecord(value.stackLink) && typeof value.stackLink.boardId === 'string' && !!value.stackLink.boardId && typeof value.stackLink.stackId === 'string' && !!value.stackLink.stackId)) return false;
	const fields = value.fields as unknown[];
	if (fields.filter((field) => isRecord(field) && field.primary === true).length !== 1 || !fields.every(isCollectionField)) return false;
	if (new Set((fields as CollectionField[]).map((field) => field.id)).size !== fields.length) return false;
	const fieldMap = new Map((fields as CollectionField[]).map((field) => [field.id, field]));
	if (!value.records.every((record) => isCollectionRecord(record, fieldMap)) || new Set((value.records as CollectionRecord[]).map((record) => record.id)).size !== value.records.length) return false;
	if (!isRecord(value.views) || !isRecord(value.views.table)) return false;
	const table = value.views.table;
	if (!isCount(table.frozenColumns) || !isCount(table.frozenRows) || !isIdList(table.hiddenFields) || !isIdList(table.hiddenRecords)) return false;
	if (table.sort !== undefined && !(Array.isArray(table.sort) && table.sort.every((rule) => isRecord(rule) && typeof rule.fieldId === 'string' && (rule.direction === 'asc' || rule.direction === 'desc')))) return false;
	if (table.group !== undefined && !(isRecord(table.group) && typeof table.group.fieldId === 'string' && (table.group.direction === 'asc' || table.group.direction === 'desc') && (table.group.collapsed === undefined || (Array.isArray(table.group.collapsed) && table.group.collapsed.every((key) => typeof key === 'string'))))) return false;
	if (table.filters !== undefined && !(Array.isArray(table.filters) && table.filters.every((rule) => isRecord(rule) && typeof rule.id === 'string' && typeof rule.fieldId === 'string' && typeof rule.op === 'string' && (rule.value === undefined || typeof rule.value === 'string')))) return false;
	return Array.isArray(table.columnOrder) && table.columnOrder.every((id) => fieldMap.has(id)) && isRecord(table.columnWidths) && Object.entries(table.columnWidths).every(([id, width]) => fieldMap.has(id) && typeof width === 'number' && width >= 72 && width <= 640);
}

export function isCollectionLibrary(value: unknown): value is CollectionLibrary {
	return isRecord(value) && Array.isArray(value.collections) && value.collections.every(isCollection) && new Set(value.collections.map((item) => item.id)).size === value.collections.length;
}

function isCollectionField(value: unknown): value is CollectionField {
	if (!isRecord(value) || typeof value.id !== 'string' || !value.id || typeof value.name !== 'string' || !FIELD_TYPES.includes(value.type as FieldType) || typeof value.primary !== 'boolean' || !isStamp(value.createdAt)) return false;
	if (value.primary && value.type !== 'text') return false;
	if (value.config !== undefined && !isFieldConfig(value.config)) return false;
	if (value.sourceKey !== undefined && (typeof value.sourceKey !== 'string' || !value.sourceKey)) return false;
	return true;
}

function isFieldConfig(value: unknown): value is FieldConfig {
	if (!isRecord(value)) return false;
	if (value.format !== undefined && !['plain', 'percent', 'currency'].includes(String(value.format))) return false;
	if (value.options !== undefined && (!Array.isArray(value.options) || !value.options.every((option) => isRecord(option) && typeof option.id === 'string' && typeof option.label === 'string' && typeof option.tint === 'string'))) return false;
	return true;
}

	function isCollectionRecord(value: unknown, fields: Map<string, CollectionField>): value is CollectionRecord {
	if (!isRecord(value)) return false;
	if (typeof value.id !== 'string' || !isStamp(value.createdAt) || !isStamp(value.updatedAt) || !isRecord(value.values)) return false;
	if (value.sourceRef !== undefined && !isWoodlesRef(value.sourceRef)) return false;
	return Object.entries(value.values).every(([id, entry]) => {
		const field = fields.get(id);
		return !!field && isFieldValue(field, entry);
	});
}

function isFieldValue(field: CollectionField, value: unknown): boolean {
	if (value === null) return field.type !== 'checkbox' && field.type !== 'multi-select';
	switch (field.type) {
		case 'text': case 'url': case 'date': return typeof value === 'string';
		case 'number': return typeof value === 'number' && Number.isFinite(value);
		case 'checkbox': return typeof value === 'boolean';
		case 'select': return typeof value === 'string';
		case 'multi-select': return Array.isArray(value) && value.every((entry) => typeof entry === 'string');
		case 'relation': return isWoodlesRef(value);
	}
}

function isRecord(value: unknown): value is Record<string, any> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function isCount(value: unknown): boolean { return value === undefined || (Number.isInteger(value) && (value as number) >= 0); }
function isIdList(value: unknown): boolean { return value === undefined || (Array.isArray(value) && value.every((id) => typeof id === 'string')); }
function isStamp(value: unknown): value is string { return typeof value === 'string' && !Number.isNaN(Date.parse(value)); }
function makeId(prefix: string): string { return `${prefix}-${crypto.randomUUID()}`; }
function now(): string { return new Date().toISOString(); }
export function cloneJson<T>(value: T): T { return JSON.parse(JSON.stringify(value)) as T; }

function field(id: string, name: string, type: FieldType, primary = false, options?: string[]): CollectionField {
	const createdAt = now();
	return { id, name, type, primary, createdAt, ...(options ? { config: { options: options.map((label, index) => ({ id: makeId('opt'), label, tint: optionTint(index) })) } } : {}) };
}

export type CollectionTemplate =
	| 'blank' | 'tracker' | 'media' | 'projects' | 'research' | 'living-world'
	| 'arcade-games' | 'arcade-primitives' | 'arcade-copy' | 'woodles-apps' | 'mycelium-people' | 'thinking-about';

/** How each template is offered, and what a new Collection from it is called. */
export const COLLECTION_TEMPLATES: readonly { id: CollectionTemplate; name: string; detail: string; title: string; group: 'quick' | 'lists' | 'connected' }[] = [
	{ id: 'blank', name: 'Blank', detail: 'A Primary field, ready for records', title: 'Untitled collection', group: 'quick' },
	{ id: 'tracker', name: 'Simple tracker', detail: 'Name, status, and notes', title: 'Untitled collection', group: 'quick' },
	{ id: 'media', name: 'Media', detail: 'Title, medium, progress, rating, and more', title: 'Untitled collection', group: 'lists' },
	{ id: 'projects', name: 'Projects', detail: 'Status, priority, due date, and links', title: 'Untitled collection', group: 'lists' },
	{ id: 'research', name: 'Research / sources', detail: 'Sources, URLs, notes, and links', title: 'Untitled collection', group: 'lists' },
	{ id: 'living-world', name: 'Bestiary + Marginalia', detail: 'Pull creatures, discovered life, and field notes into one live table', title: 'Bestiary + Marginalia', group: 'connected' },
	{ id: 'mycelium-people', name: 'Mycelium people', detail: 'Contact details from Mycelium, with room for your own notes', title: 'Mycelium people', group: 'connected' },
	{ id: 'thinking-about', name: 'Thinking About', detail: 'What you are reading, playing, and watching, with room for your own notes', title: 'Thinking About', group: 'connected' },
	{ id: 'arcade-games', name: 'Arcade games', detail: 'Track game concepts, loops, mastery, and implementation links', title: 'Marginalia Arcade games', group: 'connected' },
	{ id: 'arcade-primitives', name: 'Arcade primitives', detail: 'Map shared code, game-local patterns, and reuse boundaries', title: 'Marginalia Arcade primitives', group: 'connected' },
	{ id: 'arcade-copy', name: 'Arcade copy desk', detail: 'Review current card copy and keep proposed wording beside its source', title: 'Marginalia Arcade copy', group: 'connected' },
	{ id: 'woodles-apps', name: 'Woodles app inventory', detail: 'Current app status, routes, build details, and addressable data from the repo manifest', title: 'Woodles app inventory', group: 'connected' }
];
const TEMPLATE_FIELDS: Record<CollectionTemplate, Array<[string, FieldType, string[]?, string?]>> = {
	blank: [['Name', 'text']],
	tracker: [['Name', 'text'], ['Status', 'select', ['Not started', 'In progress', 'Done']], ['Notes', 'text']],
	media: [['Title', 'text'], ['Medium', 'select', ['Book', 'Game', 'Film', 'Music']], ['Status', 'select', ['Want to try', 'In progress', 'Finished']], ['Rating', 'number'], ['Started', 'date'], ['Finished', 'date'], ['Favorite', 'checkbox'], ['Related', 'relation'], ['Notes', 'text']],
	projects: [['Project', 'text'], ['Status', 'select', ['Not started', 'In progress', 'Done']], ['Priority', 'select', ['Low', 'Medium', 'High']], ['Due', 'date'], ['Related', 'relation']],
	research: [['Source', 'text'], ['URL', 'url'], ['Status', 'select', ['To read', 'Reading', 'Read']], ['Notes', 'text'], ['Related', 'relation']],
	'living-world': [['Name', 'text', undefined, 'name'], ['Source', 'text', undefined, 'source'], ['Kind', 'text', undefined, 'kind'], ['Category', 'text', undefined, 'category'], ['Domain', 'text', undefined, 'domain'], ['Stage', 'text', undefined, 'stage'], ['Details', 'text', undefined, 'details'], ['Updated', 'text', undefined, 'updated'], ['My notes', 'text']],
	'mycelium-people': [
		['Name', 'text', undefined, 'name'], ['Pronouns', 'text', undefined, 'pronouns'],
		['Role', 'text', undefined, 'role'], ['Organization', 'text', undefined, 'organization'],
		['Email', 'text', undefined, 'emails'], ['Phone', 'text', undefined, 'phones'], ['Links', 'text', undefined, 'links'],
		['Location', 'text', undefined, 'location'], ['Birthday', 'text', undefined, 'birthday'], ['Tags', 'text', undefined, 'tags'],
		['Contact notes', 'text', undefined, 'notes'], ['Favorite', 'text', undefined, 'favorite'],
		['Updated', 'text', undefined, 'updated'], ['My notes', 'text']
	],
	'thinking-about': [
		['Title', 'text', undefined, 'name'], ['Column', 'text', undefined, 'column'], ['Section', 'text', undefined, 'section'],
		['Last sitting', 'text', undefined, 'lastSession'], ['My notes', 'text']
	],
	'arcade-games': [
		['Name', 'text', undefined, 'name'], ['Status', 'text', undefined, 'status'], ['Pitch', 'text', undefined, 'pitch'],
		['Tags', 'text', undefined, 'tags'], ['Core loop', 'text', undefined, 'coreLoop'], ['Mastery', 'text', undefined, 'mastery'],
		['Roadmap note', 'text', undefined, 'roadmapNote'], ['Implementation path', 'text', undefined, 'sourcePath'],
		['Design notes', 'text'], ['Next experiment', 'text'], ['My notes', 'text']
	],
	'arcade-primitives': [
		['Name', 'text', undefined, 'name'], ['Category', 'text', undefined, 'category'], ['Reuse status', 'text', undefined, 'status'],
		['Summary', 'text', undefined, 'summary'], ['API / exports', 'text', undefined, 'api'], ['Used by', 'text', undefined, 'consumers'],
		['Source path', 'text', undefined, 'sourcePath'], ['Reuse boundary', 'text', undefined, 'boundary'],
		['Example game', 'text', undefined, 'exampleGame'], ['Next extraction', 'text'], ['My notes', 'text']
	],
	'arcade-copy': [
		['Name', 'text', undefined, 'name'], ['Game', 'text', undefined, 'game'], ['Placement', 'text', undefined, 'placement'],
		['Status', 'text', undefined, 'status'], ['Current title', 'text', undefined, 'title'], ['Current tagline', 'text', undefined, 'text'],
		['Source path', 'text', undefined, 'sourcePath'], ['Proposed title', 'text'], ['Proposed tagline', 'text'], ['Review notes', 'text']
	],
	'woodles-apps': [
		['App', 'text', undefined, 'name'], ['Status', 'text', undefined, 'status'], ['Route', 'text', undefined, 'route'],
		['Build type', 'text', undefined, 'kind'], ['Source directory', 'text', undefined, 'sourceDir'], ['Output directory', 'text', undefined, 'outputDir'],
		['Package', 'text', undefined, 'packageName'], ['Addressable data', 'text', undefined, 'addressableBy'], ['My notes', 'text']
	]
};

const TEMPLATE_SOURCES: Partial<Record<CollectionTemplate, CollectionSource[]>> = {
	'living-world': ['bestiary-creatures', 'marginalia-life', 'marginalia-field-notes'],
	'mycelium-people': ['mycelium-people'],
	'thinking-about': ['thinking-about-shelf'],
	'arcade-games': ['marginalia-arcade-games'],
	'arcade-primitives': ['marginalia-arcade-primitives'],
	'arcade-copy': ['marginalia-arcade-copy'],
	'woodles-apps': ['woodles-apps']
};

export function createCollection(title = 'Untitled collection', template: CollectionTemplate = 'blank'): Collection {
	const stamp = now();
	const fields = TEMPLATE_FIELDS[template].map(([name, type, options, sourceKey], index) => ({ ...field(index === 0 ? makeId('field-primary') : makeId('field'), name, type, index === 0, options), ...(sourceKey ? { sourceKey } : {}) }));
	return {
		id: makeId('collection'), title: title.trim() || 'Untitled collection', fields, records: [],
		views: { table: { columnOrder: fields.map((entry) => entry.id), columnWidths: Object.fromEntries(fields.map((entry) => [entry.id, entry.primary ? 240 : 160])) } },
		createdAt: stamp, updatedAt: stamp, ...(TEMPLATE_SOURCES[template] ? { sources: [...TEMPLATE_SOURCES[template]!] } : {})
	};
}

export function createRecord(collection: Collection, sourceRef?: WoodlesRef): CollectionRecord {
	const stamp = now();
	const values = Object.fromEntries(collection.fields.map((entry) => [entry.id, entry.type === 'checkbox' ? false : entry.type === 'multi-select' ? [] : null])) as Record<string, FieldValue>;
	return { id: makeId('record'), ...(sourceRef ? { sourceRef: { ...sourceRef } } : {}), values, createdAt: stamp, updatedAt: stamp };
}

export function addRecord(collection: Collection, sourceRef?: WoodlesRef): Collection {
	const record = createRecord(collection, sourceRef);
	const excludedRefs = sourceRef ? (collection.excludedRefs ?? []).filter((ref) => ref.app !== sourceRef.app || ref.kind !== sourceRef.kind || ref.id !== sourceRef.id) : collection.excludedRefs;
	return { ...collection, records: [...collection.records, record], ...(excludedRefs ? { excludedRefs } : {}), updatedAt: now() };
}

/** A select field starts with the `options` given, which may be none: new ones are added from a cell or the field panel. */
export function addField(collection: Collection, name: string, type: FieldType, options: string[] = []): Collection {
	const labels = [...new Set(options.map((label) => label.trim()).filter(Boolean))];
	const entry = field(makeId('field'), name.trim() || 'New field', type, false, type === 'select' || type === 'multi-select' ? labels : undefined);
	return {
		...collection, fields: [...collection.fields, entry],
		records: collection.records.map((record) => ({ ...record, values: { ...record.values, [entry.id]: entry.type === 'checkbox' ? false : entry.type === 'multi-select' ? [] : null } })),
		views: { table: { ...collection.views.table, columnOrder: [...collection.views.table.columnOrder, entry.id], columnWidths: { ...collection.views.table.columnWidths, [entry.id]: 160 } } },
		updatedAt: now()
	};
}

/** Adds an option to a select field; a blank label becomes the next free "Option N". */
export function addOption(collection: Collection, fieldId: string, label = ''): { collection: Collection; option: SelectOption | null } {
	const target = collection.fields.find((entry) => entry.id === fieldId);
	if (!target || (target.type !== 'select' && target.type !== 'multi-select')) return { collection, option: null };
	const known = target.config?.options ?? [];
	const taken = new Set(known.map((entry) => entry.label.trim().toLowerCase()));
	let name = label.trim();
	for (let n = known.length + 1; !name || taken.has(name.toLowerCase()); n += 1) name = `Option ${n}`;
	const option: SelectOption = { id: makeId('opt'), label: name, tint: optionTint(known.length) };
	const fields = collection.fields.map((entry) => entry.id === fieldId ? { ...entry, config: { ...entry.config, options: [...known, option] } } : entry);
	return { collection: { ...collection, fields, updatedAt: now() }, option };
}

/** Takes an option off a select field and out of every record that chose it. */
export function removeOption(collection: Collection, fieldId: string, optionId: string): { collection: Collection; cleared: number } {
	const target = collection.fields.find((entry) => entry.id === fieldId);
	if (!target || !target.config?.options?.some((entry) => entry.id === optionId)) return { collection, cleared: 0 };
	let cleared = 0;
	const records = collection.records.map((record) => {
		const value = record.values[fieldId];
		const next = Array.isArray(value) && value.includes(optionId) ? value.filter((entry) => entry !== optionId) : value === optionId ? null : undefined;
		if (next === undefined) return record;
		cleared += 1;
		return { ...record, values: { ...record.values, [fieldId]: next }, updatedAt: now() };
	});
	const fields = collection.fields.map((entry) => entry.id === fieldId ? { ...entry, config: { ...entry.config, options: (entry.config?.options ?? []).filter((item) => item.id !== optionId) } } : entry);
	return { collection: { ...collection, fields, records, updatedAt: now() }, cleared };
}

/** Moves an option one place up (-1) or down (1); its place is its 1–9 key. */
export function moveOption(collection: Collection, fieldId: string, optionId: string, by: -1 | 1): Collection {
	const target = collection.fields.find((entry) => entry.id === fieldId);
	const options = [...(target?.config?.options ?? [])];
	const at = options.findIndex((entry) => entry.id === optionId);
	if (!target || at === -1 || at + by < 0 || at + by >= options.length) return collection;
	[options[at], options[at + by]] = [options[at + by], options[at]];
	return { ...collection, fields: collection.fields.map((entry) => entry.id === fieldId ? { ...entry, config: { ...entry.config, options } } : entry), updatedAt: now() };
}

/** Gives an option the next swatch along, wrapping round. */
export function cycleOptionTint(collection: Collection, fieldId: string, optionId: string): Collection {
	const target = collection.fields.find((entry) => entry.id === fieldId);
	const options = target?.config?.options ?? [];
	const at = options.findIndex((entry) => entry.id === optionId);
	if (!target || at === -1) return collection;
	const current = OPTION_SWATCHES.indexOf(optionSwatch(options[at].tint, at));
	const tint = OPTION_SWATCHES[(current + 1) % OPTION_SWATCHES.length].fill;
	return { ...collection, fields: collection.fields.map((entry) => entry.id === fieldId ? { ...entry, config: { ...entry.config, options: options.map((item) => item.id === optionId ? { ...item, tint } : item) } } : entry), updatedAt: now() };
}

/** Sets how a number field shows its values; plain is the default and is not stored. */
export function setNumberFormat(collection: Collection, fieldId: string, format: 'plain' | 'percent' | 'currency'): Collection {
	const target = collection.fields.find((entry) => entry.id === fieldId);
	if (!target || target.type !== 'number' || (target.config?.format ?? 'plain') === format) return collection;
	const { format: _, ...rest } = target.config ?? {};
	const config = format === 'plain' ? rest : { ...rest, format };
	const next: CollectionField = { ...target, config };
	if (!Object.keys(config).length) delete next.config;
	return { ...collection, fields: collection.fields.map((entry) => entry.id === fieldId ? next : entry), updatedAt: now() };
}

export function renameField(collection: Collection, fieldId: string, name: string): Collection {
	return { ...collection, fields: collection.fields.map((entry) => entry.id === fieldId ? { ...entry, name: name.trim() || entry.name } : entry), updatedAt: now() };
}

export function deleteField(collection: Collection, fieldId: string): Collection {
	if (collection.fields.find((entry) => entry.id === fieldId)?.primary) return collection;
	const fields = collection.fields.filter((entry) => entry.id !== fieldId);
	return {
		...collection, fields,
		records: collection.records.map((record) => { const values = { ...record.values }; delete values[fieldId]; return { ...record, values }; }),
		views: { table: withoutView({
			...collection.views.table,
			columnOrder: collection.views.table.columnOrder.filter((id) => id !== fieldId),
			columnWidths: Object.fromEntries(Object.entries(collection.views.table.columnWidths).filter(([id]) => id !== fieldId)),
			frozenColumns: frozenAfterRemoval(collection.views.table.frozenColumns, collection.views.table.columnOrder.indexOf(fieldId)),
			hiddenFields: collection.views.table.hiddenFields?.filter((id) => id !== fieldId),
			group: collection.views.table.group?.fieldId === fieldId ? undefined : collection.views.table.group
		}) },
		updatedAt: now()
	};
}

export function setCellValue(collection: Collection, recordId: string, fieldId: string, value: FieldValue): Collection {
	const target = collection.fields.find((entry) => entry.id === fieldId);
	if (!target || target.sourceKey || !isFieldValue(target, value)) return collection;
	return {
		...collection, records: collection.records.map((record) => record.id === recordId ? { ...record, values: { ...record.values, [fieldId]: value }, updatedAt: now() } : record), updatedAt: now()
	};
}

export function removeRecord(collection: Collection, recordId: string): Collection {
	const removed = collection.records.find((record) => record.id === recordId);
	const excludedRefs = removed?.sourceRef
		? [...(collection.excludedRefs ?? []).filter((ref) => ref.app !== removed.sourceRef?.app || ref.kind !== removed.sourceRef?.kind || ref.id !== removed.sourceRef?.id), { ...removed.sourceRef }]
		: collection.excludedRefs;
	const table = collection.views.table;
	const views = { table: withoutView({
		...table,
		frozenRows: frozenAfterRemoval(table.frozenRows, collection.records.findIndex((record) => record.id === recordId)),
		hiddenRecords: table.hiddenRecords?.filter((id) => id !== recordId)
	}) };
	return { ...collection, records: collection.records.filter((record) => record.id !== recordId), views, ...(excludedRefs ? { excludedRefs } : {}), updatedAt: now() };
}

/** Removing something inside the frozen block shrinks it, so the edge stays put. */
function frozenAfterRemoval(count: number | undefined, index: number): number | undefined {
	return count && index !== -1 && index < count ? count - 1 : count;
}

/** Drops empty view settings, so an untouched view saves as it always has. */
function withoutView(table: TableViewState): TableViewState {
	const next = { ...table };
	if (!next.frozenColumns) delete next.frozenColumns;
	if (!next.frozenRows) delete next.frozenRows;
	if (!next.hiddenFields?.length) delete next.hiddenFields;
	if (!next.hiddenRecords?.length) delete next.hiddenRecords;
	if (!next.sort?.length) delete next.sort;
	if (!next.filters?.length) delete next.filters;
	if (!next.group) delete next.group;
	else if (!next.group.collapsed?.length) { const { collapsed: _, ...group } = next.group; next.group = group; }
	return next;
}

export type TableAxis = 'rows' | 'columns';

/** Freezes everything up to and including `count` leading rows or columns; 0 unfreezes. */
export function setFrozen(collection: Collection, axis: TableAxis, count: number): Collection {
	const limit = axis === 'rows' ? collection.records.length : collection.views.table.columnOrder.length;
	const next = Math.max(0, Math.min(limit, Math.floor(count)));
	const key = axis === 'rows' ? 'frozenRows' : 'frozenColumns';
	if ((collection.views.table[key] ?? 0) === next) return collection;
	return { ...collection, views: { table: withoutView({ ...collection.views.table, [key]: next }) }, updatedAt: now() };
}

/** The Primary field names each record, so it is never hidden. */
export function setHidden(collection: Collection, axis: TableAxis, id: string, hidden: boolean): Collection {
	const exists = axis === 'rows' ? collection.records.some((record) => record.id === id) : collection.fields.some((entry) => entry.id === id && !entry.primary);
	if (!exists) return collection;
	const key = axis === 'rows' ? 'hiddenRecords' : 'hiddenFields';
	const current = collection.views.table[key] ?? [];
	if (current.includes(id) === hidden) return collection;
	const ids = hidden ? [...current, id] : current.filter((entry) => entry !== id);
	return { ...collection, views: { table: withoutView({ ...collection.views.table, [key]: ids }) }, updatedAt: now() };
}

export function setSort(collection: Collection, sort: SortRule[]): Collection {
	return { ...collection, views: { table: withoutView({ ...collection.views.table, sort: sort.slice(0, 3) }) }, updatedAt: now() };
}

export function setGroup(collection: Collection, group: GroupRule | null): Collection {
	return { ...collection, views: { table: withoutView({ ...collection.views.table, group: group ?? undefined }) }, updatedAt: now() };
}

export function setFilters(collection: Collection, filters: FilterRule[]): Collection {
	return { ...collection, views: { table: withoutView({ ...collection.views.table, filters }) }, updatedAt: now() };
}

export function showAllHidden(collection: Collection, axis: TableAxis): Collection {
	const key = axis === 'rows' ? 'hiddenRecords' : 'hiddenFields';
	if (!collection.views.table[key]?.length) return collection;
	return { ...collection, views: { table: withoutView({ ...collection.views.table, [key]: [] }) }, updatedAt: now() };
}

/**
 * Moves records, keeping their own order, to just before or after `targetId`.
 * The frozen block keeps its size, so what moves into it is frozen and what
 * moves out of it is not.
 */
export function moveRecords(collection: Collection, ids: readonly string[], targetId: string, side: 'before' | 'after'): Collection {
	const moving = new Set(ids);
	if (moving.has(targetId)) return collection;
	const moved = collection.records.filter((record) => moving.has(record.id));
	const rest = collection.records.filter((record) => !moving.has(record.id));
	const at = rest.findIndex((record) => record.id === targetId);
	if (!moved.length || at === -1) return collection;
	const place = side === 'before' ? at : at + 1;
	const records = [...rest.slice(0, place), ...moved, ...rest.slice(place)];
	if (records.every((record, index) => record === collection.records[index])) return collection;
	return { ...collection, records, updatedAt: now() };
}

/** A new, empty record just above or below another; it joins the frozen rows if it lands inside them. */
export function insertRecord(collection: Collection, targetId: string, side: 'before' | 'after'): Collection {
	const target = collection.records.findIndex((record) => record.id === targetId);
	if (target === -1) return collection;
	const record = createRecord(collection);
	const at = side === 'before' ? target : target + 1;
	const table = collection.views.table;
	const views = table.frozenRows && at < table.frozenRows ? { table: { ...table, frozenRows: table.frozenRows + 1 } } : collection.views;
	return { ...collection, records: [...collection.records.slice(0, at), record, ...collection.records.slice(at)], views, updatedAt: now() };
}

export function duplicateRecord(collection: Collection, recordId: string): Collection {
	const source = collection.records.find((record) => record.id === recordId);
	if (!source) return collection;
	const stamp = now();
	const copy: CollectionRecord = { ...source, id: makeId('record'), values: cloneJson(source.values), createdAt: stamp, updatedAt: stamp };
	// The copy sits right under the original, and joins the frozen rows if it lands inside them.
	const at = collection.records.indexOf(source) + 1;
	const table = collection.views.table;
	const views = table.frozenRows && at < table.frozenRows ? { table: { ...table, frozenRows: table.frozenRows + 1 } } : collection.views;
	return { ...collection, records: [...collection.records.slice(0, at), copy, ...collection.records.slice(at)], views, updatedAt: stamp };
}

/**
 * A copy of a field, right after the original, with every record's value
 * copied. The Primary field and synced columns copy as ordinary local fields,
 * so the copy is yours to edit. Returns the same Collection for an unknown id.
 */
export function duplicateField(collection: Collection, fieldId: string): Collection {
	const source = collection.fields.find((entry) => entry.id === fieldId);
	if (!source) return collection;
	const { sourceKey: _synced, ...rest } = source;
	const copy: CollectionField = { ...rest, id: makeId('field'), name: `${source.name} copy`, primary: false, createdAt: now(), ...(source.config ? { config: cloneJson(source.config) } : {}) };
	const table = collection.views.table;
	const at = table.columnOrder.indexOf(fieldId) + 1;
	const columnOrder = [...table.columnOrder.slice(0, at), copy.id, ...table.columnOrder.slice(at)];
	return {
		...collection, fields: [...collection.fields, copy],
		records: collection.records.map((record) => ({ ...record, values: { ...record.values, [copy.id]: cloneJson(record.values[fieldId] ?? null) } })),
		// A copy inserted inside the frozen block joins it, so the edge stays where it was.
		views: { table: { ...table, columnOrder, columnWidths: { ...table.columnWidths, [copy.id]: table.columnWidths[fieldId] ?? 160 }, ...(table.frozenColumns && at < table.frozenColumns ? { frozenColumns: table.frozenColumns + 1 } : {}) } },
		updatedAt: now()
	};
}

export function resizeColumn(collection: Collection, fieldId: string, width: number): Collection {
	if (!collection.fields.some((entry) => entry.id === fieldId)) return collection;
	return { ...collection, views: { table: { ...collection.views.table, columnWidths: { ...collection.views.table.columnWidths, [fieldId]: Math.max(72, Math.min(640, width)) } } }, updatedAt: now() };
}

export function reorderColumns(collection: Collection, order: string[]): Collection {
	if (order.length !== collection.fields.length || new Set(order).size !== order.length || order.some((id) => !collection.fields.some((entry) => entry.id === id))) return collection;
	return { ...collection, views: { table: { ...collection.views.table, columnOrder: [...order] } } };
}

function migrateLibrary(value: unknown, fromVersion: number): unknown {
	if (fromVersion !== 0) throw new Error('Unsupported Collection library version');
	if (Array.isArray(value)) return { collections: value };
	if (isRecord(value) && Array.isArray(value.collections)) return value;
	return { collections: [] };
}

/**
 * What storage holds: every Collection as it was saved, readable or not.
 * Validation happens per Collection (see `readLibrary`), so one bad value sets
 * aside one Collection instead of hiding — and then overwriting — them all.
 */
type StoredLibrary = { collections: unknown[] };

function isStoredLibrary(value: unknown): value is StoredLibrary {
	return isRecord(value) && Array.isArray(value.collections);
}

function storedId(value: unknown): string | null {
	return isRecord(value) && typeof value.id === 'string' ? value.id : null;
}

/** What a Stack member looks like to a Collection; Whiteboard's items satisfy it structurally. */
export type StackSourceItem = { id: string; type: string; title?: string; body?: string; text?: string; cardIds?: string[] };
export type StackRow = { ref: WoodlesRef; name: string; notes: string };

/** A Stack's Cards and Slips in the Stack's order, as the rows a Collection shows. */
export function stackRows(items: readonly StackSourceItem[], stackId: string): { title: string; rows: StackRow[] } | null {
	const stack = items.find((item) => item.id === stackId && item.type === 'stack');
	if (!stack) return null;
	const rows = (stack.cardIds ?? []).flatMap((id): StackRow[] => {
		const member = items.find((item) => item.id === id);
		if (member?.type === 'card') return [{ ref: { app: 'whiteboard', kind: 'card', id }, name: member.title || member.body || '', notes: member.title ? member.body ?? '' : '' }];
		if (member?.type === 'slip') return [{ ref: { app: 'whiteboard', kind: 'slip', id }, name: member.text ?? '', notes: '' }];
		return [];
	});
	return { title: stack.title?.trim() ?? '', rows };
}

/** A Collection whose Name and Notes columns belong to a Stack. Rows arrive with `mirrorStack`. */
export function createStackCollection(title: string, link: StackLink): Collection {
	const base = createCollection(title);
	const primary = { ...base.fields[0], sourceKey: 'name' };
	const notes: CollectionField = { ...field(makeId('field'), 'Notes', 'text'), sourceKey: 'notes' };
	const fields = [primary, notes];
	return {
		...base, fields,
		views: { table: { columnOrder: fields.map((entry) => entry.id), columnWidths: Object.fromEntries(fields.map((entry) => [entry.id, entry.primary ? 240 : 320])) } },
		sources: ['whiteboard-stack'], stackLink: { ...link }
	};
}

function sameRef(a: WoodlesRef, b: WoodlesRef): boolean { return a.app === b.app && a.kind === b.kind && a.id === b.id; }

/**
 * Makes a Collection's Stack-owned rows match the Stack: new notes appear,
 * edited ones update, ones taken out of the Stack go, and the order is the
 * Stack's. Columns you added and rows you made here are left alone (local
 * rows sit after the Stack's). A row removed here stays removed, as with any
 * connected source. Nothing changing returns the same Collection.
 */
export function mirrorStack(collection: Collection, rows: readonly StackRow[], syncedAt = now()): Collection {
	const sourceFields = collection.fields.filter((entry) => entry.sourceKey);
	const mine = (record: CollectionRecord) => record.sourceRef?.app === 'whiteboard';
	const existing = new Map(collection.records.filter(mine).map((record) => [record.sourceRef!.id, record]));
	const excluded = collection.excludedRefs ?? [];
	let changed = false;
	const mirrored = rows.filter((row) => !excluded.some((ref) => sameRef(ref, row.ref))).map((row) => {
		const found = existing.get(row.ref.id);
		const incoming: Record<string, string> = { name: row.name, notes: row.notes };
		if (!found) {
			changed = true;
			const record = createRecord(collection, row.ref);
			for (const entry of sourceFields) record.values[entry.id] = incoming[entry.sourceKey!] ?? '';
			return record;
		}
		const values = { ...found.values };
		let touched = false;
		for (const entry of sourceFields) {
			const value = incoming[entry.sourceKey!] ?? '';
			if (values[entry.id] !== value) { values[entry.id] = value; touched = true; }
		}
		if (!touched) return found;
		changed = true;
		return { ...found, values, updatedAt: syncedAt };
	});
	const local = collection.records.filter((record) => !mine(record));
	const records = [...mirrored, ...local];
	if (!changed && records.length === collection.records.length && records.every((record, index) => record === collection.records[index])) return collection;
	return { ...collection, records, sourceSyncedAt: syncedAt, updatedAt: syncedAt };
}

export type CollectionLoad = {
	/** Readable Collections, first of each id. */
	collections: Collection[];
	/** Saved Collections that failed validation; kept in storage untouched. */
	quarantined: number;
	issue: PersistenceIssue | null;
	/** False when the library itself could not be read; writes are refused. */
	writable: boolean;
};

function readLibrary(persistence: ReturnType<typeof createVersionedStorage<StoredLibrary>>): CollectionLoad & { stored: unknown[] } {
	const loaded = persistence.load();
	// Primary and backup both unreadable — a newer schema, or corruption. What
	// is there may still be someone's work, so nothing may be written over it.
	const writable = !(loaded.source === 'fallback' && loaded.issue);
	const stored = loaded.value.collections;
	const seen = new Set<string>();
	const collections: Collection[] = [];
	for (const entry of stored) {
		if (!isCollection(entry) || seen.has(entry.id)) continue;
		seen.add(entry.id);
		collections.push(entry);
	}
	const quarantined = stored.length - collections.length;
	const setAside: PersistenceIssue | null = quarantined
		? { kind: 'validation', message: `${quarantined === 1 ? 'One Collection' : `${quarantined} Collections`} could not be read on this device and ${quarantined === 1 ? 'was' : 'were'} set aside unchanged.` }
		: null;
	return { stored, collections, quarantined, writable, issue: loaded.issue ?? setAside };
}

function refused(issue: PersistenceIssue | null): SaveResult {
	return {
		ok: false, savedAt: null, bytes: 0,
		issue: { kind: 'write', message: `${issue?.message ?? 'The Collection library could not be read.'} Nothing was saved, so it stays as it was.` }
	};
}

/** Every write reads the library fresh and touches only its own Collection. */
export function createCollectionStore(storage?: StorageLike | null) {
	const persistence = createVersionedStorage<StoredLibrary>({
		key: STORAGE_KEY, version: SCHEMA_VERSION, fallback: () => ({ collections: [] }), validate: isStoredLibrary, migrate: migrateLibrary,
		...(storage !== undefined ? { storage } : {})
	});

	function load(): CollectionLoad {
		const { collections, quarantined, issue, writable } = readLibrary(persistence);
		return { collections, quarantined, issue, writable };
	}

	function save(collection: Collection): SaveResult {
		if (!isCollection(collection)) return { ok: false, savedAt: null, bytes: 0, issue: { kind: 'validation', message: 'Refused to save a Collection that does not match the expected shape.' } };
		const { stored, writable, issue } = readLibrary(persistence);
		if (!writable) return refused(issue);
		const index = stored.findIndex((entry) => storedId(entry) === collection.id);
		const collections = index === -1 ? [...stored, collection] : stored.map((entry, at) => at === index ? collection : entry);
		return persistence.save({ collections });
	}

	function remove(id: string): SaveResult {
		const { stored, writable, issue } = readLibrary(persistence);
		if (!writable) return refused(issue);
		return persistence.save({ collections: stored.filter((entry) => storedId(entry) !== id) });
	}

	return { load, save, remove, exportText: (collections: Collection[]) => persistence.exportText({ collections }) };
}

export const collectionStore = createCollectionStore();

const transientImportStorage = {
	values: new Map<string, string>(),
	getItem(key: string) { return this.values.get(key) ?? null; },
	setItem(key: string, value: string) { this.values.set(key, value); },
	removeItem(key: string) { this.values.delete(key); }
};
const collectionImportStorage = createVersionedStorage<StoredLibrary>({
	key: 'woodles.data.import.transient', version: SCHEMA_VERSION, fallback: () => ({ collections: [] }), validate: isStoredLibrary, migrate: migrateLibrary, storage: transientImportStorage
});

export function loadCollections(): CollectionLoad { return collectionStore.load(); }
export function saveCollection(collection: Collection): SaveResult { return collectionStore.save(collection); }
export function removeCollection(id: string): SaveResult { return collectionStore.remove(id); }
export function exportCollections(collections: Collection[]): string { return collectionStore.exportText(collections); }
/** The readable Collections in an exported file; unreadable ones are skipped. */
export function importCollections(text: string): { collections: Collection[]; issue: PersistenceIssue | null } {
	const result = collectionImportStorage.importText(text);
	if (!result.ok || !result.value) return { collections: [], issue: result.issue };
	const collections = result.value.collections.filter(isCollection);
	return { collections, issue: collections.length ? null : { kind: 'validation', message: 'This file contains no readable Collections.' } };
}
export type { PersistenceIssue };

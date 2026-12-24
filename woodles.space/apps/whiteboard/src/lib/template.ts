/**
 * Board templates: a description of *what is on a board*, small enough to hand
 * to an agent to fill in and paste back.
 *
 * It is deliberately not the board's own document. Ids, coordinates, paint
 * order, timestamps and two-way stack membership are Whiteboard's business —
 * a template says what things there are and what holds what, and the app works
 * out the rest.
 *
 * A template only ever adds. The same words copied *for editing* also carry
 * each thing's id, and a reply that keeps them is a revision: see revision.ts,
 * which works out what would change and waits to be told which of it to do.
 */

import { boundsForItem, conferStackStatuses, stackContentHeight, STACK_GAP, STACK_INSET } from './geometry';
import { isLayout, LAYOUTS, layOut, type Layout } from './layouts';
import { frameContains, itemLabel } from './navigation';
import { MAX_KIND, MAX_SOURCE, setProperty } from './properties';
import {
	createCard,
	createConnector,
	createFrame,
	createImage,
	createLabel,
	createLettering,
	createSlip,
	createStack,
	isStackBehavior,
	isStackColumns,
	isStackMember,
	isTint,
	MAX_STATUS,
	makeId,
	nextZ,
	normalizeLabelName,
	now,
	STACK_BEHAVIORS,
	TINTS,
	type CardItem,
	type Label,
	type StackBehavior,
	type StackItem,
	type Tint,
	type WhiteboardDocument,
	type WhiteboardItem
} from './model';

export const TEMPLATE_MARKER = 'template/1';

export const MAX_TEMPLATE_ITEMS = 200;
const MAX_TITLE = 200;
const MAX_TEXT = 10_000;
const MAX_DEPTH = 4;
const MAX_LABEL = 32;

/** What ties an entry to something already on the board. */
type Tie = {
	/** Names this entry within one reading: the item's id, or `new-1` and on. */
	key: string;
	/** The id of the item this is about; absent for something new. */
	target?: string;
	/** The item has changed, or gone, since it was copied. */
	stale?: boolean;
	remove?: boolean;
	/** The fields the reply mentions. One it leaves out is one it leaves alone. */
	given?: string[];
};

type Said = Tie & {
	ref?: string;
	status?: string;
	kind?: string;
	source?: string;
	color?: Tint;
	labels?: string[];
};

export type TemplateCard = Said & { type: 'card'; title: string; body: string };
export type TemplateSlip = Said & { type: 'slip'; text: string };
export type TemplateLettering = Said & { type: 'lettering'; text: string };
/** `slot` numbers the pictures in reading order; it is how an upload finds its place. */
export type TemplateImage = Said & { type: 'image'; slot: number; ask: string; caption: string };
export type TemplateStack = Said & {
	type: 'stack';
	title: string;
	behavior: StackBehavior;
	columns?: number;
	cards: (TemplateCard | TemplateSlip)[];
};
export type TemplateFrame = Said & { type: 'frame'; title: string; layout?: Layout; items: TemplateEntry[] };
/** Only ever one that is already there: a board id means nothing to an agent. */
export type TemplatePortal = Said & { type: 'portal'; title: string };
export type TemplateEntry = TemplateCard | TemplateSlip | TemplateLettering | TemplateImage | TemplateStack | TemplateFrame | TemplatePortal;
/** Each end is a ref, or the id of something on the board. */
export type TemplateConnector = Tie & { from: string; to: string; label: string };

export type Template = {
	title: string;
	/** How the top level is set out; absent, the connectors decide. */
	layout?: Layout;
	entries: TemplateEntry[];
	connectors: TemplateConnector[];
	images: TemplateImage[];
};

/** `problems` is everything that was left out or changed, said in plain words. */
export type ParsedTemplate = { template: Template; problems: string[] };

export type FilledImage = { assetId: string; name: string; aspectRatio: number };

// ── Reading ─────────────────────────────────────────────────────────────

/** Cheap enough to ask of every paste. */
export function looksLikeTemplate(text: string): boolean {
	return /["“]whiteboard["”]\s*:\s*["“]template\//.test(text);
}

/**
 * The JSON object carrying the marker, out of whatever surrounds it: agents
 * wrap answers in code fences and pleasantries.
 */
function extractObject(text: string): Record<string, unknown> | null {
	for (let start = text.indexOf('{'); start !== -1; start = text.indexOf('{', start + 1)) {
		const end = closingBrace(text, start);
		if (end === -1) continue;
		try {
			const value: unknown = JSON.parse(text.slice(start, end + 1));
			if (isRecord(value) && typeof value.whiteboard === 'string') return value;
		} catch {
			// Not this brace; the next one may be.
		}
	}
	return null;
}

function closingBrace(text: string, start: number): number {
	let depth = 0;
	let quoted = false;
	for (let index = start; index < text.length; index++) {
		const char = text[index];
		if (quoted) {
			if (char === '\\') index++;
			else if (char === '"') quoted = false;
		} else if (char === '"') quoted = true;
		else if (char === '{') depth++;
		else if (char === '}' && --depth === 0) return index;
	}
	return -1;
}

/**
 * Null when the text is not a template at all, so it can be captured as usual.
 * Given the board, ids in the text are matched to the things they came from.
 */
export function parseTemplate(text: string, document?: WhiteboardDocument): ParsedTemplate | null {
	if (!looksLikeTemplate(text)) return null;
	const empty: Template = { title: '', entries: [], connectors: [], images: [] };
	const raw = extractObject(text);
	if (!raw) return { template: empty, problems: ['The template is not valid JSON. Check for a missing bracket, a trailing comma or curly quotes.'] };
	if (raw.whiteboard !== TEMPLATE_MARKER) return { template: empty, problems: [`This Whiteboard reads "${TEMPLATE_MARKER}", not "${String(raw.whiteboard)}".`] };
	if (!Array.isArray(raw.items)) return { template: empty, problems: ['The template has no "items" list.'] };

	const problems: string[] = [];
	const template: Template = { ...empty, title: line(raw.title), entries: [], connectors: [], images: [] };
	const refs = new Set<string>();
	let count = 0;
	let overflowed = false;
	let made = 0;
	const layoutIn = (value: Record<string, unknown>): { layout?: Layout } => {
		if (isLayout(value.layout)) return { layout: value.layout };
		if (value.layout) problems.push(`Unknown layout "${String(value.layout)}"; the choices are ${LAYOUTS.join(', ')}.`);
		return {};
	};
	Object.assign(template, layoutIn(raw));
	const claimed = new Set<string>();
	const stampOf = document ? stamper(document) : null;

	/** Null when the entry has nothing to say: a second mention, or removing what is gone. */
	function tie(value: Record<string, unknown>): Tie | null {
		const id = line(value.id);
		const found = id && document ? resolveId(document, id) : null;
		if (found) {
			if (claimed.has(found.item.id)) {
				problems.push(`“${itemLabel(found.item)}” is in the reply twice; used the first.`);
				return null;
			}
			claimed.add(found.item.id);
			return {
				key: found.item.id, target: found.item.id, given: Object.keys(value).filter((field) => usable(field, value[field])),
				...(found.stamp && found.stamp !== stampOf!(found.item) ? { stale: true } : {}),
				...(value.remove === true ? { remove: true } : {})
			};
		}
		if (value.remove === true) return null;
		return { key: `new-${++made}`, ...(id && document && id.includes(STAMP_MARK) ? { stale: true } : {}) };
	}

	function read(value: unknown, depth: number, inStack: boolean): TemplateEntry | null {
		if (!isRecord(value)) {
			problems.push('Skipped an item that is not an object.');
			return null;
		}
		const tied = tie(value);
		if (!tied) return null;
		const existing = tied.target ? document!.items.find((item) => item.id === tied.target)! : null;
		// Inside a stack a note with no type is a card, the usual case.
		let type: string = typeof value.type === 'string' ? value.type : existing?.type ?? (inStack ? 'card' : '');
		if (existing && type !== existing.type && !(existing.type === 'slip' && type === 'card')) {
			problems.push(`“${itemLabel(existing)}” is a ${existing.type} and cannot become a ${type}.`);
			type = existing.type;
		}
		if (type === 'connector') {
			const from = line(value.from) || (existing?.type === 'connector' ? existing.fromId : '');
			const to = line(value.to) || (existing?.type === 'connector' ? existing.toId : '');
			if (from && to && !inStack) template.connectors.push({ ...tied, from, to, label: clip(line(value.label), MAX_KIND, 'A connector label', problems) });
			else problems.push('Skipped a connector without a "from" and a "to".');
			return null;
		}
		if (type === 'portal' && !existing) {
			problems.push('Skipped a portal: doors to other boards are made on the board.');
			return null;
		}
		if (!['card', 'slip', 'lettering', 'image', 'frame', 'stack', 'portal'].includes(type)) {
			problems.push(`Skipped an item of unknown type "${type || '(none)'}".`);
			return null;
		}
		if (inStack && type !== 'card' && type !== 'slip') {
			problems.push(`A stack holds cards and slips; skipped a ${type} inside one.`);
			return null;
		}
		if (!existing && count >= MAX_TEMPLATE_ITEMS) {
			overflowed = true;
			return null;
		}
		if (!existing) count++;

		const said: Said = { ...tied, ...readSaid(value, problems) };
		// An id from some other board is still a name for things here to point at.
		if (!said.ref && !existing && line(value.id)) said.ref = bareId(line(value.id));
		if (said.ref) {
			if (refs.has(said.ref)) {
				problems.push(`Two items use the ref "${said.ref}"; connectors will reach the first.`);
				delete said.ref;
			} else refs.add(said.ref);
		}
		// Words that are already on the board are never too long to stay there.
		const title = existing ? flat(value.title) : line(value.title, 'A title', problems);
		const text = (raw: unknown) => (existing ? asText(raw) : clip(asText(raw), MAX_TEXT, 'Some text', problems));

		switch (type) {
			case 'card':
				return { ...said, type, title, body: text(value.body) };
			case 'slip':
			case 'lettering':
				return { ...said, type, text: text(value.text) };
			case 'portal':
				return { ...said, type, title };
			case 'image': {
				const caption = existing ? flat(value.caption) : line(value.caption, 'A caption', problems);
				const image: TemplateImage = { ...said, type, slot: existing ? -1 : template.images.length, ask: line(value.ask) || line(value.name) || 'A picture', caption };
				if (!existing) template.images.push(image);
				return image;
			}
			case 'stack': {
				const behavior = isStackBehavior(value.behavior) ? value.behavior : 'plain';
				if (value.behavior !== undefined && !isStackBehavior(value.behavior)) problems.push(`Unknown stack behavior "${String(value.behavior)}"; used plain.`);
				const cards = Array.isArray(value.cards) ? value.cards : [];
				return {
					...said, type, title, behavior,
					...(isStackColumns(value.columns) ? { columns: value.columns } : {}),
					cards: cards.map((card) => read(card, depth + 1, true)).filter((card): card is TemplateCard | TemplateSlip => card !== null)
				};
			}
			default: {
				let children = Array.isArray(value.items) ? value.items : [];
				if (depth >= MAX_DEPTH && children.length) {
					problems.push('Frames are nested too deeply; the innermost contents were skipped.');
					children = [];
				}
				return {
					...said, type: 'frame', title, ...layoutIn(value),
					items: children.map((child) => read(child, depth + 1, false)).filter((child): child is TemplateEntry => child !== null)
				};
			}
		}
	}

	template.entries = raw.items.map((item) => read(item, 0, false)).filter((entry): entry is TemplateEntry => entry !== null);

	const end = (name: string) => {
		if (refs.has(name)) return name;
		const found = document && resolveId(document, name);
		if (found) return found.item.id;
		return refs.has(bareId(name)) ? bareId(name) : null;
	};
	template.connectors = template.connectors.filter((connector) => {
		const from = end(connector.from);
		const to = end(connector.to);
		const ok = connector.remove || (from && to && from !== to);
		if (from && to) Object.assign(connector, { from, to });
		if (!ok) problems.push(`Skipped a connector from "${connector.from}" to "${connector.to}": both ends need to be different, existing refs.`);
		return ok;
	});
	if (overflowed) problems.push(`Only the first ${MAX_TEMPLATE_ITEMS} items are added.`);
	return { template, problems };
}

/** A field that cannot be read is one the reply left out, never one it emptied. */
function usable(field: string, value: unknown): boolean {
	if (field === 'color' || field === 'tint') return !value || isTint(value);
	if (field === 'behavior') return isStackBehavior(value);
	if (field === 'layout') return isLayout(value);
	if (field === 'columns') return !value || isStackColumns(value);
	if (['labels', 'cards', 'items'].includes(field)) return Array.isArray(value);
	return value === null || typeof value === 'string' || typeof value === 'number';
}

function readSaid(value: Record<string, unknown>, problems: string[]): Omit<Said, 'key'> {
	const said: Omit<Said, 'key'> = {};
	const ref = line(value.ref);
	if (ref) said.ref = ref;
	for (const [key, limit] of [['status', MAX_STATUS], ['kind', MAX_KIND], ['source', MAX_SOURCE]] as const) {
		const text = clip(flat(value[key]), limit, `A ${key}`, problems);
		if (text) said[key] = text;
	}
	const color = value.color ?? value.tint;
	if (isTint(color)) said.color = color;
	else if (color) problems.push(`Unknown colour "${String(color)}"; the choices are ${TINTS.join(', ')}.`);
	if (Array.isArray(value.labels)) {
		const labels = value.labels.map((label) => normalizeLabelName(clip(flat(label).replace(/^#+/, ''), MAX_LABEL, 'A label', problems))).filter(Boolean);
		if (labels.length) said.labels = labels;
	}
	return said;
}

function asText(value: unknown): string {
	if (typeof value === 'number') return String(value);
	return typeof value === 'string' ? value : '';
}

/** On one line, however it was written. */
export function flat(value: unknown): string {
	return asText(value).replace(/\s+/g, ' ').trim();
}

/** Nothing is cut short without saying so. */
function clip(text: string, limit: number, what: string, problems: string[]): string {
	if (text.length <= limit) return text;
	problems.push(`${what} was cut to ${limit} characters: “${text.slice(0, 40)}…”`);
	return text.slice(0, limit).trimEnd();
}

function line(value: unknown, what = '', problems: string[] = []): string {
	return clip(flat(value), MAX_TITLE, what, problems);
}

// ── Ids ─────────────────────────────────────────────────────────────────

/** Separates an id from the stamp of what the thing said when it was copied. */
const STAMP_MARK = '~';
const SHORT_ID = 8;

const bareId = (name: string) => name.split(STAMP_MARK)[0];

/** Long ids cost an agent attention, so only as much as tells one item from the rest. */
function shortId(document: WhiteboardDocument, item: WhiteboardItem): string {
	const short = item.id.slice(0, item.id.indexOf('-') + 1 + SHORT_ID);
	const alone = document.items.every((other) => other.id === item.id || !other.id.startsWith(short));
	return alone && short.length > SHORT_ID ? short : item.id;
}

function resolveId(document: WhiteboardDocument, name: string): { item: WhiteboardItem; stamp: string } | null {
	const id = bareId(name);
	const stamp = name.slice(id.length + 1);
	const exact = document.items.find((item) => item.id === id);
	if (exact) return { item: exact, stamp };
	// Short of a whole short id, a match would be a coincidence.
	if (id.length < id.indexOf('-') + 1 + SHORT_ID || !id.includes('-')) return null;
	const found = document.items.filter((item) => item.id.startsWith(id));
	return found.length === 1 ? { item: found[0], stamp } : null;
}

/**
 * The stack or the smallest frame an item sits in. Frames hold things by where
 * they are, so this is worked out rather than looked up.
 */
export function homeOf(document: WhiteboardDocument, item: WhiteboardItem): string | null {
	if (item.type === 'connector') return null;
	if (isStackMember(item) && item.stackId) return item.stackId;
	const inner = boundsForItem(document.items, item);
	const around = document.items.filter((frame) => frame.type === 'frame' && frame.id !== item.id && frameContains(frame, inner) &&
		// A frame can only hold a smaller one, or two of a size would hold each other.
		(item.type !== 'frame' || frame.width * frame.height > inner.width * inner.height));
	return around.sort((a, b) => a.width * a.height - b.width * b.height)[0]?.id ?? null;
}

/** A short print of what an item says and what holds it, to notice an edit made while an agent was working. */
function stamper(document: WhiteboardDocument): (item: WhiteboardItem) => string {
	const names = new Map(document.labels.map((label) => [label.id, label.name]));
	return (item) => {
		const properties = item.properties ?? {};
		const said = JSON.stringify([
			properties.status, properties.kind, properties.source, properties.tint, (properties.labelIds ?? []).map((id) => names.get(id)),
			'title' in item ? item.title : '', 'body' in item ? item.body : '', 'text' in item ? item.text : '', 'caption' in item ? item.caption : '',
			item.type === 'frame' ? item.tint : '',
			item.type === 'stack' ? [item.behavior, item.columns, item.cardIds] : '',
			item.type === 'connector' ? [item.fromId, item.toId] : homeOf(document, item)
		]);
		let hash = 0x811c9dc5;
		for (let index = 0; index < said.length; index++) hash = Math.imul(hash ^ said.charCodeAt(index), 0x01000193);
		return (hash >>> 0).toString(36);
	};
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// ── Building ────────────────────────────────────────────────────────────

export const GAP = 24;
/** What a card wears around its text: padding, title and the chip row under it. */
const CARD_CHROME = 104;
const CARD_KIND = 16;
/** A card's side padding and border; a checklist's tick takes more. */
const CARD_SIDES = 38;
export const TICK_INSET = 24;

/** What a slip and lettering wear around theirs. */
const SLIP_CHROME = { width: 26, height: 28 };
const LETTERING_CHROME = 24;
const CAPTION = 28;

/** The height a text takes at this width. The page measures with its real fonts. */
export type MeasureText = (text: string, width: number, kind: 'card' | 'slip' | 'lettering') => number;

export const estimateText: MeasureText = (text, width, kind) =>
	kind === 'lettering' ? lines(text, Math.floor(width / 16)) * 42 : kind === 'slip' ? lines(text, Math.floor(width / 8)) * 22 : lines(text, Math.floor(width / 8)) * 24;
export const FRAME_PADDING = 24;
export const FRAME_HEADER = 56;
const ROW_LIMIT = 4;

/** A laid-out entry: its items sit relative to its own top-left corner. */
export type Block = { items: WhiteboardItem[]; width: number; height: number };

export type Build = {
	images: ReadonlyMap<number, FilledImage>;
	refs: Map<string, string>;
	labels: Label[];
	added: Label[];
	z: number;
	measure: MeasureText;
	/** What is drawn between things, which is what decides where they go. */
	lines: TemplateConnector[];
	/** The id each new thing was given, by its entry's key. */
	made: Map<string, string>;
	/** Something already on the board that is moving here, or null when it stays put. */
	carry?: (target: string) => Block | null;
};

export function startBuild(document: WhiteboardDocument, template: Template, images: ReadonlyMap<number, FilledImage>, measure: MeasureText): Build {
	const lines = template.connectors.filter((connector) => !connector.remove);
	return { images, refs: new Map(), labels: [...document.labels], added: [], z: nextZ(document.items), measure, lines, made: new Map() };
}

export type BuiltTemplate = {
	/** The new items only, placed with their top-left corner at (0, 0). */
	items: WhiteboardItem[];
	/** Labels the board did not have yet. */
	labels: Label[];
	width: number;
	height: number;
};

/** A picture nobody supplied keeps its place as a card saying what was wanted. */
export function buildTemplate(document: WhiteboardDocument, template: Template, images: ReadonlyMap<number, FilledImage> = new Map(), measure: MeasureText = estimateText): BuiltTemplate {
	const build = startBuild(document, template, images, measure);
	const laid = setOut(layoutAll(template.entries, build), build, template.layout);
	const connectors = template.connectors.flatMap((connector) => {
		const from = build.refs.get(connector.from);
		const to = build.refs.get(connector.to);
		if (!from || !to) return [];
		const made = createConnector(from, to, build.z++);
		return [connector.label ? setProperty(made, 'kind', connector.label) : made];
	});
	let items = conferStackStatuses([...laid.items, ...connectors]);

	// One group, so the whole arrival can be picked up and put somewhere else.
	const loose = items.filter((item) => item.type !== 'connector' && !(isStackMember(item) && item.stackId));
	if (loose.length > 1) {
		const groupId = makeId('group');
		const grouped = new Set(loose.map((item) => item.id));
		items = items.map((item) => (grouped.has(item.id) ? { ...item, groupId } : item));
	}
	return { items, labels: build.added, width: laid.width, height: laid.height };
}

/** The lines between these blocks, each end lifted to whichever block it is somewhere inside. */
export function linesBetween(blocks: Block[], build: Pick<Build, 'lines' | 'refs'>) {
	const owner = new Map(blocks.flatMap((block, index) => block.items.map((item) => [item.id, index] as const)));
	const end = (name: string) => owner.get(build.refs.get(name) ?? name);
	return build.lines.flatMap(({ from: a, to: b, label }) => {
		const [from, to] = [end(a), end(b)];
		return from === undefined || to === undefined || from === to ? [] : [{ from, to, label }];
	});
}

/** Sets blocks beside each other as one. */
export function setOut(blocks: Block[], build: Build, layout?: Layout): Block {
	const laid = layOut(blocks, linesBetween(blocks, build), layout, GAP);
	return {
		items: blocks.flatMap((block, index) => block.items.map((item) => shift(item, Math.round(laid.at[index].x), Math.round(laid.at[index].y)))),
		width: Math.ceil(laid.width), height: Math.ceil(laid.height)
	};
}

export function shift(item: WhiteboardItem, x: number, y: number): WhiteboardItem {
	if (item.type === 'connector') return item;
	const moved = { ...item, x: item.x + x, y: item.y + y };
	if (isStackMember(moved) && moved.freePosition) moved.freePosition = { x: moved.freePosition.x + x, y: moved.freePosition.y + y };
	return moved;
}

/** A rough count of the lines a piece of text will wrap to. */
function lines(text: string, perLine: number): number {
	return text.split('\n').reduce((sum, row) => sum + Math.max(1, Math.ceil(row.length / perLine)), 0);
}

function dress(item: WhiteboardItem, said: Said, build: Build): WhiteboardItem {
	if (said.ref) build.refs.set(said.ref, item.id);
	build.made.set(said.key, item.id);
	let dressed = item;
	for (const key of ['status', 'kind', 'source'] as const) {
		if (said[key]) dressed = setProperty(dressed, key, said[key]);
	}
	if (said.color) dressed = setProperty(dressed, 'tint', said.color);
	if (said.labels) {
		dressed = { ...dressed, properties: { ...dressed.properties, labelIds: labelIdsFor(said.labels, build) } };
	}
	return dressed;
}

/** The board's own labels where the names match, and new ones where they do not. */
export function labelIdsFor(names: string[], build: Pick<Build, 'labels' | 'added'>): string[] {
	const ids = names.map((name) => {
		let label = build.labels.find((candidate) => candidate.name.toLowerCase() === name.toLowerCase());
		if (!label) {
			label = createLabel(name, TINTS[build.labels.length % TINTS.length]);
			build.labels.push(label);
			build.added.push(label);
		}
		return label.id;
	});
	return [...new Set(ids)];
}

/** Tall enough that the text is never cut off above the chips. */
export function fitCard(card: CardItem, build: Pick<Build, 'measure'>, inset = 0): CardItem {
	if (!card.body) return card;
	const text = build.measure(card.body, card.width - CARD_SIDES - inset, 'card');
	return { ...card, height: Math.max(card.height, Math.ceil(text) + CARD_CHROME) };
}

function single(item: WhiteboardItem): Block {
	return { items: [item], width: item.width, height: item.height };
}

export function layoutAll(entries: TemplateEntry[], build: Build, inset = 0): Block[] {
	return entries.map((entry) => layout(entry, build, inset)).filter((block): block is Block => block !== null);
}

function layout(entry: TemplateEntry, build: Build, inset = 0): Block | null {
	if (entry.target) return build.carry?.(entry.target) ?? null;
	switch (entry.type) {
		case 'portal':
			return null;
		case 'card': {
			const card = fitCard({ ...createCard(0, 0, build.z++), title: entry.title, body: entry.body }, build, inset);
			if (entry.kind) card.height += CARD_KIND;
			return single(dress(card, entry, build));
		}
		case 'slip': {
			const slip = { ...createSlip(0, 0, build.z++), text: entry.text };
			slip.height = Math.max(slip.height, build.measure(entry.text, slip.width - SLIP_CHROME.width - inset, 'slip') + SLIP_CHROME.height);
			return single(dress(slip, entry, build));
		}
		case 'lettering': {
			const lettering = { ...createLettering(0, 0, build.z++), text: entry.text };
			lettering.height = Math.max(lettering.height, build.measure(entry.text, lettering.width - LETTERING_CHROME, 'lettering') + LETTERING_CHROME);
			return single(dress(lettering, entry, build));
		}
		case 'image': {
			const filled = build.images.get(entry.slot);
			if (!filled) {
				const card = { ...createCard(0, 0, build.z++), title: 'Picture wanted', body: [entry.ask, entry.caption].filter(Boolean).join('\n\n') };
				return single(dress(fitCard(card, build, inset), entry, build));
			}
			const image = createImage(0, 0, filled.assetId, filled.name, filled.aspectRatio, build.z++);
			if (entry.caption) {
				image.caption = entry.caption;
				image.height += CAPTION;
			}
			return single(dress(image, entry, build));
		}
		case 'stack': {
			const made = createStack(0, 0, build.z++);
			const stack = dress({
				...made,
				title: entry.title || made.title,
				...(entry.behavior === 'plain' ? {} : { behavior: entry.behavior }),
				...(entry.columns ? { columns: entry.columns } : {})
			}, entry, build) as StackItem;
			const cards = layoutAll(entry.cards, build, entry.behavior === 'checklist' ? TICK_INSET : 0).map((block) => {
				const member = block.items[0];
				return { ...member, x: STACK_INSET, y: STACK_GAP, stackId: stack.id, freePosition: { x: STACK_INSET, y: STACK_GAP } } as WhiteboardItem;
			});
			const filled: StackItem = { ...stack, cardIds: cards.map((card) => card.id) };
			if (cards.length) filled.height = 120;
			const items = [filled, ...cards];
			const bounds = boundsForItem(items, filled);
			const height = cards.length ? stackContentHeight(items, filled) : filled.height;
			return { items: [{ ...filled, width: bounds.width, height }, ...cards], width: bounds.width, height };
		}
		case 'frame': {
			const inner = setOut(layoutAll(entry.items, build), build, entry.layout);
			const frame = createFrame(0, 0, inner.width + FRAME_PADDING * 2, inner.height + FRAME_HEADER + FRAME_PADDING, 1);
			const titled = dress({ ...frame, title: entry.title || frame.title }, entry, build);
			return {
				items: [titled, ...inner.items.map((item) => shift(item, FRAME_PADDING, FRAME_HEADER))],
				width: titled.width,
				height: titled.height
			};
		}
	}
}

// ── Writing ─────────────────────────────────────────────────────────────

const GUIDE = `Fill in this Whiteboard template and reply with the JSON only, in one code block.
The text in it shows what belongs in each place: replace it with your own. Add or remove items as the content needs.

Item types:
- card: "title", "body"
- slip: "text" (a short note)
- lettering: "text" (a large heading)
- image: "ask" (describe the picture; the person uploads it), "caption"
- stack: "title", "behavior" (${STACK_BEHAVIORS.join(', ')}), "columns" (1-6, optional), "cards" (cards and slips)
- frame: "title", "items" (anything above, or more frames)
- connector: "from" and "to" (the "ref" of two items), "label" (optional)

A frame, and the template itself, may have a "layout" for what is directly in it: flow (left to right along the connectors), tree (top down along them), timeline (one row, in order), columns or grid. Without one, connected things flow and the rest is a grid.

Any item may also have "ref", "status", "kind", "source", "labels" (a list) and "color" (${TINTS.join(', ')}).
Do not add positions, sizes or ids: Whiteboard does the layout.`;

const EDIT_GUIDE = `This is part of a Whiteboard, copied out to be edited. Make the changes you were asked for and reply with JSON only, in one code block, in the same shape.

- Keep "whiteboard" as it is, and keep the "id" of anything you change: it is how the change finds its place.
- You may leave out whatever you are not changing, whole items or single fields. Leaving something out never deletes it.
- To empty a field, give it as "" (or [] for labels). To delete an item, give its "id" and "remove": true.
- To add something, write it without an "id", inside the frame or stack it belongs in.
- To move something, write it, with its id, inside the other frame or stack. To take it out, write it at the top level and keep the frame or stack it left in the reply.
- The order of "cards" is the order in the stack.
- In a stack with "behavior": "status" a card's status is the stack's title; move the card to change it. In a "checklist", the status "Done" ticks a card.

Item types:
- card: "title", "body"
- slip: "text" (a short note); give it "type": "card" to turn it into one
- lettering: "text" (a large heading)
- image: "caption". A new one also needs "ask" (describe the picture; the person uploads it)
- stack: "title", "behavior" (${STACK_BEHAVIORS.join(', ')}), "columns" (1-6, optional), "cards" (cards and slips)
- frame: "title", "items" (anything above, or more frames)
- portal: "title" (a door to another board; you cannot add one)
- connector: "from" and "to" (each an "id", or the "ref" of something new), "label"

A frame may have a "layout" (${LAYOUTS.join(', ')}); giving one to a frame that is already there sets its contents out again. Flow runs left to right along the connectors, tree runs top down.

Any item may also have "ref", "status", "kind", "source", "labels" (a list) and "color" (${TINTS.join(', ')}).
Do not add positions or sizes: Whiteboard does the layout.`;

const BLANK = {
	whiteboard: TEMPLATE_MARKER,
	title: 'What this is',
	items: [
		{ type: 'frame', title: 'A section', items: [
			{ type: 'card', ref: 'idea', title: 'A card', body: 'A few sentences.' },
			{ type: 'image', ref: 'picture', ask: 'A photo of the thing', caption: '' }
		] },
		{ type: 'stack', title: 'A list', behavior: 'checklist', cards: [{ title: 'First' }, { title: 'Second' }] },
		{ type: 'connector', from: 'picture', to: 'idea' }
	]
};

function instructions(template: unknown, guide = GUIDE): string {
	return `${guide}\n\n\`\`\`json\n${JSON.stringify(template, null, 2)}\n\`\`\``;
}

export function blankTemplate(): string {
	return instructions(BLANK);
}

/**
 * The chosen things as a template an agent can fill. A chosen frame brings
 * what is inside it, and a chosen stack its cards. Portals have no place in a
 * template, since a board id means nothing to anyone else.
 *
 * For editing, everything keeps its id, portals included, and the words around
 * it ask for changes to these things rather than for new ones like them.
 */
export function templateFromSelection(document: WhiteboardDocument, ids: string[], editing = false): string {
	const chosen = new Set(ids);
	const at = new Map(document.items.map((item) => [item.id, boundsForItem(document.items, item)]));
	const frames = document.items.filter((item) => item.type === 'frame');
	for (const frame of frames) {
		if (!chosen.has(frame.id)) continue;
		for (const item of document.items) {
			if (item.type !== 'connector' && item.id !== frame.id && frameContains(at.get(frame.id)!, at.get(item.id)!)) chosen.add(item.id);
		}
	}
	for (const item of document.items) if (item.type === 'stack' && chosen.has(item.id)) item.cardIds.forEach((id) => chosen.add(id));

	const picked = document.items.filter((item) =>
		chosen.has(item.id) && item.type !== 'connector' && (editing || item.type !== 'portal') &&
		!(isStackMember(item) && item.stackId && chosen.has(item.stackId)));

	// Each thing belongs to the smallest chosen frame around it.
	const parent = new Map<string, string>();
	for (const item of picked) {
		const inner = at.get(item.id)!;
		const around = picked
			.filter((frame) => frame.type === 'frame' && frame.id !== item.id && frameContains(at.get(frame.id)!, inner))
			.map((frame) => ({ id: frame.id, area: at.get(frame.id)!.width * at.get(frame.id)!.height }))
			// A frame can only hold a smaller one, or two of a size would hold each other.
			.filter((frame) => item.type !== 'frame' || frame.area > inner.width * inner.height)
			.sort((a, b) => a.area - b.area);
		if (around[0]) parent.set(item.id, around[0].id);
	}

	const refs = new Map<string, string>();
	const connectors = document.items.filter((item) => item.type === 'connector' && chosen.has(item.fromId) && chosen.has(item.toId));
	const stampOf = stamper(document);
	const idOf = (item: WhiteboardItem) => `${shortId(document, item)}${STAMP_MARK}${stampOf(item)}`;
	if (editing) for (const item of picked) refs.set(item.id, idOf(item));
	for (const item of connectors) {
		if (item.type !== 'connector') continue;
		for (const id of [item.fromId, item.toId]) {
			if (refs.has(id)) continue;
			const end = editing ? document.items.find((candidate) => candidate.id === id) : null;
			refs.set(id, end ? idOf(end) : `item${refs.size + 1}`);
		}
	}

	const labelName = new Map(document.labels.map((label) => [label.id, label.name]));
	const written = new Set<string>();

	function write(item: WhiteboardItem): Record<string, unknown> {
		written.add(item.id);
		const properties = item.properties ?? {};
		const labels = (properties.labelIds ?? []).map((id) => labelName.get(id)).filter(Boolean);
		const color = item.type === 'frame' ? item.tint : properties.tint;
		const said = {
			...(editing ? { id: idOf(item) } : refs.has(item.id) ? { ref: refs.get(item.id) } : {}),
			...(properties.status ? { status: properties.status } : {}),
			...(properties.kind ? { kind: properties.kind } : {}),
			...(properties.source ? { source: properties.source } : {}),
			...(isTint(color) ? { color } : {}),
			...(labels.length ? { labels } : {})
		};
		switch (item.type) {
			case 'card': return { type: 'card', ...said, title: item.title, body: item.body };
			case 'slip':
			case 'lettering': return { type: item.type, ...said, text: item.text };
			case 'image': return { type: 'image', ...said, ...(editing ? { name: item.name } : { ask: item.caption || item.name }), caption: item.caption ?? '' };
			case 'portal': return { type: 'portal', ...said, title: item.title };
			case 'stack': return {
				type: 'stack', ...said, title: item.title,
				...(item.behavior ? { behavior: item.behavior } : {}),
				...(item.columns ? { columns: item.columns } : {}),
				cards: item.cardIds.flatMap((id) => document.items.filter((card) => card.id === id && isStackMember(card))).map(write)
			};
			case 'frame': return { type: 'frame', ...said, title: item.title, items: inReadingOrder(picked.filter((child) => parent.get(child.id) === item.id)).map(write) };
			default: return { type: item.type };
		}
	}

	function inReadingOrder(items: WhiteboardItem[]): WhiteboardItem[] {
		return items.slice().sort((a, b) => at.get(a.id)!.y - at.get(b.id)!.y || at.get(a.id)!.x - at.get(b.id)!.x);
	}

	const items: unknown[] = inReadingOrder(picked.filter((item) => !parent.has(item.id))).map(write);
	for (const item of connectors) {
		if (item.type !== 'connector' || !written.has(item.fromId) || !written.has(item.toId)) continue;
		const label = item.properties?.kind;
		items.push({ type: 'connector', ...(editing ? { id: idOf(item) } : {}), from: refs.get(item.fromId), to: refs.get(item.toId), ...(label ? { label } : {}) });
	}
	return instructions({ whiteboard: TEMPLATE_MARKER, title: document.board.title, items }, editing ? EDIT_GUIDE : GUIDE);
}

/** Where a built template goes, given the board-space point it should be centred on. */
export function placeTemplate(built: BuiltTemplate, centre: { x: number; y: number }, taken: { x: number; y: number; width: number; height: number }[], at = now()): WhiteboardItem[] {
	let x = centre.x - built.width / 2;
	const y = centre.y - built.height / 2;
	const collides = taken.some((other) => x < other.x + other.width && x + built.width > other.x && y < other.y + other.height && y + built.height > other.y);
	// Never on top of what is there: step out past the right of everything.
	if (collides) x = Math.max(...taken.map((other) => other.x + other.width)) + GAP * 2;
	return built.items.map((item) => ({ ...shift(item, Math.round(x), Math.round(y)), createdAt: at, updatedAt: at }));
}

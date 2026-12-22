/**
 * Board templates: a description of *what is on a board*, small enough to hand
 * to an agent to fill in and paste back.
 *
 * It is deliberately not the board's own document. Ids, coordinates, paint
 * order, timestamps and two-way stack membership are Whiteboard's business —
 * a template says what things there are and what holds what, and the app works
 * out the rest. Adding is all it does: nothing already on a board is changed.
 */

import { boundsForItem, conferStackStatuses, stackContentHeight, STACK_GAP, STACK_INSET } from './geometry';
import { frameContains } from './navigation';
import { setProperty } from './properties';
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

type Said = {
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
export type TemplateFrame = Said & { type: 'frame'; title: string; items: TemplateEntry[] };
export type TemplateEntry = TemplateCard | TemplateSlip | TemplateLettering | TemplateImage | TemplateStack | TemplateFrame;
export type TemplateConnector = { from: string; to: string; label: string };

export type Template = {
	title: string;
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

/** Null when the text is not a template at all, so it can be captured as usual. */
export function parseTemplate(text: string): ParsedTemplate | null {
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

	function read(value: unknown, depth: number, inStack: boolean): TemplateEntry | null {
		if (!isRecord(value)) {
			problems.push('Skipped an item that is not an object.');
			return null;
		}
		// Inside a stack a note with no type is a card, the usual case.
		const type = typeof value.type === 'string' ? value.type : inStack ? 'card' : '';
		if (type === 'connector') {
			const from = line(value.from);
			const to = line(value.to);
			if (from && to && !inStack) template.connectors.push({ from, to, label: line(value.label) });
			else problems.push('Skipped a connector without a "from" and a "to".');
			return null;
		}
		if (!['card', 'slip', 'lettering', 'image', 'frame', 'stack'].includes(type)) {
			problems.push(`Skipped an item of unknown type "${type || '(none)'}".`);
			return null;
		}
		if (inStack && type !== 'card' && type !== 'slip') {
			problems.push(`A stack holds cards and slips; skipped a ${type} inside one.`);
			return null;
		}
		if (count >= MAX_TEMPLATE_ITEMS) {
			overflowed = true;
			return null;
		}
		count++;

		const said = readSaid(value, problems);
		if (said.ref) {
			if (refs.has(said.ref)) {
				problems.push(`Two items use the ref "${said.ref}"; connectors will reach the first.`);
				delete said.ref;
			} else refs.add(said.ref);
		}

		switch (type) {
			case 'card':
				return { ...said, type, title: line(value.title), body: block(value.body) };
			case 'slip':
			case 'lettering':
				return { ...said, type, text: block(value.text) };
			case 'image': {
				const image: TemplateImage = { ...said, type, slot: template.images.length, ask: line(value.ask) || line(value.name) || 'A picture', caption: line(value.caption) };
				template.images.push(image);
				return image;
			}
			case 'stack': {
				const behavior = isStackBehavior(value.behavior) ? value.behavior : 'plain';
				if (value.behavior !== undefined && !isStackBehavior(value.behavior)) problems.push(`Unknown stack behavior "${String(value.behavior)}"; used plain.`);
				const cards = Array.isArray(value.cards) ? value.cards : [];
				return {
					...said, type, title: line(value.title), behavior,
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
					...said, type: 'frame', title: line(value.title),
					items: children.map((child) => read(child, depth + 1, false)).filter((child): child is TemplateEntry => child !== null)
				};
			}
		}
	}

	template.entries = raw.items.map((item) => read(item, 0, false)).filter((entry): entry is TemplateEntry => entry !== null);

	template.connectors = template.connectors.filter((connector) => {
		const ok = refs.has(connector.from) && refs.has(connector.to) && connector.from !== connector.to;
		if (!ok) problems.push(`Skipped a connector from "${connector.from}" to "${connector.to}": both ends need to be different, existing refs.`);
		return ok;
	});
	if (overflowed) problems.push(`Only the first ${MAX_TEMPLATE_ITEMS} items are added.`);
	return { template, problems };
}

function readSaid(value: Record<string, unknown>, problems: string[]): Said {
	const said: Said = {};
	const ref = line(value.ref);
	if (ref) said.ref = ref;
	for (const key of ['status', 'kind', 'source'] as const) {
		const text = line(value[key]);
		if (text) said[key] = text;
	}
	const color = value.color ?? value.tint;
	if (isTint(color)) said.color = color;
	else if (color) problems.push(`Unknown colour "${String(color)}"; the choices are ${TINTS.join(', ')}.`);
	if (Array.isArray(value.labels)) {
		const labels = value.labels.map((label) => normalizeLabelName(line(label))).filter(Boolean);
		if (labels.length) said.labels = labels;
	}
	return said;
}

function block(value: unknown): string {
	if (typeof value === 'number') return String(value);
	return typeof value === 'string' ? value.slice(0, MAX_TEXT) : '';
}

function line(value: unknown): string {
	return block(value).replace(/\s+/g, ' ').trim().slice(0, MAX_TITLE);
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// ── Building ────────────────────────────────────────────────────────────

const GAP = 24;
/** Room for a connector's label to sit between two things, not under them. */
const LABEL_GAP = 96;
/** What a card wears around its text: padding, title and the chip row under it. */
const CARD_CHROME = 104;
const CARD_KIND = 16;
/** Card width less its padding and border; a checklist's tick takes more. */
const CARD_TEXT_WIDTH = 212;
const TICK_INSET = 24;

/** The height a card's text takes at this width. The page measures with its real fonts. */
export type MeasureText = (text: string, width: number) => number;

const estimateText: MeasureText = (text, width) => lines(text, Math.floor(width / 8)) * 24;
const FRAME_PADDING = 24;
const FRAME_HEADER = 56;
const ROW_LIMIT = 4;

/** A laid-out entry: its items sit relative to its own top-left corner. */
type Block = { items: WhiteboardItem[]; width: number; height: number };

type Build = {
	images: ReadonlyMap<number, FilledImage>;
	refs: Map<string, string>;
	labels: Label[];
	added: Label[];
	z: number;
	measure: MeasureText;
	gap: number;
};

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
	const gap = template.connectors.some((connector) => connector.label) ? LABEL_GAP : GAP;
	const build: Build = { images, refs: new Map(), labels: [...document.labels], added: [], z: nextZ(document.items), measure, gap };
	const laid = flow(template.entries.map((entry) => layout(entry, build)), gap);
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

/** Rows of up to four, left to right, in the order they were written. */
function flow(blocks: Block[], gap: number): Block {
	const columns = Math.min(ROW_LIMIT, Math.max(1, Math.ceil(Math.sqrt(blocks.length))));
	const items: WhiteboardItem[] = [];
	let y = 0;
	let width = 0;
	for (let start = 0; start < blocks.length; start += columns) {
		const row = blocks.slice(start, start + columns);
		let x = 0;
		for (const entry of row) {
			items.push(...entry.items.map((item) => shift(item, x, y)));
			x += entry.width + gap;
		}
		width = Math.max(width, x - gap);
		y += Math.max(...row.map((entry) => entry.height)) + gap;
	}
	return { items, width, height: Math.max(0, y - gap) };
}

function shift(item: WhiteboardItem, x: number, y: number): WhiteboardItem {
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
	let dressed = item;
	for (const key of ['status', 'kind', 'source'] as const) {
		if (said[key]) dressed = setProperty(dressed, key, said[key]);
	}
	if (said.color) dressed = setProperty(dressed, 'tint', said.color);
	if (said.labels) {
		const labelIds = said.labels.map((name) => {
			let label = build.labels.find((candidate) => candidate.name.toLowerCase() === name.toLowerCase());
			if (!label) {
				label = createLabel(name, TINTS[build.labels.length % TINTS.length]);
				build.labels.push(label);
				build.added.push(label);
			}
			return label.id;
		});
		dressed = { ...dressed, properties: { ...dressed.properties, labelIds: [...new Set(labelIds)] } };
	}
	return dressed;
}

/** Tall enough that the text is never cut off above the chips. */
function fitCard(card: CardItem, build: Build, inset = 0): CardItem {
	if (!card.body) return card;
	const text = build.measure(card.body, CARD_TEXT_WIDTH - inset);
	return { ...card, height: Math.max(card.height, Math.ceil(text) + CARD_CHROME) };
}

function single(item: WhiteboardItem): Block {
	return { items: [item], width: item.width, height: item.height };
}

function layout(entry: TemplateEntry, build: Build, inset = 0): Block {
	switch (entry.type) {
		case 'card': {
			const card = fitCard({ ...createCard(0, 0, build.z++), title: entry.title, body: entry.body }, build, inset);
			if (entry.kind) card.height += CARD_KIND;
			return single(dress(card, entry, build));
		}
		case 'slip': {
			const slip = { ...createSlip(0, 0, build.z++), text: entry.text };
			slip.height = Math.max(slip.height, 24 + lines(entry.text, 20) * 20);
			return single(dress(slip, entry, build));
		}
		case 'lettering': {
			const lettering = { ...createLettering(0, 0, build.z++), text: entry.text };
			lettering.height = Math.max(lettering.height, lines(entry.text, 18) * 44);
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
				image.height += 28;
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
			const cards = entry.cards.map((card) => {
				const member = layout(card, build, entry.behavior === 'checklist' ? TICK_INSET : 0).items[0];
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
			const inner = flow(entry.items.map((child) => layout(child, build)), build.gap);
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

Any item may also have "ref", "status", "kind", "source", "labels" (a list) and "color" (${TINTS.join(', ')}).
Do not add positions, sizes or ids: Whiteboard does the layout.`;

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

function instructions(template: unknown): string {
	return `${GUIDE}\n\n\`\`\`json\n${JSON.stringify(template, null, 2)}\n\`\`\``;
}

export function blankTemplate(): string {
	return instructions(BLANK);
}

/**
 * The chosen things as a template an agent can fill. A chosen frame brings
 * what is inside it, and a chosen stack its cards. Portals have no place in a
 * template, since a board id means nothing to anyone else.
 */
export function templateFromSelection(document: WhiteboardDocument, ids: string[]): string {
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
		chosen.has(item.id) && item.type !== 'connector' && item.type !== 'portal' &&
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
	for (const item of connectors) {
		if (item.type !== 'connector') continue;
		for (const id of [item.fromId, item.toId]) if (!refs.has(id)) refs.set(id, `item${refs.size + 1}`);
	}

	const labelName = new Map(document.labels.map((label) => [label.id, label.name]));
	const written = new Set<string>();

	function write(item: WhiteboardItem): Record<string, unknown> {
		written.add(item.id);
		const properties = item.properties ?? {};
		const labels = (properties.labelIds ?? []).map((id) => labelName.get(id)).filter(Boolean);
		const color = item.type === 'frame' ? item.tint : properties.tint;
		const said = {
			...(refs.has(item.id) ? { ref: refs.get(item.id) } : {}),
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
			case 'image': return { type: 'image', ...said, ask: item.caption || item.name, caption: item.caption ?? '' };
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
		items.push({ type: 'connector', from: refs.get(item.fromId), to: refs.get(item.toId), ...(label ? { label } : {}) });
	}
	return instructions({ whiteboard: TEMPLATE_MARKER, title: document.board.title, items });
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

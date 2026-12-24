/**
 * Saved templates: a piece of a board kept to be used again. Unlike the text
 * given to an agent, a kit keeps the arrangement itself — sizes, places, looks
 * and pictures — because what is wanted back is this, not something like it.
 *
 * `{{name}}` anywhere in its words is a blank, asked for once each time the
 * kit is used and filled in everywhere it appears.
 */

import { createVersionedStorage, type SaveResult, type StorageLike } from '@woodles/persistence';
import { solid } from './arrange';
import { expandGroups, layerOf, orderedItems, unionBounds } from './composition';
import { boundsForItem, repairDocument, visualBoundsForItem } from './geometry';
import { frameContains } from './navigation';
import { setProperty } from './properties';
import { buildTemplate, estimateText, fitCard, labelIdsFor, parseTemplate, shift, TEMPLATE_MARKER, TICK_INSET, type BuiltTemplate, type MeasureText } from './template';
import { BOARD_SCHEMA_VERSION, createEmptyBoard, isStackMember, isWhiteboardDocument, makeId, now, snapshotDocument, upgradeDocument, type Label, type WhiteboardDocument, type WhiteboardItem } from './model';

export const KITS_KEY = 'woodles.whiteboard.kits.v1';
const MAX_NAME = 80;

export type Kit = {
	id: string;
	name: string;
	createdAt: string;
	/** Placed with the top-left corner at (0, 0). */
	items: WhiteboardItem[];
	labels: Label[];
};

// ── Keeping ─────────────────────────────────────────────────────────────

/** A chosen frame brings what is inside it, a stack its notes, and any two things the line between them. */
export function kitFromSelection(document: WhiteboardDocument, ids: string[], name: string): Kit | null {
	const chosen = new Set(expandGroups(document.items, ids));
	for (const frame of document.items) {
		if (frame.type !== 'frame' || !chosen.has(frame.id)) continue;
		for (const item of document.items) if (solid(item) && frameContains(frame, boundsForItem(document.items, item))) chosen.add(item.id);
	}
	for (const item of document.items) if (isStackMember(item) && item.stackId && chosen.has(item.stackId)) chosen.add(item.id);
	const picked = snapshotDocument(document).items.filter((item) => (item.type === 'connector' ? chosen.has(item.fromId) && chosen.has(item.toId) : chosen.has(item.id)));
	const placed = picked.filter((item) => item.type !== 'connector');
	if (!placed.length) return null;

	const rank = new Map(orderedItems(picked).map((item, index) => [item.id, index]));
	const alone = (item: WhiteboardItem) => isStackMember(item) && item.stackId && !chosen.has(item.stackId);
	const corner = unionBounds(placed.filter((item) => solid(item) || alone(item)).map((item) => visualBoundsForItem(document.items, item)))!;
	const items = picked.map((item) => {
		// What was made from the original belongs to the original, and a lock would only be in the way.
		const { artifacts: _artifacts, locked: _locked, ...rest } = item;
		let kept = rest as WhiteboardItem;
		if (alone(item)) kept = { ...kept, ...place(boundsForItem(document.items, item)), stackId: undefined, freePosition: undefined } as WhiteboardItem;
		if (rank.has(item.id)) kept = { ...kept, layer: rank.get(item.id) };
		return shift(kept, -corner.x, -corner.y);
	});
	const worn = new Set(items.flatMap((item) => item.properties?.labelIds ?? []));
	return { id: makeId('kit'), name: tidyName(name), createdAt: now(), items, labels: document.labels.filter((label) => worn.has(label.id)).map((label) => ({ ...label })) };
}

const place = ({ x, y }: { x: number; y: number }) => ({ x, y });
const tidyName = (name: string) => name.replace(/\s+/g, ' ').trim().slice(0, MAX_NAME) || 'Untitled template';

// ── Blanks ──────────────────────────────────────────────────────────────

const BLANK = /\{\{\s*([^{}]*?[^{}\s])\s*\}\}/g;
const WORDS = ['title', 'body', 'text', 'caption'] as const;
const SAID = ['status', 'kind', 'source'] as const;

/** What each use will ask for, in the order it is met; the same name in another case is the same blank. */
export function blanksIn(items: WhiteboardItem[]): string[] {
	const found = new Map<string, string>();
	for (const item of items) {
		const words = [...WORDS.map((key) => (item as unknown as Record<string, unknown>)[key]), ...SAID.map((key) => item.properties?.[key])];
		for (const text of words) {
			if (typeof text === 'string') for (const [, name] of text.matchAll(BLANK)) if (!found.has(name.toLowerCase())) found.set(name.toLowerCase(), name);
		}
	}
	return [...found.values()];
}

/** The one blank that can answer itself. */
export function suggestBlank(name: string, today = new Date()): string {
	return ['today', 'date'].includes(name.toLowerCase()) ? today.toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' }) : '';
}

/** One left empty stays as it is written, so it can be seen and filled in on the board. */
function fill(text: string, values: ReadonlyMap<string, string>): string {
	return text.replace(BLANK, (blank, name: string) => values.get(name.toLowerCase())?.trim() || blank);
}

// ── Using ───────────────────────────────────────────────────────────────

/** New copies of everything in a kit, ready for `placeTemplate`. */
export function buildKit(document: WhiteboardDocument, kit: Pick<Kit, 'items' | 'labels'>, answers: Record<string, string> = {}, measure: MeasureText = estimateText): BuiltTemplate {
	const values = new Map(Object.entries(answers).map(([name, value]) => [name.toLowerCase(), value]));
	const originals = snapshotDocument({ ...createEmptyBoard(), items: kit.items }).items;
	const ids = new Map(originals.map((item) => [item.id, makeId(item.type)]));
	const groups = new Map(originals.flatMap((item) => (item.groupId ? [[item.groupId, makeId('group')] as const] : [])));
	const build = { labels: [...document.labels], added: [] as Label[] };
	const names = new Map(kit.labels.map((label) => [label.id, label.name]));
	const top = Math.max(0, ...document.items.map(layerOf)) + 1;
	const checklists = new Set(originals.filter((item) => item.type === 'stack' && item.behavior === 'checklist').map((item) => item.id));

	let items = originals.map((original) => {
		let item = { ...original, id: ids.get(original.id)!, ...(original.layer === undefined ? {} : { layer: top + original.layer }), ...(original.groupId ? { groupId: groups.get(original.groupId) } : {}) } as WhiteboardItem;
		for (const key of WORDS) if (key in item) {
			const text = (item as unknown as Record<string, unknown>)[key];
			if (typeof text === 'string') item = { ...item, [key]: fill(text, values) };
		}
		for (const key of SAID) {
			const text = item.properties?.[key];
			if (text && fill(text, values) !== text) item = setProperty(item, key, fill(text, values));
		}
		if (item.properties?.labelIds) item = { ...item, properties: { ...item.properties, labelIds: labelIdsFor(item.properties.labelIds.flatMap((id) => names.get(id) ?? []), build) } };
		if (item.type === 'connector') item = { ...item, fromId: ids.get(item.fromId)!, toId: ids.get(item.toId)! };
		if (item.type === 'stack') item = { ...item, cardIds: item.cardIds.flatMap((id) => ids.get(id) ?? []) };
		const stack = isStackMember(item) ? item.stackId : undefined;
		if (item.type === 'card' && original.type === 'card' && item.body !== original.body) item = fitCard(item, { measure }, stack && checklists.has(stack) ? TICK_INSET : 0);
		if (isStackMember(item) && stack) item = { ...item, stackId: ids.get(stack) };
		return item;
	});
	const loose = items.filter(solid);
	if (loose.length > 1 && !loose.some((item) => item.groupId)) {
		// One group, so the whole arrival can be picked up and put somewhere else.
		const groupId = makeId('group');
		items = items.map((item) => (solid(item) ? { ...item, groupId } : item));
	}
	items = repairDocument({ ...createEmptyBoard(), items, labels: build.labels }).items;
	const size = unionBounds(items.filter(solid).map((item) => visualBoundsForItem(items, item)));
	return { items, labels: build.added, width: size?.width ?? 0, height: size?.height ?? 0 };
}

// ── The shelf ───────────────────────────────────────────────────────────

function asBoard(kit: Pick<Kit, 'items' | 'labels'>): WhiteboardDocument {
	return { ...createEmptyBoard(), items: kit.items, labels: kit.labels };
}

export function isKit(value: unknown): value is Kit {
	const kit = value as Kit;
	return typeof kit === 'object' && kit !== null && typeof kit.id === 'string' && typeof kit.name === 'string' && typeof kit.createdAt === 'string' &&
		Array.isArray(kit.items) && Array.isArray(kit.labels) && isWhiteboardDocument(asBoard(kit));
}

export function createKitLibrary(storage?: StorageLike | null) {
	// One kit that cannot be read is passed over, never thrown away: the shelf is
	// written back with it still there.
	const store = createVersionedStorage<unknown[]>({
		key: KITS_KEY,
		// A kit is made of board items, so it is old exactly when a board would be.
		version: BOARD_SCHEMA_VERSION,
		fallback: () => [],
		validate: (value): value is unknown[] => Array.isArray(value),
		migrate: (value) => (Array.isArray(value) ? value.map(upgradeKit) : value),
		...(storage === undefined ? {} : { storage })
	});
	/** Newest first. */
	const list = () => store.load().value.filter(isKit);
	const change = (next: (shelf: unknown[]) => unknown[]): SaveResult => {
		const loaded = store.load();
		// Written by a newer Whiteboard than this tab: leave it be.
		if (loaded.issue?.kind === 'version') return { ok: false, savedAt: null, bytes: 0, issue: { kind: 'version', message: 'Your saved templates are from a newer version of Whiteboard. Reload the page and try again.' } };
		return store.save(next(loaded.value));
	};
	const is = (kit: unknown, id: string) => isKit(kit) && kit.id === id;
	return {
		list,
		add: (kit: Kit) => change((shelf) => [kit, ...shelf]),
		rename: (id: string, name: string) => change((shelf) => shelf.map((kit) => (is(kit, id) ? { ...(kit as Kit), name: tidyName(name) } : kit))),
		remove: (id: string) => change((shelf) => shelf.filter((kit) => !is(kit, id))),
		/** Pictures a saved template still needs, whatever has become of the board it came from. */
		assets: (): Set<string> => new Set(list().flatMap((kit) => kit.items.flatMap((item) => (item.type === 'image' ? [item.assetId] : []))))
	};
}

export function upgradeKit(value: unknown): unknown {
	const kit = value as Partial<Kit> | null;
	if (!kit || !Array.isArray(kit.items) || !Array.isArray(kit.labels)) return value;
	const { items, labels } = upgradeDocument(asBoard({ items: kit.items, labels: kit.labels })) as WhiteboardDocument;
	return { ...kit, items, labels };
}

export type KitLibrary = ReturnType<typeof createKitLibrary>;

export const kitLibrary = createKitLibrary();

// ── Starters ────────────────────────────────────────────────────────────

type Starter = { id: string; name: string; items: unknown[] };

export const STARTERS: readonly Starter[] = [
	{ id: 'weekly-review', name: 'Weekly review', items: [
		{ type: 'lettering', text: 'Week of {{date}}' },
		{ type: 'frame', title: 'The week', layout: 'timeline', items: [
			{ type: 'stack', title: 'What happened', cards: [{ type: 'slip', text: '' }] },
			{ type: 'stack', title: 'Still open', behavior: 'checklist', cards: [{ type: 'slip', text: '' }] },
			{ type: 'stack', title: 'Next week', behavior: 'queue', cards: [{ type: 'slip', text: '' }] }
		] },
		{ type: 'card', title: 'One thing to keep', body: '', color: 'sage' },
		{ type: 'card', title: 'One thing to change', body: '', color: 'rose' }
	] },
	{ id: 'project-kickoff', name: 'Project kickoff', items: [
		{ type: 'lettering', text: '{{project}}' },
		{ type: 'frame', title: 'Why', items: [
			{ type: 'card', ref: 'problem', title: 'The problem', body: '' },
			{ type: 'card', ref: 'idea', title: 'What we will try', body: '' },
			{ type: 'card', ref: 'sign', title: 'How we will know', body: 'By {{deadline}}' }
		] },
		{ type: 'frame', title: 'Work', layout: 'timeline', items: [
			{ type: 'stack', title: 'To do', behavior: 'status', cards: [{ title: 'First step' }] },
			{ type: 'stack', title: 'Doing', behavior: 'status', cards: [] },
			{ type: 'stack', title: 'Done', behavior: 'status', cards: [] }
		] },
		{ type: 'connector', from: 'problem', to: 'idea' },
		{ type: 'connector', from: 'idea', to: 'sign' }
	] },
	{ id: 'decision', name: 'Decision', items: [
		{ type: 'frame', title: 'Deciding', layout: 'tree', items: [
			{ type: 'card', ref: 'question', title: '{{question}}', body: '' },
			{ type: 'card', ref: 'one', title: '{{first option}}', body: 'For:\n\nAgainst:' },
			{ type: 'card', ref: 'two', title: '{{second option}}', body: 'For:\n\nAgainst:' },
			{ type: 'card', ref: 'answer', title: 'What we chose', body: '', color: 'sage' }
		] },
		{ type: 'connector', from: 'question', to: 'one' },
		{ type: 'connector', from: 'question', to: 'two' },
		{ type: 'connector', from: 'one', to: 'answer' },
		{ type: 'connector', from: 'two', to: 'answer' }
	] }
];

export function starterKit(starter: Starter, measure: MeasureText = estimateText): Kit {
	const { template } = parseTemplate(JSON.stringify({ whiteboard: TEMPLATE_MARKER, items: starter.items }))!;
	const built = buildTemplate(createEmptyBoard(), template, new Map(), measure);
	return { id: starter.id, name: starter.name, createdAt: now(), items: built.items, labels: built.labels };
}

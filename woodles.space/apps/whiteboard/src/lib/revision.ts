/**
 * Revisions: a template that kept its ids, read as changes to the board it was
 * copied from.
 *
 * Two steps, and nothing happens in the first. `planRevision` lists what the
 * reply would do, one row to a thing, for someone to say yes or no to;
 * `applyRevision` does the rows they said yes to. What a reply leaves out is
 * left alone, and only an explicit "remove" is ever read as one.
 */

import { isLocked, unionBounds } from './composition';
import { boundsForItem, extractCardFromStack, insertCardIntoStack, intersects, removeItems, repairDocument, visualBoundsForItem } from './geometry';
import { frameContains, itemLabel } from './navigation';
import { setProperty } from './properties';
import { renameStack, setStackBehavior, setStackColumns } from './stacks';
import {
	createConnector,
	isStackMember,
	makeId,
	now,
	slipToCard,
	snapshotDocument,
	type Bounds,
	type StackItem,
	type WhiteboardDocument,
	type WhiteboardItem
} from './model';
import {
	estimateText,
	fitCard,
	flat,
	flow,
	FRAME_HEADER,
	FRAME_PADDING,
	GAP,
	homeOf,
	labelIdsFor,
	layoutAll,
	placeTemplate,
	shift,
	startBuild,
	TICK_INSET,
	type Block,
	type Build,
	type FilledImage,
	type MeasureText,
	type Template,
	type TemplateConnector,
	type TemplateEntry
} from './template';

export type RevisionField = { name: string; before: string; after: string };
export type RevisionRow = {
	key: string;
	kind: 'change' | 'add' | 'remove';
	type: WhiteboardItem['type'];
	name: string;
	fields: RevisionField[];
	note?: string;
	/** Changed or gone since the copy was made, so taking the reply's word could undo someone's work. */
	stale: boolean;
	/** Whether it starts out ticked. Removals and stale rows wait to be asked for. */
	on: boolean;
};
export type RevisionPlan = { rows: RevisionRow[]; problems: string[] };

type Container = Extract<TemplateEntry, { type: 'stack' | 'frame' }>;
type Placed = { entry: TemplateEntry; parent: Container | null; listed: Listing };
/** The containers a reply describes the contents of, so an absence from one means something. */
type Listing = ReadonlySet<string>;
type Edit = RevisionField & { apply: (document: WhiteboardDocument, build: Pick<Build, 'labels' | 'added'>) => WhiteboardDocument };

/** Whether a template speaks of anything already on the board, rather than only adding. */
export function isRevision(document: WhiteboardDocument, template: Template): boolean {
	const ids = new Set(document.items.map((item) => item.id));
	return walk(template.entries).some(({ entry }) => entry.target) ||
		template.connectors.some((connector) => connector.target || ids.has(connector.from) || ids.has(connector.to));
}

function childrenOf(entry: TemplateEntry): TemplateEntry[] {
	return entry.type === 'stack' ? entry.cards : entry.type === 'frame' ? entry.items : [];
}

/** Every entry with what it is written inside, containers after their contents. */
function walk(entries: TemplateEntry[], parent: Container | null = null): Omit<Placed, 'listed'>[] {
	return entries.flatMap((entry) => [...walk(childrenOf(entry), entry as Container), { entry, parent }]);
}

const find = (document: WhiteboardDocument, id: string | undefined) => document.items.find((item) => item.id === id);
const gives = (entry: TemplateEntry | TemplateConnector, field: string) => entry.given?.includes(field) ?? false;

function patch(document: WhiteboardDocument, id: string, change: (item: WhiteboardItem) => WhiteboardItem): WhiteboardDocument {
	return { ...document, items: document.items.map((item) => (item.id === id ? { ...change(item), updatedAt: now() } : item)) };
}

function entryName(entry: TemplateEntry): string {
	const words = 'title' in entry ? entry.title || ('body' in entry ? entry.body : '') : 'text' in entry ? entry.text : entry.ask;
	return flat(words).slice(0, 80) || `New ${entry.type}`;
}

// ── What each thing would become ────────────────────────────────────────

/** The status stack an entry will be in, if it will be in one: its title outranks the card's own status. */
function statusHome(document: WhiteboardDocument, placed: Placed): string | null {
	const { entry, parent } = placed;
	const item = find(document, entry.target)!;
	const stack = moves(document, placed) ? parent : null;
	if (stack && !stack.target) return stack.type === 'stack' && stack.behavior === 'status' ? stack.title.trim() : null;
	const home = find(document, stack?.target ?? (isStackMember(item) ? item.stackId : undefined));
	if (home?.type !== 'stack') return null;
	const written = stack ?? parent;
	const described = written?.type === 'stack' && written.target === home.id ? written : null;
	const behavior = described && gives(described, 'behavior') ? described.behavior : home.behavior;
	return behavior === 'status' ? (described && gives(described, 'title') ? described.title : home.title).trim() : null;
}

function editsFor(document: WhiteboardDocument, placed: Placed, problems: string[]): Edit[] {
	const { entry } = placed;
	const item = find(document, entry.target)!;
	const id = item.id;
	const edits: Edit[] = [];
	const edit = (name: string, before: string, after: string, apply: Edit['apply']) => {
		// An agent's line endings and trailing spaces are not edits.
		const plain = (text: string) => text.replace(/\r\n?/g, '\n').trim();
		if (plain(before) !== plain(after)) edits.push({ name, before, after, apply });
	};
	const write = (field: string, value: unknown): Edit['apply'] => (at) => patch(at, id, (found) => ({ ...found, [field]: value }) as WhiteboardItem);

	if (entry.type === 'card' && item.type === 'slip') {
		edit('Kind', 'slip', 'card', (at) => patch(at, id, (found) => (found.type === 'slip' ? slipToCard(found) : found)));
		if (gives(entry, 'title')) edit('Title', '', entry.title, write('title', entry.title));
		if (gives(entry, 'body')) edit('Text', item.text, entry.body, write('body', entry.body));
	} else if (entry.type === 'card' && item.type === 'card') {
		if (gives(entry, 'title')) edit('Title', flat(item.title), entry.title, write('title', entry.title));
		if (gives(entry, 'body')) edit('Text', item.body, entry.body, write('body', entry.body));
	} else if ((entry.type === 'slip' && item.type === 'slip') || (entry.type === 'lettering' && item.type === 'lettering')) {
		if (gives(entry, 'text')) edit('Text', item.text, entry.text, write('text', entry.text));
	} else if (entry.type === 'image' && item.type === 'image') {
		if (gives(entry, 'caption')) edit('Caption', flat(item.caption), entry.caption, (at) => patch(at, id, (found) => {
			if (found.type !== 'image') return found;
			const height = found.height + (entry.caption ? 28 : 0) - (found.caption?.trim() ? 28 : 0);
			return { ...found, caption: entry.caption, height };
		}));
	} else if (entry.type === 'stack' && item.type === 'stack') {
		if (gives(entry, 'title')) edit('Title', flat(item.title), entry.title, (at) => renameStack(at, id, entry.title));
		if (gives(entry, 'behavior')) edit('Behavior', item.behavior ?? 'plain', entry.behavior, (at) => setStackBehavior(at, id, entry.behavior));
		if (gives(entry, 'columns')) edit('Columns', String(item.columns ?? 'automatic'), String(entry.columns ?? 'automatic'), (at) => setStackColumns(at, id, entry.columns));
	} else if ((entry.type === 'frame' && item.type === 'frame') || (entry.type === 'portal' && item.type === 'portal')) {
		if (gives(entry, 'title')) edit('Title', flat(item.title), entry.title, write('title', entry.title));
	}

	const properties = item.properties ?? {};
	for (const [key, name] of [['status', 'Status'], ['kind', 'Type'], ['source', 'Source']] as const) {
		if (!gives(entry, key)) continue;
		if (key === 'status') {
			const conferred = statusHome(document, placed);
			if (conferred) {
				if ((entry.status ?? '') !== (properties.status ?? '') && entry.status !== conferred) {
					problems.push(`“${itemLabel(item)}” keeps the status “${conferred}”, which comes from its stack. Move it to change that.`);
				}
				continue;
			}
		}
		edit(name, properties[key] ?? '', entry[key] ?? '', (at) => patch(at, id, (found) => setProperty(found, key, entry[key] ?? null)));
	}
	if (gives(entry, 'color') || gives(entry, 'tint')) {
		const before = item.type === 'frame' ? item.tint : properties.tint ?? '';
		// A frame always has a colour, so there is no taking it away.
		if (entry.color || item.type !== 'frame') edit('Color', before, entry.color ?? '', (at) => patch(at, id, (found) => setProperty(found, 'tint', entry.color ?? null)));
	}
	if (gives(entry, 'labels')) {
		const names = new Map(document.labels.map((label) => [label.id, label.name]));
		const before = (properties.labelIds ?? []).map((labelId) => names.get(labelId) ?? '').filter(Boolean);
		const after = entry.labels ?? [];
		const settled = (list: string[]) => [...new Set(list.map((name) => name.toLowerCase()))].sort().join('\n');
		if (settled(before) !== settled(after)) {
			edit('Labels', before.join(', '), after.join(', '), (at, build) => patch(at, id, (found) => {
				const { labelIds: _previous, ...rest } = found.properties ?? {};
				return { ...found, properties: after.length ? { ...rest, labelIds: labelIdsFor(after, build) } : rest } as WhiteboardItem;
			}));
		}
	}
	return edits;
}

// ── Where each thing would go ───────────────────────────────────────────

/**
 * Whether a reply puts something in a different stack or frame. A thing copied
 * without what holds it is written at the top level too, so coming out only
 * counts when the reply also shows the container it came out of.
 */
function moves(document: WhiteboardDocument, { entry, parent, listed }: Placed): boolean {
	const item = find(document, entry.target);
	if (!item || item.type === 'connector' || entry.remove || parent?.remove) return false;
	const home = homeOf(document, item);
	if (!parent) return Boolean(home && listed.has(home));
	if (!parent.target) return true;
	if (parent.target === home) return false;
	if (parent.type === 'stack') return true;
	const frame = find(document, parent.target);
	const within = frame && frameContains(frame, boundsForItem(document.items, item));
	return !within || Boolean(home && listed.has(home));
}

function read(template: Template): Placed[] {
	const entries = walk(template.entries);
	const listed = new Set(entries.flatMap(({ entry }) =>
		entry.target && !entry.remove && gives(entry, entry.type === 'stack' ? 'cards' : 'items') ? [entry.target] : []));
	return entries.map((placed) => ({ ...placed, listed }));
}

/** One order, taking in what only the other list has beside whatever it sat next to there. */
function weave(primary: string[], other: string[]): string[] {
	const order = [...primary];
	other.forEach((id, index) => {
		if (order.includes(id)) return;
		const before = other.slice(0, index).reverse().find((candidate) => order.includes(candidate));
		const after = other.slice(index + 1).find((candidate) => order.includes(candidate));
		if (before) order.splice(order.indexOf(before) + 1, 0, id);
		else if (after) order.splice(order.indexOf(after), 0, id);
		else order.push(id);
	});
	return order;
}

/** The notes a stack already has, in the order the reply gives them; null when that is the order they are in. */
function reordered(stack: StackItem, entry: TemplateEntry): string[] | null {
	const wanted = childrenOf(entry).flatMap((child) => (child.target && !child.remove && stack.cardIds.includes(child.target) ? [child.target] : []));
	const current = stack.cardIds.filter((id) => wanted.includes(id));
	return wanted.join() === current.join() ? null : wanted;
}

// ── Planning ────────────────────────────────────────────────────────────

export function planRevision(document: WhiteboardDocument, template: Template): RevisionPlan {
	const problems: string[] = [];
	const rows: RevisionRow[] = [];
	const entries = read(template);
	const nameOf = (id: string) => {
		const item = find(document, id);
		if (item) return itemLabel(item);
		const entry = entries.find((candidate) => candidate.entry.ref === id)?.entry;
		return entry ? entryName(entry) : id;
	};
	const place = (container: Container | null) => (container ? container.target ? nameOf(container.target) : entryName(container) : 'the open board');

	// Containers first, then what they hold: the order the reply was written in.
	const order = new Map<TemplateEntry, number>();
	const number = (list: TemplateEntry[]) => list.forEach((entry) => { order.set(entry, order.size); number(childrenOf(entry)); });
	number(template.entries);

	for (const placed of entries.slice().sort((a, b) => order.get(a.entry)! - order.get(b.entry)!)) {
		const { entry, parent } = placed;
		if (!entry.target) {
			// Something new inside something new arrives with it.
			if (parent && !parent.target) continue;
			const held = walk(childrenOf(entry)).filter((child) => !child.entry.target).length;
			const home = parent && !parent.remove ? find(document, parent.target) : null;
			rows.push({
				key: entry.key, kind: 'add', type: entry.type, name: entryName(entry), fields: [],
				note: [
					entry.stale ? 'It is no longer on this board; accepting puts it back as a new one.' : '',
					home ? (isLocked(document.items, home) ? `“${itemLabel(home)}” is locked, so this goes beside it.` : `In “${itemLabel(home)}”.`) : '',
					held ? `With ${held} ${held === 1 ? 'thing' : 'things'} inside.` : ''
				].filter(Boolean).join(' ') || undefined,
				stale: Boolean(entry.stale), on: !entry.stale
			});
			continue;
		}

		const item = find(document, entry.target);
		if (!item) continue;
		const base = { key: entry.key, type: item.type, name: itemLabel(item), stale: Boolean(entry.stale) };
		const locked = isLocked(document.items, item);
		if (entry.remove) {
			if (locked) problems.push(`“${base.name}” is locked, so it stays.`);
			else rows.push({ ...base, kind: 'remove', fields: [], on: false,
				note: item.type === 'stack' && item.cardIds.length ? 'Its notes stay on the board.' : item.type === 'frame' ? 'What is inside it stays on the board.' : undefined });
			continue;
		}
		const aside: string[] = [];
		const fields: RevisionField[] = editsFor(document, placed, aside).map(({ name, before, after }) => ({ name, before, after }));
		if (moves(document, placed)) {
			const home = homeOf(document, item);
			const destination = parent?.target ? find(document, parent.target) : null;
			if (destination && isLocked(document.items, destination)) aside.push(`“${itemLabel(destination)}” is locked, so “${base.name}” stays where it is.`);
			else fields.push({ name: 'Place', before: home ? nameOf(home) : 'the open board', after: place(parent) });
		}
		const swap = item.type === 'stack' ? reordered(item, entry) : null;
		if (item.type === 'stack' && swap) {
			fields.push({ name: 'Order', before: item.cardIds.filter((id) => swap.includes(id)).map(nameOf).join(' · '), after: swap.map(nameOf).join(' · ') });
		}
		if (locked && (fields.length || aside.length)) {
			problems.push(`“${base.name}” is locked, so its changes were left out.`);
			continue;
		}
		problems.push(...aside);
		if (fields.length) rows.push({ ...base, kind: 'change', fields, on: !entry.stale });
	}

	for (const connector of template.connectors) {
		const item = find(document, connector.target);
		const ends = `${nameOf(connector.from)} → ${nameOf(connector.to)}`;
		if (item?.type === 'connector') {
			const was = `${nameOf(item.fromId)} → ${nameOf(item.toId)}`;
			const base = { key: connector.key, type: item.type, name: was, stale: Boolean(connector.stale) };
			const fields: RevisionField[] = [];
			if (gives(connector, 'label') && connector.label !== (item.properties?.kind ?? '')) fields.push({ name: 'Label', before: item.properties?.kind ?? '', after: connector.label });
			if (connector.from !== item.fromId || connector.to !== item.toId) fields.push({ name: 'Connects', before: was, after: ends });
			if (!connector.remove && !fields.length) continue;
			if (isLocked(document.items, item)) problems.push(`The connector “${was}” is locked, so it stays as it is.`);
			else if (connector.remove) rows.push({ ...base, kind: 'remove', fields: [], on: false });
			else rows.push({ ...base, kind: 'change', fields, on: !connector.stale });
			continue;
		}
		if (alreadyDrawn(document, connector) || !joinsBoard(document, connector)) continue;
		rows.push({ key: connector.key, kind: 'add', type: 'connector', name: ends, fields: [], note: connector.label ? `Labelled “${connector.label}”.` : undefined, stale: Boolean(connector.stale), on: !connector.stale });
	}
	return { rows, problems };
}

function alreadyDrawn(document: WhiteboardDocument, connector: TemplateConnector): boolean {
	return document.items.some((item) => item.type === 'connector' && item.fromId === connector.from && item.toId === connector.to && (item.properties?.kind ?? '') === connector.label);
}

/** One drawn only between new things comes with them, and needs no row of its own. */
function joinsBoard(document: WhiteboardDocument, connector: TemplateConnector): boolean {
	return Boolean(find(document, connector.from) || find(document, connector.to));
}

// ── Applying ────────────────────────────────────────────────────────────

export type AppliedRevision = {
	document: WhiteboardDocument;
	/** Things that are new to the board. */
	added: string[];
	/** Everything changed or added that has a place, to look at afterwards. */
	touched: string[];
	notes: string[];
};

export function applyRevision(original: WhiteboardDocument, template: Template, accepted: ReadonlySet<string>, options: {
	images?: ReadonlyMap<number, FilledImage>;
	measure?: MeasureText;
	centre?: { x: number; y: number };
} = {}): AppliedRevision {
	const before = snapshotDocument(original);
	let document = before;
	const measure = options.measure ?? estimateText;
	const build = startBuild(document, template, options.images ?? new Map(), measure);
	const entries = read(template);
	const allowed = new Set(planRevision(before, template).rows.filter((row) => accepted.has(row.key)).map((row) => row.key));
	const notes: string[] = [];
	const touched = new Set<string>();
	const known = new Set(before.items.map((item) => item.id));

	const mine = entries.filter(({ entry }) => entry.target && allowed.has(entry.key) && find(before, entry.target));
	const removed = new Set([
		...mine.filter(({ entry }) => entry.remove).map(({ entry }) => entry.target!),
		...template.connectors.filter((connector) => connector.remove && connector.target && allowed.has(connector.key)).map((connector) => connector.target!)
	]);
	const locked = (id: string | undefined) => { const item = find(before, id); return Boolean(item && isLocked(before.items, item)); };
	/** Whether something new will really be there for other things to go into. */
	const arriving = (container: Container): boolean => {
		const holder = entries.find(({ entry }) => entry === container)?.parent;
		return holder && !holder.target ? arriving(holder) : allowed.has(container.key);
	};
	const moving = new Map(mine
		.filter((placed) => !placed.entry.remove && moves(before, placed) && !locked(placed.parent?.target) && (!placed.parent || placed.parent.target || arriving(placed.parent)))
		.map((placed) => [placed.entry.target!, placed]));
	const homes = new Map(before.items.map((item) => [item.id, homeOf(before, item)]));

	if (removed.size) document = removeItems(document, removed);

	// What things say.
	for (const placed of mine) {
		if (placed.entry.remove) continue;
		for (const edit of editsFor(before, placed, [])) document = edit.apply(document, build);
		touched.add(placed.entry.target!);
	}
	for (const { entry } of mine) {
		const item = find(document, entry.target);
		if (item?.type !== 'card' || !(gives(entry, 'body') || gives(entry, 'type'))) continue;
		const was = find(before, item.id)!;
		if (was.type === 'card' && was.body === item.body) continue;
		const stack = find(document, item.stackId);
		const taller = fitCard(item, { measure }, stack?.type === 'stack' && stack.behavior === 'checklist' ? TICK_INSET : 0);
		// A free card grows only into empty board; short of room, its text scrolls.
		const inTheWay = !stack && document.items.some((other) => other.id !== item.id && solid(other) && !frameAround(other, item) &&
			intersects(boundsForItem(document.items, taller), visualBoundsForItem(document.items, other)) && !intersects(boundsForItem(document.items, item), visualBoundsForItem(document.items, other)));
		if (!inTheWay) document = patch(document, item.id, () => taller);
	}

	// Where things are. A thing on its way somewhere takes up no room until it lands.
	const floating = new Set(moving.keys());
	for (const [id, { parent }] of moving) if (parent?.type !== 'stack') document = extractCardFromStack(document, id);

	/** What comes along when something is picked up: a stack's notes, and whatever a frame is around. */
	const cargo = (id: string): Set<string> => {
		const carried = new Set([id]);
		const item = find(document, id);
		if (item?.type === 'frame') {
			for (const other of document.items) if (other.type !== 'connector' && other.id !== id && !moving.has(other.id) && frameContains(item, boundsForItem(document.items, other)) && !locked(other.id)) carried.add(other.id);
		}
		for (const other of document.items) if (isStackMember(other) && other.stackId && carried.has(other.stackId)) carried.add(other.id);
		return carried;
	};
	build.carry = (id) => {
		const placed = moving.get(id);
		const item = find(document, id);
		if (!placed || !item) return null;
		const carried = cargo(id);
		const bounds = visualBoundsForItem(document.items, item);
		const single = carried.size === 1;
		return {
			width: bounds.width, height: bounds.height,
			items: document.items.filter((other) => carried.has(other.id)).map((other) => {
				const together = !single && other.groupId && document.items.every((member) => member.groupId !== other.groupId || carried.has(member.id));
				return shift(together ? other : { ...other, groupId: undefined }, -bounds.x, -bounds.y);
			})
		};
	};

	/** Puts a laid-out block on the board: new things are added, carried ones take their new place. */
	const land = (block: Block, x: number, y: number, groupId?: string) => {
		const landed = new Map(block.items.map((item) => {
			const at = shift(item, x, y);
			const joins = groupId && item.type !== 'connector' && !(isStackMember(item) && item.stackId);
			return [item.id, (joins ? { ...at, groupId } : at) as WhiteboardItem];
		}));
		const fresh = [...landed.values()].filter((item) => !find(document, item.id));
		// A new frame around an old one has to be painted under it.
		const around = fresh.filter((item) => item.type === 'frame' && [...landed.keys()].some((id) => find(document, id)?.type === 'frame'));
		document = { ...document, items: [...around, ...document.items.map((item) => landed.get(item.id) ?? item), ...fresh.filter((item) => !around.includes(item))] };
		for (const id of landed.keys()) { floating.delete(id); if (!known.has(id)) touched.add(id); }
	};

	const loose: TemplateEntry[] = [];
	const wanted = (entry: TemplateEntry) => (entry.target ? moving.has(entry.target) : allowed.has(entry.key));
	for (const { entry: container } of entries) {
		// New containers arrive with their contents; these are the ones already here.
		if (!container.target || (container.type !== 'stack' && container.type !== 'frame')) continue;
		const arrivals = childrenOf(container).filter(wanted);
		const home = find(document, container.target);
		if (!home || removed.has(home.id) || locked(home.id)) {
			loose.push(...arrivals);
			continue;
		}
		if (home.type === 'stack') {
			for (const child of arrivals) {
				if (!child.target) {
					const [block] = layoutAll([child], build, home.behavior === 'checklist' ? TICK_INSET : 0);
					land(block, home.x + home.width + GAP, home.y);
				}
				const id = child.target ?? build.made.get(child.key)!;
				document = insertCardIntoStack(document, id, home.id);
				floating.delete(id);
			}
		} else {
			for (const child of arrivals) {
				if (child.target && cargo(child.target).has(home.id)) {
					notes.push(`“${entryName(child)}” could not go inside something it holds.`);
					moving.delete(child.target);
					floating.delete(child.target);
					continue;
				}
				const [block] = layoutAll([child], build);
				if (!block) continue;
				const spot = roomInFrame(document, home.id, block, build.gap, new Set([...floating, ...block.items.map((item) => item.id)]));
				if (spot) {
					document = spot.document;
					land(block, spot.x, spot.y, home.groupId);
				} else {
					notes.push(`There was no room to grow “${itemLabel(home)}”, so “${block.items[0] ? itemLabel(block.items[0]) : 'something'}” is beside it.`);
					loose.push(child);
				}
			}
		}
	}

	// The order of each stack, now that everyone is in it.
	for (const { entry } of entries) {
		const stack = find(document, entry.target);
		if (entry.type !== 'stack' || stack?.type !== 'stack' || locked(stack.id)) continue;
		const reply = entry.cards.flatMap((card) => card.target ?? build.made.get(card.key) ?? []).filter((id) => stack.cardIds.includes(id));
		const was = find(before, stack.id) as StackItem;
		const settled = stack.cardIds.filter((id) => was.cardIds.includes(id));
		const cardIds = weave(allowed.has(entry.key) && reordered(was, entry) ? reply : weave(settled, reply), stack.cardIds);
		if (cardIds.join() !== stack.cardIds.join()) document = patch(document, stack.id, (item) => ({ ...item, cardIds }) as WhiteboardItem);
	}

	// Frames go on holding the stacks and cards that grew inside them.
	for (const id of touchedInFrames(document, before, homes)) {
		const item = find(document, id)!;
		const frame = find(document, homes.get(id)!);
		if (frame?.type !== 'frame' || moving.has(id)) continue;
		const grown = growFrames(document, frame.id, boundsForItem(document.items, item), floating, id);
		if (grown) document = grown;
	}

	// A stack lengthens over what is under it, as it does when a card is dropped in; say so rather than shove things about.
	for (const { entry } of entries) {
		const stack = find(document, entry.target);
		const was = find(before, entry.target);
		if (stack?.type !== 'stack' || !was) continue;
		const now = boundsForItem(document.items, stack);
		const covers = document.items.some((other) => other.id !== stack.id && solid(other) && !floating.has(other.id) && !frameContains(other, was) &&
			intersects(now, visualBoundsForItem(document.items, other)) && !intersects({ ...now, height: boundsForItem(before.items, was).height }, visualBoundsForItem(document.items, other)));
		if (covers) notes.push(`“${itemLabel(stack)}” grew over something below it.`);
	}

	// Everything on the open board, close to what it came from.
	const blocks = layoutAll([...template.entries.filter(wanted), ...loose], build);
	if (blocks.length) {
		const laid = flow(blocks, build.gap);
		const ids = new Set(laid.items.map((item) => item.id));
		const taken = document.items.filter((item) => solid(item) && !floating.has(item.id) && !ids.has(item.id)).map((item) => visualBoundsForItem(document.items, item));
		const at = besideWork(document, before, touched, laid, taken);
		const fresh = laid.items.filter((item) => solid(item) && !known.has(item.id));
		const groupId = fresh.length > 1 ? makeId('group') : undefined;
		const grouped = { ...laid, items: laid.items.map((item) => (groupId && fresh.includes(item) ? { ...item, groupId } : item)) };
		if (at) land(grouped, at.x, at.y);
		else {
			const placed = placeTemplate({ ...grouped, labels: [] }, options.centre ?? { x: 0, y: 0 }, taken);
			land({ ...grouped, items: placed.map((item) => ({ ...item, createdAt: find(before, item.id)?.createdAt ?? item.createdAt })) }, 0, 0);
		}
	}

	for (const connector of template.connectors) {
		if (connector.remove) continue;
		const from = build.refs.get(connector.from) ?? refTarget(entries, connector.from) ?? connector.from;
		const to = build.refs.get(connector.to) ?? refTarget(entries, connector.to) ?? connector.to;
		if (!find(document, from) || !find(document, to) || from === to) continue;
		if (connector.target) {
			if (!allowed.has(connector.key)) continue;
			document = patch(document, connector.target, (item) => {
				const moved = { ...item, fromId: from, toId: to } as WhiteboardItem;
				return gives(connector, 'label') ? setProperty(moved, 'kind', connector.label || null) : moved;
			});
			touched.add(from).add(to);
		} else if (joinsBoard(before, connector) ? allowed.has(connector.key) : true) {
			if (alreadyDrawn(document, { ...connector, from, to })) continue;
			const made = createConnector(from, to, build.z++);
			document = { ...document, items: [...document.items, connector.label ? setProperty(made, 'kind', connector.label) : made] };
			touched.add(from).add(to);
		}
	}

	document = { ...document, labels: [...before.labels, ...build.added] };
	document = repairDocument(document);
	const here = document.items.filter((item) => item.type !== 'connector').map((item) => item.id);
	return {
		document,
		added: here.filter((id) => !known.has(id)),
		touched: here.filter((id) => touched.has(id)),
		notes: [...new Set(notes)]
	};
}

/** A ref the reply gave to something that was already here. */
function refTarget(entries: Placed[], ref: string): string | undefined {
	return entries.find(({ entry }) => entry.ref === ref)?.entry.target;
}

/** Things that take up board: a stack's notes are part of the stack, and a line is not in the way. */
function solid(item: WhiteboardItem): boolean {
	return item.type !== 'connector' && !(isStackMember(item) && item.stackId);
}

function frameAround(frame: WhiteboardItem, item: WhiteboardItem): boolean {
	return frame.type === 'frame' && frameContains(frame, item);
}

function touchedInFrames(document: WhiteboardDocument, before: WhiteboardDocument, homes: Map<string, string | null>): string[] {
	return document.items.filter((item) => {
		const was = find(before, item.id);
		return was && solid(item) && homes.get(item.id) && boundsForItem(document.items, item).height > boundsForItem(before.items, was).height;
	}).map((item) => item.id);
}

/**
 * Stretches a frame, and every frame around it, to take in `needed`. Null when
 * that would swallow or cover something that was outside: a frame holds
 * whatever it is around, so growing over a neighbour would adopt it.
 */
function growFrames(document: WhiteboardDocument, frameId: string, needed: Bounds, ignore: ReadonlySet<string>, inside?: string): WhiteboardDocument | null {
	const frame = find(document, frameId)!;
	const around = document.items
		.filter((item) => item.type === 'frame' && item.id !== frameId && !ignore.has(item.id) && item.width * item.height > frame.width * frame.height && frameContains(item, frame))
		.sort((a, b) => a.width * a.height - b.width * b.height);
	const chain = [frame, ...around];
	const grown = new Map<string, Bounds>();
	let hold = needed;
	for (const link of chain) {
		const next = unionBounds([link, { ...hold, width: hold.width + FRAME_PADDING, height: hold.height + FRAME_PADDING }])!;
		if (frameContains(link, hold)) break;
		if (isLocked(document.items, link)) return null;
		const blocked = document.items.some((other) => {
			if (!solid(other) || ignore.has(other.id) || other.id === inside || chain.includes(other)) return false;
			const bounds = visualBoundsForItem(document.items, other);
			return !intersects(link, bounds) && intersects(next, bounds);
		});
		if (blocked) return null;
		grown.set(link.id, next);
		hold = next;
	}
	return { ...document, items: document.items.map((item) => (grown.has(item.id) ? { ...item, ...pick(grown.get(item.id)!), updatedAt: now() } : item)) };
}

const pick = ({ x, y, width, height }: Bounds): Bounds => ({ x, y, width, height });

/** An empty spot inside a frame, or one made by growing it down or to the right. */
function roomInFrame(document: WhiteboardDocument, frameId: string, block: Block, gap: number, ignore: ReadonlySet<string>): { document: WhiteboardDocument; x: number; y: number } | null {
	const frame = find(document, frameId)!;
	const others = document.items
		.filter((item) => solid(item) && item.id !== frameId && !ignore.has(item.id) && !frameAround(item, frame))
		.map((item) => visualBoundsForItem(document.items, item));
	const contents = others.filter((bounds) => intersects(frame, bounds));
	const left = frame.x + FRAME_PADDING;
	const top = frame.y + FRAME_HEADER;
	const clear = (x: number, y: number) => others.every((other) => !intersects({ x: x - gap + 1, y: y - gap + 1, width: block.width + gap * 2 - 2, height: block.height + gap * 2 - 2 }, other));

	const spots = [top, ...contents.map((bounds) => bounds.y + bounds.height + gap)].flatMap((y) => [left, ...contents.map((bounds) => bounds.x + bounds.width + gap)].map((x) => ({ x, y })))
		.filter(({ x, y }) => x >= left && y >= top && x + block.width <= frame.x + frame.width - FRAME_PADDING && y + block.height <= frame.y + frame.height - FRAME_PADDING && clear(x, y))
		.sort((a, b) => a.y - b.y || a.x - b.x);
	if (spots[0]) return { document, ...spots[0] };

	const extent = unionBounds(contents);
	const beyond = extent ? [{ x: left, y: Math.max(top, extent.y + extent.height + gap) }, { x: Math.max(left, extent.x + extent.width + gap), y: top }] : [{ x: left, y: top }];
	for (const spot of beyond) {
		if (!others.every((other) => !intersects({ ...spot, width: block.width, height: block.height }, other))) continue;
		const grown = growFrames(document, frameId, { ...spot, width: block.width, height: block.height }, ignore);
		if (grown) return { document: grown, ...spot };
	}
	return null;
}

/** Next to the things the reply was about, on whichever side is empty. */
function besideWork(document: WhiteboardDocument, before: WhiteboardDocument, touched: ReadonlySet<string>, block: Block, taken: Bounds[]): { x: number; y: number } | null {
	const work = document.items.filter((item) => touched.has(item.id) && find(before, item.id) && item.type !== 'connector');
	const frames = document.items.filter((frame) => frame.type === 'frame' && work.some((item) => frameContains(frame, boundsForItem(document.items, item))));
	const near = unionBounds([...work, ...frames].map((item) => visualBoundsForItem(document.items, item)));
	if (!near) return null;
	const gap = GAP * 2;
	const sides = [
		{ x: near.x + near.width + gap, y: near.y },
		{ x: near.x, y: near.y + near.height + gap },
		{ x: near.x - block.width - gap, y: near.y },
		{ x: near.x, y: near.y - block.height - gap }
	];
	return sides.find((side) => taken.every((other) => !intersects({ x: side.x - GAP + 1, y: side.y - GAP + 1, width: block.width + GAP * 2 - 2, height: block.height + GAP * 2 - 2 }, other))) ?? null;
}

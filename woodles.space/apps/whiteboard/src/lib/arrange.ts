/**
 * Setting out things that are already on the board, following the lines
 * between them. A frame moves with what it is around, and a group moves as one.
 */

import { expandGroups, isLocked, unionBounds } from './composition';
import { boundsForItem, intersects, visualBoundsForItem } from './geometry';
import { layOut, type Layout } from './layouts';
import { frameContains, itemLabel } from './navigation';
import { isStackMember, now, type Bounds, type FrameItem, type WhiteboardDocument, type WhiteboardItem } from './model';
import { FRAME_HEADER, FRAME_PADDING, GAP, shift } from './template';

/** Things that take up board: a stack's notes are part of the stack, and a line is not in the way. */
export function solid(item: WhiteboardItem): boolean {
	return item.type !== 'connector' && !(isStackMember(item) && item.stackId);
}

const find = (document: WhiteboardDocument, id: string | undefined) => document.items.find((item) => item.id === id);

function holds(document: WhiteboardDocument, frame: WhiteboardItem, item: WhiteboardItem): boolean {
	if (frame.type !== 'frame' || frame.id === item.id) return false;
	const inner = boundsForItem(document.items, item);
	return frameContains(frame, inner) && (item.type !== 'frame' || frame.width * frame.height > inner.width * inner.height);
}

type Unit = { members: WhiteboardItem[]; bounds: Bounds };

/** What would be set out: the outermost chosen things or, when that is one frame, what is directly in it. */
function unitsOf(document: WhiteboardDocument, ids: string[]): { units: Unit[]; frame: FrameItem | null } {
	const outermost = (items: WhiteboardItem[]) => items.filter((item) => !items.some((other) => holds(document, other, item)));
	const chosen = new Set(expandGroups(document.items, ids));
	let roots = outermost(document.items.filter((item) => solid(item) && chosen.has(item.id)));
	const frame = roots.length === 1 && roots[0].type === 'frame' ? roots[0] : null;
	if (frame) roots = outermost(document.items.filter((item) => solid(item) && holds(document, frame, item)));

	const units = (together: boolean) => {
		const found = new Map<string, WhiteboardItem[]>();
		for (const item of roots) {
			const key = together && item.groupId && item.groupId !== frame?.groupId ? item.groupId : item.id;
			found.set(key, [...found.get(key) ?? [], item]);
		}
		return [...found.values()];
	};
	// One group on its own is there to be set out, not to be moved as a piece.
	const pieces = units(true).length > 1 ? units(true) : units(false);
	return {
		frame,
		units: readingOrder(pieces.map((members) => ({ members, bounds: unionBounds(members.map((item) => visualBoundsForItem(document.items, item)))! })))
	};
}

function readingOrder(units: Unit[]): Unit[] {
	const rows: Unit[][] = [];
	let bottom = 0;
	for (const unit of units.slice().sort((a, b) => a.bounds.y - b.bounds.y || a.bounds.x - b.bounds.x)) {
		if (rows.length && unit.bounds.y + unit.bounds.height / 2 < bottom) rows[rows.length - 1].push(unit);
		else { rows.push([unit]); bottom = unit.bounds.y + unit.bounds.height; }
	}
	return rows.flatMap((row) => row.sort((a, b) => a.bounds.x - b.bounds.x));
}

export function canArrange(document: WhiteboardDocument, ids: string[]): boolean {
	return unitsOf(document, ids).units.length > 1;
}

/** `document` is null when nothing was done, and `note` says why, or what to look out for. */
export function arrangeItems(document: WhiteboardDocument, ids: string[], layout: Layout): { document: WhiteboardDocument | null; note?: string; bounds?: Bounds } {
	const { units, frame } = unitsOf(document, ids);
	if (units.length < 2) return { document: null, note: 'There is only one thing there to arrange.' };

	const owner = new Map<string, number>();
	units.forEach((unit, index) => {
		for (const member of unit.members) {
			owner.set(member.id, index);
			for (const item of document.items) if (solid(item) && holds(document, member, item)) owner.set(item.id, index);
		}
	});
	for (const item of document.items) if (isStackMember(item) && item.stackId && owner.has(item.stackId)) owner.set(item.id, owner.get(item.stackId)!);
	const stuck = document.items.find((item) => owner.has(item.id) && isLocked(document.items, item));
	if (stuck) return { document: null, note: `“${itemLabel(stuck)}” is locked. Unlock it to arrange these.` };

	const lines = document.items.flatMap((item) => {
		if (item.type !== 'connector') return [];
		const [from, to] = [owner.get(item.fromId), owner.get(item.toId)];
		return from === undefined || to === undefined || from === to ? [] : [{ from, to, label: item.properties?.kind }];
	});
	const laid = layOut(units.map((unit) => unit.bounds), lines, layout, GAP);
	const was = unionBounds(units.map((unit) => unit.bounds))!;
	const origin = frame ? { x: frame.x + FRAME_PADDING, y: frame.y + FRAME_HEADER } : was;
	const bounds = { x: origin.x, y: origin.y, width: laid.width, height: laid.height };

	// A frame around it all goes on being around it all.
	const home = frame ?? document.items
		.filter((item): item is FrameItem => item.type === 'frame' && !owner.has(item.id) && frameContains(item, was))
		.sort((a, b) => a.width * a.height - b.width * b.height)[0];
	const grown = home ? growFrames(document, home.id, bounds, new Set(owner.keys())) : document;
	if (!grown) return { document: null, note: `“${itemLabel(home!)}” has no room to grow around that.` };

	const stamp = now();
	const items = grown.items.map((item) => {
		const index = owner.get(item.id);
		if (index === undefined) return item;
		const from = units[index].bounds;
		return { ...shift(item, Math.round(origin.x + laid.at[index].x - from.x), Math.round(origin.y + laid.at[index].y - from.y)), updatedAt: stamp };
	});
	const next = { ...grown, items };
	const covers = document.items.some((item) => {
		if (!solid(item) || owner.has(item.id) || frameContains(item, was)) return false;
		const other = visualBoundsForItem(document.items, item);
		return units.some((unit, index) => intersects({ ...unit.bounds, x: origin.x + laid.at[index].x, y: origin.y + laid.at[index].y }, other) && !intersects(unit.bounds, other));
	});
	return { document: next, bounds: frame ? unionBounds([bounds, find(next, frame.id)!])! : bounds, ...(covers ? { note: 'This now covers something nearby.' } : {}) };
}

/**
 * Stretches a frame, and every frame around it, to take in `needed`. Null when
 * that would swallow or cover something that was outside: a frame holds
 * whatever it is around, so growing over a neighbour would adopt it.
 */
export function growFrames(document: WhiteboardDocument, frameId: string, needed: Bounds, ignore: ReadonlySet<string>, inside?: string): WhiteboardDocument | null {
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

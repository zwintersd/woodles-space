import { isStackColumns, isStackMember, type Bounds, type Camera, type CardItem, type StackMember, type StackItem, type WhiteboardDocument, type WhiteboardItem } from './model';
import { setProperty, statusOf } from './properties';

export const MIN_ZOOM = 0.1;
export const MAX_ZOOM = 4;
export const STACK_HEADER_HEIGHT = 52;
export const STACK_INSET = 14;
export const STACK_GAP = 10;
/**
 * The narrowest a gallery tile is allowed to get. It decides how many fit
 * across; the real tile width then divides the row evenly. At the default
 * stack width this gives two per row, which is the least that reads as a
 * gallery rather than a column.
 */
export const GALLERY_MIN_TILE = 104;
export const GALLERY_TILE_HEIGHT = 96;
/**
 * A queue keeps a strip under its header for the "take the top card" action.
 * Cards are laid out in world coordinates, so the room has to be made here —
 * otherwise the first card is drawn straight over the button.
 */
export const QUEUE_BAR = 34;

/** Where a stack's cards begin, below the header and anything under it. */
export function stackTopInset(stack: StackItem): number {
	return STACK_HEADER_HEIGHT + STACK_INSET + (stack.behavior === 'queue' ? QUEUE_BAR : 0);
}

export function clampZoom(value: number): number {
	return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, value));
}

export function screenToWorld(camera: Camera, point: { x: number; y: number }): { x: number; y: number } {
	return { x: (point.x - camera.x) / camera.zoom, y: (point.y - camera.y) / camera.zoom };
}

export function worldToScreen(camera: Camera, point: { x: number; y: number }): { x: number; y: number } {
	return { x: point.x * camera.zoom + camera.x, y: point.y * camera.zoom + camera.y };
}

export function zoomAroundPoint(camera: Camera, point: { x: number; y: number }, nextZoom: number): Camera {
	const zoom = clampZoom(nextZoom);
	const world = screenToWorld(camera, point);
	return { x: point.x - world.x * zoom, y: point.y - world.y * zoom, zoom };
}

export function fitCamera(bounds: Bounds, viewport: { width: number; height: number }, padding = 96): Camera {
	const safeWidth = Math.max(1, bounds.width + padding * 2);
	const safeHeight = Math.max(1, bounds.height + padding * 2);
	const zoom = clampZoom(Math.min(viewport.width / safeWidth, viewport.height / safeHeight));
	return {
		zoom,
		x: viewport.width / 2 - (bounds.x + bounds.width / 2) * zoom,
		y: viewport.height / 2 - (bounds.y + bounds.height / 2) * zoom
	};
}

export function boundsForItem(items: WhiteboardItem[], item: WhiteboardItem): Bounds {
	if (isStackMember(item) && item.stackId) {
		const stack = items.find((candidate): candidate is StackItem => candidate.id === item.stackId && candidate.type === 'stack');
		if (stack) return stackCardBounds(items, stack, item);
	}
	if (item.type === 'stack') {
		return { ...item, width: Math.max(item.width, stackMinimumWidth(item)), height: Math.max(item.height, stackContentHeight(items, item)) };
	}
	return { x: item.x, y: item.y, width: item.width, height: item.height };
}

/** How many tiles fit across a gallery stack of this width. */
export function galleryColumns(stack: StackItem): number {
	if (isStackColumns(stack.columns)) return stack.columns;
	const usable = Math.max(1, stack.width - STACK_INSET * 2);
	return Math.max(1, Math.floor((usable + STACK_GAP) / (GALLERY_MIN_TILE + STACK_GAP)));
}

/** Explicit columns wrap every stack; old galleries still choose by width. */
export function stackColumns(stack: StackItem): number {
	return isStackColumns(stack.columns) ? stack.columns : stack.behavior === 'gallery' ? galleryColumns(stack) : 1;
}

/** Only explicit layouts impose a new minimum; automatic layouts stay intact. */
export function stackMinimumWidth(stack: StackItem): number {
	if (!isStackColumns(stack.columns)) return 0;
	// Full Cards retain their CSS minimum; gallery tiles can be compact.
	const minimum = stack.behavior === 'gallery' ? GALLERY_MIN_TILE : 150;
	return Math.max(180, STACK_INSET * 2 + minimum * stack.columns + STACK_GAP * (stack.columns - 1));
}

function stackTileWidth(stack: StackItem): number {
	const usable = Math.max(1, Math.max(stack.width, stackMinimumWidth(stack)) - STACK_INSET * 2);
	const columns = stackColumns(stack);
	return Math.max(stack.behavior === 'gallery' ? 80 : 120, (usable - STACK_GAP * (columns - 1)) / columns);
}

export function stackMemberHeight(item: StackMember): number { return Math.max(item.type === 'slip' ? 44 : 72, item.height); }

function laidMemberHeight(stack: StackItem, item: StackMember): number {
	if (item.type === 'card') {
		if (stack.behavior === 'gallery') return GALLERY_TILE_HEIGHT;
		if (isStackColumns(stack.columns)) return Math.max(90, item.height);
	}
	return stackMemberHeight(item);
}

function stackRowHeights(items: WhiteboardItem[], stack: StackItem): number[] {
	const heights: number[] = [];
	const columns = stackColumns(stack);
	stackMembers(items, stack).forEach((item, index) => {
		const row = Math.floor(index / columns);
		heights[row] = Math.max(heights[row] ?? 0, laidMemberHeight(stack, item));
	});
	return heights;
}

export function stackContentHeight(items: WhiteboardItem[], stack: StackItem): number {
	const cards = stackMembers(items, stack);
	if (!cards.length) return stack.height;
	const rows = stackRowHeights(items, stack);
	const inner = rows.reduce((sum, height) => sum + height, 0) + STACK_GAP * (rows.length - 1);
	return Math.max(stack.height, stackTopInset(stack) + inner + STACK_INSET);
}

export function stackCardBounds(items: WhiteboardItem[], stack: StackItem, card: StackMember): Bounds {
	const cards = stackMembers(items, stack);
	const index = Math.max(0, cards.findIndex((candidate) => candidate.id === card.id));
	const top = stack.y + stackTopInset(stack);

	const columns = stackColumns(stack);
	const width = stackTileWidth(stack);
	const row = Math.floor(index / columns);
	const rows = stackRowHeights(items, stack);
	return {
		x: stack.x + STACK_INSET + (index % columns) * (width + STACK_GAP),
		y: top + rows.slice(0, row).reduce((sum, height) => sum + height + STACK_GAP, 0),
		width,
		height: laidMemberHeight(stack, card)
	};
}

export function stackMembers(items: WhiteboardItem[], stack: StackItem): StackMember[] {
	return stack.cardIds
		.map((id) => items.find((candidate): candidate is StackMember => candidate.id === id && isStackMember(candidate)))
		.filter((card): card is StackMember => Boolean(card));
}

export function centerOf(bounds: Bounds): { x: number; y: number } {
	return { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 };
}

export function canRotate(item: WhiteboardItem): boolean {
	return !['connector', 'stack', 'frame'].includes(item.type) && !(isStackMember(item) && item.stackId);
}
export function rotationOf(item: WhiteboardItem): number { return canRotate(item) ? item.rotation ?? 0 : 0; }
export function rotatePoint(point: { x: number; y: number }, degrees: number) {
	const angle = degrees * Math.PI / 180;
	return { x: point.x * Math.cos(angle) - point.y * Math.sin(angle), y: point.x * Math.sin(angle) + point.y * Math.cos(angle) };
}
export function normalizeAngle(degrees: number): number { return Math.round((((degrees + 180) % 360 + 360) % 360 - 180) * 10) / 10; }
export function snappedAngle(degrees: number, force = false): number {
	const snapped = Math.round(degrees / 15) * 15;
	return normalizeAngle(force || Math.abs(snapped - degrees) <= 3 ? snapped : degrees);
}
export function visualBoundsForItem(items: WhiteboardItem[], item: WhiteboardItem): Bounds {
	const bounds = boundsForItem(items, item);
	const angle = rotationOf(item) * Math.PI / 180;
	const width = Math.abs(bounds.width * Math.cos(angle)) + Math.abs(bounds.height * Math.sin(angle));
	const height = Math.abs(bounds.width * Math.sin(angle)) + Math.abs(bounds.height * Math.cos(angle));
	return { x: bounds.x + (bounds.width - width) / 2, y: bounds.y + (bounds.height - height) / 2, width, height };
}

/** Resize in the object's axes, holding its opposite rotated corner in place. */
export function resizedBounds(bounds: Bounds, rotation: number, delta: { x: number; y: number }, minimum: { width: number; height: number }, photo?: { ratio: number; extra: number }): Bounds {
	const local = rotatePoint(delta, -rotation);
	const width = Math.max(minimum.width, bounds.width + local.x);
	const height = photo ? Math.max(minimum.height, (width - 10) / photo.ratio + photo.extra) : Math.max(minimum.height, bounds.height + local.y);
	const shift = rotatePoint({ x: (width - bounds.width) / 2, y: (height - bounds.height) / 2 }, rotation);
	return { x: bounds.x + (bounds.width - width) / 2 + shift.x, y: bounds.y + (bounds.height - height) / 2 + shift.y, width, height };
}

export function intersects(a: Bounds, b: Bounds): boolean {
	return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}

export function normalizeBounds(x: number, y: number, width: number, height: number): Bounds {
	return {
		x: width < 0 ? x + width : x,
		y: height < 0 ? y + height : y,
		width: Math.abs(width),
		height: Math.abs(height)
	};
}

export function connectorEndpoints(items: WhiteboardItem[], connector: Extract<WhiteboardItem, { type: 'connector' }>) {
	const from = items.find((item) => item.id === connector.fromId);
	const to = items.find((item) => item.id === connector.toId);
	if (!from || !to) return null;
	return { from: centerOf(boundsForItem(items, from)), to: centerOf(boundsForItem(items, to)) };
}

/** Clear board between a line's end and the thing it points at. */
const LINE_GAP = 4;

/**
 * The part of a connector there is to see: the line between two middles, cut
 * where it leaves one thing and meets the other, so its arrowhead is not
 * underneath. A note in a stack is met at the edge of the stack.
 */
export function connectorLine(items: WhiteboardItem[], connector: Extract<WhiteboardItem, { type: 'connector' }>) {
	const ends = connectorEndpoints(items, connector);
	if (!ends) return null;
	const [from, to] = [connector.fromId, connector.toId].map((id) => items.find((item) => item.id === id)!);
	const home = (item: WhiteboardItem) => (isStackMember(item) && item.stackId) || item.id;
	const edge = (item: WhiteboardItem) => (home(from) === home(to) ? item : items.find((other) => other.id === home(item)) ?? item);
	const dx = ends.to.x - ends.from.x;
	const dy = ends.to.y - ends.from.y;
	const leaves = wayOut(items, edge(from), ends.from, { x: dx, y: dy });
	const meets = wayOut(items, edge(to), ends.to, { x: -dx, y: -dy });
	const clear = 1 - leaves - meets;
	// Overlapping, or one inside the other: there is no gap to draw it in.
	if (!(clear > 0)) return ends;
	const gap = Math.min(LINE_GAP / Math.hypot(dx, dy), clear / 4);
	const at = (along: number) => ({ x: ends.from.x + dx * along, y: ends.from.y + dy * along });
	return { from: at(leaves + gap), to: at(1 - meets - gap) };
}

/** How far along `way`, as a share of it, a line from inside something reaches its edge. */
function wayOut(items: WhiteboardItem[], item: WhiteboardItem, start: { x: number; y: number }, way: { x: number; y: number }): number {
	const bounds = boundsForItem(items, item);
	const middle = centerOf(bounds);
	const turn = -rotationOf(item);
	const at = rotatePoint({ x: start.x - middle.x, y: start.y - middle.y }, turn);
	const along = rotatePoint(way, turn);
	const reach = (position: number, travel: number, half: number) => (Math.abs(travel) < 1e-9 ? Infinity : ((travel > 0 ? half : -half) - position) / travel);
	return Math.max(0, Math.min(reach(at.x, along.x, bounds.width / 2), reach(at.y, along.y, bounds.height / 2)));
}

export function documentBounds(document: WhiteboardDocument): Bounds | null {
	const bounds = document.items
		.filter((item) => item.type !== 'connector' && !(isStackMember(item) && item.stackId))
		.map((item) => visualBoundsForItem(document.items, item));
	if (!bounds.length) return null;
	const left = Math.min(...bounds.map((bound) => bound.x));
	const top = Math.min(...bounds.map((bound) => bound.y));
	const right = Math.max(...bounds.map((bound) => bound.x + bound.width));
	const bottom = Math.max(...bounds.map((bound) => bound.y + bound.height));
	return { x: left, y: top, width: right - left, height: bottom - top };
}

export function repairDocument(document: WhiteboardDocument): WhiteboardDocument {
	const availableObjects = new Set(document.items.filter((item) => item.type !== 'connector').map((item) => item.id));
	const baseItems = document.items.filter(
		(item) => item.type !== 'connector' || (availableObjects.has(item.fromId) && availableObjects.has(item.toId) && item.fromId !== item.toId)
	) as WhiteboardItem[];
	const stacks = baseItems.filter((item): item is StackItem => item.type === 'stack');
	const cards = baseItems.filter((item): item is StackMember => isStackMember(item));
	const stackIds = new Set(stacks.map((stack) => stack.id));
	const cardsById = new Map(cards.map((card) => [card.id, card]));
	const listedOwners = new Map<string, string[]>();

	for (const stack of stacks) {
		for (const cardId of [...new Set(stack.cardIds)]) {
			if (!cardsById.has(cardId)) continue;
			const owners = listedOwners.get(cardId) ?? [];
			owners.push(stack.id);
			listedOwners.set(cardId, owners);
		}
	}

	// A card's explicit stack wins. If it is missing, retain a single listed
	// membership so legacy or partially-written saves stay useful.
	const ownerByCard = new Map<string, string>();
	for (const card of cards) {
		if (card.stackId && stackIds.has(card.stackId)) {
			ownerByCard.set(card.id, card.stackId);
			continue;
		}
		const listed = listedOwners.get(card.id);
		if (listed?.length) ownerByCard.set(card.id, listed[0]);
	}

	const cardIdsByStack = new Map<string, string[]>();
	for (const stack of stacks) {
		const ordered = [...new Set(stack.cardIds)].filter((cardId) => ownerByCard.get(cardId) === stack.id);
		cardIdsByStack.set(stack.id, ordered);
	}
	for (const card of cards) {
		const owner = ownerByCard.get(card.id);
		if (!owner) continue;
		const ordered = cardIdsByStack.get(owner)!;
		if (!ordered.includes(card.id)) ordered.push(card.id);
	}

	const items = baseItems.map((item) => {
		if (item.type === 'stack') return { ...item, cardIds: cardIdsByStack.get(item.id) ?? [] };
		if (!isStackMember(item)) return item;
		const owner = ownerByCard.get(item.id);
		if (owner) {
			return { ...item, stackId: owner, freePosition: item.freePosition ?? { x: item.x, y: item.y } };
		}
		if (item.stackId) {
			const free = item.freePosition ?? { x: item.x, y: item.y };
			return { ...item, stackId: undefined, freePosition: undefined, x: free.x, y: free.y };
		}
		return item;
	}) as WhiteboardItem[];
	const groupSizes = new Map<string, number>();
	for (const item of items) if (item.groupId && item.type !== 'connector' && !(isStackMember(item) && item.stackId)) groupSizes.set(item.groupId, (groupSizes.get(item.groupId) ?? 0) + 1);
	const grouped = items.map((item) => item.groupId && ((groupSizes.get(item.groupId) ?? 0) < 2 || item.type === 'connector' || (isStackMember(item) && item.stackId)) ? { ...item, groupId: undefined } : item);
	const labelled = conferStackStatuses(repairLabelling(document, grouped));
	return { ...document, items: labelled, journey: repairJourney(document, labelled) };
}

/**
 * A Status stack's title is the status it confers, and every card inside it
 * wears that status. This runs wherever stack membership can change, so there
 * is no way for a card to sit in BUILDING while claiming to be something else —
 * which is what makes dragging a card between stacks *be* the status change
 * rather than something you have to remember to do afterwards.
 *
 * Nothing is taken away on the way out: a card that leaves keeps what it was
 * last told, the same as if it had been typed in by hand.
 */
export function conferStackStatuses(items: WhiteboardItem[]): WhiteboardItem[] {
	const conferred = new Map<string, string>();
	for (const item of items) {
		if (item.type !== 'stack' || item.behavior !== 'status') continue;
		const status = item.title.trim();
		if (!status) continue;
		for (const cardId of item.cardIds) conferred.set(cardId, status);
	}
	if (!conferred.size) return items;
	return items.map((item) => {
		const status = conferred.get(item.id);
		if (!status || !isStackMember(item)) return item;
		return statusOf(item) === status ? item : setProperty(item, 'status', status);
	});
}

/**
 * A label that no longer exists is not a label. Deleting one takes it off
 * everything wearing it, and an object left with an empty property sheet drops
 * the sheet too, so "has no properties" stays the same as never having had any.
 */
function repairLabelling(document: WhiteboardDocument, items: WhiteboardItem[]): WhiteboardItem[] {
	const known = new Set(document.labels.map((label) => label.id));
	return items.map((item) => {
		if (!item.properties) return item;
		const properties: typeof item.properties = { ...item.properties };
		if (properties.labelIds) {
			const kept = [...new Set(properties.labelIds)].filter((id) => known.has(id));
			if (kept.length) properties.labelIds = kept;
			else delete properties.labelIds;
		}
		for (const [key, value] of Object.entries(properties)) {
			if (value === undefined || value === '') delete properties[key as keyof typeof properties];
		}
		if (!Object.keys(properties).length) {
			const { properties: _empty, ...rest } = item;
			return rest as WhiteboardItem;
		}
		return { ...item, properties } as WhiteboardItem;
	});
}

/**
 * A stop whose destination is gone is not a stop. Deleting a frame therefore
 * shortens the journey rather than leaving a step that lands nowhere.
 */
function repairJourney(document: WhiteboardDocument, items: WhiteboardItem[]): WhiteboardDocument['journey'] {
	const itemIds = new Set(items.filter((item) => item.type !== 'connector').map((item) => item.id));
	const viewpointIds = new Set(document.viewpoints.map((viewpoint) => viewpoint.id));
	const seen = new Set<string>();
	const stops = document.journey.stops.filter((stop) => {
		if (seen.has(stop.id)) return false;
		seen.add(stop.id);
		if (stop.target.kind === 'item') return itemIds.has(stop.target.id);
		if (stop.target.kind === 'viewpoint') return viewpointIds.has(stop.target.id);
		return true;
	});
	return stops.length === document.journey.stops.length ? document.journey : { ...document.journey, stops };
}

export function removeItems(document: WhiteboardDocument, ids: Set<string>): WhiteboardDocument {
	const removedStacks = document.items.filter((item): item is StackItem => ids.has(item.id) && item.type === 'stack');
	const items = document.items
		.filter((item) => !ids.has(item.id))
		.filter((item) => item.type !== 'connector' || (!ids.has(item.fromId) && !ids.has(item.toId)))
		.map((item) => {
			if (!isStackMember(item)) return item;
			if (item.stackId && removedStacks.some((stack) => stack.id === item.stackId)) {
				const free = item.freePosition ?? { x: item.x, y: item.y };
				return { ...item, stackId: undefined, freePosition: undefined, x: free.x, y: free.y };
			}
			return item;
		}) as WhiteboardItem[];
	return repairDocument({ ...document, items });
}

export function insertCardIntoStack(document: WhiteboardDocument, cardId: string, stackId: string, index?: number): WhiteboardDocument {
	const card = document.items.find((item): item is StackMember => item.id === cardId && isStackMember(item));
	const stack = document.items.find((item): item is StackItem => item.id === stackId && item.type === 'stack');
	if (!card || !stack) return document;

	const freePosition = card.stackId ? card.freePosition : { x: card.x, y: card.y };
	const nextItems = document.items.map((item) => {
		if (item.type === 'stack') {
			const without = item.cardIds.filter((id) => id !== cardId);
			if (item.id !== stackId) return { ...item, cardIds: without };
			const insertion = Math.max(0, Math.min(index ?? without.length, without.length));
			return { ...item, cardIds: [...without.slice(0, insertion), cardId, ...without.slice(insertion)] };
		}
		if (item.id === cardId && isStackMember(item)) return { ...item, stackId, freePosition };
		return item;
	}) as WhiteboardItem[];
	return { ...document, items: conferStackStatuses(nextItems) };
}

export function extractCardFromStack(document: WhiteboardDocument, cardId: string, point?: { x: number; y: number }): WhiteboardDocument {
	const card = document.items.find((item): item is StackMember => item.id === cardId && isStackMember(item));
	if (!card || !card.stackId) return document;
	const position = point ?? card.freePosition ?? { x: card.x, y: card.y };
	const items = document.items.map((item) => {
		if (item.type === 'stack') return { ...item, cardIds: item.cardIds.filter((id) => id !== cardId) };
		if (item.id === cardId && isStackMember(item)) {
			return { ...item, stackId: undefined, freePosition: undefined, x: position.x, y: position.y };
		}
		return item;
	}) as WhiteboardItem[];
	return { ...document, items };
}

export function stackInsertionIndex(items: WhiteboardItem[], stack: StackItem, point: { x: number; y: number }, excluding: string[] = []): number {
	const cards = stackMembers(items, stack).filter((card) => !excluding.includes(card.id));
	const layout = { ...stack, cardIds: cards.map((card) => card.id) };
	if (stack.behavior === 'gallery' || stackColumns(layout) > 1) {
		const columns = stackColumns(layout);
		for (let row = 0; row < cards.length; row += columns) {
			const boxes = cards.slice(row, row + columns).map((card) => stackCardBounds(items, layout, card));
			const bottom = Math.max(...boxes.map((box) => box.y + box.height));
			if (point.y <= bottom + STACK_GAP / 2) {
				for (let col = 0; col < boxes.length; col++) if (point.x < boxes[col].x + boxes[col].width / 2) return row + col;
				return Math.min(row + columns, cards.length);
			}
		}
		return cards.length;
	}
	for (let i = 0; i < cards.length; i++) {
		const bounds = stackCardBounds(items, layout, cards[i]);
		if (point.y < bounds.y + bounds.height / 2) return i;
	}
	return cards.length;
}

export function reorderStackCard(document: WhiteboardDocument, stackId: string, cardId: string, pointY: number, pointX?: number): WhiteboardDocument {
	const stack = document.items.find((item): item is StackItem => item.id === stackId && item.type === 'stack');
	if (!stack || !stack.cardIds.includes(cardId)) return document;
	const index = stackInsertionIndex(document.items, stack, { x: pointX ?? stack.x, y: pointY }, [cardId]);
	return insertCardIntoStack(document, cardId, stackId, index);
}

// Generic names for new callers; the Card names remain compatible with older callers.
export { stackCardBounds as stackMemberBounds, insertCardIntoStack as insertIntoStack, extractCardFromStack as extractFromStack, reorderStackCard as reorderStackItem };

/** Card-only compatibility view; stackMembers includes Slips in the shared order. */
export function stackCards(items: WhiteboardItem[], stack: StackItem): CardItem[] { return stackMembers(items, stack).filter((item): item is CardItem => item.type === 'card'); }

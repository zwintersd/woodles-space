/**
 * Ways to set boxes out: nothing here knows what is in them.
 *
 * A connector is drawn as a straight line between two middles, underneath
 * everything, so a layout is only right if those lines run over empty board.
 * Flow and tree put things in ranks along the lines, then open the ranks up
 * until nothing sits on one.
 */

export const LAYOUTS = ['grid', 'flow', 'tree', 'timeline', 'columns'] as const;
export type Layout = (typeof LAYOUTS)[number];

export type Box = { width: number; height: number };
/** Boxes by index, `from` before `to`. */
export type Edge = { from: number; to: number; label?: string };
export type LaidOut = { at: { x: number; y: number }[]; width: number; height: number };

const ROW_LIMIT = 4;
/** Room for a line and its arrowhead to be seen between two ranks. */
const RANK_GAP = 72;
const LABEL_CHAR = 7;
const LABEL_SIDES = 36;
/** A line on its way past a rank needs a little room of its own in it. */
const PASSING = 12;
/** Past this a line is so long that running behind a corner is the lesser trouble. */
const MOST_STRETCH = 8;

export function isLayout(value: unknown): value is Layout {
	return typeof value === 'string' && (LAYOUTS as readonly string[]).includes(value);
}

/** With no layout asked for, lines decide: things that are joined up flow, and the rest is a grid. */
export function layOut(boxes: Box[], edges: Edge[], layout: Layout | undefined, gap: number): LaidOut {
	const lines = edges.filter((edge) => edge.from !== edge.to && boxes[edge.from] && boxes[edge.to]);
	switch (layout ?? (lines.length ? 'flow' : 'grid')) {
		case 'flow': return ranked(boxes, lines, gap, true);
		case 'tree': return ranked(boxes, lines, gap, false);
		case 'timeline': return timeline(boxes, lines, gap);
		case 'columns': return columns(boxes, gap);
		default: return grid(boxes, gap);
	}
}

/** Rows of up to four, left to right, in the order they were given. */
function grid(boxes: Box[], gap: number): LaidOut {
	const across = Math.min(ROW_LIMIT, Math.max(1, Math.ceil(Math.sqrt(boxes.length))));
	const at: LaidOut['at'] = [];
	let y = 0;
	for (let start = 0; start < boxes.length; start += across) {
		const row = boxes.slice(start, start + across);
		let x = 0;
		for (const box of row) {
			at.push({ x, y });
			x += box.width + gap;
		}
		y += Math.max(...row.map((box) => box.height)) + gap;
	}
	return framed(boxes, at);
}

/** Each box goes to the shortest column, so uneven heights still pack. */
function columns(boxes: Box[], gap: number): LaidOut {
	const across = Math.min(ROW_LIMIT, Math.max(1, Math.ceil(Math.sqrt(boxes.length))));
	const heights = Array.from({ length: across }, () => 0);
	const width = Math.max(0, ...boxes.map((box) => box.width));
	return framed(boxes, boxes.map((box) => {
		const column = heights.indexOf(Math.min(...heights));
		const y = heights[column];
		heights[column] += box.height + gap;
		return { x: column * (width + gap), y };
	}));
}

/** One row of things in order: tops level or, with lines to keep straight, middles. Lines only change the order where they disagree with it. */
function timeline(boxes: Box[], edges: Edge[], gap: number): LaidOut {
	const order = inOrder(boxes.length, acyclic(boxes.length, edges));
	const middle = Math.max(0, ...boxes.map((box) => box.height)) / 2;
	const at: LaidOut['at'] = Array(boxes.length);
	let x = 0;
	order.forEach((index, place) => {
		const next = order[place + 1];
		at[index] = { x, y: edges.length ? middle - boxes[index].height / 2 : 0 };
		const joined = edges.filter((edge) => (edge.from === index && edge.to === next) || (edge.to === index && edge.from === next));
		x += boxes[index].width + (joined.length ? rankGap(joined, true, gap) : gap);
	});
	return framed(boxes, at);
}

/** Turns round whichever lines close a loop, so there is a first and a last. */
function acyclic(count: number, edges: Edge[]): Edge[] {
	const out: Edge[][] = Array.from({ length: count }, () => []);
	for (const edge of edges) out[edge.from].push(edge);
	const state = Array(count).fill(0);
	const turned = new Set<Edge>();
	const visit = (start: number) => {
		const path = [{ node: start, next: 0 }];
		state[start] = 1;
		while (path.length) {
			const top = path[path.length - 1];
			const edge = out[top.node][top.next++];
			if (!edge) { state[top.node] = 2; path.pop(); }
			else if (state[edge.to] === 1) turned.add(edge);
			else if (state[edge.to] === 0) { state[edge.to] = 1; path.push({ node: edge.to, next: 0 }); }
		}
	};
	// Begin where nothing leads in, so a loop is cut at its far end.
	const entered = new Set(edges.map((edge) => edge.to));
	for (let node = 0; node < count; node++) if (!entered.has(node) && !state[node]) visit(node);
	for (let node = 0; node < count; node++) if (!state[node]) visit(node);
	return edges.map((edge) => (turned.has(edge) ? { ...edge, from: edge.to, to: edge.from } : edge));
}

/** The given order, except that nothing comes before what leads to it. */
function inOrder(count: number, edges: Edge[]): number[] {
	const waiting = Array(count).fill(0);
	for (const edge of edges) waiting[edge.to]++;
	const left = new Set(Array.from({ length: count }, (_, index) => index));
	const order: number[] = [];
	while (left.size) {
		const next = [...left].find((index) => waiting[index] === 0)!;
		left.delete(next);
		order.push(next);
		for (const edge of edges) if (edge.from === next) waiting[edge.to]--;
	}
	return order;
}

function rankGap(edges: Edge[], across: boolean, gap: number): number {
	const longest = Math.max(0, ...edges.map((edge) => edge.label?.length ?? 0));
	return Math.max(gap, RANK_GAP, across && longest ? longest * LABEL_CHAR + LABEL_SIDES : 0);
}

// ── Ranks ───────────────────────────────────────────────────────────────

/** `along` runs with the lines and `across` over them: a tree is a flow on its side. */
type Node = { index: number | null; along: number; across: number; rank: number };

function ranked(boxes: Box[], edges: Edge[], gap: number, sideways: boolean): LaidOut {
	const at: LaidOut['at'] = Array(boxes.length);
	const joined = pieces(boxes.length, edges);
	const alone = joined.filter((piece) => piece.length === 1).map(([index]) => index);
	let edge = 0;
	for (const piece of joined.filter((candidate) => candidate.length > 1)) {
		const inside = new Set(piece);
		const laid = rankPiece(boxes, piece, edges.filter((line) => inside.has(line.from)), gap, sideways);
		for (const [index, spot] of laid.at) at[index] = sideways ? { x: spot.along, y: spot.across + edge } : { x: spot.across + edge, y: spot.along };
		edge += laid.across + gap * 2;
	}
	if (alone.length) {
		// Whatever is joined to nothing sits after the rest, out of the way of the lines.
		const loose = grid(alone.map((index) => boxes[index]), gap);
		alone.forEach((index, place) => { at[index] = sideways ? { x: loose.at[place].x, y: loose.at[place].y + edge } : { x: loose.at[place].x + edge, y: loose.at[place].y }; });
	}
	return framed(boxes, at);
}

function pieces(count: number, edges: Edge[]): number[][] {
	const home = Array.from({ length: count }, (_, index) => index);
	const root = (index: number): number => { while (home[index] !== index) index = home[index] = home[home[index]]; return index; };
	for (const edge of edges) {
		const [a, b] = [root(edge.from), root(edge.to)];
		if (a !== b) home[Math.max(a, b)] = Math.min(a, b);
	}
	const found = new Map<number, number[]>();
	for (let index = 0; index < count; index++) found.set(root(index), [...found.get(root(index)) ?? [], index]);
	return [...found.values()];
}

function rankPiece(boxes: Box[], piece: number[], drawn: Edge[], gap: number, sideways: boolean) {
	const place = new Map(piece.map((index, position) => [index, position]));
	const lines = acyclic(piece.length, drawn.map((edge) => ({ ...edge, from: place.get(edge.from)!, to: place.get(edge.to)! })));
	const nodes: Node[] = piece.map((index) => ({
		index, rank: 0,
		along: sideways ? boxes[index].width : boxes[index].height,
		across: sideways ? boxes[index].height : boxes[index].width
	}));

	const order = inOrder(nodes.length, lines);
	for (const from of order) for (const line of lines) if (line.from === from) nodes[line.to].rank = Math.max(nodes[line.to].rank, nodes[from].rank + 1);
	// A start with one thing to lead to sits right beside it, not at the far edge.
	for (const from of [...order].reverse()) {
		const ahead = lines.filter((line) => line.from === from).map((line) => nodes[line.to].rank);
		if (ahead.length && !lines.some((line) => line.to === from)) nodes[from].rank = Math.min(...ahead) - 1;
	}

	// A line that crosses a rank holds a place in it.
	const steps: { from: number; to: number }[] = [];
	for (const line of lines) {
		let from = line.from;
		for (let rank = nodes[line.from].rank + 1; rank < nodes[line.to].rank; rank++) {
			nodes.push({ index: null, along: 0, across: PASSING, rank });
			steps.push({ from, to: nodes.length - 1 });
			from = nodes.length - 1;
		}
		steps.push({ from, to: line.to });
	}
	const near: number[][] = nodes.map(() => []);
	for (const step of steps) { near[step.from].push(step.to); near[step.to].push(step.from); }

	const ranks: number[][] = [];
	nodes.forEach((node, index) => (ranks[node.rank] ??= []).push(index));
	const best = untangle(ranks, nodes, near, steps);
	const middles = settle(best, nodes, near, gap);

	const labels = best.slice(1).map((_, rank) => rankGap(lines.filter((line) => nodes[line.from].rank <= rank && nodes[line.to].rank > rank), sideways, gap));
	let chosen: { at: Map<number, { along: number; across: number }>; across: number; behind: number } | null = null;
	// Steep lines clip the corners of whatever they fan out past; only the gaps those lines cross open up.
	const stretch = labels.map(() => 1);
	for (let tries = 0; tries < 40; tries++) {
		const start: number[] = [];
		let along = 0;
		best.forEach((rank, number) => {
			start[number] = along;
			along += Math.max(...rank.map((index) => nodes[index].along)) + (labels[number] ?? 0) * (stretch[number] ?? 1);
		});
		const spots = nodes.map((node, index) => {
			const depth = Math.max(...best[node.rank].map((other) => nodes[other].along));
			return { along: start[node.rank] + (depth - node.along) / 2, across: middles[index] - node.across / 2 };
		});
		const real = nodes.flatMap((node, index) => (node.index === null ? [] : [index]));
		const edge = Math.min(...real.map((index) => spots[index].across));
		const drawnAt = real.map((index) => ({ x: spots[index].along, y: spots[index].across, width: nodes[index].along, height: nodes[index].across }));
		const hidden = lines.filter((line) => passes(drawnAt, [line]));
		const behind = passes(drawnAt, hidden);
		if (!chosen || behind < chosen.behind) {
			chosen = {
				behind,
				at: new Map(real.map((index) => [nodes[index].index!, { along: spots[index].along, across: spots[index].across - edge }])),
				across: Math.max(...real.map((index) => spots[index].across + nodes[index].across)) - edge
			};
		}
		const tight = labels.map((_, number) => number).filter((number) => stretch[number] < MOST_STRETCH && hidden.some((line) => nodes[line.from].rank <= number && nodes[line.to].rank > number));
		if (!tight.length) break;
		for (const number of tight) stretch[number] = Math.min(MOST_STRETCH, stretch[number] * 1.2);
	}
	return chosen!;
}

/** Reorders each rank by where its neighbours are, keeping whichever pass crossed fewest lines. */
function untangle(ranks: number[][], nodes: Node[], near: number[][], steps: { from: number; to: number }[]): number[][] {
	let current = ranks.map((rank) => [...rank]);
	let best = current;
	let fewest = crossings(current, nodes, steps);
	for (let pass = 0; pass < 8 && fewest; pass++) {
		const down = pass % 2 === 0;
		current = current.map((rank) => [...rank]);
		const numbers = current.map((_, number) => number);
		for (const number of down ? numbers.slice(1) : numbers.slice(0, -1).reverse()) {
			const beside = current[down ? number - 1 : number + 1];
			const weight = new Map(current[number].map((index, position) => {
				const places = near[index].map((other) => beside.indexOf(other)).filter((found) => found >= 0);
				return [index, places.length ? places.reduce((sum, found) => sum + found, 0) / places.length : position];
			}));
			current[number].sort((a, b) => weight.get(a)! - weight.get(b)!);
		}
		const crossed = crossings(current, nodes, steps);
		if (crossed < fewest) { fewest = crossed; best = current; }
	}
	return best;
}

function crossings(ranks: number[][], nodes: Node[], steps: { from: number; to: number }[]): number {
	const position = new Map(ranks.flatMap((rank) => rank.map((index, place) => [index, place] as const)));
	let count = 0;
	for (let a = 0; a < steps.length; a++) for (let b = a + 1; b < steps.length; b++) {
		if (nodes[steps[a].from].rank !== nodes[steps[b].from].rank) continue;
		if ((position.get(steps[a].from)! - position.get(steps[b].from)!) * (position.get(steps[a].to)! - position.get(steps[b].to)!) < 0) count++;
	}
	return count;
}

/** Pulls everything level with what it is joined to, as far as its neighbours in the rank allow. */
function settle(ranks: number[][], nodes: Node[], near: number[][], gap: number): number[] {
	const middles: number[] = Array(nodes.length).fill(0);
	for (const rank of ranks) {
		let across = 0;
		for (const index of rank) {
			middles[index] = across + nodes[index].across / 2;
			across += nodes[index].across + gap;
		}
	}
	for (let pass = 0; pass < 12; pass++) {
		for (const rank of pass % 2 ? [...ranks].reverse() : ranks) {
			const wanted = rank.map((index) => {
				// The last pass looks both ways; before that, only at the side just settled.
				const others = near[index].filter((other) => pass > 9 || (pass % 2 ? nodes[other].rank > nodes[index].rank : nodes[other].rank < nodes[index].rank));
				return others.length ? others.reduce((sum, other) => sum + middles[other], 0) / others.length : middles[index];
			});
			const offsets: number[] = [];
			rank.forEach((index, place) => { offsets[place] = place ? offsets[place - 1] + (nodes[rank[place - 1]].across + nodes[index].across) / 2 + gap : 0; });
			level(wanted.map((middle, place) => middle - offsets[place])).forEach((value, place) => { middles[rank[place]] = value + offsets[place]; });
		}
	}
	return middles;
}

/** The closest rising list to this one: neighbours that would overlap share the difference. */
function level(values: number[]): number[] {
	const runs: { sum: number; count: number }[] = [];
	for (const value of values) {
		runs.push({ sum: value, count: 1 });
		while (runs.length > 1 && runs[runs.length - 2].sum / runs[runs.length - 2].count > runs[runs.length - 1].sum / runs[runs.length - 1].count) {
			const last = runs.pop()!;
			runs[runs.length - 1].sum += last.sum;
			runs[runs.length - 1].count += last.count;
		}
	}
	return runs.flatMap((run) => Array(run.count).fill(run.sum / run.count));
}

/** How many times a line runs behind a box it does not belong to. */
export function passes(boxes: { x: number; y: number; width: number; height: number }[], edges: Edge[]): number {
	let count = 0;
	for (const edge of edges) {
		const [a, b] = [boxes[edge.from], boxes[edge.to]].map((box) => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 }));
		boxes.forEach((box, index) => { if (index !== edge.from && index !== edge.to && meets(a, b, box)) count++; });
	}
	return count;
}

function meets(a: { x: number; y: number }, b: { x: number; y: number }, box: { x: number; y: number; width: number; height: number }): boolean {
	let enter = 0;
	let leave = 1;
	for (const [start, travel, low, high] of [[a.x, b.x - a.x, box.x, box.x + box.width], [a.y, b.y - a.y, box.y, box.y + box.height]]) {
		if (Math.abs(travel) < 1e-9) {
			if (start <= low || start >= high) return false;
			continue;
		}
		const [first, last] = [(low - start) / travel, (high - start) / travel].sort((one, two) => one - two);
		enter = Math.max(enter, first);
		leave = Math.min(leave, last);
	}
	return enter < leave;
}

function framed(boxes: Box[], at: LaidOut['at']): LaidOut {
	return {
		at,
		width: Math.max(0, ...at.map((spot, index) => spot.x + boxes[index].width)),
		height: Math.max(0, ...at.map((spot, index) => spot.y + boxes[index].height))
	};
}

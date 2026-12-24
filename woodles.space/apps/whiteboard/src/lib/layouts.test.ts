import { describe, expect, it } from 'vitest';
import { layOut, LAYOUTS, passes, type Box, type Edge, type Layout } from './layouts';

const cards = (count: number): Box[] => Array.from({ length: count }, () => ({ width: 250, height: 150 }));
const placed = (boxes: Box[], edges: Edge[], layout?: Layout) => layOut(boxes, edges, layout, 24).at.map((spot, index) => ({ ...spot, ...boxes[index] }));
const overlaps = (boxes: ReturnType<typeof placed>) => boxes.flatMap((a, index) => boxes.slice(index + 1).filter((b) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height)).length;
const chain = (count: number): Edge[] => Array.from({ length: count - 1 }, (_, index) => ({ from: index, to: index + 1 }));
const star = (count: number): Edge[] => Array.from({ length: count - 1 }, (_, index) => ({ from: 0, to: index + 1 }));

describe('layOut', () => {
	it('keeps a grid for things with nothing between them', () => {
		expect(placed(cards(4), []).map(({ x, y }) => [x, y])).toEqual([[0, 0], [274, 0], [0, 174], [274, 174]]);
	});

	it('runs a chain in one straight line', () => {
		const boxes = placed(cards(5), chain(5));
		expect(new Set(boxes.map((box) => box.y)).size).toBe(1);
		expect(boxes.map((box) => box.x)).toEqual([...boxes.map((box) => box.x)].sort((a, b) => a - b));
		const down = placed(cards(5), chain(5), 'tree');
		expect(new Set(down.map((box) => box.x)).size).toBe(1);
	});

	it('draws eight lines out of one card without running behind another', () => {
		for (const layout of ['flow', 'tree'] as const) {
			const boxes = placed(cards(9), star(9), layout);
			expect(passes(boxes, star(9))).toBe(0);
			expect(overlaps(boxes)).toBe(0);
		}
	});

	it('puts a parent in the middle of its children', () => {
		const [parent, first, second] = placed(cards(3), star(3), 'tree');
		expect(parent.x).toBeCloseTo((first.x + second.x) / 2);
		expect(first.y).toBe(second.y);
		expect(first.y).toBeGreaterThan(parent.y + parent.height);
	});

	it('uncrosses lines that would cross in the order given', () => {
		const [, , c, d] = placed(cards(4), [{ from: 0, to: 3 }, { from: 1, to: 2 }]);
		expect(d.y).toBeLessThan(c.y);
	});

	it('leaves room between ranks for the longest label', () => {
		const [a, b] = placed(cards(2), [{ from: 0, to: 1, label: 'depends entirely upon it' }]);
		expect(b.x - (a.x + a.width)).toBeGreaterThanOrEqual(24 * 7);
	});

	it('copes with loops, doubles and lines to itself', () => {
		const edges = [...chain(4), { from: 3, to: 0 }, { from: 0, to: 1 }, { from: 2, to: 2 }];
		for (const layout of LAYOUTS) {
			const boxes = placed(cards(5), edges, layout);
			expect(boxes.every((box) => Number.isFinite(box.x) && Number.isFinite(box.y) && box.x >= 0 && box.y >= 0)).toBe(true);
			expect(overlaps(boxes)).toBe(0);
		}
	});

	it('keeps a timeline in the order written, on one level', () => {
		const sizes = [{ width: 100, height: 50 }, { width: 250, height: 200 }, { width: 90, height: 90 }];
		const boxes = placed(sizes, [], 'timeline');
		expect(boxes.map((box) => box.y)).toEqual([0, 0, 0]);
		expect(placed(sizes, chain(3), 'timeline').map((box) => box.y + box.height / 2)).toEqual([100, 100, 100]);
		expect(boxes[2].x).toBeGreaterThan(boxes[1].x);
	});

	it('never overlaps boxes, whatever is joined to what', () => {
		let seed = 7;
		const random = (limit: number) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return Math.floor((seed / 0x80000000) * limit); };
		for (let round = 0; round < 200; round++) {
			const boxes = Array.from({ length: 1 + random(12) }, () => ({ width: 100 + random(300), height: 50 + random(300) }));
			const edges = Array.from({ length: random(16) }, () => ({ from: random(boxes.length), to: random(boxes.length) }));
			for (const layout of LAYOUTS) expect(overlaps(placed(boxes, edges, layout))).toBe(0);
		}
	});
});

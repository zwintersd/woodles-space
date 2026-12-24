import { describe, expect, it } from 'vitest';
import { arrangeItems, canArrange } from './arrange';
import { boundsForItem, visualBoundsForItem } from './geometry';
import { passes, type Layout } from './layouts';
import { frameContains } from './navigation';
import { createCard, createConnector, createEmptyBoard, createFrame, createStack, type WhiteboardDocument, type WhiteboardItem } from './model';

const boardOf = (items: WhiteboardItem[]): WhiteboardDocument => ({ ...createEmptyBoard(), items });
const at = (board: WhiteboardDocument, id: string) => board.items.find((item) => item.id === id)!;
const arranged = (board: WhiteboardDocument, ids: string[], layout: Layout) => arrangeItems(board, ids, layout).document!;

describe('arrangeItems', () => {
	it('sets a tangle out along its connectors, from the same corner', () => {
		const cards = [0, 1, 2, 3, 4].map((index) => createCard(100 + (index * 37) % 90, 50 + index * 20, index + 10));
		const lines = [1, 2, 3, 4].map((index) => createConnector(cards[0].id, cards[index].id, index));
		const board = boardOf([...cards, ...lines]);
		const next = arranged(board, cards.map((card) => card.id), 'tree');
		const boxes = cards.map((card) => visualBoundsForItem(next.items, at(next, card.id)));
		expect(passes(boxes, [1, 2, 3, 4].map((to) => ({ from: 0, to })))).toBe(0);
		expect(Math.min(...boxes.map((box) => box.x))).toBe(Math.min(...cards.map((card) => card.x)));
		expect(boxes.slice(1).every((box) => box.y > boxes[0].y + boxes[0].height)).toBe(true);
	});

	it('takes a frame’s contents and a stack’s notes along', () => {
		const frame = createFrame(0, 0, 400, 300);
		const inside = createCard(40, 60, 11);
		const note = createCard(0, 0, 12);
		const stack = { ...createStack(900, 500, 13), cardIds: [note.id] };
		const board = boardOf([frame, inside, { ...note, stackId: stack.id }, stack, createConnector(note.id, inside.id, 14)]);
		const next = arranged(board, [frame.id, stack.id], 'flow');
		expect(at(next, stack.id).x).toBeLessThan(at(next, frame.id).x);
		expect(at(next, inside.id).x - at(next, frame.id).x).toBe(40);
		expect(at(next, inside.id).y - at(next, frame.id).y).toBe(60);
	});

	it('arranges inside a single frame, which grows to hold it', () => {
		const frame = createFrame(0, 0, 320, 600);
		const cards = [60, 230, 400].map((y, index) => createCard(24, y, 11 + index));
		const next = arranged(boardOf([frame, ...cards]), [frame.id], 'timeline');
		expect(cards.map((card) => at(next, card.id).y)).toEqual([56, 56, 56]);
		for (const card of cards) expect(frameContains(at(next, frame.id), boundsForItem(next.items, at(next, card.id)))).toBe(true);
	});

	it('opens up a lone group, and moves several as pieces', () => {
		const cards = [0, 1, 2, 3].map((index) => ({ ...createCard(index * 10, index * 200, index + 10), groupId: index < 2 ? 'a' : 'b' }));
		const lone = arranged(boardOf(cards.slice(0, 2)), [cards[0].id], 'timeline');
		expect(at(lone, cards[1].id).y).toBe(at(lone, cards[0].id).y);
		const both = arranged(boardOf(cards), cards.map((card) => card.id), 'timeline');
		expect(at(both, cards[1].id).y - at(both, cards[0].id).y).toBe(200);
		expect(at(both, cards[2].id).x).toBeGreaterThan(at(both, cards[1].id).x + 250);
	});

	it('refuses what is locked, alone, or hemmed in, and says why', () => {
		const frame = createFrame(0, 0, 320, 600);
		const cards = [60, 230].map((y, index) => createCard(24, y, 11 + index));
		const beside = createCard(400, 60, 20);
		expect(arrangeItems(boardOf([frame, ...cards, beside]), [frame.id], 'timeline')).toMatchObject({ document: null, note: expect.stringMatching(/no room/) });
		expect(arrangeItems(boardOf([cards[0], { ...cards[1], locked: true }]), cards.map((card) => card.id), 'grid')).toMatchObject({ document: null, note: expect.stringMatching(/locked/) });
		expect(canArrange(boardOf(cards), [cards[0].id])).toBe(false);
	});
});

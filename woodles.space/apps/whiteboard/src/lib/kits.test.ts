import { describe, expect, it } from 'vitest';
import { repairDocument } from './geometry';
import { blanksIn, buildKit, createKitLibrary, kitFromSelection, KITS_KEY, STARTERS, starterKit } from './kits';
import { createCard, createConnector, createEmptyBoard, createFrame, createImage, createLabel, createStack, isWhiteboardDocument, type WhiteboardDocument } from './model';

function memory() {
	const held = new Map<string, string>();
	return { getItem: (key: string) => held.get(key) ?? null, setItem: (key: string, value: string) => void held.set(key, value), removeItem: (key: string) => void held.delete(key) };
}

function sample() {
	const label = createLabel('Kitchen', 'sage');
	const frame = { ...createFrame(500, 300, 700, 500), title: 'About {{Project}}' };
	const card = { ...createCard(530, 360, 11), title: 'Hello', body: 'For {{ project }} by {{deadline}}', locked: true, rotation: 5, appearance: { fill: '#ffeecc' }, properties: { labelIds: [label.id], kind: '{{role}}' }, artifacts: [{ app: 'write', kind: 'document', id: 'x' }] };
	const note = { ...createCard(0, 0, 12), title: 'Note' };
	const stack = { ...createStack(860, 360, 13), title: '{{project}} work', behavior: 'status' as const, cardIds: [note.id] };
	const image = createImage(530, 560, 'asset-1', 'a.jpg', 2, 14);
	const outside = createCard(5000, 0, 15);
	const board = repairDocument({ ...createEmptyBoard(), labels: [label, createLabel('Unused', 'rose')], items: [frame, card, { ...note, stackId: stack.id }, stack, image, outside, createConnector(card.id, image.id, 16), createConnector(card.id, outside.id, 17)] });
	return { board, frame };
}

const onto = (board: WhiteboardDocument, built: ReturnType<typeof buildKit>): WhiteboardDocument => ({ ...board, labels: [...board.labels, ...built.labels], items: [...board.items, ...built.items] });

describe('kits', () => {
	it('keeps a frame with everything in it, as it was arranged', () => {
		const { board, frame } = sample();
		const kit = kitFromSelection(board, [frame.id], '  My   kit ')!;
		expect(kit.name).toBe('My kit');
		expect(kit.items.map((item) => item.type).sort()).toEqual(['card', 'card', 'connector', 'frame', 'image', 'stack']);
		expect(kit.labels.map((label) => label.name)).toEqual(['Kitchen']);
		const card = kit.items.find((item) => item.type === 'card' && item.title === 'Hello')!;
		expect(card).toMatchObject({ x: 30, y: 60, rotation: 5, appearance: { fill: '#ffeecc' } });
		expect(card.locked).toBeUndefined();
		expect(card.artifacts).toBeUndefined();
	});

	it('asks for each blank once and fills it everywhere, leaving the unanswered marked', () => {
		const { board, frame } = sample();
		const kit = kitFromSelection(board, [frame.id], 'Kit')!;
		expect(blanksIn(kit.items).map((name) => name.toLowerCase()).sort()).toEqual(['deadline', 'project', 'role']);
		const built = buildKit(createEmptyBoard(), kit, { Project: 'Soup', role: 'Cook', deadline: ' ' });
		const words = JSON.stringify(built.items);
		expect(words).toContain('About Soup');
		expect(words).toContain('For Soup by {{deadline}}');
		expect(built.items.find((item) => item.type === 'card' && item.title === 'Hello')?.properties?.kind).toBe('Cook');
		expect(built.items.find((item) => item.type === 'card' && item.title === 'Note')?.properties?.status).toBe('Soup work');
	});

	it('can be used twice on one board without sharing an id or a label', () => {
		const { board, frame } = sample();
		const kit = kitFromSelection(board, [frame.id], 'Kit')!;
		let next = onto(board, buildKit(board, kit));
		next = onto(next, buildKit(next, kit));
		expect(isWhiteboardDocument(next)).toBe(true);
		expect(repairDocument(next).items).toEqual(next.items);
		expect(next.labels).toHaveLength(2);
		expect(next.items).toHaveLength(board.items.length + kit.items.length * 2);
	});

	it('saves, renames and removes, and says which pictures it needs', () => {
		const { board, frame } = sample();
		const storage = memory();
		const library = createKitLibrary(storage);
		const kit = kitFromSelection(board, [frame.id], 'Kit')!;
		expect(library.add(kit).ok).toBe(true);
		library.rename(kit.id, 'Better');
		expect(createKitLibrary(storage).list()).toMatchObject([{ id: kit.id, name: 'Better' }]);
		expect([...library.assets()]).toEqual(['asset-1']);
		library.remove(kit.id);
		expect(library.list()).toEqual([]);
	});

	it('loses only the kit it cannot read when an older shelf is opened', () => {
		const { board, frame } = sample();
		const storage = memory();
		const kit = JSON.parse(JSON.stringify(kitFromSelection(board, [frame.id], 'Kit')));
		storage.setItem(KITS_KEY, JSON.stringify({ woodles: 'woodles-persistence', schemaVersion: 9, savedAt: '2026-01-01', data: [{ id: 'bad' }, null, kit] }));
		expect(createKitLibrary(storage).list().map((one) => one.name)).toEqual(['Kit']);
		createKitLibrary(storage).rename(kit.id, 'Still here');
		expect(createKitLibrary(storage).list().map((one) => one.name)).toEqual(['Still here']);
		expect(JSON.parse(storage.getItem(KITS_KEY)!).data).toHaveLength(3);
	});

	it('leaves a shelf from a newer version alone', () => {
		const { board, frame } = sample();
		const storage = memory();
		const newer = JSON.stringify({ woodles: 'woodles-persistence', schemaVersion: 999, savedAt: '2026-01-01', data: [] });
		storage.setItem(KITS_KEY, newer);
		expect(createKitLibrary(storage).add(kitFromSelection(board, [frame.id], 'Kit')!).ok).toBe(false);
		expect(storage.getItem(KITS_KEY)).toBe(newer);
	});

	it('has starters that are sound boards', () => {
		for (const starter of STARTERS) {
			const kit = starterKit(starter);
			const board = onto(createEmptyBoard(), buildKit(createEmptyBoard(), kit));
			expect(isWhiteboardDocument(board)).toBe(true);
			expect(blanksIn(kit.items).length).toBeGreaterThan(0);
			expect(board.items.length).toBe(kit.items.length);
		}
	});
});

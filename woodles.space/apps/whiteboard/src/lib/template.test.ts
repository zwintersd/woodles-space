import { describe, expect, it } from 'vitest';
import { repairDocument } from './geometry';
import { createEmptyBoard, isWhiteboardDocument, type WhiteboardDocument } from './model';
import { blankTemplate, buildTemplate, parseTemplate, placeTemplate, templateFromSelection, TEMPLATE_MARKER, type Template } from './template';

const wrap = (items: unknown[]) => JSON.stringify({ whiteboard: TEMPLATE_MARKER, items });

function add(template: Template, board = createEmptyBoard(), images = new Map()): WhiteboardDocument {
	const built = buildTemplate(board, template, images);
	return { ...board, labels: [...board.labels, ...built.labels], items: [...board.items, ...built.items] };
}

describe('parseTemplate', () => {
	it('leaves ordinary text alone', () => {
		expect(parseTemplate('buy miso')).toBeNull();
		expect(parseTemplate('{"items": []}')).toBeNull();
	});

	it('finds the template inside a fenced reply', () => {
		const parsed = parseTemplate(`Here you go {not json}:\n\`\`\`json\n${wrap([{ type: 'slip', text: 'a } in "quotes"' }])}\n\`\`\`\nEnjoy!`);
		expect(parsed?.problems).toEqual([]);
		expect(parsed?.template.entries).toMatchObject([{ type: 'slip', text: 'a } in "quotes"' }]);
	});

	it('says what is wrong with broken JSON instead of treating it as a note', () => {
		const parsed = parseTemplate(`{"whiteboard": "${TEMPLATE_MARKER}", "items": [,]}`);
		expect(parsed?.template.entries).toEqual([]);
		expect(parsed?.problems[0]).toMatch(/not valid JSON/);
	});

	it('reports everything it leaves out', () => {
		const parsed = parseTemplate(wrap([
			{ type: 'hologram' },
			{ type: 'stack', cards: [{ type: 'image', ask: 'x' }, { title: 'kept' }] },
			{ type: 'slip', ref: 'a', text: '', color: 'puce' },
			{ type: 'connector', from: 'a', to: 'nobody' }
		]))!;
		expect(parsed.problems).toHaveLength(4);
		expect(parsed.template.connectors).toEqual([]);
		expect(parsed.template.entries[0]).toMatchObject({ type: 'stack', cards: [{ title: 'kept' }] });
	});

	it('says so when it cuts something short', () => {
		const long = 'only when the first assumption still holds true';
		const parsed = parseTemplate(wrap([
			{ type: 'slip', ref: 'a', text: 'a', status: long, labels: [long] },
			{ type: 'slip', ref: 'b', text: 'x'.repeat(12_000) },
			{ type: 'connector', from: 'a', to: 'b', label: long }
		]))!;
		expect(parsed.problems).toHaveLength(4);
		expect(parsed.problems.every((problem) => /was cut to/.test(problem))).toBe(true);
	});

	it('reads its own blank template cleanly', () => {
		const parsed = parseTemplate(blankTemplate())!;
		expect(parsed.problems).toEqual([]);
		expect(parsed.template.images).toHaveLength(1);
	});
});

describe('buildTemplate', () => {
	const { template } = parseTemplate(wrap([
		{ type: 'frame', title: 'Soup', items: [
			{ type: 'image', ref: 'bowl', ask: 'The bowl', caption: 'Lunch' },
			{ type: 'slip', ref: 'tip', text: 'Do not boil', labels: ['Kitchen'] }
		] },
		{ type: 'stack', title: 'Doing', behavior: 'status', cards: [{ title: 'Dashi' }, { title: 'Miso' }] },
		{ type: 'connector', from: 'tip', to: 'bowl', label: 'about' }
	]))!;

	it('makes a board that validates and needs no repair', () => {
		const board = add(template);
		expect(isWhiteboardDocument(board)).toBe(true);
		expect(repairDocument(board).items).toEqual(board.items);
		expect(board.labels.map((label) => label.name)).toEqual(['Kitchen']);
		expect(board.items.filter((item) => item.properties?.status === 'Doing')).toHaveLength(2);
	});

	it('keeps a frame’s contents inside it and groups the arrival', () => {
		const board = add(template);
		const frame = board.items.find((item) => item.type === 'frame')!;
		const slip = board.items.find((item) => item.type === 'slip')!;
		expect(slip.x).toBeGreaterThan(frame.x);
		expect(slip.y + slip.height).toBeLessThanOrEqual(frame.y + frame.height);
		expect(slip.groupId).toBe(frame.groupId);
		expect(frame.groupId).toBeTruthy();
	});

	it('uses a supplied picture, and holds the place of a missing one', () => {
		expect(add(template).items.find((item) => item.type === 'card' && item.title === 'Picture wanted')).toMatchObject({ body: 'The bowl\n\nLunch' });
		const filled = add(template, createEmptyBoard(), new Map([[0, { assetId: 'image-1', name: 'bowl.jpg', aspectRatio: 2 }]]));
		expect(filled.items.find((item) => item.type === 'image')).toMatchObject({ assetId: 'image-1', caption: 'Lunch', width: 300, height: 178 });
	});

	it('sizes a card to its text and leaves room for connector labels', () => {
		const built = buildTemplate(createEmptyBoard(), parseTemplate(wrap([
			{ type: 'card', ref: 'a', title: 'One', body: 'words', status: 'Later' },
			{ type: 'card', ref: 'b', title: 'Two', body: '' },
			{ type: 'connector', from: 'a', to: 'b', label: 'then' }
		]))!.template, new Map(), () => 200);
		const [a, b] = built.items;
		expect(a.height).toBe(304);
		expect(b.x - (a.x + a.width)).toBeGreaterThanOrEqual(64);
	});

	it('never lands on top of what is already there', () => {
		const built = buildTemplate(createEmptyBoard(), template);
		const taken = { x: -100, y: -100, width: 200, height: 200 };
		const placed = placeTemplate(built, { x: 0, y: 0 }, [taken]);
		expect(Math.min(...placed.filter((item) => item.type !== 'connector').map((item) => item.x))).toBeGreaterThan(100);
	});

	it('round-trips a selected frame and stack back into a template', () => {
		const board = add(template);
		const chosen = board.items.filter((item) => item.type === 'frame' || item.type === 'stack').map((item) => item.id);
		const again = parseTemplate(templateFromSelection(board, chosen))!;
		expect(again.problems).toEqual([]);
		expect(again.template.entries.map((entry) => entry.type).sort()).toEqual(['frame', 'stack']);
		expect(again.template.entries.find((entry) => entry.type === 'frame')).toMatchObject({ title: 'Soup', items: [{ type: 'card' }, { type: 'slip', labels: ['Kitchen'] }] });
		expect(again.template.connectors).toMatchObject([{ label: 'about' }]);
	});
});

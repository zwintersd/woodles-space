import { describe, expect, it } from 'vitest';
import { boundsForItem, repairDocument } from './geometry';
import { frameContains } from './navigation';
import { setProperty } from './properties';
import { createCard, createConnector, createEmptyBoard, createFrame, createImage, createLabel, createPortal, createSlip, createStack, isWhiteboardDocument, type WhiteboardDocument, type WhiteboardItem } from './model';
import { applyRevision, isRevision, planRevision } from './revision';
import { parseTemplate, templateFromSelection } from './template';

type Json = Record<string, any>;

/** A frame with two cards, a Doing and a Done column, a loose slip, a picture and a door. */
function sample() {
	const board = createEmptyBoard();
	const frame = { ...createFrame(0, 0, 340, 460), title: 'Plan', tint: 'peach' };
	const one = { ...createCard(24, 56, 11), title: 'One', body: 'first' };
	const two = { ...createCard(24, 230, 12), title: 'Two', body: 'second' };
	const a = { ...createCard(0, 0, 13), title: 'A' };
	const b = { ...createCard(0, 0, 14), title: 'B' };
	const doing = { ...createStack(600, 0, 15), title: 'Doing', behavior: 'status' as const, cardIds: [a.id, b.id] };
	const done = { ...createStack(920, 0, 16), title: 'Done', behavior: 'status' as const };
	const slip = { ...createSlip(0, 700, 17), text: 'a thought' };
	const image = createImage(300, 700, 'asset', 'bowl.jpg', 1, 18);
	const portal = createPortal(700, 700, 'board-else', 'Elsewhere', 19);
	const line = createConnector(one.id, two.id, 20);
	const label = createLabel('Kitchen', 'sage');
	board.labels = [label];
	board.items = [frame, { ...one, properties: { labelIds: [label.id] } }, two, { ...a, stackId: doing.id }, { ...b, stackId: doing.id }, doing, done, slip, image, portal, line];
	return { board: repairDocument(board), ids: { frame: frame.id, one: one.id, two: two.id, a: a.id, b: b.id, doing: doing.id, done: done.id, slip: slip.id, image: image.id, portal: portal.id, line: line.id } };
}

const everything = (board: WhiteboardDocument) => board.items.map((item) => item.id);
const copied = (board: WhiteboardDocument, ids = everything(board)): Json => JSON.parse(templateFromSelection(board, ids, true).split('```json')[1].split('```')[0]);
function entry(json: Json, id: string): Json {
	const seek = (list: Json[]): Json | undefined => list.flatMap((item) => [item, ...[seek([...(item.items ?? []), ...(item.cards ?? [])])].filter(Boolean) as Json[]]).find((item) => item.id && id.startsWith(item.id.split('~')[0]));
	return seek(json.items)!;
}
const item = <T extends WhiteboardItem = any>(board: WhiteboardDocument, id: string) => board.items.find((candidate) => candidate.id === id) as T;

function reply(board: WhiteboardDocument, json: Json, accept?: (row: { kind: string; stale: boolean; on: boolean; name: string }) => boolean) {
	const parsed = parseTemplate(JSON.stringify(json), board)!;
	const plan = planRevision(board, parsed.template);
	const rows = plan.rows.filter(accept ?? (() => true)).map((row) => row.key);
	const result = applyRevision(board, parsed.template, new Set(rows));
	expect(isWhiteboardDocument(result.document)).toBe(true);
	expect(repairDocument(result.document).items).toEqual(result.document.items);
	return { ...result, plan, parsed, board: result.document };
}

describe('copying for editing', () => {
	it('comes back unchanged as nothing to do', () => {
		const { board } = sample();
		const parsed = parseTemplate(templateFromSelection(board, everything(board), true), board)!;
		expect(parsed.problems).toEqual([]);
		expect(parsed.template.images).toEqual([]);
		expect(isRevision(board, parsed.template)).toBe(true);
		expect(planRevision(board, parsed.template)).toEqual({ rows: [], problems: [] });
	});

	it('is a plain template on a board that has none of it', () => {
		const { board } = sample();
		const other = createEmptyBoard();
		const parsed = parseTemplate(templateFromSelection(board, everything(board), true), other)!;
		expect(isRevision(other, parsed.template)).toBe(false);
		expect(parsed.template.connectors).toHaveLength(1);
		expect(parsed.template.images).toMatchObject([{ ask: 'bowl.jpg' }]);
	});

	it('does not read a card copied out of its stack or frame as a move', () => {
		const { board, ids } = sample();
		const parsed = parseTemplate(templateFromSelection(board, [ids.a, ids.one], true), board)!;
		expect(planRevision(board, parsed.template).rows).toEqual([]);
	});
});

describe('changing what things say', () => {
	it('changes only the fields that differ, and shows them first', () => {
		const { board, ids } = sample();
		const json = copied(board);
		Object.assign(entry(json, ids.one), { body: 'rewritten', status: 'Idea', labels: ['kitchen', 'New'], color: 'rose' });
		entry(json, ids.image).caption = 'Lunch';
		const { plan, board: next } = reply(board, json);
		expect(plan.rows.map((row) => [row.kind, row.fields.map((field) => field.name)])).toEqual([['change', ['Text', 'Status', 'Color', 'Labels']], ['change', ['Caption']]]);
		expect(item(next, ids.one)).toMatchObject({ title: 'One', body: 'rewritten', properties: { status: 'Idea', tint: 'rose' } });
		expect(next.labels.map((label) => label.name)).toEqual(['Kitchen', 'New']);
		expect(item(next, ids.image)).toMatchObject({ caption: 'Lunch', assetId: 'asset', height: item(board, ids.image).height + 28 });
		expect(item(next, ids.two)).toEqual(item(board, ids.two));
	});

	it('leaves alone whatever the reply leaves out', () => {
		const { board, ids } = sample();
		const { plan, board: next } = reply(board, { whiteboard: 'template/1', items: [{ id: ids.one, title: 'Uno' }] });
		expect(plan.rows).toHaveLength(1);
		expect(item(next, ids.one)).toMatchObject({ title: 'Uno', body: 'first', properties: item(board, ids.one).properties });
		expect(next.items).toHaveLength(board.items.length);
	});

	it('empties a field that is given empty, but not one it cannot read', () => {
		const { board: start, ids } = sample();
		const board = { ...start, items: start.items.map((entry) => (entry.id === ids.one ? setProperty(entry, 'tint', 'rose') : entry)) };
		const cleared = reply(board, { whiteboard: 'template/1', items: [{ id: ids.one, body: '', labels: [], color: '' }] }).board;
		expect(item(cleared, ids.one)).toMatchObject({ body: '' });
		expect(item(cleared, ids.one).properties).toBeUndefined();
		const odd = reply(board, { whiteboard: 'template/1', items: [{ id: ids.one, color: 'puce' }, { id: ids.doing, behavior: 'spinning' }] });
		expect(odd.plan.rows).toEqual([]);
	});

	it('does nothing that was not accepted', () => {
		const { board, ids } = sample();
		const json = copied(board);
		entry(json, ids.one).title = 'No';
		entry(json, ids.two).title = 'Yes';
		const { board: next } = reply(board, json, (row) => row.name === 'Two');
		expect([item(next, ids.one).title, item(next, ids.two).title]).toEqual(['One', 'Yes']);
	});

	it('turns a slip into a card and keeps its words', () => {
		const { board, ids } = sample();
		const { board: next } = reply(board, { whiteboard: 'template/1', items: [{ id: ids.slip, type: 'card', title: 'Bigger' }] });
		expect(item(next, ids.slip)).toMatchObject({ type: 'card', title: 'Bigger', body: 'a thought' });
	});

	it('keeps every word of a text already longer than a template would add', () => {
		const { board, ids } = sample();
		const long = 'word '.repeat(4000);
		const grown = { ...board, items: board.items.map((entry) => (entry.id === ids.one ? { ...entry, body: long } as WhiteboardItem : entry)) };
		const { plan, parsed } = reply(grown, copied(grown));
		expect(plan.rows).toEqual([]);
		expect(parsed.problems).toEqual([]);
	});

	it('leaves an item changed since the copy unticked', () => {
		const { board, ids } = sample();
		const json = copied(board);
		entry(json, ids.one).title = 'Theirs';
		entry(json, ids.two).title = 'Fine';
		const edited = { ...board, items: board.items.map((entry) => (entry.id === ids.one ? { ...entry, body: 'mine' } as WhiteboardItem : entry)) };
		const { plan } = reply(edited, json);
		expect(plan.rows.map((row) => [row.name, row.stale, row.on])).toEqual([['One', true, false], ['Two', false, true]]);
	});

	it('leaves locked things alone and says so', () => {
		const { board, ids } = sample();
		const locked = { ...board, items: board.items.map((entry) => (entry.id === ids.one ? { ...entry, locked: true } : entry)) };
		const { plan } = reply(locked, { whiteboard: 'template/1', items: [{ id: ids.one, title: 'x' }, { id: ids.one.slice(0, 13), title: 'again' }] });
		expect(plan.rows).toEqual([]);
		expect(plan.problems).toEqual([expect.stringMatching(/locked/)]);
	});
});

describe('moving things', () => {
	it('moves a card to another stack, which confers its status', () => {
		const { board, ids } = sample();
		const json = copied(board);
		const doing = entry(json, ids.doing);
		entry(json, ids.done).cards.push(doing.cards.shift());
		const { plan, board: next } = reply(board, json);
		expect(plan.problems).toEqual([]);
		expect(plan.rows).toMatchObject([{ name: 'A', fields: [{ name: 'Place', before: 'Doing', after: 'Done' }] }]);
		expect(item(next, ids.done).cardIds).toEqual([ids.a]);
		expect(item(next, ids.doing).cardIds).toEqual([ids.b]);
		expect(item(next, ids.a)).toMatchObject({ stackId: ids.done, properties: { status: 'Done' } });
	});

	it('explains why a status cannot be written over a status stack', () => {
		const { board, ids } = sample();
		const { plan } = reply(board, { whiteboard: 'template/1', items: [{ id: ids.a, status: 'Done' }] });
		expect(plan.rows).toEqual([]);
		expect(plan.problems[0]).toMatch(/comes from its stack/);
	});

	it('reorders a stack, and slots a new card where it was written', () => {
		const { board, ids } = sample();
		const json = copied(board);
		const doing = entry(json, ids.doing);
		doing.cards = [doing.cards[1], { title: 'Between' }, doing.cards[0]];
		const all = reply(board, json).board;
		const names = (next: WhiteboardDocument) => item(next, ids.doing).cardIds.map((id: string) => item(next, id).title);
		expect(names(all)).toEqual(['B', 'Between', 'A']);
		expect(names(reply(board, json, (row) => row.kind === 'add').board)).toEqual(['A', 'B', 'Between']);
	});

	it('adds to the end of a stack when only the new card is written', () => {
		const { board, ids } = sample();
		const { board: next } = reply(board, { whiteboard: 'template/1', items: [{ id: ids.doing, cards: [{ title: 'C' }] }] });
		expect(item(next, ids.doing).cardIds.map((id: string) => item(next, id).title)).toEqual(['A', 'B', 'C']);
	});

	it('takes a card out of its stack only when the stack is in the reply', () => {
		const { board, ids } = sample();
		const json = copied(board);
		json.items.push(entry(json, ids.doing).cards.pop());
		const { board: next } = reply(board, json);
		expect(item(next, ids.b).stackId).toBeUndefined();
		expect(item(next, ids.doing).cardIds).toEqual([ids.a]);
	});

	it('moves a stack with its cards into a frame, growing it without swallowing a neighbour', () => {
		const { board, ids } = sample();
		const json = copied(board);
		const done = json.items.splice(json.items.findIndex((one: Json) => one.title === 'Doing'), 1)[0];
		entry(json, ids.frame).items.push(done);
		const { board: next } = reply(board, json);
		const frame = item(next, ids.frame);
		expect(frameContains(frame, boundsForItem(next.items, item(next, ids.doing)))).toBe(true);
		expect(item(next, ids.doing).cardIds).toEqual([ids.a, ids.b]);
		for (const id of [ids.done, ids.slip, ids.image, ids.portal]) expect(frameContains(frame, boundsForItem(next.items, item(next, id)))).toBe(id === ids.frame);
	});

	it('gathers existing things into a new frame', () => {
		const { board, ids } = sample();
		const json = copied(board);
		const slip = json.items.splice(json.items.findIndex((one: Json) => one.type === 'slip'), 1)[0];
		json.items.push({ type: 'frame', title: 'Fresh', items: [slip, { type: 'card', title: 'Beside it' }] });
		const { board: next } = reply(board, json);
		const frame = next.items.find((one) => one.type === 'frame' && one.title === 'Fresh')!;
		expect(frameContains(frame, item(next, ids.slip))).toBe(true);
		expect(item(next, ids.slip).createdAt).toBe(item(board, ids.slip).createdAt);
		const without = reply(board, json, (row) => row.kind !== 'add').board;
		expect(item(without, ids.slip)).toEqual(item(board, ids.slip));
	});

	it('never puts a frame inside itself', () => {
		const { board, ids } = sample();
		const inner = { ...createFrame(30, 60, 200, 100), title: 'Inner' };
		const nested = { ...board, items: [...board.items.filter((one) => one.id !== ids.one), inner] };
		const { board: next } = reply(repairDocument(nested), { whiteboard: 'template/1', items: [{ id: inner.id, items: [{ id: ids.frame }] }] });
		expect(item(next, ids.frame)).toMatchObject({ x: 0, y: 0 });
	});
});

describe('laying out', () => {
	it('sets a frame’s contents out again when asked, new things included', () => {
		const { board, ids } = sample();
		const clear = { ...board, items: board.items.filter((one) => ![ids.doing, ids.done].includes(one.id)) };
		const { plan, board: next } = reply(repairDocument(clear), { whiteboard: 'template/1', items: [
			{ id: ids.frame, layout: 'flow', items: [{ type: 'card', ref: 'n', title: 'Three' }] },
			{ type: 'connector', from: ids.two, to: 'n' }
		] });
		expect(plan.rows.find((row) => row.kind === 'change')?.fields).toMatchObject([{ name: 'Layout', after: 'flow' }]);
		const [one, two, three] = ['One', 'Two', 'Three'].map((title) => next.items.find((entry) => entry.type === 'card' && entry.title === title)!);
		expect(one.y).toBe(two.y);
		expect(two.y).toBe(three.y);
		expect(one.x < two.x && two.x < three.x).toBe(true);
		expect(frameContains(item(next, ids.frame), three)).toBe(true);
	});

	it('brings connected things into a frame as they are drawn', () => {
		const { board, ids } = sample();
		const { board: next, added } = reply(board, { whiteboard: 'template/1', items: [
			{ id: ids.frame, items: [{ type: 'slip', ref: 'x', text: 'x' }, { type: 'slip', ref: 'y', text: 'y' }] },
			{ type: 'connector', from: 'x', to: 'y' }
		] });
		const [x, y] = added.map((id) => item(next, id));
		expect(x.y).toBe(y.y);
		expect(y.x - (x.x + x.width)).toBeGreaterThanOrEqual(64);
	});
});

describe('adding and removing', () => {
	it('puts a new card in empty room in its frame, clear of the rest', () => {
		const { board, ids } = sample();
		const json = copied(board);
		entry(json, ids.frame).items.push({ type: 'card', ref: 'n', title: 'Three' });
		json.items.push({ type: 'connector', from: entry(json, ids.two).id, to: 'n', label: 'then' });
		const { board: next, added } = reply(board, json);
		expect(added).toHaveLength(1);
		const card = item(next, added[0]);
		expect(frameContains(item(next, ids.frame), card)).toBe(true);
		for (const id of [ids.one, ids.two]) expect(card.y >= item(next, id).y + item(next, id).height || card.x >= item(next, id).x + item(next, id).width).toBe(true);
		expect(next.items.filter((one) => one.type === 'connector')).toHaveLength(2);
		expect(next.items.at(-1)).toMatchObject({ fromId: ids.two, toId: card.id, properties: { kind: 'then' } });
	});

	it('removes only what it is told to, and only when accepted', () => {
		const { board, ids } = sample();
		const json = { whiteboard: 'template/1', items: [{ id: ids.doing, remove: true }, { id: ids.line, remove: true }] };
		expect(reply(board, json, (row) => row.on).board.items).toHaveLength(board.items.length);
		const { board: next } = reply(board, json);
		expect(item(next, ids.doing)).toBeUndefined();
		expect(item(next, ids.line)).toBeUndefined();
		expect(item(next, ids.a).stackId).toBeUndefined();
	});

	it('relabels and reroutes a connector', () => {
		const { board, ids } = sample();
		const { plan, board: next } = reply(board, { whiteboard: 'template/1', items: [{ type: 'connector', id: ids.line, to: ids.slip, label: 'because' }] });
		expect(plan.rows[0].fields.map((field) => field.name)).toEqual(['Label', 'Connects']);
		expect(item(next, ids.line)).toMatchObject({ fromId: ids.one, toId: ids.slip, properties: { kind: 'because' } });
	});

	it('offers a thing deleted since the copy as a new one, unticked', () => {
		const { board, ids } = sample();
		const json = copied(board);
		const gone = repairDocument({ ...board, items: board.items.filter((one) => one.id !== ids.slip) });
		const { plan } = reply(gone, json);
		expect(plan.rows).toMatchObject([{ kind: 'add', type: 'slip', stale: true, on: false }]);
	});
});

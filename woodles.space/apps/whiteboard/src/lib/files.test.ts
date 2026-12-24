import { describe, expect, it } from 'vitest';
import type { ImageAsset } from './assets';
import { boardFileName, describeOpened, openBoardFile, readBoardFile, writeBoardFile, type AssetStore, type BoardFile } from './files';
import { createKitLibrary, kitFromSelection } from './kits';
import { createBoardLibrary } from './library';
import { createCard, createEmptyBoard, createImage, createPortal, createSlip, type WhiteboardDocument } from './model';

function device(full = false) {
	const held = new Map<string, string>();
	const storage = { getItem: (key: string) => held.get(key) ?? null, setItem: (key: string, value: string) => { if (full) throw new DOMException('full', 'QuotaExceededError'); held.set(key, value); }, removeItem: (key: string) => void held.delete(key) };
	const pictures = new Map<string, ImageAsset>();
	const assets: AssetStore = { get: async (id) => pictures.get(id), save: async (asset) => void pictures.set(asset.id, asset), remove: async (id) => void pictures.delete(id) };
	return { library: createBoardLibrary(storage), kits: createKitLibrary(storage), pictures, assets };
}

const bytes = Uint8Array.from({ length: 256 }, (_, index) => index);
const text = (blob: Blob) => new Promise<string>((resolve) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result)); reader.readAsText(blob); });
const buffer = (blob: Blob) => new Promise<number[]>((resolve) => { const reader = new FileReader(); reader.onload = () => resolve([...new Uint8Array(reader.result as ArrayBuffer)]); reader.readAsArrayBuffer(blob); });

async function sample() {
	const home = device();
	const other: WhiteboardDocument = { ...createEmptyBoard(), board: { id: 'other', title: 'Other' }, items: [{ ...createCard(0, 0), title: 'There' }] };
	const main: WhiteboardDocument = { ...createEmptyBoard(), board: { id: 'main', title: 'Main' }, items: [{ ...createCard(0, 0), title: 'Héllo “wörld”' }, createImage(400, 0, 'pic', 'p.png', 1), createPortal(800, 0, 'other', 'Door')] };
	home.library.save(main);
	home.library.save(other);
	home.pictures.set('pic', { id: 'pic', name: 'p.png', createdAt: '2026-01-01', blob: new Blob([bytes], { type: 'image/png' }) });
	home.kits.add(kitFromSelection(main, main.items.map((item) => item.id), 'Kit')!);
	const { blob, missing } = await writeBoardFile({ boards: ['main', 'other'].map((id) => home.library.open(id)!.document), kits: home.kits.list() }, home.assets);
	expect(missing).toBe(0);
	const file = readBoardFile(await text(blob)) as BoardFile;
	return { home, file };
}

const open = (file: BoardFile, on: ReturnType<typeof device>) => openBoardFile(file, on.library, on.kits, on.assets);

describe('board files', () => {
	it('open somewhere else as they were, pictures and templates included', async () => {
		const { home, file } = await sample();
		const away = device();
		const result = await open(file, away);
		expect(result).toMatchObject({ boards: [{ id: 'main', how: 'added' }, { id: 'other', how: 'added' }], kits: 1, pictures: 1, failed: [] });
		expect(away.library.open('main')!.document).toEqual(home.library.open('main')!.document);
		expect(away.kits.list()).toEqual(home.kits.list());
		expect(away.pictures.get('pic')!.blob.type).toBe('image/png');
		expect(await buffer(away.pictures.get('pic')!.blob)).toEqual([...bytes]);
	});

	it('change nothing the second time, but put a lost picture back', async () => {
		const { home, file } = await sample();
		home.library.save({ ...home.library.open('main')!.document, camera: { x: 9, y: 9, zoom: 2 }, updatedAt: '2030-01-01' });
		home.pictures.clear();
		const result = await open(file, home);
		expect(result.boards.map(({ how }) => how)).toEqual(['here', 'here']);
		expect(result).toMatchObject({ kits: 0, pictures: 1 });
		expect(home.library.list()).toHaveLength(2);
		expect(describeOpened(result, 0)).toBe('2 boards are already here. 1 picture put back.');
	});

	it('do not take a slip measured with other fonts for a change, but do notice it moving', async () => {
		const [there, here] = [device(), device()];
		const slip = { ...createSlip(100, 100, 1), text: 'words', rotation: 30, height: 60 };
		const board = { ...createEmptyBoard(), board: { id: 'b', title: 'B' }, items: [slip] };
		// What the page does when it finds the words take 80: grow, holding the top edge.
		const turn = (30 * Math.PI) / 180;
		here.library.save({ ...board, items: [{ ...slip, height: 80, x: 100 - 10 * Math.sin(turn), y: 100 - 10 + 10 * Math.cos(turn) }] });
		const { blob } = await writeBoardFile({ boards: [board], kits: [] }, there.assets);
		const file = readBoardFile(await text(blob)) as BoardFile;
		expect((await open(file, here)).boards[0].how).toBe('here');
		here.library.save({ ...board, items: [{ ...slip, x: 140 }] });
		expect((await open(file, here)).boards[0].how).toBe('copied');
	});

	it('never write over a board that has changed since', async () => {
		const { home, file } = await sample();
		for (const id of ['main', 'other']) {
			const { document } = home.library.open(id)!;
			home.library.save({ ...document, items: [...document.items, { ...createCard(0, 900), title: 'Newer' }] });
		}
		const before = home.library.open('main')!.document;
		const { boards } = await open(file, home);
		expect(boards.map(({ title, how }) => [title, how])).toEqual([['Main (from file)', 'copied'], ['Other (from file)', 'copied']]);
		expect(home.library.open('main')!.document).toEqual(before);
		const door = home.library.open(boards[0].id)!.document.items.find((item) => item.type === 'portal');
		expect(door).toMatchObject({ boardId: boards[1].id });
	});

	it('leave no pictures behind when there is no room for the board', async () => {
		const { file } = await sample();
		const away = device(true);
		const result = await open(file, away);
		expect(result.boards).toEqual([]);
		expect(result.failed).toHaveLength(3);
		expect(away.pictures.size).toBe(0);
	});

	it('are read as far as they can be, and refused when they cannot', async () => {
		const good = { ...createEmptyBoard(), board: { id: 'a', title: 'A' } };
		const file = readBoardFile(JSON.stringify({ whiteboard: 'file/1', schemaVersion: 9, boards: [good, null, { items: 4 }], kits: [{}], images: [{ id: 'x', type: 'text/html', data: '' }, { id: 'y', type: 'image/png', data: '%%' }] })) as BoardFile;
		expect(file).toMatchObject({ boards: [{ board: { id: 'a' } }], kits: [], images: [], unreadable: 5 });
		for (const bad of ['{"a', '[]', '{"whiteboard":"template/1"}', '{"whiteboard":"file/1","schemaVersion":999}', '{"whiteboard":"file/2","schemaVersion":1}']) expect(readBoardFile(bad)).toHaveProperty('problem');
	});

	it('say when a picture was not here to be saved, and have safe names', async () => {
		const board = { ...createEmptyBoard(), items: [createImage(0, 0, 'gone', 'g.png', 1)] };
		expect((await writeBoardFile({ boards: [board], kits: [] }, device().assets)).missing).toBe(1);
		expect(boardFileName('../a: b/c?')).toBe('a b c.whiteboard.json');
		expect(boardFileName('  ')).toBe('whiteboard.whiteboard.json');
	});
});

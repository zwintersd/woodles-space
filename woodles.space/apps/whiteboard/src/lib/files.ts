/**
 * Boards as files: everything needed to open them somewhere else, pictures
 * included, since those are kept nowhere but the browser they were added in.
 *
 * Opening one only ever adds. A board that is already here and the same is left
 * be, one that has changed arrives as a copy, and a picture that has gone
 * missing is put back.
 */

import type { ImageAsset } from './assets';
import type { BoardLibrary } from './library';
import { boardTitleFallback } from './library';
import { isKit, upgradeKit, type Kit, type KitLibrary } from './kits';
import { repairDocument, rotatePoint, rotationOf } from './geometry';
import { BOARD_SCHEMA_VERSION, isWhiteboardDocument, makeId, now, snapshotDocument, upgradeDocument, type WhiteboardDocument, type WhiteboardItem } from './model';

const FILE_MARKER = 'file/1';

export type BoardFile = {
	boards: WhiteboardDocument[];
	kits: Kit[];
	images: ImageAsset[];
	/** Things in the file that could not be read. */
	unreadable: number;
};

export type AssetStore = {
	get: (id: string) => Promise<ImageAsset | undefined>;
	save: (asset: ImageAsset) => Promise<void>;
	remove: (id: string) => Promise<void>;
};

const picturesIn = (items: WhiteboardItem[]) => items.flatMap((item) => (item.type === 'image' ? [item.assetId] : []));

function picturesOf({ boards, kits }: Pick<BoardFile, 'boards' | 'kits'>): Set<string> {
	return new Set([...boards, ...kits].flatMap(({ items }) => picturesIn(items)));
}

// ── Out ─────────────────────────────────────────────────────────────────

/** `missing` counts pictures this device does not have, which the file cannot hold either. */
export async function writeBoardFile(contents: Pick<BoardFile, 'boards' | 'kits'>, assets: Pick<AssetStore, 'get'>): Promise<{ blob: Blob; missing: number }> {
	const head = JSON.stringify({
		whiteboard: FILE_MARKER, schemaVersion: BOARD_SCHEMA_VERSION, savedAt: now(),
		boards: contents.boards.map(snapshotDocument), kits: contents.kits
	});
	// In parts, so a board full of photographs is never one enormous string.
	const parts: BlobPart[] = [`${head.slice(0, -1)},"images":[`];
	let missing = 0;
	let written = 0;
	for (const id of picturesOf(contents)) {
		const asset = await assets.get(id).catch(() => undefined);
		if (!asset) { missing += 1; continue; }
		const data = await toBase64(asset.blob);
		parts.push(`${written++ ? ',' : ''}${JSON.stringify({ id, name: asset.name, createdAt: asset.createdAt, type: asset.blob.type, data })}`);
	}
	parts.push(']}');
	return { blob: new Blob(parts, { type: 'application/json' }), missing };
}

export function boardFileName(title: string): string {
	const plain = title.replace(/[\\/:*?"<>|\p{C}]+/gu, ' ').replace(/\s+/g, ' ').trim().replace(/^\.+/, '').slice(0, 80).trim();
	return `${plain || 'whiteboard'}.whiteboard.json`;
}

function toBase64(blob: Blob): Promise<string> {
	return new Promise((resolve, reject) => {
		const reader = new FileReader();
		reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
		reader.onerror = () => reject(reader.error ?? new Error('That picture could not be read.'));
		reader.readAsDataURL(blob);
	});
}

// ── In ──────────────────────────────────────────────────────────────────

export function readBoardFile(text: string): BoardFile | { problem: string } {
	let raw: unknown;
	try {
		raw = JSON.parse(text);
	} catch {
		return { problem: 'That file could not be read. It may be incomplete.' };
	}
	if (!isRecord(raw) || typeof raw.whiteboard !== 'string' || !raw.whiteboard.startsWith('file/')) return { problem: 'That is not a Whiteboard file.' };
	if (raw.whiteboard !== FILE_MARKER || typeof raw.schemaVersion !== 'number' || raw.schemaVersion > BOARD_SCHEMA_VERSION) {
		return { problem: 'That file is from a newer version of Whiteboard. Reload the page and try again.' };
	}
	let unreadable = 0;
	const each = <T>(value: unknown, read: (entry: unknown) => T | null): T[] => (Array.isArray(value) ? value : []).flatMap((entry) => {
		let found: T | null = null;
		try { found = read(entry); } catch { /* counted below */ }
		if (found === null) unreadable += 1;
		return found === null ? [] : [found];
	});
	const file: BoardFile = {
		boards: each(raw.boards, (entry) => {
			const board = upgradeDocument(entry);
			return isWhiteboardDocument(board) && board.board.id ? repairDocument(board) : null;
		}),
		kits: each(raw.kits, (entry) => {
			const kit = upgradeKit(entry);
			return isKit(kit) ? kit : null;
		}),
		images: each(raw.images, readImage),
		unreadable: 0
	};
	return { ...file, unreadable };
}

function readImage(value: unknown): ImageAsset | null {
	if (!isRecord(value) || typeof value.id !== 'string' || typeof value.data !== 'string' || typeof value.type !== 'string' || !/^image\//.test(value.type)) return null;
	const bytes = Uint8Array.from(atob(value.data), (character) => character.charCodeAt(0));
	return {
		id: value.id, name: typeof value.name === 'string' ? value.name : 'image',
		createdAt: typeof value.createdAt === 'string' ? value.createdAt : now(),
		blob: new Blob([bytes], { type: value.type })
	};
}

export type OpenedFile = {
	/** Every board in the file by the id it has here, in the file's order. */
	boards: { id: string; title: string; how: 'added' | 'copied' | 'here' }[];
	kits: number;
	pictures: number;
	/** What this device had no room for, or could not keep. */
	failed: string[];
};

export async function openBoardFile(file: BoardFile, library: Pick<BoardLibrary, 'open' | 'save' | 'referencedAssets'>, shelf: KitLibrary, assets: AssetStore): Promise<OpenedFile> {
	const result: OpenedFile = { boards: [], kits: 0, pictures: 0, failed: [] };

	// Pictures first, so no board is ever here without the ones it came with.
	const wanted = picturesOf(file);
	const stored: string[] = [];
	let lost = 0;
	for (const image of file.images) {
		if (!wanted.has(image.id)) continue;
		try {
			if (await assets.get(image.id)) continue;
			await assets.save(image);
			stored.push(image.id);
		} catch {
			lost += 1;
		}
	}
	if (lost) result.failed.push(lost === 1 ? 'one picture' : `${lost} pictures`);

	const plans = file.boards.map((board) => {
		const present = library.open(board.board.id);
		const how = !present ? 'added' as const : present.source !== 'fallback' && sameBoard(present.document, board) ? 'here' as const : 'copied' as const;
		return { board, how, id: how === 'copied' ? makeId('board') : board.board.id };
	});
	// Doors between copies lead to each other, not back to what they are copies of.
	const copies = new Map(plans.filter(({ how }) => how === 'copied').map(({ board, id }) => [board.board.id, id]));
	for (const { board, how, id } of plans) {
		const title = how === 'copied' ? `${boardTitleFallback(board.board.title)} (from file)` : board.board.title;
		if (how !== 'here') {
			const items = how === 'copied' ? board.items.map((item) => (item.type === 'portal' && copies.has(item.boardId) ? { ...item, boardId: copies.get(item.boardId)! } : item)) : board.items;
			if (!library.save({ ...board, items, board: { id, title } }).ok) {
				result.failed.push(`“${boardTitleFallback(title)}”`);
				continue;
			}
		}
		result.boards.push({ id, title: boardTitleFallback(title), how });
	}

	const kept = new Map(shelf.list().map((kit) => [kit.id, kit]));
	for (const kit of [...file.kits].reverse()) {
		const present = kept.get(kit.id);
		if (present && canonical(present) === canonical(kit)) continue;
		if (shelf.add(present ? { ...kit, id: makeId('kit'), name: `${kit.name} (from file)` } : kit).ok) result.kits += 1;
		else result.failed.push(`the template “${kit.name}”`);
	}

	const spokenFor = new Set([...library.referencedAssets(), ...shelf.assets()]);
	for (const id of stored) {
		if (spokenFor.has(id)) result.pictures += 1;
		else await assets.remove(id).catch(() => undefined);
	}
	return result;
}

/** Where you were looking and when it was saved do not make it a different board. */
function sameBoard(a: WhiteboardDocument, b: WhiteboardDocument): boolean {
	const [one, two] = [a, b].map((document) => {
		const { camera: _camera, updatedAt: _updatedAt, ...rest } = snapshotDocument(document);
		return canonical({ ...rest, items: rest.items.map(unmeasured) });
	});
	return one === two;
}

/** Each device fits a slip or lettering to its words with its own fonts, from the middle of its top edge down. */
function unmeasured(item: WhiteboardItem): unknown {
	if (item.type !== 'slip' && item.type !== 'lettering') return item;
	const up = rotatePoint({ x: 0, y: -item.height / 2 }, rotationOf(item));
	return { ...item, x: Math.round(item.x + up.x), y: Math.round(item.y + item.height / 2 + up.y), height: 0 };
}

function canonical(value: unknown): string {
	return JSON.stringify(value, (_, entry) => (isRecord(entry) ? Object.fromEntries(Object.entries(entry).sort(([a], [b]) => (a < b ? -1 : 1))) : entry));
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// ── Saying so ───────────────────────────────────────────────────────────

const count = (number: number, one: string, many = `${one}s`) => `${number} ${number === 1 ? one : many}`;

export function describeOpened(result: OpenedFile, unreadable: number): string {
	const [added, copied, here] = (['added', 'copied', 'here'] as const).map((how) => result.boards.filter((board) => board.how === how));
	const said: string[] = [];
	if (added.length) said.push(added.length === 1 ? `“${added[0].title}” added.` : `${added.length} boards added.`);
	if (copied.length) said.push(copied.length === 1 ? `Yours has changed since, so the file’s is beside it as “${copied[0].title}”.` : `${copied.length} have changed here since, so the file’s are beside them as copies.`);
	if (here.length) said.push(here.length === 1 ? `“${here[0].title}” is already here.` : `${here.length} boards are already here.`);
	if (result.kits) said.push(`${count(result.kits, 'template')} added.`);
	if (result.pictures && !added.length && !copied.length) said.push(`${count(result.pictures, 'picture')} put back.`);
	if (result.failed.length) said.push(`This device could not keep ${result.failed.join(', ')}.`);
	if (unreadable) said.push(`${count(unreadable, 'thing')} in the file could not be read.`);
	return said.join(' ') || 'There was nothing new in that file.';
}

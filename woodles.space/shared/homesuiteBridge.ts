/**
 * The small interaction contract between HomeSuite's persistent shell and a
 * native editing surface. An artifact still belongs to its original app; the
 * shell only knows how to present and invoke the active surface's verbs.
 *
 * The apps are separately built static sites, so an embedded native surface
 * talks to the shell with same-origin messages rather than sharing its model.
 */
export const HOMESUITE_CHANNEL = 'woodles.homesuite.v1' as const;

export type HomeSuiteArtifactKind = 'document' | 'board' | 'collection';

/** A handle for an entity in its owning app; resolution stays with that app. */
export type WoodlesRef = { app: string; kind: string; id: string };

export type HomeSuiteContextAction = {
	id: string;
	label: string;
	group?: 'edit' | 'connect' | 'view' | 'danger';
	enabled?: boolean;
	detail?: string;
	/** Actions with the same submenu are presented together. */
	submenu?: string;
};
export type HomeSuiteContextTarget = {
	label: string;
	detail: string;
	ref?: WoodlesRef;
	actions: HomeSuiteContextAction[];
};

export type HomeSuiteSurfaceState = {
	artifact: { id: string; kind: HomeSuiteArtifactKind; title: string };
	selection: { kind: string; label: string; count?: number } | null;
	inspector: {
		title: string;
		rows: { label: string; value: string }[];
		controls?: { id: string; label: string; value: string; kind?: 'text' | 'number' | 'select'; options?: { value: string; label: string }[]; placeholder?: string; readonly?: boolean; /** A small button beside the control, such as removing what it edits. */ action?: { commandId: string; label: string };
			/** A color dot by the label, and small buttons in the label's row. */ swatch?: string; tools?: { commandId: string; label: string; icon: 'up' | 'down' | 'swatch' }[] }[];
		/** Domain commands shown in the shell's inspector slot. */
		actions?: { commandId: string; label: string; enabled?: boolean }[];
	} | null;
	modes: { id: string; label: string }[];
	activeMode: string;
	commands: { id: string; label: string; shortcut?: string; enabled?: boolean; context?: 'artifact' | 'selection'; group?: HomeSuiteContextAction['group']; detail?: string }[];
	canUndo: boolean;
	canRedo: boolean;
};

export type HomeSuiteSurfaceMessage =
	| { channel: typeof HOMESUITE_CHANNEL; source: 'surface'; type: 'state'; state: HomeSuiteSurfaceState }
	| { channel: typeof HOMESUITE_CHANNEL; source: 'surface'; type: 'request-palette' }
	| { channel: typeof HOMESUITE_CHANNEL; source: 'surface'; type: 'navigate'; target: 'index' }
	/** Open another thing; the shell keeps it in the suite when it can. */
	| { channel: typeof HOMESUITE_CHANNEL; source: 'surface'; type: 'navigate'; target: 'artifact'; ref: WoodlesRef }
	/** Ask the shell to edit the title in its own title area. */
	| { channel: typeof HOMESUITE_CHANNEL; source: 'surface'; type: 'request-rename' }
	/** Coordinates are in the surface viewport; actions belong to this request. */
	| { channel: typeof HOMESUITE_CHANNEL; source: 'surface'; type: 'context-menu'; requestId: string; x: number; y: number; target: HomeSuiteContextTarget }
	/** The answer to a `flush` action: pending saves have landed. */
	| { channel: typeof HOMESUITE_CHANNEL; source: 'surface'; type: 'flushed'; ok?: boolean };

export type HomeSuiteShellMessage =
	| { channel: typeof HOMESUITE_CHANNEL; source: 'shell'; type: 'action'; action: 'undo' | 'redo' | 'inspect' | 'focus' | 'flush' | 'context-open' }
	| { channel: typeof HOMESUITE_CHANNEL; source: 'shell'; type: 'action'; action: 'context-command'; requestId: string; commandId: string }
	| { channel: typeof HOMESUITE_CHANNEL; source: 'shell'; type: 'action'; action: 'context-dismiss'; requestId: string }
	| { channel: typeof HOMESUITE_CHANNEL; source: 'shell'; type: 'action'; action: 'add-reference'; ref: WoodlesRef }
	| { channel: typeof HOMESUITE_CHANNEL; source: 'shell'; type: 'action'; action: 'command'; commandId: string }
	| { channel: typeof HOMESUITE_CHANNEL; source: 'shell'; type: 'action'; action: 'inspector'; controlId: string; value: string }
	| { channel: typeof HOMESUITE_CHANNEL; source: 'shell'; type: 'action'; action: 'mode'; modeId: string }
	/** A new title, edited in the shell; the surface applies it as its own edit. */
	| { channel: typeof HOMESUITE_CHANNEL; source: 'shell'; type: 'action'; action: 'rename'; title: string };

export function postHomeSuiteState(state: HomeSuiteSurfaceState): void {
	if (typeof window === 'undefined' || window.parent === window) return;
	window.parent.postMessage({ channel: HOMESUITE_CHANNEL, source: 'surface', type: 'state', state } satisfies HomeSuiteSurfaceMessage, window.location.origin);
}

export function postHomeSuitePaletteRequest(): void {
	if (typeof window === 'undefined' || window.parent === window) return;
	window.parent.postMessage({ channel: HOMESUITE_CHANNEL, source: 'surface', type: 'request-palette' } satisfies HomeSuiteSurfaceMessage, window.location.origin);
}

/** Answer the shell's `flush` once pending saves are written. */
export function postHomeSuiteFlushed(ok = true): void {
	if (typeof window === 'undefined' || window.parent === window) return;
	window.parent.postMessage({ channel: HOMESUITE_CHANNEL, source: 'surface', type: 'flushed', ok } satisfies HomeSuiteSurfaceMessage, window.location.origin);
}

/** Ask the shell to start renaming. Returns false outside HomeSuite. */
export function postHomeSuiteRenameRequest(): boolean {
	if (typeof window === 'undefined' || window.parent === window) return false;
	window.parent.postMessage({ channel: HOMESUITE_CHANNEL, source: 'surface', type: 'request-rename' } satisfies HomeSuiteSurfaceMessage, window.location.origin);
	return true;
}

/** Ask the shell to open another thing. Returns false outside HomeSuite. */
export function postHomeSuiteNavigate(ref: WoodlesRef): boolean {
	if (typeof window === 'undefined' || window.parent === window) return false;
	window.parent.postMessage({ channel: HOMESUITE_CHANNEL, source: 'surface', type: 'navigate', target: 'artifact', ref: { app: ref.app, kind: ref.kind, id: ref.id } } satisfies HomeSuiteSurfaceMessage, window.location.origin);
	return true;
}

export function isHomeSuiteShellMessage(data: unknown): data is HomeSuiteShellMessage {
	if (!data || typeof data !== 'object') return false;
	const value = data as Record<string, unknown>;
	return value.channel === HOMESUITE_CHANNEL && value.source === 'shell' && value.type === 'action';
}

export function isHomeSuiteSurfaceMessage(data: unknown): data is HomeSuiteSurfaceMessage {
	if (!data || typeof data !== 'object') return false;
	const value = data as Record<string, unknown>;
	return value.channel === HOMESUITE_CHANNEL && value.source === 'surface' &&
		(value.type === 'state' || value.type === 'request-palette' || value.type === 'request-rename' || value.type === 'navigate' || value.type === 'flushed' || value.type === 'context-menu');
}

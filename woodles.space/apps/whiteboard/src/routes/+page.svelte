<script lang="ts">
	import { onDestroy, onMount, tick } from 'svelte';
	import { entityHref } from '@woodles/app-manifest';
	import { saveCollection } from '@woodles/collections';
	import { createDraftFromText } from '@woodles/write-drafts';
	import { spawnCollection, spawnContent } from '$lib/spawn';
	import ImageEditor from '$lib/ImageEditor.svelte';
	import ImageSurface from '$lib/ImageSurface.svelte';
	import AppearanceTray from '$lib/AppearanceTray.svelte';
	import ContextMenu from '@shared/ContextMenu.svelte';
	import { selectionPanelPosition, selectionToolsPosition } from '$lib/selectionPosition';
	import LetteringSurface from '$lib/LetteringSurface.svelte';
	import CompositionPanel from '$lib/CompositionPanel.svelte';
	import LayersPanel from '$lib/LayersPanel.svelte';
	import TemplateWizard from '$lib/TemplateWizard.svelte';
	import { buildTemplate, looksLikeTemplate, placeTemplate, templateFromSelection, type BuiltTemplate, type FilledImage, type ParsedTemplate } from '$lib/template';
	import { applyRevision } from '$lib/revision';
	import { arrangeItems, canArrange } from '$lib/arrange';
	import { blanksIn, buildKit, kitFromSelection, kitLibrary, type Kit } from '$lib/kits';
	import { boardFileName, describeOpened, openBoardFile, readBoardFile, writeBoardFile } from '$lib/files';
	import type { Layout } from '$lib/layouts';
	import StackColumnsControl from '$lib/StackColumnsControl.svelte';
	import { alignItems, compositionUnits, duplicateItems, expandGroups, groupItems, isLocked, orderedItems, reorderLayers, snapTranslation, tidyItems, unionBounds, type Alignment, type AlignmentGuide, type LayerMove } from '$lib/composition';
	import { appearanceCss, patchAppearance, isAppearanceColor, MAX_SWATCHES, type AppearancePatch, type ItemAppearance } from '$lib/appearance';
	import { imageViewport, validImageEdits, type ImageEdits } from '$lib/imageEditing';
	import type { ImageItem } from '$lib/model';
	import { fade } from 'svelte/transition';
	import { getImageAsset, imageDimensions, imageStorageAvailable, removeImageAsset, saveImageAsset } from '$lib/assets';
	import {
	boundsForItem,
	visualBoundsForItem,
	canRotate,
	rotationOf,
	rotatePoint,
	clampZoom,
	resizedBounds,
	snappedAngle,
	normalizeAngle,
	connectorLine,
	documentBounds,
	extractFromStack,
	insertIntoStack,
	intersects,
	normalizeBounds,
	reorderStackItem,
	removeItems,
	repairDocument,
	screenToWorld,
	stackMemberBounds,
	stackMembers,
	stackInsertionIndex,
	stackTopInset,
	stackColumns,
	stackMinimumWidth,
	zoomAroundPoint,
	} from '$lib/geometry';
	import {
	createCard,
	snapshotDocument,
	createSlip,
	isStackMember,
	type StackMember,
	createLettering,
	slipToCard,
	type SlipItem,
	createConnector,
	createFrame,
	createImage,
	createStack,
	MAX_STACK_COLUMNS,
	isStackColumns,
	createViewpoint,
	makeId,
	nextZ,
	now,
	type Bounds,
	type Camera,
	type CardItem,
	type FrameItem,
	type JourneyStop,
	type StackItem,
	type Viewpoint,
	type WhiteboardDocument,
	type WhiteboardItem
	} from '$lib/model';
	import {
	cameraForBounds,
	camerasMatch,
	canGoBack,
	canGoForward,
	createCameraHistory,
	planCameraFlight,
	pushCameraMark,
	scaleName,
	stepHistory,
	visibleBounds,
	type CameraHistory
	} from '$lib/camera';
	import {
	applyRestoredDocument,
	canRedo,
	canUndo,
	createEditHistory,
	recordEdit,
	redoEdit,
	undoEdit,
	type EditHistory
	} from '$lib/history';
	import {
	fitBoardCamera,
	focusCamera,
	frameSequence,
	frameTitle,
	itemLabel,
	locateCamera,
	stepFrame
	} from '$lib/navigation';
	import {
	addStop,
	advanceStop,
	hasStop,
	moveStop,
	removeStop,
	resolveJourney,
	setJourneyLoop,
	setJourneyStops,
	setStopHold,
	stepStop,
	suggestedStops
	} from '$lib/journey';
	import { cameraCentredOn, minimapExtent, minimapMarks, minimapProjection, type MinimapMark } from '$lib/minimap';
	import { boardLibrary, boardTitleFallback, type BoardSummary } from '$lib/library';
	import { restoreWhiteboard } from '$lib/persistence';
	import {
	deleteLabel,
	labelItems,
	labelsOn,
	labelCount,
	renameLabel,
	retintLabel,
	suggestLabels,
	toggleLabel
	} from '$lib/labels';
	import {
	colorOf,
	formatStamp,
	kindOf,
	propertyCount,
	setItemProperty,
	sourceLabel,
	sourceLink,
	sourceOf,
	statusOf
	} from '$lib/properties';
	import { hitsBounds, searchBoard, type SearchHit } from '$lib/search';
	import {
	behaviorOf,
	BEHAVIOR_NOTES,
	checklistProgress,
	isStack,
	queueHeads,
	renameStack,
	setStackBehavior,
	setStackColumns,
	shiftCardColumn,
	stackBeside,
	takeFromQueue,
	toggleChecked
	} from '$lib/stacks';
	import { isDone } from '$lib/properties';
	import {
	arrivalCamera,
	breadcrumbs,
	enterCamera,
	isPortal,
	popTrailTo,
	portals,
	portalTitle,
	pushTrail,
	returnCamera,
	trailHasBoard,
	type TrailStep
	} from '$lib/portals';
	import { createPortal, type PortalItem } from '$lib/model';
	import {
	captureAt,
	captureToInbox,
	findInbox,
	inferCapture,
	INBOX_TITLE,
	type CaptureItem
	} from '$lib/capture';
	import {
	DEFAULT_SURFACE,
	surfaceStyle,
	SURFACE_DEPTHS,
	SURFACE_MATERIALS,
	SURFACE_ATMOSPHERES,
	SURFACE_EDGES,
	SURFACE_PAPERS,
	SURFACE_PATTERNS,
	SURFACE_SIZES,
	weaveCss,
	type Surface
	} from '$lib/surface';
	import { DEFAULT_VIEW, normalizeView, placementSettings, viewPreferences, type ViewPreferences } from '$lib/view';
	import { GAP_UNITS, GRID_SIZES, PLACE_KEEPS, extendChain, nextPlacement, snapToGrid, type PlaceGap, type PlaceKeep, type PlaceMode, type Placed, type Placement, type Rect } from '$lib/placement';
	import { createHandoffQueue } from '@woodles/handoff';
	import { createHomeSuiteContext, type ContextAction } from '@shared/homesuiteContext';
	import {
		isHomeSuiteShellMessage,
		postHomeSuiteFlushed,
		postHomeSuiteNavigate,
		type WoodlesRef,
		postHomeSuitePaletteRequest,
		postHomeSuiteRenameRequest,
		postHomeSuiteState,
		type HomeSuiteSurfaceState
	} from '@shared/homesuiteBridge';
	import { HOMESUITE_TRASH_KEY, isHomeSuiteTrashed, restoreHomeSuiteArtifact } from '@shared/homesuiteTrash';

	const whiteboardHandoffs = createHandoffQueue('whiteboard');
	const context = createHomeSuiteContext();
	import { STACK_BEHAVIORS, SUGGESTED_STATUSES, TINTS, type Label, type StackBehavior, type Tint } from '$lib/model';

	type Tool = 'select' | 'frame' | 'stack' | 'line';
	type Drawer = 'places' | 'journey' | 'details';
	const MINIMAP = { width: 186, height: 124 };
	/**
	 * How long the chrome waits, after the last thing you did, before it gets
	 * out of the way. Long enough to read what a panel just said; short enough
	 * that a board you are only looking at ends up being only the board.
	 */
	const CHROME_REST_MS = 3200;
	type SaveState = 'idle' | 'saving' | 'saved' | 'recovered' | 'error';
	type Point = { x: number; y: number };
	type PointerMove = { pointerId: number; screen: Point; shift?: boolean };
	type DragSession = {
		kind: 'drag';
		pointerId: number;
		itemId: string;
		dragIds: string[];
		startWorld: Point;
		startBounds: Record<string, Bounds>;
		sourceStackId?: string;
		extracted: boolean;
		recorded: boolean;
		visualBounds: Bounds;
	};
	type PanSession = {
		kind: 'pan';
		pointerId: number;
		startScreen: Point;
		camera: Camera;
	};
	type MarqueeSession = {
		kind: 'marquee';
		pointerId: number;
		startWorld: Point;
		additive: boolean;
	};
	type FrameSession = {
		kind: 'frame';
		pointerId: number;
		startWorld: Point;
	};
	type ResizeSession = {
		kind: 'resize';
		pointerId: number;
		itemId: string;
		startWorld: Point;
		bounds: Bounds;
	};
	type RotateSession = { kind: 'rotate'; pointerId: number; itemId: string; center: Point; startAngle: number; original: number };
	type PointerSession = DragSession | PanSession | MarqueeSession | FrameSession | ResizeSession | RotateSession;

	let canvasEl = $state<HTMLElement>();
	let imageInput = $state<HTMLInputElement>();
	let board = $state<WhiteboardDocument>({
		board: { id: 'loading-board', title: 'Untitled whiteboard' },
		items: [],
		camera: { x: 180, y: 120, zoom: 1 },
		home: null,
		viewpoints: [],
		journey: { stops: [], loop: false },
		labels: [],
		surface: { ...DEFAULT_SURFACE },
		updatedAt: ''
	});
	let tool = $state<Tool>('select');
	let selectedIds = $state<string[]>([]);
	let connectorSourceId = $state<string | null>(null);
	let draggingIds = $state<string[]>([]);
	let dropStackId = $state<string | null>(null);
	let dropIndex = $state<number | null>(null);
	const landingAnimations = new Map<string, Animation>();
	let marquee = $state<Bounds | null>(null);
	let frameDraft = $state<Bounds | null>(null);
	let alignmentGuides = $state<AlignmentGuide[]>([]);
	let transforming = $state(false);
	let topDeck = $state<HTMLElement>();
	let chromeBottom = $state(110);
	let renamingFrameId = $state<string | null>(null);
	let imageUrls = $state<Record<string, string>>({});
	let editingImageId = $state<string | null>(null);
	const editingImage = $derived(board.items.find((item): item is ImageItem => item.id === editingImageId && item.type === 'image'));
	function applyImageEdits(edits: ImageEdits) {
		if (!editingImage || !validImageEdits(edits)) return;
		beginEdit();
		const ratio = imageViewport(editingImage.aspectRatio, edits).aspectRatio;
		updateItem(editingImage.id, { edits, height: Math.max(80, (editingImage.width - 10) / ratio + (editingImage.caption?.trim() ? 38 : 10)) }, true);
		editingImageId = null;
	}
	let missingAssets = $state<Set<string>>(new Set());
	let saveState = $state<SaveState>('idle');
	let saveMessage = $state('stored on this device');
	let notice = $state('');
	let noticeRevision = $state(0);
	$effect(() => {
		noticeRevision;
		if (!notice) return;
		const timeout = window.setTimeout(() => { notice = ''; }, notice === inboxNotice ? 5000 : 1800);
		return () => window.clearTimeout(timeout);
	});
	let spaceHeld = $state(false);
	let fileDragging = $state(false);
	let activeSession: PointerSession | null = null;
	let saveTimer: ReturnType<typeof setTimeout> | null = null;
	let cameraAnimation = 0;
	let pointerMoveFrame = 0;
	let queuedPointerMove: PointerMove | null = null;
	let loaded = $state(false);
	let trashRevision = $state(0);
	let dirty = false;
	let savedRevision: string | null = null;
	let revisionKnown = false;
	const pendingAssetDeletes = new Set<string>();
	const homeSuiteEmbedded = typeof window !== 'undefined' &&
		window.parent !== window && new URLSearchParams(window.location.search).get('homesuite') === '1';

	// Navigation: where the camera has been, where it can go, and what it says.
	let history = $state<CameraHistory>(createCameraHistory({ camera: { x: 180, y: 120, zoom: 1 }, label: 'Board' }));
	// Undo/redo over document edits — independent of the camera history above.
	let editHistory = $state<EditHistory>(createEditHistory());
	let viewportSize = $state({ width: 1200, height: 800 });
	let drawer = $state<Drawer | null>(null);
	/** What this device wants to see of the app — remembered across sessions. */
	let view = $state<ViewPreferences>({ ...DEFAULT_VIEW });
	let viewOpen = $state(false);
	/**
	 * Whether the chrome is currently up. It rests on a timer and wakes on the
	 * first sign of life; `chromeResting` below is what the template reads.
	 */
	let chromeAwake = $state(true);
	let restTimer: ReturnType<typeof setTimeout> | null = null;
	let shortcutsOpen = $state(false);
	/** The template wizard: null when closed. A new `key` starts it over. */
	let templating = $state<{ key: number; text: string; copyText: string; saving: { name: string; count: number; blanks: string[] } | null } | null>(null);
	let kits = $state.raw<Kit[]>([]);
	let boardFileInput = $state<HTMLInputElement>();
	let filing = $state(false);
	/** What just happened to a file, said where the shelf covers the usual place. */
	let shelfNote = $state('');
	let newViewpointName = $state('');
	let renamingViewpointId = $state<string | null>(null);

	// The shelf: every board, and which one is open.
	let shelfOpen = $state(false);
	let boards = $state<BoardSummary[]>([]);
	let confirmDeleteId = $state<string | null>(null);

	// Journey Mode.
	let playing = $state(false);
	let paused = $state(false);
	let playIndex = $state(0);
	let playTimer: ReturnType<typeof setTimeout> | null = null;

	// Labels and the optional layer.
	let labelDraft = $state('');
	let renamingLabelId = $state<string | null>(null);

	// Portals: the boards below this one, and how deep we are.
	type PortalPreview = { title: string; marks: MinimapMark[]; bounds: Bounds | null; missing: boolean };
	let previews = $state<Record<string, PortalPreview>>({});
	let trail = $state<TrailStep[]>([]);
	/** Rises over the board while going through a doorway, in either direction. */
	let veil = $state(0);
	/**
	 * The exact notice that came with a "show me the Inbox" offer. Comparing the
	 * live notice against it means any other message clears the offer on its own,
	 * with nothing to remember at the thirty-odd other places notices are set.
	 */
	let inboxNotice = $state('');
	let travelling = false;

	// Search: the board flies to what you find.
	let searchOpen = $state(false);
	let searchText = $state('');
	let searchIndex = $state(0);
	let searchInput = $state<HTMLInputElement>();
	/** Where to put the camera back if the search is abandoned. */
	let searchReturn: Camera | null = null;
	let searchPreviewTimer: ReturnType<typeof setTimeout> | null = null;

	const objects = $derived(orderedItems(board.items));
	const dropIndicator = $derived.by(() => {
		const stack = board.items.find((item): item is StackItem => item.id === dropStackId && item.type === 'stack');
		if (!stack || dropIndex === null) return null;
		const members = stackMembers(board.items, stack).filter((item) => !draggingIds.includes(item.id));
		const layout = { ...stack, cardIds: members.map((item) => item.id) };
		const next = members[dropIndex]; const previous = members[dropIndex - 1];
		const box = next ? stackMemberBounds(board.items, layout, next) : previous ? stackMemberBounds(board.items, layout, previous) : null;
		if ((stackColumns(stack) > 1 || behaviorOf(stack) === 'gallery') && box) return { x: next ? box.x - 6 : box.x + box.width + 4, y: box.y, width: 2, height: box.height };
		return { x: stack.x + 14, y: box ? (next ? box.y - 6 : box.y + box.height + 4) : stack.y + stackTopInset(stack) - 6, width: Math.max(80, stack.width - 28), height: 2 };
	});
	const connectors = $derived(board.items.filter((item) => item.type === 'connector'));
	const hasContent = $derived(board.items.some((item) => item.type !== 'connector'));

	const sequence = $derived(frameSequence(board.items));
	/** The frames the camera is inside, outermost first — the tail of the crumbs. */
	const frameTrail = $derived(locateCamera(board.items, board.camera, viewportSize));
	const here = $derived(frameTrail.length ? frameTrail[frameTrail.length - 1] : null);
	const stops = $derived(resolveJourney(board, viewportSize));
	const mapProjection = $derived(minimapProjection(minimapExtent(board, board.camera, viewportSize), MINIMAP));
	const mapMarks = $derived(minimapMarks(board.items));
	const mapView = $derived(mapProjection.project(visibleBounds(board.camera, viewportSize)));

	/**
	 * The objects the Details panel is speaking about — nothing, one, or many.
	 * Connectors are included: the property sheet (Labels, Status, Type,
	 * Source, Color) is generic across every item type, a connector already
	 * validates and stores it the same as anything else — it just had no way
	 * in, since this filter kept them out. `duplicateSelection` and
	 * `addSelectionToJourney` keep their own, separate connector exclusions;
	 * those are about what duplicating or journeying to a connector would
	 * even mean, a different question from whether it can carry a color.
	 */
	const chosen = $derived(board.items.filter((item) => selectedIds.includes(item.id)));
	const only = $derived(chosen.length === 1 ? chosen[0] : null);
	const selectionObjects = $derived(chosen.filter((item) => item.type !== 'connector'));
	const styleable = $derived(selectionObjects.filter((item) => !isLocked(board.items, item)));
	let arrangingKey = $state<string | null>(null);
	let layersOpen = $state(false);
	let arrangeButton = $state<HTMLButtonElement>();
	let layersButton = $state<HTMLButtonElement>();
	let localContext = $state<{
		label: string; detail: string; items: ContextAction[]; x: number; y: number;
		focus: HTMLElement | null;
		text: { field: HTMLInputElement | HTMLTextAreaElement; start: number; end: number; direction: 'forward' | 'backward' | 'none' } | null;
	} | null>(null);
	const selectionKey = $derived(`${board.board.id}:${selectedIds.join(',')}`);
	let stylingKey = $state<string | null>(null);
	let appearancePatch = $state<AppearancePatch>({});
	let appearanceClipboard = $state<ItemAppearance | null>(null);
	let appearanceButton = $state<HTMLButtonElement>();
	const styling = $derived(stylingKey !== null && stylingKey === selectionKey && styleable.length > 0);
	const arranging = $derived(arrangingKey !== null && arrangingKey === selectionKey && selectionObjects.length > 0);
	const selectionLocked = $derived(selectionObjects.some((item) => isLocked(board.items, item)));
	const units = $derived(compositionUnits(board.items, selectedIds));
	const selectionScreenBounds = $derived.by(() => {
		const bounds = unionBounds(selectionObjects.map((item) => visualBoundsForItem(board.items, item)));
		return bounds ? { x: bounds.x * board.camera.zoom + board.camera.x, y: bounds.y * board.camera.zoom + board.camera.y, width: bounds.width * board.camera.zoom, height: bounds.height * board.camera.zoom } : null;
	});
	const selectionViewport = $derived({ ...viewportSize, top: chromeBottom + 12, bottom: 100 });
	const toolbarPosition = $derived.by(() => {
		const obstacles: Bounds[] = [];
		if (only && canRotate(only) && !isLocked(board.items, only)) {
			const bounds = itemBounds(only);
			const offset = rotatePoint({ x: 0, y: -bounds.height / 2 - 24 }, rotationOf(only));
			const radius = 18 * board.camera.zoom;
			obstacles.push({ x: (bounds.x + bounds.width / 2 + offset.x) * board.camera.zoom + board.camera.x - radius,
				y: (bounds.y + bounds.height / 2 + offset.y) * board.camera.zoom + board.camera.y - radius, width: radius * 2, height: radius * 2 });
		}
		return selectionToolsPosition(selectionScreenBounds, selectionViewport, obstacles);
	});
	const appearancePosition = $derived(selectionPanelPosition(selectionScreenBounds, selectionViewport));
	$effect(() => {
		if (!topDeck) return;
		const element = topDeck;
		const measure = () => {
			chromeBottom = Math.max(12, element.getBoundingClientRect().bottom);
			// Panels that hang off the right edge start below the top row, however many rows it wraps to.
			document.documentElement.style.setProperty('--chrome-bottom', `${chromeBottom}px`);
		};
		const observer = new ResizeObserver(measure); observer.observe(element); measure();
		return () => observer.disconnect();
	});
	$effect(() => {
		if (stylingKey !== null && stylingKey !== selectionKey) { stylingKey = null; appearancePatch = {}; }
		if (arrangingKey !== null && arrangingKey !== selectionKey) arrangingKey = null;
	});
	function openAppearance() {
		if (!styleable.length) return;
		appearancePatch = {};
		arrangingKey = null;
		stylingKey = selectionKey;
		wakeChrome();
	}
	function closeAppearance(restoreFocus = true) {
		stylingKey = null;
		appearancePatch = {};
		if (restoreFocus) void tick().then(() => (appearanceButton?.isConnected ? appearanceButton : canvasEl)?.focus({ preventScroll: true }));
	}
	function applyAppearance(patch: AppearancePatch) {
		if (!styling) return;
		const ids = new Set(styleable.map((item) => item.id));
		const items = board.items.map((item) => ids.has(item.id) ? { ...item, appearance: patchAppearance(item, patch), updatedAt: now() } : item);
		beginEdit();
		setItems(items);
		scheduleSave();
		closeAppearance();
	}
	function saveSwatch(color: string) {
		if (!isAppearanceColor(color) || (board.swatches?.length ?? 0) >= MAX_SWATCHES || board.swatches?.includes(color)) return;
		beginEdit();
		board = { ...board, swatches: [...board.swatches ?? [], color] };
		scheduleSave();
	}
	function removeSwatch(color: string) {
		beginEdit();
		board = { ...board, swatches: board.swatches?.filter((swatch) => swatch !== color) };
		scheduleSave();
	}
	function openArrange() { if (!selectionObjects.length) return; closeAppearance(false); arrangingKey = selectionKey; wakeChrome(); }
	function closeArrange(focus = true) { arrangingKey = null; if (focus) void tick().then(() => (arrangeButton?.isConnected ? arrangeButton : canvasEl)?.focus({ preventScroll: true })); }
	function selectionToolsKey(event: KeyboardEvent) {
		if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
		event.preventDefault(); event.stopPropagation();
		const buttons = [...(event.currentTarget as HTMLElement).querySelectorAll<HTMLButtonElement>('button:not(:disabled)')];
		const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
		buttons[event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : (index + (event.key === 'ArrowRight' ? 1 : -1) + buttons.length) % buttons.length]?.focus();
	}
	function changeComposition(items: WhiteboardItem[]) {
		if (items === board.items) return;
		beginEdit(); setItems(items); scheduleSave();
	}
	function lockItems(ids: string[], locked: boolean) {
		let expanded = expandGroups(board.items, ids);
		if (!locked) for (const item of board.items) if (expanded.includes(item.id) && isStackMember(item) && item.stackId && isLocked(board.items, item)) expanded.push(item.stackId);
		const targets = new Set(expandGroups(board.items, expanded));
		changeComposition(board.items.map((item) => targets.has(item.id) ? { ...item, locked, updatedAt: now() } : item));
	}
	function arrangeSelection(command: string) {
		if (command === 'unlock' || command === 'lock') { lockItems(selectedIds, command === 'lock'); return; }
		if (selectionLocked) return;
		if (['front', 'back', 'forward', 'backward'].includes(command)) changeComposition(reorderLayers(board.items, selectedIds, command as LayerMove));
		else if (command === 'group' || command === 'ungroup') changeComposition(groupItems(board.items, selectedIds, command === 'ungroup'));
		else if (command.startsWith('align-')) changeComposition(alignItems(board.items, selectedIds, command.slice(6) as Alignment));
		else if (command.startsWith('layout-')) arrangeAs(command.slice(7) as Layout);
		else if (command === 'tidy') changeComposition(tidyItems(board.items, selectedIds, GAP_UNITS[placementSettings(view).gap]));
	}
	/** Sets the selection out along its connectors, or what is in it when it is one frame. */
	function arrangeAs(layout: Layout) {
		const result = arrangeItems(board, selectedIds, layout);
		notice = result.note ?? '';
		if (!result.document) return;
		changeComposition(result.document.items);
		const { bounds } = result;
		const seen = visibleWorldRect();
		if (bounds && (bounds.x < seen.x || bounds.y < seen.y || bounds.x + bounds.width > seen.x + seen.width || bounds.y + bounds.height > seen.y + seen.height)) {
			flyTo(clearCamera(bounds), 'Arranged');
		}
	}
	function rotateSelection(degrees: number) {
		if (selectionLocked || !selectionObjects.every(canRotate)) return;
		changeComposition(board.items.map((item) => selectedIds.includes(item.id) ? { ...item, rotation: normalizeAngle(degrees), updatedAt: now() } : item));
	}
	function setPhotoCaption(text: string) {
		if (only?.type !== 'image' || isLocked(board.items, only)) return;
		beginEdit(`caption:${only.id}`);
		const height = only.height + (text.trim() ? 28 : 0) - (only.caption?.trim() ? 28 : 0);
		updateItem(only.id, { caption: text, height }, true);
	}
	function chooseLayer(id: string) { selectOnly(id); focusItem(id); }
	function closeLayers() { layersOpen = false; void tick().then(() => layersButton?.focus({ preventScroll: true })); }
	const crumbs = $derived(breadcrumbs(trail, board, board.camera, viewportSize));
	const results = $derived(searchOpen && searchText.trim() ? searchBoard(board, searchText) : []);
	const matchIds = $derived(new Set(results.map((hit) => hit.item.id)));
	function boardIsInTrash(id: string): boolean {
		void trashRevision;
		return isHomeSuiteTrashed({ app: 'whiteboard', kind: 'board', id });
	}
	// HomeSuite's Trash is honored here too: a trashed board leaves the shelf,
	// and one opened anyway says so and can come back.
	const shelvedBoards = $derived(boards.filter((entry) => !boardIsInTrash(entry.id)));
	const boardInTrash = $derived(!homeSuiteEmbedded && loaded && boardIsInTrash(board.board.id));

	function restoreBoardFromTrash() {
		restoreHomeSuiteArtifact({ app: 'whiteboard', kind: 'board', id: board.board.id });
		trashRevision += 1;
	}

	/** Which board standalone Whiteboard reopens; a HomeSuite frame leaves that alone. */
	function rememberActiveBoard(id: string) {
		if (!homeSuiteEmbedded) boardLibrary.setActiveId(id);
	}

	function homeSuiteInspector(): HomeSuiteSurfaceState['inspector'] {
		if (chosen.length === 1) {
			const item = chosen[0];
			const rows = [
				{ label: 'Kind', value: item.type[0].toUpperCase() + item.type.slice(1) },
				{ label: 'Size', value: `${Math.round(item.width)} × ${Math.round(item.height)}` }
			];
			const status = statusOf(item);
			if (status) rows.push({ label: 'Status', value: status });
			const labels = labelsOn(board, item);
			if (labels.length) rows.push({ label: 'Labels', value: labels.map((label) => label.name).join(', ') });
			return {
				title: itemLabel(item),
				rows,
				...(item.type === 'stack' ? { controls: [{
					id: 'stack-columns', label: 'Columns', kind: 'select' as const, value: String(item.columns ?? ''), readonly: isLocked(board.items, item),
					options: [{ value: '', label: `Auto (${stackColumns({ ...item, columns: undefined })})` }, ...Array.from({ length: MAX_STACK_COLUMNS }, (_, index) => ({ value: String(index + 1), label: String(index + 1) }))]
				}] } : {}),
				actions: [
					...(item.type !== 'connector' ? [{ commandId: 'arrange', label: 'Arrange' }, { commandId: 'appearance', label: 'Appearance', enabled: !isLocked(board.items, item) }] : []),
						...(item.type === 'image' ? [{ commandId: 'edit-image', label: 'Edit image' }] : []),
					...(item.type === 'slip' ? [{ commandId: 'slip-to-card', label: 'Turn into Card' }] : []),
					{ commandId: 'inspect', label: 'Edit details' },
					{ commandId: 'duplicate-selection', label: 'Duplicate', enabled: item.type !== 'connector' },
					{ commandId: 'delete-selection', label: item.type === 'portal' ? 'Remove from board' : 'Delete board item' }
				]
			};
		}
		if (chosen.length > 1) return {
			title: `${chosen.length} things selected`,
			rows: [{ label: 'Kinds', value: [...new Set(chosen.map((item) => item.type))].join(', ') }],
			actions: [
				{ commandId: 'appearance', label: 'Appearance', enabled: styleable.length > 0 },
				{ commandId: 'arrange', label: 'Arrange', enabled: selectionObjects.length > 0 },
				{ commandId: 'inspect', label: 'Edit details' },
				{ commandId: 'duplicate-selection', label: 'Duplicate', enabled: chosen.some((item) => item.type !== 'connector') },
				{ commandId: 'delete-selection', label: chosen.length === 1 && only?.type === 'portal' ? 'Remove from board' : chosen.length === 1 ? 'Delete board item' : 'Remove selected items from board' }
			]
		};
		return {
			title: 'Board',
			rows: [
				{ label: 'Things', value: String(board.items.filter((item) => item.type !== 'connector').length) },
				{ label: 'Frames', value: String(sequence.length) }
			],
			actions: [
				{ commandId: 'rename-board', label: 'Rename board' },
				{ commandId: 'board-appearance', label: 'Board appearance' },
				{ commandId: 'fit-board', label: 'Fit board' }
			]
		};
	}

	$effect(() => {
		if (!homeSuiteEmbedded || !loaded) return;
		postHomeSuiteState({
			artifact: { id: board.board.id, kind: 'board', title: boardTitleFallback(board.board.title) },
			selection: chosen.length
				? { kind: only?.type ?? 'multiple', label: only ? itemLabel(only) : `${chosen.length} things`, count: chosen.length }
				: null,
			inspector: homeSuiteInspector(),
			modes: [{ id: 'edit', label: 'Edit' }],
			activeMode: 'edit',
			commands: [
				{ id: 'rename-board', label: 'Rename board' },
				{ id: 'board-appearance', label: 'Board appearance', context: 'artifact', group: 'view' },
				{ id: 'save', label: 'Save board', shortcut: '⌘S' },
				{ id: 'find', label: 'Find on board', shortcut: '/', context: 'artifact', group: 'view' },
				{ id: 'add-card', label: 'Add card' },
				{ id: 'add-slip', label: 'Add slip' },
				{ id: 'add-lettering', label: 'Add lettering', shortcut: 'T' },
				{ id: 'slip-to-card', label: 'Turn into Card', enabled: only?.type === 'slip' },
				{ id: 'add-frame', label: 'Draw frame' },
				{ id: 'add-stack', label: 'Add stack' },
				{ id: 'add-image', label: 'Add image' },
				{ id: 'edit-image', label: 'Edit image', enabled: only?.type === 'image' },
				{ id: 'fit-board', label: 'Fit board', shortcut: '0', context: 'artifact', group: 'view' },
				{ id: 'inspect', label: 'Inspect selection', shortcut: 'I', enabled: chosen.length > 0 },
				{ id: 'appearance', label: 'Style selection', enabled: styleable.length > 0 },
				{ id: 'arrange', label: 'Arrange selection', enabled: selectionObjects.length > 0 },
				{ id: 'layers', label: 'Show layers', context: 'artifact', group: 'view' },
				{ id: 'duplicate-selection', label: 'Duplicate selection', shortcut: '⌘D', enabled: chosen.length > 0 },
				{ id: 'delete-selection', label: chosen.length === 1 && only?.type === 'portal' ? 'Remove portal from board' : chosen.length === 1 ? 'Delete board item' : 'Remove selected items from board', enabled: chosen.length > 0 },
				{ id: 'play-journey', label: 'Play journey', enabled: stops.length > 0, context: 'artifact', group: 'view' },
				{ id: 'save-file', label: 'Save board to a file' },
				{ id: 'open-file', label: 'Open a board file' },
				{ id: 'back-up', label: 'Back up all boards' },
				{ id: 'paste-template', label: 'Add from template' },
				{ id: 'copy-template', label: 'Copy selection as template', enabled: chosen.length > 0 },
				{ id: 'copy-editing', label: 'Copy selection for editing', enabled: chosen.length > 0 },
				{ id: 'save-template', label: 'Save selection as template', enabled: selectionObjects.length > 0 }
			],
			canUndo: canUndo(editHistory),
			canRedo: canRedo(editHistory)
		});
	});

	/**
	 * Most of this does not need to be visible all the time. The bars, the
	 * dock, the camera cluster and the map fade once the pointer has been
	 * still for a moment — but never over something you have open and are in
	 * the middle of reading, and never while a file is hovering over the
	 * board waiting to be dropped.
	 */
	const chromeResting = $derived(
		view.restChrome && !chromeAwake && !drawer && !searchOpen && !shelfOpen &&
		!shortcutsOpen && !viewOpen && !fileDragging && !styling && !arranging && !layersOpen && !localContext && !templating
	);
	/**
	 * The paper, which is fixed to the window, and the pattern, which is not.
	 * The paper also carries the seven blocks the chrome wears on a rainbow;
	 * they arrive as custom properties on the canvas, so every panel inside it
	 * can reach the band it is standing on.
	 */
	const paperStyle = $derived(surfaceStyle(board.surface));
	const weaveStyle = $derived(weaveCss(board.surface, board.camera));

	function viewport(): { width: number; height: number } {
		const rect = canvasEl?.getBoundingClientRect();
		return { width: rect?.width ?? window.innerWidth, height: rect?.height ?? window.innerHeight };
	}

	function measureViewport() {
		viewportSize = viewport();
	}

	function localPoint(event: MouseEvent | PointerEvent | WheelEvent | DragEvent): Point {
		const rect = canvasEl?.getBoundingClientRect();
		return { x: event.clientX - (rect?.left ?? 0), y: event.clientY - (rect?.top ?? 0) };
	}

	function pointForEvent(event: MouseEvent | PointerEvent | WheelEvent | DragEvent): Point {
		return screenToWorld(board.camera, localPoint(event));
	}

	function itemBounds(item: WhiteboardItem): Bounds {
		return boundsForItem(board.items, item);
	}

	function itemStyle(item: WhiteboardItem): string {
		const bounds = itemBounds(item);
		const appearance = styling && styleable.some((entry) => entry.id === item.id) ? patchAppearance(item, appearancePatch) : item.appearance;
		return `transform: translate3d(${bounds.x}px, ${bounds.y}px, 0) rotate(${rotationOf(item)}deg); width: ${bounds.width}px; height: ${item.type === 'lettering' || item.type === 'slip' ? 'auto' : `${bounds.height}px`}; z-index: ${draggingIds.includes(item.id) ? objects.length + 1 : objects.findIndex((object) => object.id === item.id) + 1};${appearanceCss(appearance, item.type)}`;
	}
	function shownAppearance(item: WhiteboardItem) { return styling && styleable.some((entry) => entry.id === item.id) ? patchAppearance(item, appearancePatch) : item.appearance; }

	function worldStyle(): string {
		return `transform: translate3d(${board.camera.x}px, ${board.camera.y}px, 0) scale(${board.camera.zoom});`;
	}

	function isSelected(id: string): boolean {
		return selectedIds.includes(id);
	}

	function isTextTarget(target: EventTarget | null): boolean {
		return target instanceof HTMLElement && ['INPUT', 'TEXTAREA'].includes(target.tagName);
	}

	function targetHasUI(target: EventTarget | null): boolean {
		return target instanceof Element && Boolean(target.closest('[data-whiteboard-ui], [data-whiteboard-object]'));
	}

	/** The app's own furniture, as opposed to the board and everything on it. */
	function targetIsChrome(target: EventTarget | null): boolean {
		return target instanceof Element && Boolean(target.closest('[data-whiteboard-ui]'));
	}

	/**
	 * Brings the chrome back and starts its clock again. `holding` is for a
	 * pointer that is on the chrome itself: it wakes it and then leaves it up,
	 * since something you are pointing at should not fade out from under you.
	 */
	function wakeChrome(holding = false) {
		chromeAwake = true;
		if (restTimer) {
			clearTimeout(restTimer);
			restTimer = null;
		}
		if (!view.restChrome || holding) return;
		restTimer = setTimeout(() => {
			restTimer = null;
			chromeAwake = false;
		}, CHROME_REST_MS);
	}

	const gridSize = $derived(placementSettings(view).grid);
	function setView(patch: Partial<ViewPreferences>) {
		view = { ...view, ...patch };
		viewPreferences.save(view);
		wakeChrome(true);
	}

	function toggleViewPanel() {
		viewOpen = !viewOpen;
		// The two cards share the same corner, so they take turns in it.
		if (viewOpen) shortcutsOpen = false;
		wakeChrome(true);
	}

	function toggleShortcuts() {
		shortcutsOpen = !shortcutsOpen;
		if (shortcutsOpen) viewOpen = false;
		wakeChrome(true);
	}

	/** The surface belongs to the board, so changing it is an edit like any other. */
	function changeSurface(patch: Partial<Surface>) {
		beginEdit();
		board.surface = { ...board.surface, ...patch };
		board.updatedAt = now();
		scheduleSave();
	}

	function selectOnly(id: string) {
		selectedIds = expandGroups(board.items, [id]);
		connectorSourceId = null;
	}

	function selectObject(item: WhiteboardItem, event: PointerEvent | MouseEvent) {
		const additive = event.shiftKey || event.metaKey || event.ctrlKey;
		if (additive) {
			const ids = expandGroups(board.items, [item.id]);
			selectedIds = selectedIds.includes(item.id) ? selectedIds.filter((id) => !ids.includes(id)) : [...new Set([...selectedIds, ...ids])];
		} else if (!selectedIds.includes(item.id)) {
			selectedIds = expandGroups(board.items, [item.id]);
		}
	}

	function setItems(items: WhiteboardItem[]) {
		board.items = items;
		board.updatedAt = now();
		markDirty();
	}

	function markDirty() {
		if (loaded) dirty = true;
	}

	function updateItem(id: string, patch: Partial<WhiteboardItem>, persist = false) {
		const target = board.items.find((item) => item.id === id);
		if (target && isLocked(board.items, target)) return;
		setItems(
			board.items.map((item) =>
				item.id === id ? ({ ...item, ...patch, updatedAt: now() } as WhiteboardItem) : item
			)
		);
		if (persist) scheduleSave();
	}

	function scheduleSave(delay = 420) {
		if (!loaded) return;
		markDirty();
		if (saveTimer) clearTimeout(saveTimer);
		saveState = 'saving';
		saveMessage = 'saving…';
		saveTimer = setTimeout(() => {
			saveTimer = null;
			saveNow();
		}, delay);
	}

	function captureRevision() {
		try { savedRevision = boardLibrary.revision(board.board.id); revisionKnown = true; }
		catch { savedRevision = null; revisionKnown = false; }
	}
	function saveNow(): boolean {
		if (!loaded || !dirty) return true;
		if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
		let currentRevision: string | null;
		try {
			if (!revisionKnown) throw new Error('The saved board could not be checked.');
			currentRevision = boardLibrary.revision(board.board.id);
		} catch {
			saveState = 'error'; saveMessage = 'Could not check the saved board. Your changes are still here.';
			return false;
		}
		const conflict = currentRevision !== savedRevision;
		const next = snapshotDocument(board);
		next.updatedAt = now();
		if (conflict) next.board = { id: makeId('board'), title: `${boardTitleFallback(board.board.title)} (recovery copy)` };
		const result = boardLibrary.save(next);
		if (!result.ok) {
			saveState = 'error'; saveMessage = result.issue?.message ?? 'this board could not be saved';
			return false;
		}
		board.board = next.board;
		board.updatedAt = next.updatedAt;
		captureRevision();
		dirty = false;
		if (conflict) {
			const rehome = (entry: EditHistory['past'][number]) => ({ ...entry, snapshot: { ...entry.snapshot, board: { ...entry.snapshot.board, id: next.board.id } } });
			editHistory = { past: editHistory.past.map(rehome), future: editHistory.future.map(rehome) };
			rememberActiveBoard(board.board.id);
			syncBoardAddress();
			refreshBoards();
			saveState = 'recovered';
			saveMessage = 'Another tab changed the original. Your work was saved as a recovery copy.';
			notice = saveMessage;
		} else {
			saveState = 'saved'; saveMessage = 'saved here';
		}
		removeSettledImageAssets();
		return true;
	}

	/**
	 * Call before a mutation, with the board exactly as it stands. `coalesceKey`
	 * merges a burst of edits to the same field — typing a sentence into a card
	 * is one undo step — while a discrete action (a click) should pass none, so
	 * it is always its own step. Never records camera-only moves; those live in
	 * `history` above, not here.
	 */
	function beginEdit(coalesceKey: string | null = null) {
		editHistory = recordEdit(editHistory, board, coalesceKey);
	}

	function performUndo() {
		closeAppearance(false);
		closeArrange(false);
		if (!canUndo(editHistory)) {
			notice = 'Nothing to undo yet.';
			return;
		}
		const step = undoEdit(editHistory, board)!;
		cancelPointerSession();
		editHistory = step.history;
		board = applyRestoredDocument(board, step.document);
		void hydrateImages();
		selectedIds = [];
		connectorSourceId = null;
		notice = '';
		scheduleSave();
	}

	function performRedo() {
		closeAppearance(false);
		closeArrange(false);
		if (!canRedo(editHistory)) {
			notice = 'Nothing to redo.';
			return;
		}
		const step = redoEdit(editHistory, board)!;
		cancelPointerSession();
		editHistory = step.history;
		board = applyRestoredDocument(board, step.document);
		void hydrateImages();
		selectedIds = [];
		connectorSourceId = null;
		notice = '';
		scheduleSave();
	}

	function removeSettledImageAssets() {
		for (const assetId of [...pendingAssetDeletes]) {
			if (board.items.some((item) => item.type === 'image' && item.assetId === assetId)) {
				pendingAssetDeletes.delete(assetId);
				continue;
			}
			const inHistory = [...editHistory.past, ...editHistory.future].some((entry) => entry.snapshot.items.some((item) => item.type === 'image' && item.assetId === assetId));
			if (inHistory) continue;
			const onAnotherBoard = boardLibrary.list().some((entry) => entry.id !== board.board.id && boardLibrary.open(entry.id)?.document.items.some((item) => item.type === 'image' && item.assetId === assetId));
			if (onAnotherBoard || kitLibrary.assets().has(assetId)) { pendingAssetDeletes.delete(assetId); continue; }
			if (imageUrls[assetId]) URL.revokeObjectURL(imageUrls[assetId]);
			const { [assetId]: _retired, ...remaining } = imageUrls;
			imageUrls = remaining;
			void removeImageAsset(assetId)
				.then(() => pendingAssetDeletes.delete(assetId))
				.catch(() => undefined);
		}
	}

	async function hydrateImages() {
		const boardId = board.board.id;
		for (const item of board.items.filter((candidate): candidate is Extract<WhiteboardItem, { type: 'image' }> => candidate.type === 'image')) {
			if (imageUrls[item.assetId]) continue;
			try {
				const asset = await getImageAsset(item.assetId);
				if (board.board.id !== boardId || !board.items.some((current) => current.type === 'image' && current.assetId === item.assetId) || imageUrls[item.assetId]) continue;
				if (!asset) {
					missingAssets = new Set([...missingAssets, item.assetId]);
					continue;
				}
				imageUrls = { ...imageUrls, [item.assetId]: URL.createObjectURL(asset.blob) };
			} catch {
				missingAssets = new Set([...missingAssets, item.assetId]);
			}
		}
	}

	function syncBoardAddress() {
		if (typeof window === 'undefined') return;
		const url = new URL(window.location.href);
		if (!url.searchParams.has('board')) return;
		url.searchParams.set('board', board.board.id);
		window.history.replaceState(window.history.state, '', url);
	}

	/** HomeSuite edits the name in its own title area, then sends it here. */
	function renameBoard(name: string) {
		const title = boardTitleFallback(name);
		if (title === board.board.title) return;
		beginEdit('board-title');
		board.board.title = title;
		board.updatedAt = now();
		scheduleSave();
	}

	function runHomeSuiteCommand(commandId: string) {
		switch (commandId) {
			case 'rename-board': postHomeSuiteRenameRequest(); break;
			case 'board-appearance': if (!viewOpen) toggleViewPanel(); break;
			case 'save': markDirty(); saveNow(); break;
			case 'find': void openSearch(); break;
			case 'add-card': addCardFromDock(); break;
			case 'add-slip': void addSlipFromDock(); break;
			case 'add-lettering': void addLettering(); break;
			case 'slip-to-card': if (only?.type === 'slip') turnSlipIntoCard(only); break;
			case 'spawn-document': if (only) spawnArtifact(only, 'document'); break;
			case 'spawn-collection': if (only) spawnArtifact(only, 'collection'); break;
			case 'add-frame': tool = 'frame'; connectorSourceId = null; notice = 'Drag a region for a frame.'; break;
			case 'add-stack': addStackFromDock(); break;
			case 'add-image': imageInput?.click(); break;
			case 'edit-image': if (only?.type === 'image' && !isLocked(board.items, only)) editingImageId = only.id; break;
			case 'appearance': openAppearance(); break;
			case 'arrange': openArrange(); break;
			case 'layers': layersOpen = !layersOpen; break;
			case 'fit-board': fitBoard(); break;
			case 'inspect': if (chosen.length) openDetails(); break;
			case 'duplicate-selection': if (chosen.length) duplicateSelection(); break;
			case 'delete-selection': if (chosen.length) deleteSelection(); break;
			case 'play-journey': if (stops.length) beginJourney(); break;
			case 'save-file': void saveToFile([board.board.id], boardTitleFallback(board.board.title), []); break;
			case 'open-file': boardFileInput?.click(); break;
			case 'back-up': backUp(); break;
			case 'paste-template': openTemplate(); break;
			case 'copy-template': void copyAsTemplate(); break;
			case 'copy-editing': void copyAsTemplate(true); break;
			case 'save-template': openSaveTemplate(); break;
		}
	}

	function artifactHref(ref: WoodlesRef): string | null {
		if (!((ref.app === 'write' && ref.kind === 'draft') || (ref.app === 'data' && ref.kind === 'collection'))) return null;
		return entityHref(ref.app, ref.kind, ref.id);
	}
	function openArtifact(event: MouseEvent, ref: WoodlesRef) {
		if (homeSuiteEmbedded && postHomeSuiteNavigate(ref)) event.preventDefault();
	}
	function removeArtifactLink(item: WhiteboardItem, ref: WoodlesRef) {
		if (isLocked(board.items, item)) return;
		beginEdit();
		updateItem(item.id, { artifacts: (item.artifacts ?? []).filter((entry) => !(entry.app === ref.app && entry.kind === ref.kind && entry.id === ref.id)) }, true);
	}
	function spawnArtifact(item: WhiteboardItem, kind: 'document' | 'collection') {
		const content = spawnContent(item, board.items);
		if (!content || isLocked(board.items, item)) return;
		try {
			let ref: WoodlesRef;
			if (kind === 'document') ref = createDraftFromText({ title: content.title, text: content.text });
			else {
				const collection = spawnCollection(item, board.items, board.board.id);
				if (!collection) return;
				const result = saveCollection(collection);
				if (!result.ok) throw new Error(result.issue?.message ?? 'Could not create Collection.');
				ref = { app: 'data', kind: 'collection', id: collection.id };
			}
			beginEdit();
			updateItem(item.id, { artifacts: [...(item.artifacts ?? []), ref] }, true);
			notice = `${kind === 'document' ? 'Document' : 'Collection'} created. Open it in details.`;
			openDetails();
		} catch (error) {
			notice = error instanceof Error ? error.message : `Could not create ${kind}.`;
		}
	}

	function openBoardContext(point: { x: number; y: number }, itemId?: string) {
		if (!loaded) return;
		if (itemId && !selectedIds.includes(itemId)) selectOnly(itemId);
		const boardId = board.board.id;
		const ids = [...selectedIds];
		const items = board.items.filter((item) => ids.includes(item.id));
		const item = items.length === 1 ? items[0] : null;
		const run = (id: string) => {
			if (board.board.id !== boardId || ids.some((selected) => !board.items.some((entry) => entry.id === selected))) return;
			selectedIds = ids;
			runHomeSuiteCommand(id);
		};
		const actions: ContextAction[] = items.length ? [
			...(items.some((entry) => entry.type !== 'connector') ? [{ id: 'arrange', label: 'Arrange', group: 'edit' as const, run: () => run('arrange') }] : []),
			...(items.some((entry) => entry.type !== 'connector') ? [{ id: 'appearance', label: 'Appearance', group: 'edit' as const, run: () => run('appearance') }] : []),
			...(item?.type === 'image' ? [{ id: 'edit-image', label: 'Edit image', group: 'edit' as const, run: () => run('edit-image') }] : []),
			...(item?.type === 'slip' ? [{ id: 'slip-to-card', label: 'Card', submenu: 'Turn into…', group: 'edit' as const, enabled: !isLocked(board.items, item), run: () => run('slip-to-card') }] : []),
			...(item && spawnContent(item, board.items) ? [
				{ id: 'spawn-document', label: 'Document', submenu: 'Spawn…', group: 'edit' as const, enabled: !isLocked(board.items, item), run: () => run('spawn-document') },
				{ id: 'spawn-collection', label: 'Collection', submenu: 'Spawn…', group: 'edit' as const, enabled: !isLocked(board.items, item), run: () => run('spawn-collection') }
			] : []),
			{ id: 'inspect', label: 'Edit details', group: 'edit', run: () => run('inspect') },
			{ id: 'copy-template', label: 'Copy as template', group: 'edit', run: () => run('copy-template') },
			{ id: 'copy-editing', label: 'Copy for editing', group: 'edit', run: () => run('copy-editing') },
			...(items.some((entry) => entry.type !== 'connector') ? [{ id: 'save-template', label: 'Save as template', group: 'edit' as const, run: () => run('save-template') }] : []),
			{ id: 'duplicate-selection', label: items.length === 1 ? 'Duplicate item' : 'Duplicate selected items', group: 'edit', enabled: items.some((entry) => entry.type !== 'connector'), run: () => run('duplicate-selection') },
			{ id: 'delete-selection', label: item?.type === 'portal' ? 'Remove portal from board' : items.length === 1 ? 'Delete board item' : 'Remove selected items from board', group: 'danger', detail: item?.type === 'portal' ? 'Keeps the destination board' : 'Undo to restore', run: () => run('delete-selection') }
		] : [
			{ id: 'add-card', label: 'Add card', group: 'edit', run: () => run('add-card') },
			{ id: 'add-slip', label: 'Add slip', group: 'edit', run: () => run('add-slip') },
			{ id: 'add-lettering', label: 'Add lettering', group: 'edit', run: () => run('add-lettering') },
			{ id: 'add-frame', label: 'Draw frame', group: 'edit', run: () => run('add-frame') },
			{ id: 'add-stack', label: 'Add stack', group: 'edit', run: () => run('add-stack') },
			{ id: 'paste-template', label: 'Add from template', group: 'edit', run: () => run('paste-template') },
			{ id: 'save-file', label: 'Save board to a file', group: 'edit', run: () => run('save-file') },
			{ id: 'board-appearance', label: 'Board appearance', group: 'view', run: () => run('board-appearance') },
			{ id: 'fit-board', label: 'Fit board', group: 'view', run: () => run('fit-board') }
		];
		const target = {
			label: item ? itemLabel(item) : items.length ? `${items.length} selected items` : boardTitleFallback(board.board.title),
			detail: item ? `${item.type} on this board` : items.length ? 'Selection on this board' : 'Board canvas',
			ref: item?.type === 'portal' ? { app: 'whiteboard', kind: 'board', id: item.boardId } : !items.length ? { app: 'whiteboard', kind: 'board', id: boardId } : undefined
		};
		if (homeSuiteEmbedded) { context.open(point, target, actions); return; }
		const focus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
		const field = focus instanceof HTMLTextAreaElement || focus instanceof HTMLInputElement ? focus : null;
		localContext = { ...target, items: actions, ...point, focus,
			text: field && field.selectionStart !== null && field.selectionEnd !== null ? { field, start: field.selectionStart, end: field.selectionEnd, direction: field.selectionDirection ?? 'none' } : null };
	}
	function closeLocalContext(restoreFocus: boolean) {
		const previous = localContext;
		localContext = null;
		if (!restoreFocus || !previous?.focus?.isConnected) return;
		previous.focus.focus({ preventScroll: true });
		if (previous.text?.field.isConnected) previous.text.field.setSelectionRange(previous.text.start, previous.text.end, previous.text.direction);
	}
	function runLocalContext(id: string) {
		const action = localContext?.items.find((item) => item.id === id);
		if (!action || action.enabled === false) return;
		closeLocalContext(true);
		action.run();
	}

	function boardContextEvent(event: MouseEvent) {
		if (!(event.target instanceof Element) || !canvasEl?.contains(event.target)) return;
		if (event.target.closest('select, [data-whiteboard-ui]')) return;
		const object = event.target.closest<HTMLElement>('[data-context-item]');
		if (!object && event.target.closest('input, textarea, [contenteditable="true"]')) return;
		event.preventDefault();
		if (!object) selectedIds = [];
		openBoardContext({ x: event.clientX, y: event.clientY }, object?.dataset.contextItem);
	}

	function boardContextKey(event: KeyboardEvent) {
		if (!(event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) || !(event.target instanceof Element) || !canvasEl?.contains(event.target) || event.target.closest('[data-whiteboard-ui]')) return;
		const object = event.target.closest<HTMLElement>('[data-context-item]');
		if (!object && event.target.closest('input, textarea, select, [contenteditable="true"]')) return;
		const rect = event.target.getBoundingClientRect();
		event.preventDefault(); openBoardContext({ x: rect.left + 16, y: rect.top + 16 }, object?.dataset.contextItem);
	}

	function handleHomeSuiteMessage(event: MessageEvent) {
		if (!homeSuiteEmbedded || event.origin !== window.location.origin || event.source !== window.parent ||
			!isHomeSuiteShellMessage(event.data)) return;
		const message = event.data;
		if (context.handle(message)) return;
		if (message.action === 'context-open') { openBoardContext({ x: 16, y: 16 }); return; }
		if (message.action === 'flush') { postHomeSuiteFlushed(saveNow()); }
		else if (message.action === 'rename') renameBoard(message.title);
		else if (message.action === 'undo') performUndo();
		else if (message.action === 'redo') performRedo();
		else if (message.action === 'inspect') openDetails();
		else if (message.action === 'focus') canvasEl?.focus();
		else if (message.action === 'command') runHomeSuiteCommand(message.commandId);
		else if (message.action === 'inspector' && message.controlId === 'stack-columns' && only?.type === 'stack') changeStackColumns(only, message.value);
		else if (message.action === 'mode' && message.modeId === 'edit' && playing) exitJourney();
	}

	onMount(() => {
		measureViewport();
		view = normalizeView(viewPreferences.load().value);
		wakeChrome();
		// The one board of the single-board era becomes the first board on the shelf.
		const adopted = boardLibrary.adoptLegacyBoard();
		const requestedBoardId = new URLSearchParams(window.location.search).get('board');
		const opened = requestedBoardId
			? boardLibrary.open(requestedBoardId) ?? openLastBoard()
			: adopted
				? { document: adopted, source: 'primary' as const, issue: null }
				: openLastBoard();

		if (opened) {
			board = restoreWhiteboard(opened.document);
			rememberActiveBoard(board.board.id);
			if (opened.source === 'backup') {
				saveState = 'recovered';
				saveMessage = 'restored the last saved board';
			} else if (opened.issue) {
				saveState = 'error';
				saveMessage = opened.issue;
			} else {
				saveState = 'saved';
				saveMessage = 'saved here';
			}
		} else {
			board = boardLibrary.create();
			saveState = 'saved';
			saveMessage = 'saved here';
		}

		captureRevision();
		history = createCameraHistory({ camera: { ...board.camera }, label: 'Where you were' });
		editHistory = createEditHistory();
		loaded = true;
		syncBoardAddress();
		// Resume at the depth the last session left off at, not at the top.
		trail = boardLibrary.readTrail().filter((step) => step.boardId !== board.board.id);
		if (trail.length !== boardLibrary.readTrail().length) boardLibrary.writeTrail(trail);
		refreshBoards();
		refreshPreviews();
		void hydrateImages();
		drainHandoffs();

		// `pagehide`, not `beforeunload`: HomeSuite closes a board by removing its
		// frame, which never fires `beforeunload`, and the pending save would go
		// with it. A hidden tab may never come back, so that saves too.
		const onPageHide = () => saveNow();
		const onVisibilityChange = () => { if (document.visibilityState === 'hidden') saveNow(); };
		window.addEventListener('pagehide', onPageHide);
		document.addEventListener('visibilitychange', onVisibilityChange);
		window.addEventListener('resize', measureViewport);
		window.addEventListener('message', handleHomeSuiteMessage);
		window.addEventListener('contextmenu', boardContextEvent);
		window.addEventListener('keydown', boardContextKey);
		const onTrashChange = (event: StorageEvent) => { if (event.key === HOMESUITE_TRASH_KEY || event.key === null) trashRevision += 1; };
		window.addEventListener('storage', onTrashChange);
		return () => {
			window.removeEventListener('pagehide', onPageHide);
			document.removeEventListener('visibilitychange', onVisibilityChange);
			window.removeEventListener('resize', measureViewport);
			window.removeEventListener('message', handleHomeSuiteMessage);
			window.removeEventListener('contextmenu', boardContextEvent);
			window.removeEventListener('keydown', boardContextKey);
			window.removeEventListener('storage', onTrashChange);
			saveNow();
		};
	});

	function openLastBoard() {
		const shelf = boardLibrary.list();
		if (!shelf.length) return null;
		const active = boardLibrary.activeId();
		const target = active && shelf.some((entry) => entry.id === active) ? active : shelf[0].id;
		return boardLibrary.open(target);
	}

	onDestroy(() => {
		if (restTimer) clearTimeout(restTimer);
		if (cameraAnimation) cancelAnimationFrame(cameraAnimation);
		if (pointerMoveFrame) cancelAnimationFrame(pointerMoveFrame);
		clearPlayTimer();
		if (searchPreviewTimer) clearTimeout(searchPreviewTimer);
		Object.values(imageUrls).forEach((url) => URL.revokeObjectURL(url));
	});

	async function addLettering() {
		beginEdit();
		const point = screenToWorld(board.camera, { x: viewportSize.width / 2 - 160 * board.camera.zoom, y: viewportSize.height / 2 - 40 * board.camera.zoom });
		const item = arrangeNew(createLettering(point.x, point.y, nextZ(board.items)), point);
		setItems([...board.items, item]);
		selectOnly(item.id);
		scheduleSave();
		await tick();
		document.getElementById(`lettering-text-${item.id}`)?.focus();
	}
	function addDecoration(symbol: string) {
		beginEdit();
		const point = screenToWorld(board.camera, { x: viewportSize.width / 2 - 45 * board.camera.zoom, y: viewportSize.height / 2 - 40 * board.camera.zoom });
		const item = { ...createLettering(point.x, point.y, nextZ(board.items)), width: 90, text: symbol, appearance: { fontSize: 56, align: 'center' as const, ink: '#a66670' } };
		setItems([...board.items, item]);
		selectOnly(item.id);
		scheduleSave();
		viewOpen = false;
		notice = 'Decoration added. Move it or use Appearance to make it yours.';
	}
	function fitLettering(id: string, height: number) {
		const item = board.items.find((item) => item.id === id);
		if (!styling && item?.type === 'lettering') fitTextGeometry(item, height);
	}
	function fitTextGeometry(item: WhiteboardItem, height: number) {
		if (Math.abs(item.height - height) < 1) return;
		const growth = (height - item.height) / 2;
		const shift = rotatePoint({ x: 0, y: growth }, rotationOf(item));
		const fitted = { x: item.x + shift.x, y: item.y - growth + shift.y, height };
		if (dirty) { updateItem(item.id, fitted, true); return; }
		// Measuring is not editing. Saving it on its own would make opening a board
		// look like a change to other tabs and to sync; the next real edit carries it.
		if (isLocked(board.items, item)) return;
		board.items = board.items.map((other) => (other.id === item.id ? ({ ...other, ...fitted } as WhiteboardItem) : other));
	}
	/** What the dock (and paste, and the image picker) added in the current run, for stacking the next one. */
	let placementChain: Placed[] = [];

	/** Everything in these bounds, no closer than life size, between the bars. */
	function clearCamera(bounds: Bounds): Camera {
		const size = viewport();
		const area = { x: 48, y: chromeBottom + 24, width: Math.max(1, size.width - 96), height: Math.max(1, size.height - chromeBottom - 24 - 140) };
		const zoom = clampZoom(Math.min(1, area.width / Math.max(1, bounds.width), area.height / Math.max(1, bounds.height)));
		return {
			zoom,
			x: area.x + area.width / 2 - (bounds.x + bounds.width / 2) * zoom,
			y: area.y + area.height / 2 - (bounds.y + bounds.height / 2) * zoom
		};
	}

	/** The part of the board in view and clear of the top bar and tool strip, in board units. */
	function visibleWorldRect(): Rect {
		const size = viewport();
		const from = screenToWorld(board.camera, { x: 24, y: chromeBottom + 12 });
		const to = screenToWorld(board.camera, { x: size.width - 24, y: size.height - 100 });
		return { x: from.x, y: from.y, width: to.x - from.x, height: to.y - from.y };
	}

	function lookupPlaced(id: string): Rect | null {
		const item = board.items.find((candidate) => candidate.id === id);
		if (!item || item.type === 'connector') return null;
		const bounds = itemBounds(item);
		return { x: item.x, y: item.y, width: bounds.width, height: bounds.height };
	}

	/** Where a new thing of this size goes: under or beside the last one added, else where it would have landed. */
	function placeNew(size: { width: number; height: number }, fallback: Point): Placement {
		return nextPlacement({ chain: placementChain, settings: placementSettings(view), now: Date.now(), size, fallback, visible: visibleWorldRect(), lookup: lookupPlaced });
	}

	/** Put a freshly made item where the placement says, and remember it for the next one. */
	function arrangeNew<T extends WhiteboardItem>(item: T, fallback: Point): T {
		const placement = placeNew({ width: item.width, height: item.height }, fallback);
		const placed = { ...item, x: placement.x, y: placement.y };
		placementChain = extendChain(placementChain, placement, { id: placed.id, x: placed.x, y: placed.y, width: placed.width, height: placed.height, at: Date.now() });
		return placed;
	}

	async function addSlipFromDock() {
		beginEdit();
		const size = viewport();
		const centre = screenToWorld(board.camera, { x: size.width / 2 - 85, y: size.height / 2 - 24 });
		const slip = arrangeNew(createSlip(centre.x, centre.y, nextZ(board.items)), centre);
		setItems([...board.items, slip]);
		selectOnly(slip.id);
		scheduleSave();
		await tick();
		document.getElementById(`slip-text-${slip.id}`)?.focus();
	}

	function fitSlip(node: HTMLTextAreaElement, value: { id: string; text: string; width: number; appearance?: ItemAppearance; preview: boolean }) {
		function measure(current: typeof value) {
			if (!node.isConnected) return;
			node.style.height = 'auto';
			const height = Math.max(28, node.scrollHeight);
			node.style.height = `${height}px`;
			const item = board.items.find((item) => item.id === current.id);
			if (!current.preview && item?.type === 'slip') fitTextGeometry(item, node.parentElement?.offsetHeight ?? height + 22);
		}
		function fit(current: typeof value) { void tick().then(() => measure(current)); }
		fit(value);
		return { update: fit };
	}

	function updateSlip(item: SlipItem, text: string) {
		beginEdit(`slip-text:${item.id}`);
		updateItem(item.id, { text }, true);
	}

	function turnSlipIntoCard(item: SlipItem) {
		if (isLocked(board.items, item)) return;
		beginEdit();
		setItems(board.items.map((entry) => entry.id === item.id ? slipToCard(item) : entry));
		scheduleSave();
	}

	async function createCardAt(point: Point, arrange = false) {
		beginEdit();
		const made = createCard(point.x - 18, point.y - 18, nextZ(board.items));
		const card = arrange ? arrangeNew(made, { x: made.x, y: made.y }) : made;
		setItems([...board.items, card]);
		selectOnly(card.id);
		scheduleSave();
		await tick();
		document.getElementById(`card-body-${card.id}`)?.focus();
	}

	async function createStackAt(point: Point, arrange = false) {
		beginEdit();
		const made = createStack(point.x - 32, point.y - 24, nextZ(board.items));
		const stack = arrange ? arrangeNew(made, { x: made.x, y: made.y }) : made;
		setItems([...board.items, stack]);
		selectOnly(stack.id);
		scheduleSave();
		await tick();
		document.getElementById(`stack-title-${stack.id}`)?.focus();
	}

	async function createFrameAt(bounds: Bounds) {
		beginEdit();
		const frame = createFrame(bounds.x, bounds.y, bounds.width, bounds.height, 1);
		setItems([...board.items, frame]);
		selectOnly(frame.id);
		renamingFrameId = frame.id;
		scheduleSave();
		await tick();
		document.getElementById(`frame-title-${frame.id}`)?.focus();
	}

	function addCardFromDock() {
		const size = viewport();
		void createCardAt(screenToWorld(board.camera, { x: size.width / 2 - 120, y: size.height / 2 - 70 }), true);
	}

	function addStackFromDock() {
		tool = 'select';
		const size = viewport();
		void createStackAt(screenToWorld(board.camera, { x: size.width / 2 - 100, y: size.height / 2 - 80 }), true);
	}

	async function addImageFile(file: File, point: Point) {
		if (!file.type.startsWith('image/')) {
			notice = 'Whiteboard can place image files here.';
			return;
		}
		if (!imageStorageAvailable()) {
			notice = 'This browser does not make room for images on the board.';
			return;
		}

		const assetId = makeId('image');
		const source = URL.createObjectURL(file);
		try {
			const dimensions = await imageDimensions(source);
			if (!dimensions.width || !dimensions.height) throw new Error('That image has no dimensions.');
			await saveImageAsset({ id: assetId, name: file.name || 'image', blob: file, createdAt: now() });
			const made = createImage(
				point.x - 150,
				point.y - (300 / (dimensions.width / dimensions.height)) / 2,
				assetId,
				file.name || 'image',
				dimensions.width / dimensions.height,
				nextZ(board.items)
			);
			// A batch of images lines up like everything else the dock adds; in
			// centre mode the caller's gentle diagonal is kept.
			const image = arrangeNew(made, { x: made.x, y: made.y });
			imageUrls = { ...imageUrls, [assetId]: source };
			beginEdit();
			setItems([...board.items, image]);
			selectOnly(image.id);
			notice = '';
			scheduleSave();
		} catch (error) {
			URL.revokeObjectURL(source);
			notice = error instanceof Error ? error.message : 'That image could not be placed.';
		}
	}

	function handleImageInput(event: Event) {
		const input = event.currentTarget as HTMLInputElement;
		const files = [...(input.files ?? [])];
		if (!files.length) return;
		const size = viewport();
		const center = screenToWorld(board.camera, { x: size.width / 2, y: size.height / 2 });
		void Promise.all(files.map((file, index) => addImageFile(file, { x: center.x + index * 28, y: center.y + index * 28 })));
		input.value = '';
	}

	/** Taking hold of the board mid-journey pauses it rather than fighting you. */
	function handHoldsTheCamera() {
		if (playing && !paused) pauseJourney();
	}

	function handleCanvasPointerDown(event: PointerEvent) {
		wakeChrome(targetIsChrome(event.target));
		if (targetHasUI(event.target)) return;
		handHoldsTheCamera();
		interruptCameraAnimation();
		if (event.button === 1 || (event.button === 0 && spaceHeld)) {
			beginPan(event);
			return;
		}
		if (event.button !== 0) return;
		const point = pointForEvent(event);
		if (tool === 'frame') {
			activeSession = { kind: 'frame', pointerId: event.pointerId, startWorld: point };
			frameDraft = { x: point.x, y: point.y, width: 0, height: 0 };
			canvasEl?.setPointerCapture(event.pointerId);
			return;
		}
		if (tool === 'stack') {
			void createStackAt(point);
			tool = 'select';
			return;
		}
		if (tool === 'line') {
			notice = connectorSourceId ? 'Choose the second idea for this line.' : 'Choose the first idea for this line.';
			return;
		}
		activeSession = {
			kind: 'marquee',
			pointerId: event.pointerId,
			startWorld: point,
			additive: event.shiftKey || event.metaKey || event.ctrlKey
		};
		marquee = { x: point.x, y: point.y, width: 0, height: 0 };
		canvasEl?.setPointerCapture(event.pointerId);
	}

	function beginPan(event: PointerEvent) {
		activeSession = {
			kind: 'pan',
			pointerId: event.pointerId,
			startScreen: localPoint(event),
			camera: { ...board.camera }
		};
		(event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
	}

	function handleItemPointerDown(event: PointerEvent, item: WhiteboardItem) {
		landingAnimations.get(item.id)?.cancel();
		if (event.button === 1 || (event.button === 0 && spaceHeld)) {
			event.stopPropagation();
			beginPan(event);
			return;
		}
		if (event.button !== 0) return;
		event.stopPropagation();
		handHoldsTheCamera();
		interruptCameraAnimation();
		if (tool === 'line') {
			connectTo(item);
			return;
		}
		selectObject(item, event);
		if (isLocked(board.items, item)) return;
		const selection = (event.shiftKey || event.metaKey || event.ctrlKey)
			? selectedIds
			: selectedIds.includes(item.id) ? selectedIds : [item.id];
		const dragIds = expandGroups(board.items, selection).filter((id) => board.items.some((candidate) => candidate.id === id && candidate.type !== 'connector' && !isLocked(board.items, candidate)));
		const startBounds = Object.fromEntries(
			dragIds
				.map((id) => board.items.find((candidate) => candidate.id === id))
				.filter((candidate): candidate is WhiteboardItem => Boolean(candidate))
				.map((candidate) => [candidate.id, itemBounds(candidate)])
		);
		activeSession = {
			kind: 'drag',
			pointerId: event.pointerId,
			itemId: item.id,
			dragIds,
			startWorld: pointForEvent(event),
			startBounds,
			sourceStackId: isStackMember(item) ? item.stackId : undefined,
			extracted: false,
			recorded: false,
			visualBounds: unionBounds(board.items.filter((item) => dragIds.includes(item.id)).map((item) => visualBoundsForItem(board.items, item)))!
		};
		draggingIds = dragIds;
		(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
	}

	function connectTo(item: WhiteboardItem) {
		if (item.type === 'connector') return;
		if (!connectorSourceId) {
			connectorSourceId = item.id;
			selectedIds = [item.id];
			notice = 'Now choose the second idea.';
			return;
		}
		if (connectorSourceId === item.id) {
			notice = 'Choose another idea for the other end.';
			return;
		}
		beginEdit();
		const line = createConnector(connectorSourceId, item.id);
		setItems([...board.items, line]);
		selectedIds = [line.id];
		connectorSourceId = null;
		tool = 'select';
		notice = '';
		scheduleSave();
	}

	function handlePointerMove(event: PointerEvent) {
		wakeChrome(targetIsChrome(event.target));
		const session = activeSession;
		if (!session || session.pointerId !== event.pointerId) return;
		queuedPointerMove = { pointerId: event.pointerId, screen: localPoint(event), shift: event.shiftKey };
		if (pointerMoveFrame) return;
		pointerMoveFrame = requestAnimationFrame(() => {
			pointerMoveFrame = 0;
			flushPointerMove();
		});
	}

	function flushPointerMove() {
		if (pointerMoveFrame) {
			cancelAnimationFrame(pointerMoveFrame);
			pointerMoveFrame = 0;
		}
		const move = queuedPointerMove;
		queuedPointerMove = null;
		if (move) applyPointerMove(move);
	}

	function applyPointerMove(move: PointerMove) {
		const session = activeSession;
		if (!session || session.pointerId !== move.pointerId) return;
		if (session.kind === 'pan') {
			const current = move.screen;
			board.camera = {
				...session.camera,
				x: session.camera.x + current.x - session.startScreen.x,
				y: session.camera.y + current.y - session.startScreen.y
			};
			markDirty();
			return;
		}

		const point = screenToWorld(board.camera, move.screen);
		if (session.kind === 'rotate') {
			const angle = Math.atan2(point.y - session.center.y, point.x - session.center.x) * 180 / Math.PI;
			updateItem(session.itemId, { rotation: snappedAngle(session.original + angle - session.startAngle, move.shift) });
			return;
		}
		if (session.kind === 'marquee') {
			marquee = normalizeBounds(session.startWorld.x, session.startWorld.y, point.x - session.startWorld.x, point.y - session.startWorld.y);
			return;
		}
		if (session.kind === 'frame') {
			frameDraft = normalizeBounds(session.startWorld.x, session.startWorld.y, point.x - session.startWorld.x, point.y - session.startWorld.y);
			return;
		}
		if (session.kind === 'resize') {
			const item = board.items.find((candidate) => candidate.id === session.itemId);
			if (!item || item.type === 'connector') return;
			const next = resizedBounds(session.bounds, rotationOf(item), { x: point.x - session.startWorld.x, y: point.y - session.startWorld.y },
				{ width: item.type === 'stack' ? Math.max(180, stackMinimumWidth(item)) : item.type === 'card' ? 150 : 120, height: item.type === 'lettering' || item.type === 'slip' ? 32 : item.type === 'card' ? 90 : 80 },
				item.type === 'image' ? { ratio: item.edits ? imageViewport(item.aspectRatio, item.edits).aspectRatio : item.aspectRatio, extra: item.caption?.trim() ? 38 : 10 } : undefined);
			updateItem(item.id, next);
			return;
		}

		let dx = point.x - session.startWorld.x;
		let dy = point.y - session.startWorld.y;
		if (!session.recorded) {
			if (Math.hypot(dx, dy) * board.camera.zoom < 3) return;
			beginEdit(); session.recorded = true;
		}
		if (view.snap && !session.sourceStackId) {
			const snapped = snapTranslation(board.items, session.dragIds, session.visualBounds, dx, dy, 6 / board.camera.zoom);
			dx = snapped.dx; dy = snapped.dy; alignmentGuides = snapped.guides;
		}
		const grid = placementSettings(view).grid;
		if (grid > 0 && !session.sourceStackId) {
			// A grid wins over alignment guides: things land on its lines.
			dx = snapToGrid(session.visualBounds.x + dx, grid) - session.visualBounds.x;
			dy = snapToGrid(session.visualBounds.y + dy, grid) - session.visualBounds.y;
			alignmentGuides = [];
		}
		const source = board.items.find((candidate): candidate is StackMember => candidate.id === session.itemId && isStackMember(candidate));
		if (source?.stackId && !session.extracted) {
			const stack = board.items.find((candidate): candidate is StackItem => candidate.id === source.stackId && candidate.type === 'stack');
			if (stack) {
				const bounds = itemBounds(stack);
				const staysInStack = point.x >= bounds.x - 24 && point.x <= bounds.x + bounds.width + 24 && point.y >= bounds.y - 24 && point.y <= bounds.y + bounds.height + 24;
				if (staysInStack) {
					board = reorderStackItem(board, stack.id, source.id, point.y, point.x);
					markDirty();
					return;
				}
			}
			const start = session.startBounds[source.id];
			if (start) {
				board = extractFromStack(board, source.id, { x: start.x + dx, y: start.y + dy });
				markDirty();
				session.extracted = true;
			}
		}

		setItems(
			board.items.map((item) => {
				const start = session.startBounds[item.id];
				if (!start || item.type === 'connector' || (isStackMember(item) && item.stackId)) return item;
				return { ...item, x: start.x + dx, y: start.y + dy, updatedAt: now() };
			})
		);
		const draggedCard = board.items.find((candidate): candidate is StackMember => candidate.id === session.itemId && isStackMember(candidate));
		const target = draggedCard && !draggedCard.stackId && !draggedCard.groupId ? stackAt(point, draggedCard.id) : null;
		dropStackId = target?.id ?? null;
		dropIndex = target ? stackInsertionIndex(board.items, target, point, session.dragIds) : null;
	}

	function handlePointerUp(event: PointerEvent) {
		flushPointerMove();
		const session = activeSession;
		if (!session || session.pointerId !== event.pointerId) return;
		if (session.kind === 'marquee') {
			const selected = marquee
				? board.items
					.filter((item) => item.type !== 'connector' && !isLocked(board.items, item))
					.filter((item) => intersects(marquee!, visualBoundsForItem(board.items, item)))
					.map((item) => item.id)
				: [];
			selectedIds = expandGroups(board.items, session.additive ? [...new Set([...selectedIds, ...selected])] : selected);
			marquee = null;
		} else if (session.kind === 'frame') {
			const draft = frameDraft;
			frameDraft = null;
			if (draft && draft.width >= 48 && draft.height >= 48) void createFrameAt(draft);
		} else if (session.kind === 'drag') {
			const point = pointForEvent(event);
			const cards = session.dragIds
				.map((id) => board.items.find((item): item is StackMember => item.id === id && isStackMember(item)))
				.filter((item): item is StackMember => Boolean(item && !item.stackId && !item.groupId));
			const target = stackAt(point, session.itemId);
			if (target && cards.length && session.recorded) {
				const index = stackInsertionIndex(board.items, target, point, session.dragIds);
				cards.sort((a, b) => session.startBounds[a.id].y - session.startBounds[b.id].y || session.startBounds[a.id].x - session.startBounds[b.id].x);
				cards.forEach((card, offset) => { board = insertIntoStack(board, card.id, target.id, index + offset); });
				void popIntoStack(cards.map((card) => card.id), target.id);
			} else if (session.recorded) {
				const member = board.items.find((item) => item.id === session.itemId);
				if (member && isStackMember(member) && member.stackId) void popIntoStack([member.id], member.stackId);
			}
			draggingIds = [];
			dropStackId = null;
			dropIndex = null;
		}
		alignmentGuides = [];
		transforming = false;
		if (session.kind === 'pan' || session.kind === 'resize' || session.kind === 'rotate' || (session.kind === 'drag' && session.recorded) || session.kind === 'frame') scheduleSave();
		activeSession = null;
		try {
			(event.currentTarget as HTMLElement).releasePointerCapture?.(event.pointerId);
		} catch {
			// Capture can already be released by the browser, which is fine.
		}
	}
	async function popIntoStack(ids: string[], stackId: string) {
		if (prefersReducedMotion()) return;
		await tick();
		requestAnimationFrame(() => {
			ids.forEach((id, index) => {
				const item = board.items.find((item) => item.id === id);
				if (!item || !isStackMember(item) || item.stackId !== stackId) return;
				const node = canvasEl?.querySelector<HTMLElement>(`[data-context-item="${CSS.escape(id)}"]`);
				if (!node) return;
				landingAnimations.get(id)?.cancel();
				const animation = node.animate([
					{ scale: '0.92', translate: '0 -8px' },
					{ scale: '1.025', translate: '0 1px', offset: 0.7 },
					{ scale: '1', translate: '0 0' }
				], { duration: 300, delay: Math.min(index * 35, 105), easing: 'cubic-bezier(.2,.75,.25,1)' });
				animation.id = 'stack-landing'; landingAnimations.set(id, animation);
				animation.onfinish = animation.oncancel = () => { if (landingAnimations.get(id) === animation) landingAnimations.delete(id); };
			});
		});
	}

	function cancelPointerSession() {
		if (activeSession && ['drag', 'resize', 'rotate'].includes(activeSession.kind)) scheduleSave();
		if (pointerMoveFrame) cancelAnimationFrame(pointerMoveFrame);
		pointerMoveFrame = 0;
		queuedPointerMove = null;
		activeSession = null;
		draggingIds = [];
		dropStackId = null;
		dropIndex = null;
		marquee = null;
		frameDraft = null;
		alignmentGuides = [];
		transforming = false;
	}

	function stackAt(point: Point, excludedId?: string): StackItem | null {
		return board.items
			.filter((item): item is StackItem => item.type === 'stack' && item.id !== excludedId && !isLocked(board.items, item))
			.sort((a, b) => objects.findIndex((item) => item.id === b.id) - objects.findIndex((item) => item.id === a.id))
			.find((stack) => {
				const bounds = itemBounds(stack);
				return point.x >= bounds.x && point.x <= bounds.x + bounds.width && point.y >= bounds.y && point.y <= bounds.y + bounds.height;
			}) ?? null;
	}

	function startResize(event: PointerEvent, item: WhiteboardItem) {
		if (item.type === 'connector' || isLocked(board.items, item)) return;
		event.stopPropagation();
		selectOnly(item.id);
		beginEdit();
		transforming = true;
		activeSession = { kind: 'resize', pointerId: event.pointerId, itemId: item.id, startWorld: pointForEvent(event), bounds: itemBounds(item) };
		(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
	}
	function rotationHandleStyle(item: WhiteboardItem) {
		const bounds = itemBounds(item);
		const offset = rotatePoint({ x: 0, y: -bounds.height / 2 - 24 }, rotationOf(item));
		return `left:${bounds.x + bounds.width / 2 + offset.x}px;top:${bounds.y + bounds.height / 2 + offset.y}px;`;
	}
	function startRotate(event: PointerEvent, item: WhiteboardItem) {
		if (event.button !== 0 || !canRotate(item) || isLocked(board.items, item)) return;
		event.stopPropagation(); event.preventDefault();
		transforming = true;
		const b = itemBounds(item); const center = { x: b.x + b.width / 2, y: b.y + b.height / 2 }; const point = pointForEvent(event);
		beginEdit(); activeSession = { kind: 'rotate', itemId: item.id, pointerId: event.pointerId, center, original: rotationOf(item), startAngle: Math.atan2(point.y - center.y, point.x - center.x) * 180 / Math.PI };
		event.currentTarget instanceof HTMLElement && event.currentTarget.setPointerCapture(event.pointerId);
	}
	function rotationHandleKey(event: KeyboardEvent, item: WhiteboardItem) {
		if (!['ArrowLeft', 'ArrowRight', 'Home'].includes(event.key)) return;
		event.preventDefault(); event.stopPropagation();
		beginEdit(`rotation:${item.id}`);
		updateItem(item.id, { rotation: event.key === 'Home' ? 0 : normalizeAngle(rotationOf(item) + (event.key === 'ArrowLeft' ? -1 : 1) * (event.shiftKey ? 15 : 1)) }, true);
	}

	function handleEditablePointerDown(event: PointerEvent, item: WhiteboardItem) {
		event.stopPropagation();
		if (isLocked(board.items, item)) { event.preventDefault(); return; }
		if (tool === 'line') {
			event.preventDefault();
			connectTo(item);
			return;
		}
		selectObject(item, event);
	}

	function handleEditableKeydown(event: KeyboardEvent) {
		if (event.key === 'Escape') (event.currentTarget as HTMLElement).blur();
	}

	function handleCanvasDoubleClick(event: MouseEvent) {
		if (event.button !== 0 || spaceHeld || targetHasUI(event.target)) return;
		if (tool === 'select') void createCardAt(pointForEvent(event));
	}

	/** Locked objects ignore editing gestures, but still offer camera navigation. */
	function handleLockedItemDoubleClick(event: MouseEvent) {
		if (event.button !== 0 || tool !== 'select' || spaceHeld || targetIsChrome(event.target)) return;
		const point = pointForEvent(event);
		const object = [...objects].reverse().find((item) => {
			const bounds = itemBounds(item);
			const local = rotatePoint({ x: point.x - bounds.x - bounds.width / 2, y: point.y - bounds.y - bounds.height / 2 }, -rotationOf(item));
			return Math.abs(local.x) <= bounds.width / 2 && Math.abs(local.y) <= bounds.height / 2;
		});
		const hit = object ?? [...connectors].reverse().find((connector) => {
			const endpoints = connectorLine(board.items, connector);
			if (!endpoints) return false;
			const dx = endpoints.to.x - endpoints.from.x;
			const dy = endpoints.to.y - endpoints.from.y;
			const lengthSquared = dx * dx + dy * dy;
			const along = lengthSquared ? Math.max(0, Math.min(1, ((point.x - endpoints.from.x) * dx + (point.y - endpoints.from.y) * dy) / lengthSquared)) : 0;
			return Math.hypot(point.x - endpoints.from.x - along * dx, point.y - endpoints.from.y - along * dy) <= 7.5 / board.camera.zoom;
		});
		if (!hit || !isLocked(board.items, hit)) return;
		event.preventDefault();
		event.stopImmediatePropagation();
		handleItemDoubleClick(event, hit);
	}

	function handleItemDoubleClick(event: MouseEvent, item: WhiteboardItem) {
		event.stopPropagation();
		if (event.button !== 0 || tool !== 'select' || spaceHeld || targetIsChrome(event.target)) return;
		if (event.target instanceof Element && event.target.closest('button, a, select')) return;
		let center: Point;
		if (item.type === 'connector') {
			const endpoints = connectorLine(board.items, item);
			if (!endpoints) return;
			center = { x: (endpoints.from.x + endpoints.to.x) / 2, y: (endpoints.from.y + endpoints.to.y) / 2 };
		} else {
			const bounds = visualBoundsForItem(board.items, item);
			center = { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 };
		}
		handHoldsTheCamera();
		flyTo(cameraCentredOn(center, board.camera, viewport()), itemLabel(item));
	}

	function updateCard(item: CardItem, field: 'title' | 'body', value: string) {
		beginEdit(`card-${field}:${item.id}`);
		updateItem(item.id, { [field]: value } as Partial<WhiteboardItem>, true);
	}

	function updateFrame(item: FrameItem, value: string) {
		beginEdit(`frame-title:${item.id}`);
		updateItem(item.id, { title: value }, true);
	}

	/**
	 * Stack titles go through `renameStack`, not `updateItem`: a Status stack's
	 * title is the status it confers, so renaming it renames every card inside.
	 */
	function updateStack(item: StackItem, value: string) {
		if (isLocked(board.items, item)) return;
		beginEdit(`stack-title:${item.id}`);
		board = renameStack(board, item.id, value);
		board.updatedAt = now();
		scheduleSave();
	}

	function changeBehavior(stackId: string, behavior: StackBehavior) {
		const item = board.items.find((item) => item.id === stackId);
		if (item && isLocked(board.items, item)) return;
		beginEdit();
		board = setStackBehavior(board, stackId, behavior);
		scheduleSave();
	}

	function changeStackColumns(stack: StackItem, value: string) {
		if (isLocked(board.items, stack)) return;
		const columns = value === '' ? undefined : Number(value);
		if ((columns !== undefined && !isStackColumns(columns)) || stack.columns === columns) return;
		beginEdit();
		board = setStackColumns(board, stack.id, columns);
		scheduleSave();
	}

	function tickCard(card: WhiteboardItem) {
		if (isLocked(board.items, card)) return;
		beginEdit();
		board = toggleChecked(board, card.id);
		scheduleSave();
	}

	function takeTop(stackId: string) {
		const stack = board.items.find((item) => item.id === stackId);
		if (stack && isLocked(board.items, stack)) return;
		beginEdit();
		board = takeFromQueue(board, stackId);
		scheduleSave();
	}

	function addColumnBeside(stack: StackItem) {
		beginEdit();
		board = stackBeside(board, stack.id, 'New column');
		scheduleSave();
	}

	function moveCardColumn(direction: -1 | 1) {
		const card = chosen.find((item) => isStackMember(item) && item.stackId);
		if (!card || isLocked(board.items, card)) return;
		const before = board;
		const next = shiftCardColumn(board, card.id, direction);
		if (next === before) {
			notice = 'That is the last column this way.';
			return;
		}
		beginEdit();
		board = next;
		scheduleSave();
	}

	const stacksById = $derived(new Map(board.items.filter(isStack).map((item) => [item.id, item])));

	/** The stack a card is laid in, and therefore how it should be shown. */
	function homeStack(item: WhiteboardItem): StackItem | null {
		return isStackMember(item) && item.stackId ? stacksById.get(item.stackId) ?? null : null;
	}

	function cardMode(item: WhiteboardItem): StackBehavior | null {
		const stack = homeStack(item);
		return stack ? behaviorOf(stack) : null;
	}

	/** "now" for the top of a queue, "next" for the one under it. */
	function queueRank(item: WhiteboardItem): 'now' | 'next' | null {
		const stack = homeStack(item);
		if (!stack || behaviorOf(stack) !== 'queue') return null;
		const at = stack.cardIds.indexOf(item.id);
		return at === 0 ? 'now' : at === 1 ? 'next' : null;
	}

	function stackCountLabel(stack: StackItem): string {
		if (behaviorOf(stack) === 'checklist') {
			const progress = checklistProgress(board.items, stack);
			return progress.total ? `${progress.done}/${progress.total}` : '';
		}
		return stack.cardIds.length ? String(stack.cardIds.length) : '';
	}

	function deleteSelection() {
		if (!selectedIds.length) return;
		if (chosen.some((item) => isLocked(board.items, item))) { notice = 'Unlock the selection in Arrange or Layers first.'; return; }
		const selected = new Set(expandGroups(board.items, selectedIds));
		const removingPortals = board.items.filter((item) => selected.has(item.id) && item.type === 'portal').length;
		beginEdit();
		const imageAssets = board.items
			.filter((item): item is Extract<WhiteboardItem, { type: 'image' }> => selected.has(item.id) && item.type === 'image')
			.map((item) => item.assetId);
		const next = removeItems(board, selected);
		setItems(next.items);
		selectedIds = [];
		connectorSourceId = null;
		for (const assetId of imageAssets) {
			if (next.items.some((item) => item.type === 'image' && item.assetId === assetId)) continue;
			pendingAssetDeletes.add(assetId);
		}
		scheduleSave();
		notice = removingPortals === selected.size ? 'Portal removed from board. Undo to restore it.' : removingPortals ? 'Selected items removed from board. Undo to restore them.' : 'Board item deleted. Undo to restore it.';
		// Repeated removals can produce identical text; each still gets a full timeout.
		noticeRevision += 1;
	}

	function duplicateSelection() {
		if (!chosen.some((item) => item.type !== 'connector') || selectionLocked) return;
		beginEdit();
		const duplicated = duplicateItems(board, selectedIds);
		setItems(duplicated.items);
		selectedIds = duplicated.ids;
		scheduleSave();
	}

	function handleConnectorPointerDown(event: PointerEvent, connector: Extract<WhiteboardItem, { type: 'connector' }>) {
		event.stopPropagation();
		if (isLocked(board.items, connector)) return;
		selectOnly(connector.id);
	}

	function handleWheel(event: WheelEvent) {
		// Text and board controls own their wheel gestures, including at scroll edges.
		if (targetIsChrome(event.target) || (event.target instanceof Element && event.target.closest('textarea, input, select, [contenteditable="true"]'))) return;
		event.preventDefault();
		wakeChrome();
		handHoldsTheCamera();
		interruptCameraAnimation();
		const factor = Math.exp(-event.deltaY * 0.00125);
		board.camera = zoomAroundPoint(board.camera, localPoint(event), board.camera.zoom * factor);
		scheduleSave(540);
	}

	function interruptCameraAnimation() {
		if (cameraAnimation) cancelAnimationFrame(cameraAnimation);
		cameraAnimation = 0;
	}

	function prefersReducedMotion(): boolean {
		return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
	}

	/** Returns how long the move will take, so a journey can time its next step. */
	function animateCamera(target: Camera): number {
		interruptCameraAnimation();
		measureViewport();
		if (prefersReducedMotion()) {
			board.camera = { ...target };
			scheduleSave();
			return 0;
		}
		const flight = planCameraFlight(board.camera, target, viewport());
		const startAt = performance.now();
		const step = (time: number) => {
			const progress = Math.min(1, (time - startAt) / flight.duration);
			board.camera = flight.at(progress);
			markDirty();
			if (progress < 1) {
				cameraAnimation = requestAnimationFrame(step);
			} else {
				cameraAnimation = 0;
				scheduleSave();
			}
		};
		cameraAnimation = requestAnimationFrame(step);
		return flight.duration;
	}

	/**
	 * Every deliberate move goes through here, so the place being left is written
	 * into history and Back has somewhere to return to. Free panning and zooming
	 * deliberately do not: history is a record of decisions, not of drifting.
	 */
	function flyTo(target: Camera, label: string, record = true): number {
		if (record) history = pushCameraMark(history, board.camera, { camera: { ...target }, label });
		return animateCamera(target);
	}

	function focusItem(id: string, label?: string) {
		const group = expandGroups(board.items, [id]);
		const bounds = group.length > 1 ? unionBounds(board.items.filter((item) => group.includes(item.id)).map((item) => visualBoundsForItem(board.items, item))) : null;
		const camera = bounds ? cameraForBounds(bounds, viewport(), 96, 1.7) : focusCamera(board.items, id, viewport());
		if (!camera) return;
		const item = board.items.find((candidate) => candidate.id === id);
		flyTo(camera, label ?? (item ? itemLabel(item) : 'Board'));
		selectOnly(id);
	}

	function focusFrame(item: FrameItem) {
		focusItem(item.id, frameTitle(item));
	}

	function goHome() {
		flyTo(board.home ?? fitBoardCamera(board, viewport()), board.home ? 'Home' : 'Whole board');
	}

	function fitBoard() {
		flyTo(fitBoardCamera(board, viewport()), 'Whole board');
	}

	function setHome() {
		beginEdit();
		board.home = { ...board.camera };
		notice = 'Home is this view now.';
		scheduleSave();
	}

	function clearHome() {
		beginEdit();
		board.home = null;
		notice = 'Home is the whole board again.';
		scheduleSave();
	}

	function travelHistory(direction: -1 | 1) {
		const stepped = stepHistory(history, board.camera, direction);
		if (!stepped) return;
		history = stepped.history;
		animateCamera(stepped.mark.camera);
	}

	function stepThroughFrames(direction: -1 | 1) {
		const next = stepFrame(sequence, here?.id ?? null, direction);
		if (!next) {
			notice = 'Draw a frame to give the board places to go.';
			return;
		}
		focusFrame(next);
	}

	function jumpToFrame(position: number) {
		const frame = sequence[position];
		if (frame) focusFrame(frame);
	}

	function changeZoom(multiplier: number) {
		const size = viewport();
		board.camera = zoomAroundPoint(board.camera, { x: size.width / 2, y: size.height / 2 }, board.camera.zoom * multiplier);
		scheduleSave();
	}

	function saveViewpointHere() {
		const name = newViewpointName.trim() || `View ${board.viewpoints.length + 1}`;
		beginEdit();
		board.viewpoints = [...board.viewpoints, createViewpoint(name, board.camera)];
		newViewpointName = '';
		notice = `Saved “${name}”.`;
		scheduleSave();
	}

	function goToViewpoint(viewpoint: Viewpoint) {
		flyTo(viewpoint.camera, viewpoint.name);
	}

	function renameViewpoint(id: string, name: string) {
		beginEdit(`viewpoint-name:${id}`);
		board.viewpoints = board.viewpoints.map((viewpoint) => (viewpoint.id === id ? { ...viewpoint, name } : viewpoint));
		scheduleSave();
	}

	function deleteViewpoint(id: string) {
		beginEdit();
		board.viewpoints = board.viewpoints.filter((viewpoint) => viewpoint.id !== id);
		board = repairDocument(board);
		scheduleSave();
	}

	// ── Journey Mode ────────────────────────────────────────────────────────
	// The board, read aloud: the camera walks an arranged sequence of places and
	// rests at each one long enough to be taken in.

	function clearPlayTimer() {
		if (playTimer) clearTimeout(playTimer);
		playTimer = null;
	}

	function beginJourney(from = 0) {
		if (!board.journey.stops.length) {
			const suggested = suggestedStops(board);
			if (!suggested.length) {
				notice = 'Draw a frame first. A journey visits frames.';
				return;
			}
			beginEdit();
			board = setJourneyStops(board, suggested);
			scheduleSave();
		}
		playing = true;
		paused = false;
		drawer = null;
		shelfOpen = false;
		// The board is being shown, not worked on: selection rings and handles go.
		selectedIds = [];
		connectorSourceId = null;
		tool = 'select';
		notice = '';
		playStop(from);
	}

	function playStop(index: number) {
		clearPlayTimer();
		const resolved = resolveJourney(board, viewport());
		if (!resolved.length) {
			exitJourney();
			return;
		}
		const position = Math.max(0, Math.min(index, resolved.length - 1));
		playIndex = position;
		const stop = resolved[position];
		// Stops are not written into history: a journey has its own way forward
		// and back, and twenty stops would bury the places you chose yourself.
		const travel = stop.camera ? flyTo(stop.camera, stop.label, false) : 0;
		if (paused) return;
		playTimer = setTimeout(() => {
			const next = advanceStop(position, resolved.length, board.journey.loop);
			if (next === null) finishJourney();
			else playStop(next);
		}, travel + stop.stop.hold * 1000);
	}

	function pauseJourney() {
		paused = true;
		clearPlayTimer();
	}

	function resumeJourney() {
		paused = false;
		playStop(playIndex);
	}

	function stepJourney(direction: -1 | 1) {
		playStop(stepStop(playIndex, board.journey.stops.length, direction));
	}

	function finishJourney() {
		exitJourney();
		notice = 'Journey complete.';
	}

	/** Leaves the journey where it stands, and makes that somewhere Back can undo. */
	function exitJourney() {
		clearPlayTimer();
		if (playing) {
			const label = stops[playIndex]?.label ?? 'Journey';
			history = pushCameraMark(history, board.camera, { camera: { ...board.camera }, label });
		}
		playing = false;
		paused = false;
	}

	function toggleStop(target: JourneyStop['target']) {
		beginEdit();
		if (hasStop(board, target)) {
			const existing = board.journey.stops.find((stop) =>
				stop.target.kind === target.kind &&
				(target.kind === 'board' || (stop.target.kind !== 'board' && stop.target.id === target.id))
			);
			if (existing) board = removeStop(board, existing.id);
		} else {
			board = addStop(board, target);
		}
		scheduleSave();
	}

	function addSelectionToJourney() {
		const additions = selectedIds.filter((id) => board.items.some((item) => item.id === id && item.type !== 'connector'));
		if (!additions.length) {
			notice = 'Choose something on the board to add to the journey.';
			return;
		}
		beginEdit();
		for (const id of additions) {
			if (!hasStop(board, { kind: 'item', id })) board = addStop(board, { kind: 'item', id });
		}
		drawer = 'journey';
		scheduleSave();
	}

	function useSuggestedJourney() {
		const suggested = suggestedStops(board);
		if (!suggested.length) {
			notice = 'Draw a frame first. A journey visits frames.';
			return;
		}
		beginEdit();
		board = setJourneyStops(board, suggested);
		scheduleSave();
	}

	function clearJourney() {
		beginEdit();
		board = setJourneyStops(board, []);
		scheduleSave();
	}

	// ── Labels and the optional layer ───────────────────────────────────────

	function chipsFor(item: WhiteboardItem): Label[] {
		return labelsOn(board, item);
	}

	/**
	 * A chip on the board is a button, not a handle. Without this the object
	 * underneath takes the pointer, captures it, and the click never lands.
	 */
	function stopChipPointer(event: PointerEvent) {
		event.stopPropagation();
	}

	const CHIP_ROW_ROOM = 28;

	/** Whether an object is showing a chip row of its own, selection aside. */
	function showsChipRow(item: WhiteboardItem): boolean {
		return Boolean(chipsFor(item).length || statusOf(item) || sourceOf(item));
	}

	function chipRoomBefore(ids: string[]): Map<string, boolean> {
		return new Map(ids.map((id) => {
			const item = board.items.find((candidate) => candidate.id === id);
			return [id, item ? showsChipRow(item) : false];
		}));
	}

	/**
	 * A card grows to hold its first chip row and shrinks back when the last chip
	 * goes. Without this, saying something about a card silently eats a line of
	 * whatever it already said.
	 */
	function keepChipRoom(before: Map<string, boolean>) {
		board.items = board.items.map((item) => {
			if (item.type !== 'card') return item;
			const had = before.get(item.id);
			if (had === undefined || had === showsChipRow(item)) return item;
			const height = had ? Math.max(90, item.height - CHIP_ROW_ROOM) : item.height + CHIP_ROW_ROOM;
			return { ...item, height };
		});
	}

	/** Names a label onto everything selected. New labels are made by typing. */
	function applyLabelDraft() {
		if (chosen.some((item) => isLocked(board.items, item))) { notice = 'Unlock the selection in Arrange or Layers first.'; return; }
		const name = labelDraft.trim();
		if (!name || !chosen.length) return;
		beginEdit();
		const ids = chosen.map((item) => item.id);
		const before = chipRoomBefore(ids);
		board = labelItems(board, ids, name);
		keepChipRoom(before);
		labelDraft = '';
		scheduleSave();
	}

	function toggleLabelOnSelection(labelId: string) {
		if (chosen.some((item) => isLocked(board.items, item))) { notice = 'Unlock the selection in Arrange or Layers first.'; return; }
		if (!chosen.length) return;
		beginEdit();
		// With several chosen, one click means "give this to all of them" unless
		// they all already have it, in which case it means "take it away".
		const everyone = chosen.every((item) => item.properties?.labelIds?.includes(labelId));
		const before = chipRoomBefore(chosen.map((item) => item.id));
		for (const item of chosen) {
			const wears = item.properties?.labelIds?.includes(labelId);
			if (everyone === Boolean(wears)) board = toggleLabel(board, item.id, labelId);
		}
		keepChipRoom(before);
		scheduleSave();
	}

	function removeLabelFrom(itemId: string, labelId: string) {
		const item = board.items.find((item) => item.id === itemId);
		if (item && isLocked(board.items, item)) { notice = 'Unlock the selection in Arrange or Layers first.'; return; }
		beginEdit();
		const before = chipRoomBefore([itemId]);
		board = toggleLabel(board, itemId, labelId);
		keepChipRoom(before);
		scheduleSave();
	}

	function writeProperty(key: 'status' | 'kind' | 'source' | 'tint', value: string | null) {
		if (chosen.some((item) => isLocked(board.items, item))) { notice = 'Unlock the selection in Arrange or Layers first.'; return; }
		beginEdit(`property:${key}:${chosen.map((item) => item.id).join(',')}`);
		const before = chipRoomBefore(chosen.map((item) => item.id));
		for (const item of chosen) board = setItemProperty(board, item.id, key, value);
		keepChipRoom(before);
		scheduleSave();
	}

	/** A property already shared by everything chosen, or null when they differ. */
	function sharedProperty(read: (item: WhiteboardItem) => string | null): string | null {
		if (!chosen.length) return null;
		const first = read(chosen[0]);
		return chosen.every((item) => read(item) === first) ? first : null;
	}

	function openDetails() {
		drawer = 'details';
		shortcutsOpen = false;
	}

	async function addLabelToItem(item: WhiteboardItem) {
		selectOnly(item.id);
		openDetails();
		await tick();
		document.getElementById('label-draft')?.focus();
	}

	function renameLabelTo(labelId: string, name: string) {
		beginEdit(`label-name:${labelId}`);
		board = renameLabel(board, labelId, name);
		scheduleSave();
	}

	function recolourLabel(labelId: string, tint: Tint) {
		beginEdit();
		board = retintLabel(board, labelId, tint);
		scheduleSave();
	}

	function dropLabel(labelId: string) {
		beginEdit();
		board = deleteLabel(board, labelId);
		scheduleSave();
	}

	// ── Portals ─────────────────────────────────────────────────────────────

	function wait(ms: number): Promise<void> {
		return new Promise((resolve) => setTimeout(resolve, ms));
	}

	/**
	 * What each doorway on this board is showing. A portal stores only an id, so
	 * the miniature is read from the library rather than kept in the document —
	 * which is why a child board that changes is immediately right through the
	 * doorway, with nothing to keep in step.
	 */
	function refreshPreviews() {
		const next: Record<string, PortalPreview> = {};
		for (const boardId of new Set(portals(board.items).map((portal) => portal.boardId))) {
			const opened = boardLibrary.open(boardId);
			next[boardId] = opened
				? {
					title: opened.document.board.title,
					marks: minimapMarks(opened.document.items),
					bounds: documentBounds(opened.document),
					missing: false
				}
				: { title: '', marks: [], bounds: null, missing: true };
		}
		previews = next;
	}

	function previewFor(portal: PortalItem): PortalPreview | null {
		return previews[portal.boardId] ?? null;
	}

	function doorLabel(portal: PortalItem): string {
		return portalTitle(portal, previewFor(portal)?.title ?? null);
	}

	/** The child board's shapes, projected into the pane of the doorway. */
	function previewProjection(portal: PortalItem) {
		const extent = previewFor(portal)?.bounds ?? { x: 0, y: 0, width: 1, height: 1 };
		return minimapProjection(extent, { width: portal.width - 22, height: portal.height - 52 }, 5);
	}

	async function addPortalFromDock() {
		saveNow();
		const size = viewport();
		const at = screenToWorld(board.camera, { x: size.width / 2 - 115, y: size.height / 2 - 84 });
		const reopening = boardLibrary.activeId();
		const child = boardLibrary.create('New board');
		// `create` marks the child as the board to reopen. We are not going there
		// yet — this board is still the one being worked on.
		if (!homeSuiteEmbedded) boardLibrary.setActiveId(board.board.id);
		else if (reopening) boardLibrary.setActiveId(reopening);
		else boardLibrary.clearActiveId();
		const portal = arrangeNew(createPortal(at.x, at.y, child.board.id, '', nextZ(board.items)), at);
		beginEdit();
		setItems([...board.items, portal]);
		selectOnly(portal.id);
		refreshBoards();
		refreshPreviews();
		scheduleSave();
		await tick();
		document.getElementById(`portal-title-${portal.id}`)?.focus();
	}

	function pointPortal(portal: PortalItem, boardId: string) {
		beginEdit();
		updateItem(portal.id, { boardId } as Partial<WhiteboardItem>, true);
		refreshPreviews();
	}

	/**
	 * Through the doorway. The camera flies into the portal until it is past the
	 * edges of the screen, and the child arrives at the framing its miniature was
	 * showing — so the shapes you were flying toward are the shapes that greet
	 * you. That continuity is the whole of the illusion; without it this would be
	 * a page navigation with an animation in front of it.
	 */
	async function enterPortal(portal: PortalItem) {
		if (travelling) return;
		const opened = boardLibrary.open(portal.boardId);
		if (!opened) {
			refreshPreviews();
			notice = 'That board is no longer on the shelf.';
			return;
		}

		if (!saveNow()) return;
		travelling = true;
		handHoldsTheCamera();
		const resting = { ...board.camera };
		const flight = animateCamera(enterCamera(itemBounds(portal), viewport()));
		veil = 1;
		await wait(flight * 0.75);
		// The flight is still running. Left going, it would keep writing the camera
		// every frame and paint straight over the arrival.
		interruptCameraAnimation();

		const step: TrailStep = {
			boardId: board.board.id,
			title: board.board.title,
			camera: resting,
			portalId: portal.id
		};
		trail = pushTrail(trail, step);
		boardLibrary.writeTrail(trail);
		rememberActiveBoard(portal.boardId);
		adoptDocument(opened.document, 'saved', 'saved here');
		board.camera = arrivalCamera(board, viewport());
		refreshPreviews();
		veil = 0;
		travelling = false;
	}

	/**
	 * Back up to a board on the trail. The child shrinks away, and the parent
	 * comes back framed on the doorway that was stepped through before easing out
	 * to where you were actually standing.
	 */
	async function climbTo(depth: number) {
		if (travelling) return;
		const climbed = popTrailTo(trail, depth);
		if (!climbed) return;
		const opened = boardLibrary.open(climbed.step.boardId);
		if (!opened) {
			trail = climbed.trail;
			boardLibrary.writeTrail(trail);
			notice = 'The board above is no longer on the shelf.';
			return;
		}

		if (!saveNow()) return;
		travelling = true;
		handHoldsTheCamera();
		const away = { ...board.camera, zoom: Math.max(0.1, board.camera.zoom * 0.4) };
		const flight = animateCamera(away);
		veil = 1;
		await wait(flight * 0.6);
		interruptCameraAnimation();

		trail = climbed.trail;
		boardLibrary.writeTrail(trail);
		rememberActiveBoard(climbed.step.boardId);
		adoptDocument(opened.document, 'saved', 'saved here');
		refreshPreviews();

		const door = opened.document.items.find((item) => item.id === climbed.step.portalId);
		board.camera = door
			? returnCamera(boundsForItem(opened.document.items, door), climbed.step.camera, viewport())
			: climbed.step.camera;
		veil = 0;
		// Ease from the doorway back out to the view that was left behind.
		animateCamera(climbed.step.camera);
		travelling = false;
	}

	function climbOne() {
		if (trail.length) void climbTo(trail.length - 1);
	}

	// ── Search ──────────────────────────────────────────────────────────────

	async function openSearch(seed = '') {
		if (!searchOpen) searchReturn = { ...board.camera };
		searchOpen = true;
		searchText = seed;
		searchIndex = 0;
		drawer = null;
		shelfOpen = false;
		shortcutsOpen = false;
		handHoldsTheCamera();
		await tick();
		searchInput?.focus();
		searchInput?.select();
		if (seed) previewResult(0);
	}

	/** Moving through results flies the camera, without filling up the history. */
	function previewResult(index: number) {
		const hit = results[index];
		if (!hit) return;
		searchIndex = index;
		const camera = focusCamera(board.items, hit.item.id, viewport());
		if (camera) flyTo(camera, hit.title, false);
	}

	function stepResult(direction: -1 | 1) {
		if (!results.length) return;
		previewResult((searchIndex + direction + results.length) % results.length);
	}

	/**
	 * The board goes to the best result on its own, once typing settles. Flying
	 * on every keystroke would be thrash, not travel.
	 */
	function queueSearchPreview() {
		if (searchPreviewTimer) clearTimeout(searchPreviewTimer);
		searchPreviewTimer = setTimeout(() => {
			searchPreviewTimer = null;
			if (searchOpen && results.length) previewResult(0);
		}, 340);
	}

	/** Keeps the result you landed on, and makes it something Back can undo. */
	function commitSearch(index = searchIndex) {
		const hit = results[index];
		if (!hit) return;
		searchIndex = index;
		const camera = focusCamera(board.items, hit.item.id, viewport());
		if (camera && searchReturn) {
			// Rewind to where the search started so history records one move, from
			// there to here, rather than every result glanced at along the way.
			board.camera = { ...searchReturn };
			flyTo(camera, hit.title);
		}
		selectOnly(hit.item.id);
		closeSearch(false);
	}

	/** Pulls back far enough to hold every result at once. */
	function fitResults() {
		const bounds = hitsBounds(board.items, results);
		if (!bounds) return;
		if (searchReturn) board.camera = { ...searchReturn };
		flyTo(cameraForBounds(bounds, viewport(), 140, 1.2), `${results.length} results`);
		selectedIds = expandGroups(board.items, results.map((hit) => hit.item.id));
		closeSearch(false);
	}

	function closeSearch(restore = true) {
		if (searchPreviewTimer) clearTimeout(searchPreviewTimer);
		searchPreviewTimer = null;
		if (restore && searchReturn) animateCamera(searchReturn);
		searchOpen = false;
		searchText = '';
		searchIndex = 0;
		searchReturn = null;
	}

	function searchForLabel(label: Label) {
		void openSearch(`#${label.name}`);
	}

	function handleSearchKeydown(event: KeyboardEvent) {
		if (event.key === 'ArrowDown') {
			event.preventDefault();
			stepResult(1);
		} else if (event.key === 'ArrowUp') {
			event.preventDefault();
			stepResult(-1);
		} else if (event.key === 'Enter') {
			event.preventDefault();
			if (event.shiftKey) fitResults();
			else commitSearch();
		} else if (event.key === 'Escape') {
			event.preventDefault();
			closeSearch();
		}
	}

	// ── The shelf: boards as a set, not a single canvas ─────────────────────

	function refreshBoards() {
		boards = boardLibrary.list();
	}

	function releaseImageUrls() {
		Object.values(imageUrls).forEach((url) => URL.revokeObjectURL(url));
		imageUrls = {};
		missingAssets = new Set();
	}

	/** Puts a board on screen, with none of the previous board left clinging on. */
	function adoptDocument(document: WhiteboardDocument, state: SaveState, message: string) {
		exitJourney();
		if (searchOpen) closeSearch(false);
		labelDraft = '';
		renamingLabelId = null;
		releaseImageUrls();
		board = restoreWhiteboard(document);
		captureRevision();
		syncBoardAddress();
		selectedIds = [];
		connectorSourceId = null;
		renamingFrameId = null;
		tool = 'select';
		notice = '';
		marquee = null;
		frameDraft = null;
		history = createCameraHistory({ camera: { ...board.camera }, label: 'Where you were' });
		editHistory = createEditHistory();
		dirty = false;
		saveState = state;
		saveMessage = message;
		void hydrateImages();
	}

	function discardPendingSave() {
		if (saveTimer) clearTimeout(saveTimer);
		saveTimer = null;
		dirty = false;
	}

	function openShelf() {
		saveNow();
		refreshBoards();
		shelfOpen = true;
		shelfNote = '';
	}

	function openBoard(id: string) {
		if (id === board.board.id) {
			shelfOpen = false;
			return;
		}
		if (!saveNow()) return;
		const opened = boardLibrary.open(id);
		if (!opened) {
			notice = 'That board is no longer on the shelf.';
			refreshBoards();
			return;
		}
		boardLibrary.setActiveId(id);
		// Opening a board from the shelf is not climbing out of anything, so the
		// trail does not survive it — you arrive at that board, not under it.
		trail = [];
		boardLibrary.writeTrail(trail);
		adoptDocument(
			opened.document,
			opened.source === 'backup' ? 'recovered' : 'saved',
			opened.source === 'backup' ? 'restored the last saved board' : 'saved here'
		);
		shelfOpen = false;
		refreshBoards();
		refreshPreviews();
	}

	async function startNewBoard() {
		if (!saveNow()) return;
		trail = [];
		boardLibrary.writeTrail(trail);
		adoptDocument(boardLibrary.create(), 'saved', 'saved here');
		shelfOpen = false;
		refreshBoards();
		refreshPreviews();
		await tick();
		document.getElementById('board-title')?.focus();
	}

	function closeBoard() {
		saveNow();
		refreshBoards();
		shelfOpen = true;
		shelfNote = '';
	}

	function duplicateBoard(id: string) {
		if (id === board.board.id) saveNow();
		const copy = boardLibrary.duplicate(id);
		if (!copy) return;
		refreshBoards();
		notice = `Copied as “${boardTitleFallback(copy.board.title)}”.`;
	}

	/** Hands boards over as one file; the one on screen goes as it stands, saved or not. */
	async function saveToFile(ids: string[], title: string, templates: Kit[]) {
		if (filing || !loaded) return;
		filing = true;
		shelfNote = '';
		try {
			let unread = 0;
			const documents = ids.flatMap((id) => {
				if (id === board.board.id) return [snapshotDocument(board)];
				const opened = boardLibrary.open(id);
				if (!opened || opened.source === 'fallback') { unread += 1; return []; }
				return [opened.document];
			});
			if (!documents.length) { tellShelf('That board could not be read, so there is no file.'); return; }
			const { blob, missing } = await writeBoardFile({ boards: documents, kits: templates }, { get: getImageAsset });
			const url = URL.createObjectURL(blob);
			const link = Object.assign(document.createElement('a'), { href: url, download: boardFileName(title) });
			document.body.append(link);
			link.click();
			link.remove();
			setTimeout(() => URL.revokeObjectURL(url), 60_000);
			tellShelf([
				`Saved as “${link.download}”.`,
				...(unread ? [`${unread} ${unread === 1 ? 'board' : 'boards'} could not be read and ${unread === 1 ? 'is' : 'are'} not in it.`] : []),
				...(missing ? [`${missing} ${missing === 1 ? 'picture is' : 'pictures are'} not on this device, so not in it.`] : [])
			].join(' '));
		} catch {
			tellShelf('That file could not be made.');
		} finally {
			filing = false;
		}
	}

	function backUp() {
		const ids = new Set([...(boardInTrash ? [] : [board.board.id]), ...boardLibrary.list().map((entry) => entry.id).filter((id) => !boardIsInTrash(id))]);
		void saveToFile([...ids], `Whiteboard backup ${new Date().toLocaleDateString('sv')}`, kitLibrary.list());
	}

	function tellShelf(text: string) {
		if (shelfOpen) shelfNote = text;
		else notice = text;
	}

	async function openFile(file: File) {
		if (filing || !loaded) return;
		filing = true;
		shelfNote = '';
		try {
			const read = readBoardFile(await file.text());
			if ('problem' in read) { tellShelf(read.problem); return; }
			// The comparison is with what is saved, so that has to be up to date.
			if (!saveNow()) { tellShelf('This board could not be saved, so the file was left alone.'); return; }
			const result = await openBoardFile(read, boardLibrary, kitLibrary, { get: getImageAsset, save: saveImageAsset, remove: removeImageAsset });
			for (const { id } of result.boards) if (boardIsInTrash(id)) restoreHomeSuiteArtifact({ app: 'whiteboard', kind: 'board', id });
			trashRevision += 1;
			kits = kitLibrary.list();
			refreshBoards();
			refreshPreviews();
			// HomeSuite loads a board afresh, which would lose whatever went wrong.
			const trouble = result.failed.length > 0 || read.unreadable > 0;
			if (result.boards.length === 1 && !(homeSuiteEmbedded && trouble)) openBoard(result.boards[0].id);
			missingAssets = new Set();
			void hydrateImages();
			tellShelf(describeOpened(result, read.unreadable));
		} catch {
			tellShelf('That file could not be opened.');
		} finally {
			filing = false;
		}
	}

	function handleBoardFileInput(event: Event) {
		const input = event.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		if (file) void openFile(file);
		input.value = '';
	}

	function deleteBoard(id: string) {
		const doomed = boardLibrary.open(id);
		const spokenFor = new Set([...boardLibrary.referencedAssets(id), ...kitLibrary.assets()]);
		boardLibrary.remove(id);
		for (const item of doomed?.document.items ?? []) {
			if (item.type === 'image' && !spokenFor.has(item.assetId)) {
				void removeImageAsset(item.assetId).catch(() => undefined);
			}
		}
		confirmDeleteId = null;
		refreshBoards();
		// Doorways to it stay where they are and say they lead nowhere — the board
		// may come back, and the layout around them was arranged by hand.
		refreshPreviews();
		trail = trail.filter((step) => step.boardId !== id);
		boardLibrary.writeTrail(trail);
		if (id !== board.board.id) return;

		// The board under our feet just went. Don't let a queued save write it back.
		discardPendingSave();
		const next = boards[0] ? boardLibrary.open(boards[0].id) : null;
		if (next) {
			boardLibrary.setActiveId(next.document.board.id);
			adoptDocument(next.document, 'saved', 'saved here');
		} else {
			adoptDocument(boardLibrary.create(), 'saved', 'saved here');
			refreshBoards();
		}
	}

	function handleKeydown(event: KeyboardEvent) {
		if (localContext) return;
		if (editingImage) return;
		if (templating) {
			if (event.key === 'Escape') { event.preventDefault(); closeTemplate(); }
			return;
		}
		if (arranging) {
			if (event.key === 'Escape') { event.preventDefault(); closeArrange(); }
			return;
		}
		if (styling) {
			if (event.key === 'Escape') { event.preventDefault(); closeAppearance(); }
			return;
		}
		// Typing into a card is not a reason for the edges to come back.
		if (!isTextTarget(event.target)) wakeChrome();
		// Find is reachable from anywhere, including from inside a card.
		if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
			event.preventDefault();
			if (homeSuiteEmbedded) postHomeSuitePaletteRequest();
			else void openSearch(searchOpen ? searchText : '');
			return;
		}
		if (event.code === 'Space' && !isTextTarget(event.target) && !targetIsChrome(event.target)) {
			spaceHeld = true;
			event.preventDefault();
		}
		if (isTextTarget(event.target)) return;

		if (event.key === '/') {
			event.preventDefault();
			void openSearch();
			return;
		}

		if (event.key === 'Escape') {
			if (layersOpen) { closeLayers(); return; }
			if (searchOpen) {
				closeSearch();
				return;
			}
			if (playing) {
				exitJourney();
				return;
			}
			if (shelfOpen || drawer || shortcutsOpen || viewOpen) {
				shelfOpen = false;
				drawer = null;
				shortcutsOpen = false;
				viewOpen = false;
				confirmDeleteId = null;
				return;
			}
			tool = 'select';
			connectorSourceId = null;
			renamingFrameId = null;
			notice = '';
			cancelPointerSession();
			return;
		}

		// Camera history rides the platform's own back and forward gesture.
		if ((event.metaKey || (event.altKey && !selectedIds.length)) && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
			event.preventDefault();
			travelHistory(event.key === 'ArrowLeft' ? -1 : 1);
			return;
		}
		if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
			event.preventDefault();
			saveNow();
			return;
		}
		if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'd') {
			event.preventDefault();
			duplicateSelection();
			return;
		}
		if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'z') {
			event.preventDefault();
			if (event.shiftKey) performRedo();
			else performUndo();
			return;
		}
		if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'a') {
			event.preventDefault();
			selectedIds = board.items.filter((item) => item.type !== 'connector' && !isLocked(board.items, item)).map((item) => item.id);
			connectorSourceId = null;
			return;
		}
		if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'g' && chosen.length) {
			event.preventDefault(); arrangeSelection(event.shiftKey ? 'ungroup' : 'group'); return;
		}
		if (event.metaKey || event.ctrlKey) return;

		if (playing) {
			if (event.key === 'ArrowRight') { event.preventDefault(); stepJourney(1); }
			if (event.key === 'ArrowLeft') { event.preventDefault(); stepJourney(-1); }
			if (event.key.toLowerCase() === 'p') { event.preventDefault(); paused ? resumeJourney() : pauseJourney(); }
			return;
		}

		if ((event.key === 'Delete' || event.key === 'Backspace') && selectedIds.length) {
			event.preventDefault();
			deleteSelection();
			return;
		}
		if (event.key === '[' || event.key === ']') {
			event.preventDefault();
			stepThroughFrames(event.key === '[' ? -1 : 1);
			return;
		}
		if (event.key === '0') {
			event.preventDefault();
			fitBoard();
			return;
		}
		if (/^[1-9]$/.test(event.key)) {
			event.preventDefault();
			jumpToFrame(Number(event.key) - 1);
			return;
		}
		if (event.key.toLowerCase() === 't') { event.preventDefault(); void addLettering(); return; }
		if (event.key.toLowerCase() === 'h') {
			event.preventDefault();
			goHome();
			return;
		}
		if (event.key.toLowerCase() === 'p') {
			event.preventDefault();
			beginJourney();
			return;
		}
		if (event.key.toLowerCase() === 'm') {
			event.preventDefault();
			setView({ minimapOn: !view.minimapOn });
			return;
		}
		if (event.key.toLowerCase() === 'i' && chosen.length) {
			event.preventDefault();
			openDetails();
			return;
		}
		// The keyboard says what the drag says: move the card one column along.
		if (!event.altKey && event.shiftKey && only && isStackMember(only) && only.stackId && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
			event.preventDefault();
			moveCardColumn(event.key === 'ArrowLeft' ? -1 : 1);
			return;
		}
		if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key) && selectedIds.length && !selectionLocked) {
			event.preventDefault();
			const step = event.shiftKey ? 10 : 1;
			const dx = event.key === 'ArrowLeft' ? -step : event.key === 'ArrowRight' ? step : 0;
			const dy = event.key === 'ArrowUp' ? -step : event.key === 'ArrowDown' ? step : 0;
			if (event.altKey) {
				beginEdit(`resize:${selectionKey}`);
				setItems(board.items.map((item) => {
					if (!selectedIds.includes(item.id) || item.type === 'connector' || (isStackMember(item) && item.stackId)) return item;
					const bounds = itemBounds(item);
					const minimumWidth = item.type === 'stack' ? Math.max(180, stackMinimumWidth(item)) : item.type === 'card' ? 150 : 120;
					const minimumHeight = item.type === 'lettering' || item.type === 'slip' ? 32 : item.type === 'card' ? 90 : 80;
					return { ...item, width: Math.max(minimumWidth, bounds.width + dx), height: Math.max(minimumHeight, bounds.height - dy), updatedAt: now() };
				}));
				scheduleSave(); return;
			}
			beginEdit(`nudge:${selectionKey}`);
			setItems(board.items.map((item) => selectedIds.includes(item.id) && item.type !== 'connector' && !(isStackMember(item) && item.stackId) ? { ...item, x: item.x + dx, y: item.y + dy, updatedAt: now() } : item));
			scheduleSave(); return;
		}
		if (event.key.toLowerCase() === 'l') { event.preventDefault(); layersOpen = !layersOpen; return; }
		if (event.key.toLowerCase() === 'r' && selectionObjects.length) { event.preventDefault(); openArrange(); return; }
		if (event.key === '?') {
			event.preventDefault();
			toggleShortcuts();
		}
	}

	function handleKeyup(event: KeyboardEvent) {
		if (event.code === 'Space') spaceHeld = false;
	}

	function releaseCanvasKeys() {
		spaceHeld = false;
	}

	// ── Capture ─────────────────────────────────────────────────────────────
	// Two gestures, one rule each: dropping is placing, so it lands where you
	// let go; pasting has no position, so it goes to the Inbox.

	function sameOriginHosts(): string[] {
		return typeof location === 'undefined' ? [] : [location.host, location.hostname];
	}

	function captureCount(items: CaptureItem[]): string {
		const links = items.filter((item) => item.kind === 'link').length;
		if (links === items.length) return items.length === 1 ? 'a link' : `${items.length} links`;
		return items.length === 1 ? 'a card' : `${items.length} cards`;
	}

	/** Puts captured material down where it was dropped. */
	function placeCapture(items: CaptureItem[], at: Point) {
		if (!items.length) return;
		beginEdit();
		const result = captureAt(board, items, at);
		setItems(result.document.items);
		selectedIds = result.ids;
		notice = `Put ${captureCount(items)} down here.`;
		scheduleSave();
	}

	/** Files captured material in the Inbox, and says where it went. */
	function fileCapture(items: CaptureItem[]) {
		if (!items.length) return;
		beginEdit();
		const size = viewport();
		const near = screenToWorld(board.camera, { x: size.width - 340, y: 120 });
		const result = captureToInbox(board, items, near);
		board = result.document;
		markDirty();
		notice = `${captureCount(items)} in the Inbox.`;
		inboxNotice = notice;
		scheduleSave();
	}

	function showInbox() {
		const inbox = findInbox(board);
		if (!inbox) return;
		focusItem(inbox.id, INBOX_TITLE);
		notice = '';
	}

	function openTemplate(text = '', copyText = '', saving: NonNullable<typeof templating>['saving'] = null) {
		closeAppearance(false);
		closeArrange(false);
		shelfOpen = false;
		kits = kitLibrary.list();
		templating = { key: (templating?.key ?? 0) + 1, text, copyText, saving };
	}

	function openSaveTemplate() {
		const kit = kitFromSelection(board, selectedIds, '');
		if (!kit) return;
		const named = kit.items.find((item) => item.type === 'frame') ?? kit.items.find((item) => item.type !== 'connector')!;
		const placed = kit.items.filter((item) => item.type !== 'connector').length;
		openTemplate('', '', { name: kit.items.length === 1 || named.type === 'frame' ? itemLabel(named) : '', count: placed, blanks: blanksIn(kit.items) });
	}

	function saveKit(name: string): string | null {
		const kit = kitFromSelection(board, selectedIds, name);
		if (!kit) return 'There is nothing selected to save.';
		const result = kitLibrary.add(kit);
		if (!result.ok) return result.issue?.message ?? 'That template could not be saved.';
		closeTemplate();
		notice = `“${kit.name}” saved. It is under Template on every board on this device.`;
		return null;
	}

	function renameKit(id: string, name: string): string | null {
		const result = kitLibrary.rename(id, name);
		kits = kitLibrary.list();
		return result.ok ? null : result.issue?.message ?? 'That template could not be renamed.';
	}

	function removeKit(id: string): string | null {
		const pictures = kits.find((kit) => kit.id === id)?.items.flatMap((item) => (item.type === 'image' ? [item.assetId] : [])) ?? [];
		const result = kitLibrary.remove(id);
		kits = kitLibrary.list();
		if (!result.ok) return result.issue?.message ?? 'That template could not be deleted.';
		// Kept for the template alone, perhaps; the settling works out who else needs them.
		for (const assetId of pictures) pendingAssetDeletes.add(assetId);
		removeSettledImageAssets();
		return null;
	}

	async function useKit(kit: Kit, answers: Record<string, string>) {
		const boardId = board.board.id;
		await document.fonts?.ready;
		if (board.board.id !== boardId) return;
		const ruler = textRuler();
		const built = buildKit(board, kit, answers, ruler.measure);
		ruler.done();
		landTemplate(built, kit.name);
		void hydrateImages();
		notice = `“${kit.name}” added. Undo takes it all back.`;
	}

	function closeTemplate() {
		templating = null;
		void tick().then(() => canvasEl?.focus({ preventScroll: true }));
	}

	/** The chosen things for an agent: as a template for more like them, or to be edited and brought back. */
	async function copyAsTemplate(editing = false) {
		if (!chosen.length) return;
		const text = templateFromSelection(board, selectedIds, editing);
		const doors = !editing && chosen.some((item) => item.type === 'portal') ? ' Portals were left out.' : '';
		try {
			await navigator.clipboard.writeText(text);
			notice = editing
				? 'Copied for editing. Tell an agent what to change, then paste the answer here to review it.'
				: `Copied as a template. Give it to an agent, then paste the answer here.${doors}`;
		} catch {
			openTemplate('', text);
		}
	}

	/** A hidden textarea set like each kind of text, so what a template adds can be sized to its words. */
	function textRuler() {
		const ruler = document.createElement('textarea');
		ruler.rows = 1;
		ruler.style.cssText = 'position:absolute;visibility:hidden;height:0;padding:0;border:0;overflow:hidden';
		const faces = { card: '14px/1.5 var(--font-body,ui-sans-serif,sans-serif)', slip: '14px/22px var(--font-body,ui-sans-serif,sans-serif)', lettering: '32px/1.3 Georgia,serif' };
		canvasEl?.appendChild(ruler);
		return {
			measure(text: string, width: number, kind: keyof typeof faces) {
				ruler.style.font = faces[kind];
				ruler.style.width = `${width}px`;
				ruler.value = text;
				return ruler.scrollHeight;
			},
			done: () => ruler.remove()
		};
	}

	/** Pictures are stored only now, so closing the wizard leaves nothing behind. */
	async function storePictures(files: Map<number, File>) {
		const images = new Map<number, FilledImage>();
		const urls: Record<string, string> = {};
		let failed = 0;
		for (const [slot, file] of files) {
			const source = URL.createObjectURL(file);
			try {
				const dimensions = await imageDimensions(source);
				if (!dimensions.width || !dimensions.height) throw new Error('That image has no dimensions.');
				const assetId = makeId('image');
				await saveImageAsset({ id: assetId, name: file.name || 'image', blob: file, createdAt: now() });
				images.set(slot, { assetId, name: file.name || 'image', aspectRatio: dimensions.width / dimensions.height });
				urls[assetId] = source;
			} catch {
				URL.revokeObjectURL(source);
				failed += 1;
			}
		}
		await document.fonts?.ready;
		return { images, urls, failed };
	}

	function unstored(failed: number): string {
		return `${failed} ${failed === 1 ? 'image' : 'images'} could not be stored, so ${failed === 1 ? 'a card holds its place' : 'cards hold their places'}.`;
	}

	/** Does the accepted rows of an edited copy, as one step to undo. */
	async function reviseFromTemplate(parsed: ParsedTemplate, accepted: Set<string>, files: Map<number, File>) {
		const boardId = board.board.id;
		const { images, urls, failed } = await storePictures(files);
		if (board.board.id !== boardId) return;
		const ruler = textRuler();
		const size = viewport();
		const centre = screenToWorld(board.camera, { x: size.width / 2, y: size.height / 2 });
		const result = applyRevision(board, parsed.template, accepted, { images, measure: ruler.measure, centre });
		ruler.done();
		imageUrls = { ...imageUrls, ...urls };
		beginEdit();
		for (const item of board.items) {
			if (item.type === 'image' && !result.document.items.some((other) => other.type === 'image' && other.assetId === item.assetId)) pendingAssetDeletes.add(item.assetId);
		}
		board.labels = result.document.labels;
		board.journey = result.document.journey;
		setItems(result.document.items);
		placementChain = [];
		connectorSourceId = null;
		selectedIds = result.added.filter((id) => board.items.some((item) => item.id === id && !(isStackMember(item) && item.stackId)));
		closeTemplate();
		const bounds = unionBounds(board.items.filter((item) => result.touched.includes(item.id)).map((item) => visualBoundsForItem(board.items, item)));
		if (bounds) flyTo(clearCamera(bounds), 'Reviewed changes');
		notice = ['Changes made. Undo takes them all back.', ...result.notes, ...(failed ? [unstored(failed)] : [])].join(' ');
		scheduleSave();
	}

	async function addTemplate(parsed: ParsedTemplate, files: Map<number, File>) {
		const boardId = board.board.id;
		const { images, urls, failed } = await storePictures(files);
		if (board.board.id !== boardId) return;
		const ruler = textRuler();
		const built = buildTemplate(board, parsed.template, images, ruler.measure);
		ruler.done();
		imageUrls = { ...imageUrls, ...urls };
		landTemplate(built, 'From a template');
		notice = failed
			? `Added. ${unstored(failed)}`
			: 'Added from the template. Undo takes it all back.';
	}

	/** Puts new things in the middle of the view, or clear of what is there, as one step to undo. */
	function landTemplate(built: BuiltTemplate, place: string) {
		const size = viewport();
		const centre = screenToWorld(board.camera, { x: size.width / 2, y: size.height / 2 });
		const taken = board.items.filter((item) => item.type !== 'connector').map((item) => visualBoundsForItem(board.items, item));
		const placed = placeTemplate(built, centre, taken);
		beginEdit();
		board.labels = [...board.labels, ...built.labels];
		setItems([...board.items, ...placed]);
		placementChain = [];
		selectedIds = placed.filter((item) => item.type !== 'connector' && !(isStackMember(item) && item.stackId)).map((item) => item.id);
		closeTemplate();
		const bounds = unionBounds(placed.filter((item) => selectedIds.includes(item.id)).map((item) => visualBoundsForItem(board.items, item)));
		if (bounds) flyTo(clearCamera(bounds), place);
		scheduleSave();
	}

	function handlePaste(event: ClipboardEvent) {
		if (localContext || templating) return;
		if (isTextTarget(event.target)) return;
		const images = [...(event.clipboardData?.files ?? [])].filter((file) => file.type.startsWith('image/'));
		if (images.length) {
			event.preventDefault();
			const size = viewport();
			const centre = screenToWorld(board.camera, { x: size.width / 2, y: size.height / 2 });
			void Promise.all(images.map((file, index) => addImageFile(file, { x: centre.x + index * 28, y: centre.y + index * 28 })));
			return;
		}

		const text = event.clipboardData?.getData('text/plain') ?? '';
		if (looksLikeTemplate(text)) {
			event.preventDefault();
			openTemplate(text);
			return;
		}
		const items = inferCapture(text, sameOriginHosts());
		if (!items.length) return;
		event.preventDefault();
		fileCapture(items);
	}

	function handleDrop(event: DragEvent) {
		event.preventDefault();
		fileDragging = false;
		if (templating) return;
		const point = pointForEvent(event);
		const files = [...(event.dataTransfer?.files ?? [])];
		const saved = files.find((file) => file.type === 'application/json' || file.name.toLowerCase().endsWith('.json'));
		if (saved) { void openFile(saved); return; }
		const images = files.filter((file) => file.type.startsWith('image/'));
		if (images.length) {
			placementChain = [];
			void Promise.all(images.map((file, index) => addImageFile(file, { x: point.x + index * 26, y: point.y + index * 26 })));
			return;
		}

		// A link dragged out of a browser arrives as `text/uri-list`; a selection
		// dragged out of a document arrives as plain text. Both are captures.
		const dropped = event.dataTransfer?.getData('text/uri-list') || event.dataTransfer?.getData('text/plain') || '';
		if (looksLikeTemplate(dropped)) openTemplate(dropped);
		else placeCapture(inferCapture(dropped, sameOriginHosts()), point);
	}

	/**
	 * Anything another Woodle handed to this board while it was closed. The queue
	 * is drained once on open and filed in the Inbox — a handoff is a capture that
	 * happened somewhere else, so it lands in the same place as any other.
	 */
	function drainHandoffs() {
		const drained = whiteboardHandoffs.drain();
		if (!drained.items.length) return;
		const items: CaptureItem[] = drained.items.map((handoff) => ({
			kind: 'note' as const,
			title: handoff.title || handoff.source.label || `From ${handoff.source.app}`,
			body: [handoff.body, handoff.source.href].filter(Boolean).join('\n\n')
		}));
		fileCapture(items);
		notice = `${drained.items.length} handed over from elsewhere, in the Inbox.`;
		inboxNotice = notice;
	}

	function handleFrameTitleKeydown(event: KeyboardEvent) {
		if (event.key === 'Enter') {
			event.preventDefault();
			renamingFrameId = null;
			(event.currentTarget as HTMLInputElement).blur();
		}
		if (event.key === 'Escape') {
			renamingFrameId = null;
			(event.currentTarget as HTMLInputElement).blur();
		}
	}

	function zoomLabel(): string {
		return `${Math.round(board.camera.zoom * 100)}%`;
	}

	function handleMinimapPointer(event: PointerEvent) {
		const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
		const point = mapProjection.toWorld({ x: event.clientX - rect.left, y: event.clientY - rect.top });
		handHoldsTheCamera();
		flyTo(cameraCentredOn(point, board.camera, viewport()), 'Overview');
	}

	/** The 1–9 a frame answers to, or empty once the sequence runs past nine. */
	function frameKey(id: string): string {
		const position = sequence.findIndex((frame) => frame.id === id);
		return position >= 0 && position < 9 ? String(position + 1) : '';
	}

	function relativeWhen(iso: string): string {
		const then = new Date(iso).getTime();
		if (!Number.isFinite(then)) return '';
		const minutes = Math.round((Date.now() - then) / 60_000);
		if (minutes < 1) return 'just now';
		if (minutes < 60) return `${minutes} min ago`;
		const hours = Math.round(minutes / 60);
		if (hours < 24) return `${hours} hr ago`;
		const days = Math.round(hours / 24);
		return days < 30 ? `${days} d ago` : new Date(then).toLocaleDateString();
	}

	function boardCountLabel(entry: BoardSummary): string {
		const pieces = [`${entry.items} ${entry.items === 1 ? 'thing' : 'things'}`];
		if (entry.frames) pieces.push(`${entry.frames} ${entry.frames === 1 ? 'frame' : 'frames'}`);
		return pieces.join(' · ');
	}
</script>

<svelte:head>
	<title>{board.board.title} · Whiteboard · woodles.space</title>
</svelte:head>

<svelte:window
	onkeydown={handleKeydown}
	onkeyup={handleKeyup}
	onpaste={handlePaste}
	onpointercancel={cancelPointerSession}
	onblur={releaseCanvasKeys}
/>

<main
	bind:this={canvasEl}
	tabindex="-1"
	class:space-panning={spaceHeld}
	class:file-dragging={fileDragging}
	class:chrome-resting={chromeResting}
	class:on-rainbow={board.surface.paper === 'rainbow'}
	class="whiteboard"
	style={paperStyle}
	aria-label="Whiteboard canvas"
	onpointerdown={handleCanvasPointerDown}
	onpointerdowncapture={(event) => {
		if (searchOpen && event.button === 0 && !targetIsChrome(event.target)) closeSearch(false);
		if (styling && event.button === 0 && !targetIsChrome(event.target)) closeAppearance(false);
		if (arranging && event.button === 0 && !targetIsChrome(event.target)) closeArrange(false);
	}}
	onpointermove={handlePointerMove}
	onpointerup={handlePointerUp}
	onwheel={handleWheel}
	ondblclickcapture={handleLockedItemDoubleClick}
	ondblclick={handleCanvasDoubleClick}
	ondragover={(event) => { event.preventDefault(); fileDragging = true; }}
	ondragleave={() => (fileDragging = false)}
	ondrop={handleDrop}
>
	<div class="surface-atmosphere atmosphere-{board.surface.atmosphere ?? 'none'}" aria-hidden="true"></div>
	<div class="surface-material material-{board.surface.material ?? 'smooth'}" aria-hidden="true"></div>
	{#if gridSize > 0 && gridSize * board.camera.zoom >= 6}
		<div class="surface-grid" aria-hidden="true" style={`background-size:${gridSize * board.camera.zoom}px ${gridSize * board.camera.zoom}px;background-position:${board.camera.x}px ${board.camera.y}px;`}></div>
	{/if}
	<div class="surface-edge edge-{board.surface.edge ?? 'none'}" aria-hidden="true"></div>
	{#if board.surface.pattern !== 'plain'}
		<div class="surface-weave" style={weaveStyle} aria-hidden="true"></div>
	{/if}

	<div class="world" style={worldStyle()}>
		<svg class="connector-layer" width="1" height="1">
			<defs>
				<marker id="connector-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
					<path d="M 0 0 L 10 5 L 0 10 z" />
				</marker>
			</defs>
			{#each connectors as connector (connector.id)}
				{@const endpoints = connectorLine(board.items, connector)}
				{@const tint = colorOf(connector)}
				{@const label = kindOf(connector)}
				{#if endpoints}
					<path
						class="connector-hit-area" class:locked={isLocked(board.items, connector)}
						data-context-item={connector.id}
						d={`M ${endpoints.from.x} ${endpoints.from.y} L ${endpoints.to.x} ${endpoints.to.y}`}
						role="button"
						tabindex={isLocked(board.items, connector) ? -1 : 0}
						aria-label="Select connector"
						onpointerdown={(event) => handleConnectorPointerDown(event, connector)}
						ondblclick={(event) => handleItemDoubleClick(event, connector)}
						onkeydown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); selectOnly(connector.id); } }}
					/>
					<path
						aria-hidden="true"
						class:selected-line={isSelected(connector.id)}
						class={tint ? `connector-path tint-${tint}` : 'connector-path'}
						d={`M ${endpoints.from.x} ${endpoints.from.y} L ${endpoints.to.x} ${endpoints.to.y}`}
						marker-end={connector.arrow ? 'url(#connector-arrow)' : undefined}
					/>
					{#if label}
						<text
							class="connector-label"
							aria-hidden="true"
							x={(endpoints.from.x + endpoints.to.x) / 2}
							y={(endpoints.from.y + endpoints.to.y) / 2}
							dy="-6"
							text-anchor="middle"
						>{label}</text>
					{/if}
				{/if}
			{/each}
		</svg>

		{#each objects as item (item.id)}
			{#if item.type === 'frame'}
				<section
					data-whiteboard-object
					class:selected={isSelected(item.id)} class:locked={isLocked(board.items, item)} inert={isLocked(board.items, item)}
					class:dragging={draggingIds.includes(item.id)}
					class:found={matchIds.has(item.id)}
					class="board-item frame tint-{item.tint}"
					data-context-item={item.id}
					style={itemStyle(item)}
					role="group"
					aria-label={`Frame: ${item.title || 'Untitled frame'}`}
					onpointerdown={(event) => handleItemPointerDown(event, item)}
					ondblclick={(event) => handleItemDoubleClick(event, item)}
				>
					<div class="frame-corner top-left"></div>
					<div class="frame-corner top-right"></div>
					<div class="frame-corner bottom-left"></div>
					<div class="frame-corner bottom-right"></div>
					<div class="frame-label">
						{#if renamingFrameId === item.id}
							<input
								id={`frame-title-${item.id}`}
								aria-label="Frame title"
								value={item.title}
								onpointerdown={(event) => handleEditablePointerDown(event, item)}
								oninput={(event) => updateFrame(item, (event.currentTarget as HTMLInputElement).value)}
								onkeydown={(event) => { handleEditableKeydown(event); handleFrameTitleKeydown(event); }}
								onblur={() => (renamingFrameId = null)}
							/>
						{:else}
							<button
								data-whiteboard-ui
								class="frame-title"
								onpointerdown={(event) => { event.stopPropagation(); if (tool === 'line') { event.preventDefault(); connectTo(item); } }}
								onclick={() => { if (tool !== 'line') focusFrame(item); }}
								ondblclick={(event) => { event.stopPropagation(); renamingFrameId = item.id; void tick().then(() => document.getElementById(`frame-title-${item.id}`)?.focus()); }}
							>{item.title || 'Untitled frame'}</button>
						{/if}
						{#each chipsFor(item) as label (label.id)}
							<button data-whiteboard-ui class="label-chip tint-{label.tint}" title={`Find everything labelled ${label.name}`} onpointerdown={stopChipPointer} onclick={() => searchForLabel(label)}>{label.name}</button>
						{/each}
					</div>
					{#if isSelected(item.id)}
						<button data-whiteboard-ui class="resize-handle" aria-label="Resize frame" onpointerdown={(event) => startResize(event, item)}></button>
					{/if}
				</section>
			{:else if item.type === 'stack'}
				<section
					data-whiteboard-object
					class:selected={isSelected(item.id)} class:locked={isLocked(board.items, item)} inert={isLocked(board.items, item)}
					class:dragging={draggingIds.includes(item.id)}
					class:drop-target={dropStackId === item.id}
					class:found={matchIds.has(item.id)}
					class="board-item stack tint-{colorOf(item) ?? 'none'} does-{behaviorOf(item)}"
					data-context-item={item.id}
					style={itemStyle(item)}
					role="group"
					aria-label={`${behaviorOf(item) === 'plain' ? 'Stack' : `${behaviorOf(item)} stack`}: ${item.title || 'Untitled stack'}`}
					onpointerdown={(event) => handleItemPointerDown(event, item)}
					ondblclick={(event) => handleItemDoubleClick(event, item)}
				>
					<div class="stack-header">
						<span class="stack-grip" aria-hidden="true">⋮⋮</span>
						<input
							id={`stack-title-${item.id}`}
							aria-label="Stack title"
							value={item.title}
							onpointerdown={(event) => handleEditablePointerDown(event, item)}
							oninput={(event) => updateStack(item, (event.currentTarget as HTMLInputElement).value)}
							onkeydown={handleEditableKeydown}
						/>
						{#if behaviorOf(item) !== 'plain'}
							<span class="stack-mode" title={BEHAVIOR_NOTES[behaviorOf(item)]}>{behaviorOf(item)}</span>
						{/if}
						<span class="stack-count">{stackCountLabel(item)}</span>
						{#if isSelected(item.id)}<StackColumnsControl stack={item} compact disabled={isLocked(board.items, item)} change={(value) => changeStackColumns(item, value)} />{/if}
					</div>
					{#if behaviorOf(item) === 'queue' && item.cardIds.length}
						<button
							data-whiteboard-ui
							class="queue-take"
							title="Take the top note out and set it down beside the stack"
							onpointerdown={stopChipPointer}
							onclick={() => takeTop(item.id)}
						>take “{itemLabel(queueHeads(board.items, item).now ?? item)}”</button>
					{/if}
					{#if chipsFor(item).length}
						<div class="chip-row stack-chips" data-whiteboard-ui>
							{#each chipsFor(item) as label (label.id)}
								<button class="label-chip tint-{label.tint}" title={`Find everything labelled ${label.name}`} onpointerdown={stopChipPointer} onclick={() => searchForLabel(label)}>{label.name}</button>
							{/each}
						</div>
					{/if}
					{#if item.cardIds.length === 0}
						<p class="stack-empty">drag a Card or Slip in</p>
					{/if}
					{#if isSelected(item.id)}
						<button data-whiteboard-ui class="resize-handle" aria-label="Resize stack" onpointerdown={(event) => startResize(event, item)}></button>
					{/if}
				</section>
			{:else if item.type === 'lettering'}
				<section data-whiteboard-object class="board-item lettering" class:selected={isSelected(item.id)} class:locked={isLocked(board.items, item)} inert={isLocked(board.items, item)}
					data-backing={shownAppearance(item)?.backing ?? 'none'} data-context-item={item.id} style={itemStyle(item)} role="group" aria-label={`Lettering: ${item.text || 'Untitled lettering'}`}
					onpointerdown={(event) => handleItemPointerDown(event, item)} ondblclick={(event) => handleItemDoubleClick(event, item)}>
					<LetteringSurface id={item.id} text={item.text} width={item.width} appearance={shownAppearance(item)} locked={isLocked(board.items, item)}
						input={(text) => { beginEdit(`lettering:${item.id}`); updateItem(item.id, { text }, true); }}
						pointerdown={(event) => handleEditablePointerDown(event, item)} resize={(height) => fitLettering(item.id, height)} />
					{#if isSelected(item.id)}<button data-whiteboard-ui class="resize-handle" aria-label="Resize lettering" onpointerdown={(event) => startResize(event, item)}></button>{/if}
				</section>
			{:else if item.type === 'slip'}
				<section data-whiteboard-object class="board-item slip" class:selected={isSelected(item.id)} class:locked={isLocked(board.items, item)} inert={isLocked(board.items, item)}
					class:in-stack={Boolean(item.stackId)} class:laid-checklist={cardMode(item) === 'checklist'} class:ticked={cardMode(item) === 'checklist' && isDone(item)}
					class:dragging={draggingIds.includes(item.id)} class:found={matchIds.has(item.id)}
					data-material={shownAppearance(item)?.material} data-context-item={item.id} style={itemStyle(item)} role="group" aria-label={`Slip: ${item.text || 'Untitled slip'}`}
					onpointerdown={(event) => handleItemPointerDown(event, item)} ondblclick={(event) => handleItemDoubleClick(event, item)}>
					{#if cardMode(item) === 'checklist'}<button data-whiteboard-ui class="tick" class:on={isDone(item)} aria-label={isDone(item) ? `Untick ${itemLabel(item)}` : `Tick off ${itemLabel(item)}`} aria-pressed={isDone(item)} onpointerdown={stopChipPointer} onclick={() => tickCard(item)}><span aria-hidden="true">✓</span></button>{/if}
					<textarea id={`slip-text-${item.id}`} rows="1" class="slip-text" aria-label="Slip text" placeholder="A small thought…"
						value={item.text} use:fitSlip={{ id: item.id, text: item.text, width: itemBounds(item).width, appearance: shownAppearance(item), preview: styling }}
						onpointerdown={(event) => handleEditablePointerDown(event, item)}
						oninput={(event) => updateSlip(item, event.currentTarget.value)} onkeydown={handleEditableKeydown}></textarea>
					<span class="material-edge" aria-hidden="true"></span>
				</section>
			{:else if item.type === 'card'}
				{@const chips = chipsFor(item)}
				<section
					data-whiteboard-object
					class:selected={isSelected(item.id)} class:locked={isLocked(board.items, item)} inert={isLocked(board.items, item)}
					class:dragging={draggingIds.includes(item.id)}
					class:in-stack={Boolean(item.stackId)}
					class:found={matchIds.has(item.id)}
					class:tile={cardMode(item) === 'gallery'}
					class:ticked={cardMode(item) === 'checklist' && isDone(item)}
					class="board-item card tint-{colorOf(item) ?? 'none'} laid-{cardMode(item) ?? 'free'}"
					data-material={shownAppearance(item)?.material}
					data-context-item={item.id}
					style={itemStyle(item)}
					role="group"
					aria-label={`Card: ${item.title || 'Untitled card'}`}
					onpointerdown={(event) => handleItemPointerDown(event, item)}
					ondblclick={(event) => handleItemDoubleClick(event, item)}
				>
					<span class="material-edge" aria-hidden="true"></span>
					{#if cardMode(item) === 'checklist'}
						<button
							data-whiteboard-ui
							class:on={isDone(item)}
							class="tick"
							aria-label={isDone(item) ? `Untick ${itemLabel(item)}` : `Tick off ${itemLabel(item)}`}
							aria-pressed={isDone(item)}
							onpointerdown={stopChipPointer}
							onclick={() => tickCard(item)}
						><span aria-hidden="true">✓</span></button>
					{:else}
						<div class="card-topline" aria-hidden="true"></div>
					{/if}
					{#if queueRank(item)}
						<span class="queue-badge {queueRank(item)}">{queueRank(item)}</span>
					{/if}
					<span class="card-grip" aria-hidden="true">⠿</span>
					{#if kindOf(item)}
						<p class="card-kind">{kindOf(item)}</p>
					{/if}
					<input
						class="card-title"
						aria-label="Card title"
						placeholder="title"
						value={item.title}
						onpointerdown={(event) => handleEditablePointerDown(event, item)}
						oninput={(event) => updateCard(item, 'title', (event.currentTarget as HTMLInputElement).value)}
						onkeydown={handleEditableKeydown}
					/>
					<textarea
						id={`card-body-${item.id}`}
						class="card-body"
						aria-label="Card text"
						placeholder={sourceOf(item) ? '' : 'Start anywhere…'}
						value={item.body}
						onpointerdown={(event) => handleEditablePointerDown(event, item)}
						oninput={(event) => updateCard(item, 'body', (event.currentTarget as HTMLTextAreaElement).value)}
						onkeydown={handleEditableKeydown}
					></textarea>
					{#if chips.length || statusOf(item) || sourceOf(item) || isSelected(item.id)}
						<div class="chip-row" data-whiteboard-ui>
							{#if statusOf(item)}
								<span class="status-chip {statusOf(item)}" title={`Status: ${statusOf(item)}`}><i aria-hidden="true"></i>{statusOf(item)}</span>
							{/if}
							{#each chips as label (label.id)}
								<button class="label-chip tint-{label.tint}" title={`Find everything labelled ${label.name}`} onpointerdown={stopChipPointer} onclick={() => searchForLabel(label)}>{label.name}</button>
							{/each}
							{#if sourceOf(item)}
								{@const href = sourceLink(sourceOf(item)!)}
								{#if href}
									<a
										class="source-chip"
										{href}
										target="_blank"
										rel="noreferrer noopener"
										title={sourceOf(item)!}
										onpointerdown={stopChipPointer}
									>{sourceLabel(sourceOf(item)!)}<span aria-hidden="true">↗</span></a>
								{:else}
									<span class="source-chip plain" title={`Source: ${sourceOf(item)}`}>{sourceLabel(sourceOf(item)!)}</span>
								{/if}
							{/if}
							{#if isSelected(item.id)}
								<button class="chip-add" title="Label this card (I)" aria-label="Add a label to this card" onpointerdown={stopChipPointer} onclick={() => addLabelToItem(item)}>＋</button>
							{/if}
						</div>
					{/if}
					{#if isSelected(item.id)}
						<button data-whiteboard-ui class="resize-handle" aria-label="Resize card" onpointerdown={(event) => startResize(event, item)}></button>
					{/if}
				</section>
			{:else if item.type === 'portal'}
				{@const preview = previewFor(item)}
				{@const projection = previewProjection(item)}
				<section
					data-whiteboard-object
					class:selected={isSelected(item.id)} class:locked={isLocked(board.items, item)} inert={isLocked(board.items, item)}
					class:dragging={draggingIds.includes(item.id)}
					class:found={matchIds.has(item.id)}
					class:missing={preview?.missing}
					class:loops={trailHasBoard(trail, item.boardId)}
					class="board-item portal"
					data-context-item={item.id}
					style={itemStyle(item)}
					role="group"
					aria-label={`Way through to ${doorLabel(item)}`}
					onpointerdown={(event) => handleItemPointerDown(event, item)}
					ondblclick={(event) => handleItemDoubleClick(event, item)}
				>
					<div class="portal-pane" aria-hidden="true">
						{#if preview?.missing}
							<p class="portal-gone">this board is gone</p>
						{:else if boardIsInTrash(item.boardId)}
							<p class="portal-trashed">{preview?.title || doorLabel(item)} · in Trash</p>
						{:else if preview?.marks.length}
							{#each preview.marks as mark (mark.id)}
								{@const box = projection.project(mark.bounds)}
								<span class="door-mark mark-{mark.kind}" style={`left: ${box.x}px; top: ${box.y}px; width: ${box.width}px; height: ${box.height}px;`}></span>
							{/each}
						{:else}
							<p class="portal-empty">nothing here yet</p>
						{/if}
					</div>
					<div class="portal-foot">
						<input
							id={`portal-title-${item.id}`}
							class="portal-title"
							aria-label="Portal name"
							placeholder={preview?.title || 'Name this way through'}
							value={item.title}
							onpointerdown={(event) => handleEditablePointerDown(event, item)}
							oninput={(event) => updateItem(item.id, { title: (event.currentTarget as HTMLInputElement).value } as Partial<WhiteboardItem>, true)}
							onkeydown={handleEditableKeydown}
						/>
						{#if !preview?.missing}
							<button
								data-whiteboard-ui
								class="portal-go"
								title={`Go into ${doorLabel(item)}`}
								aria-label={`Go into ${doorLabel(item)}`}
								onpointerdown={stopChipPointer}
								onclick={() => void enterPortal(item)}
							>→</button>
						{/if}
					</div>
					{#if isSelected(item.id)}
						<button data-whiteboard-ui class="resize-handle" aria-label="Resize portal" onpointerdown={(event) => startResize(event, item)}></button>
					{/if}
				</section>
			{:else if item.type === 'image'}
				<section
					data-whiteboard-object
					class:selected={isSelected(item.id)} class:locked={isLocked(board.items, item)} inert={isLocked(board.items, item)}
					class:dragging={draggingIds.includes(item.id)}
					class:found={matchIds.has(item.id)}
					class="board-item image-card"
					class:captioned={Boolean(item.caption?.trim())}
					class:shaped={item.edits && item.edits.shape !== 'rounded' && item.edits.shape !== 'rectangle'}
					data-context-item={item.id}
					style={itemStyle(item)}
					role="group"
					aria-label={`Image: ${item.name || 'Board image'}`}
					onpointerdown={(event) => handleItemPointerDown(event, item)}
					ondblclick={(event) => handleItemDoubleClick(event, item)}
				>
					<div class="photo-viewport">
					{#if imageUrls[item.assetId]}
						<ImageSurface source={imageUrls[item.assetId]} name={item.name} aspectRatio={item.aspectRatio} edits={item.edits} />
					{:else}
						<div class="missing-image">
							<span aria-hidden="true">◇</span>
							<p>{missingAssets.has(item.assetId) ? 'image kept its place' : 'placing image…'}</p>
						</div>
					{/if}
					</div>
					{#if item.caption?.trim()}<p class="photo-caption">{item.caption}</p>{/if}
					{#if chipsFor(item).length}
						<div class="chip-row image-chips" data-whiteboard-ui>
							{#each chipsFor(item) as label (label.id)}
								<button class="label-chip tint-{label.tint}" title={`Find everything labelled ${label.name}`} onpointerdown={stopChipPointer} onclick={() => searchForLabel(label)}>{label.name}</button>
							{/each}
						</div>
					{/if}
					{#if isSelected(item.id)}
						<button data-whiteboard-ui class="resize-handle" aria-label="Resize image" onpointerdown={(event) => startResize(event, item)}></button>
					{/if}
				</section>
			{/if}
		{/each}
		{#if dropIndicator}<div class="stack-insert-marker" aria-hidden="true" style={`left:${dropIndicator.x}px;top:${dropIndicator.y}px;width:${dropIndicator.width}px;height:${dropIndicator.height}px;`}></div>{/if}
		{#if only && canRotate(only) && !isLocked(board.items, only) && !playing && !styling && !arranging}
			<button class="rotation-handle" data-whiteboard-ui aria-label="Rotate object" title={`${rotationOf(only)}° · drag to turn, arrows to adjust`} style={rotationHandleStyle(only)}
				onpointerdown={(event) => startRotate(event, only)} onkeydown={(event) => rotationHandleKey(event, only)}>↻</button>
		{/if}
		{#each alignmentGuides as guide}<div class="alignment-guide" aria-hidden="true" style={guide.axis === 'x' ? `left:${guide.at}px;top:${guide.start}px;width:1px;height:${guide.end - guide.start}px;` : `left:${guide.start}px;top:${guide.at}px;width:${guide.end - guide.start}px;height:1px;`}></div>{/each}

		{#if marquee}
			<div class="marquee" style={`transform: translate3d(${marquee.x}px, ${marquee.y}px, 0); width: ${marquee.width}px; height: ${marquee.height}px;`}></div>
		{/if}
		{#if frameDraft}
			<div class="frame-draft" style={`transform: translate3d(${frameDraft.x}px, ${frameDraft.y}px, 0); width: ${frameDraft.width}px; height: ${frameDraft.height}px;`}></div>
		{/if}
	</div>

	{#if selectionObjects.length && !playing && !searchOpen && !editingImage && !shelfOpen}
		{#if styling}
			{#key stylingKey}
				<AppearanceTray items={styleable} swatches={board.swatches ?? []} clipboard={appearanceClipboard}
					preview={(patch) => appearancePatch = patch} apply={applyAppearance} cancel={() => closeAppearance()}
					copy={(appearance) => appearanceClipboard = { ...appearance }} {saveSwatch} {removeSwatch} position={appearancePosition} />
			{/key}
		{:else if arranging}
			<CompositionPanel items={selectionObjects} locked={selectionLocked} units={units.length} arrangeable={canArrange(board, selectedIds)} rotatable={selectionObjects.every(canRotate)} snap={view.snap ?? false}
				position={appearancePosition} command={arrangeSelection} rotate={rotateSelection} snapping={(snap) => setView({ snap })} caption={setPhotoCaption} close={() => closeArrange()} />
		{:else if toolbarPosition}
			<div class="selection-tools" class:interacting={draggingIds.length > 0 || transforming} data-whiteboard-ui data-placement={toolbarPosition.side} role="toolbar" aria-label="Selection tools" tabindex="-1" onkeydown={selectionToolsKey} style={`left:${toolbarPosition.left}px;top:${toolbarPosition.top}px;`}>
				<button bind:this={appearanceButton} class="appearance-button" disabled={!styleable.length} onclick={openAppearance} aria-label="Appearance" title="Appearance" aria-haspopup="dialog" aria-expanded="false">
					<svg aria-hidden="true" width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3a9 9 0 1 0 0 18h1.2a2.3 2.3 0 0 0 1.6-3.9 1.5 1.5 0 0 1 1-2.6H18a3 3 0 0 0 3-3C21 6.8 17 3 12 3Z" fill="currentColor" fill-opacity=".06" /><circle cx="7.2" cy="10" r="1" fill="currentColor" stroke="none"/><circle cx="10.2" cy="6.9" r="1" fill="currentColor" stroke="none"/><circle cx="14.5" cy="7" r="1" fill="currentColor" stroke="none"/><circle cx="17.3" cy="10.3" r="1" fill="currentColor" stroke="none"/></svg>
				</button>
				<button bind:this={arrangeButton} class="appearance-button" onclick={openArrange} aria-label="Arrange" title="Arrange" aria-haspopup="dialog" aria-expanded="false">
					<svg aria-hidden="true" width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3 4v16M3 20h18" opacity=".55"/><rect x="7" y="5" width="6" height="6" rx="1.4" fill="currentColor" fill-opacity=".08"/><rect x="7" y="14" width="13" height="3" rx="1.2" fill="currentColor" fill-opacity=".08"/><path d="M17 5h3m-3 3h3m-3 3h3"/></svg>
				</button>
			</div>
		{/if}
	{/if}
	{#if layersOpen && !playing}<LayersPanel items={[...connectors, ...objects]} selected={selectedIds} choose={chooseLayer} toggleLock={(id) => { const item = board.items.find((item) => item.id === id); if (item) lockItems([id], !isLocked(board.items, item)); }} close={closeLayers} />{/if}

	{#if !hasContent && !shelfOpen}
		<div class="empty-whisper" aria-hidden="true">
			<span class="empty-mark">✦</span>
			<p>double-click anywhere to begin</p>
			<small>paste anything · drag images or links in · hold Space to move</small>
		</div>
	{/if}

	<div class="top-deck" bind:this={topDeck}>
	{#if !homeSuiteEmbedded}
	<header class:hidden={playing} class="topbar" data-whiteboard-ui>
		<a class="back-link" href="/" aria-label="Back to Woodles">←</a>
		<div class="board-name">
			<span>Whiteboard</span>
			<input
				id="board-title"
				aria-label="Whiteboard title"
				placeholder="Untitled whiteboard"
				value={board.board.title}
				oninput={(event) => { beginEdit('board-title'); board.board.title = (event.currentTarget as HTMLInputElement).value; board.updatedAt = now(); scheduleSave(); }}
			/>
		</div>
		<p
			class:warning={saveState === 'error'}
			class:settled={saveState === 'saved'}
			class="save-status"
			aria-live="polite"
			title={saveMessage}
		>
			<span class:working={saveState === 'saving'} class="save-dot"></span><span class="save-word">{saveMessage}</span>
		</p>
		<div class="board-actions">
			<button class="chip" title="Save now (⌘S)" onclick={() => { markDirty(); saveNow(); }}>Save</button>
			<button class="chip" title="Save and put this board back on the shelf" onclick={closeBoard}>Close</button>
			<button class:active={shelfOpen} class="chip strong" aria-expanded={shelfOpen} onclick={() => (shelfOpen ? (shelfOpen = false) : openShelf())}>
				Boards<span class="chip-count">{shelvedBoards.length || 1}</span>
			</button>
		</div>
	</header>
	{/if}
	{#if boardInTrash}
		<div class="trash-bar" role="status" data-whiteboard-ui>
			<span>This board is in HomeSuite’s Trash.</span>
			<button onclick={restoreBoardFromTrash}>Restore</button>
		</div>
	{/if}

	<nav class:hidden={playing || searchOpen} class="location-bar" data-whiteboard-ui aria-label="Board location">
		{#if trail.length}
			<button class="climb-out" title={`Back out to ${trail[trail.length - 1].title || 'the board above'}`} aria-label="Back out one board" onclick={climbOne}>↰</button>
		{/if}
		<div class="history-pair">
			<button disabled={!canGoBack(history)} aria-label="Back to the previous view" title="Back (⌥←)" onclick={() => travelHistory(-1)}>‹</button>
			<button disabled={!canGoForward(history)} aria-label="Forward to the next view" title="Forward (⌥→)" onclick={() => travelHistory(1)}>›</button>
		</div>
		<ol class="breadcrumb">
			{#each crumbs as crumb, index (index)}
				<li>
					{#if index > 0}<span class="crumb-arrow" aria-hidden="true">/</span>{/if}
					{#if crumb.kind === 'board'}
						<button class="crumb above" title={`Back out to ${crumb.label}`} onclick={() => void climbTo(crumb.depth)}>{crumb.label}</button>
					{:else if crumb.kind === 'here'}
						<button class="crumb root" title="Fit the whole board (0)" onclick={fitBoard}>{crumb.label}</button>
					{:else}
						<button class:current={crumb.id === here?.id} class="crumb" onclick={() => { const frame = board.items.find((item) => item.id === crumb.id); if (frame?.type === 'frame') focusFrame(frame); }}>{crumb.label}</button>
					{/if}
				</li>
			{/each}
		</ol>
		<span class="scale-word" title={`${zoomLabel()} — ${sequence.length} ${sequence.length === 1 ? 'frame' : 'frames'} on this board`}>{scaleName(board.camera.zoom)}</span>
		<div class="frame-steps">
			<button disabled={!sequence.length} aria-label="Previous frame" title="Previous frame ([)" onclick={() => stepThroughFrames(-1)}>◂</button>
			<button disabled={!sequence.length} aria-label="Next frame" title="Next frame (])" onclick={() => stepThroughFrames(1)}>▸</button>
		</div>
	</nav>

	<div class:hidden={playing || searchOpen} class="rail" data-whiteboard-ui aria-label="Places and journeys">
		<button class="rail-button" title="Home — the view this board opens to (H)" onclick={goHome}><span aria-hidden="true">⌂</span>Home</button>
		<button class="rail-button" title="Find anything on this board (/)" onclick={() => void openSearch()}><span aria-hidden="true">⌕</span>Find</button>
		<button bind:this={layersButton} class:active={layersOpen} class="rail-button" aria-pressed={layersOpen} title="Find and unlock buried objects" onclick={() => layersOpen = !layersOpen}><span aria-hidden="true">▱</span>Layers</button>
		<button class:active={drawer === 'places'} class="rail-button" aria-pressed={drawer === 'places'} title="Saved views and frames" onclick={() => (drawer = drawer === 'places' ? null : 'places')}><span aria-hidden="true">◈</span>Places</button>
		<button class:active={drawer === 'journey'} class="rail-button" aria-pressed={drawer === 'journey'} title="Arrange a journey through the board" onclick={() => (drawer = drawer === 'journey' ? null : 'journey')}><span aria-hidden="true">⇉</span>Journey</button>
		<button class="rail-button" title="Saved templates, starters, and answers from an agent" onclick={() => openTemplate()}><span aria-hidden="true">⊞</span>Template</button>
		<button class="rail-button play" title="Play the journey (P)" onclick={() => beginJourney()}><span aria-hidden="true">▶</span>Play</button>
	</div>

	</div>

	{#if searchOpen}
		<div class="finder" data-whiteboard-ui transition:fade={{ duration: 180 }}>
			<div class="finder-field">
				<span class="finder-mark" aria-hidden="true">⌕</span>
				<input
					bind:this={searchInput}
					aria-label="Find on this board"
					placeholder="Find anything… (# for labels)"
					value={searchText}
					oninput={(event) => { searchText = (event.currentTarget as HTMLInputElement).value; searchIndex = 0; queueSearchPreview(); }}
					onkeydown={handleSearchKeydown}
				/>
				{#if results.length}
					<button class="chip quiet" title="Pull back to show every result (⇧↵)" onclick={fitResults}>Show all {results.length}</button>
				{/if}
				<button class="finder-close" aria-label="Close find" onclick={() => closeSearch()}>×</button>
			</div>
			{#if searchText.trim()}
				{#if results.length}
					<ul class="finder-results">
						{#each results.slice(0, 40) as hit, index (hit.item.id)}
							<li>
								<button
									class:current={index === searchIndex}
									class="finder-result"
									onpointerenter={() => (searchIndex = index)}
									onclick={() => commitSearch(index)}
								>
									<span class="finder-kind" aria-hidden="true">{hit.item.type === 'frame' ? '▢' : hit.item.type === 'stack' ? '▤' : hit.item.type === 'image' ? '▧' : '□'}</span>
									<span class="finder-text">
										<strong>{hit.title}</strong>
										<small>{hit.snippet}</small>
									</span>
									{#each hit.labels.slice(0, 3) as label (label.id)}
										<span class="label-chip tint-{label.tint} tiny">{label.name}</span>
									{/each}
									<span class="finder-where">{hit.field}</span>
								</button>
							</li>
						{/each}
					</ul>
					<p class="finder-hint">↑↓ to travel · ↵ to stay · ⇧↵ to see them all · esc to come back</p>
				{:else}
					<p class="finder-empty">Nothing on this board answers to that.</p>
				{/if}
			{:else}
				<p class="finder-hint">Searches titles, text, labels, type, status and source.</p>
			{/if}
		</div>
	{/if}

	{#if drawer && !playing}
		<aside class="drawer" data-whiteboard-ui aria-label={drawer === 'places' ? 'Places on this board' : drawer === 'details' ? 'What is known about the chosen objects' : 'The journey through this board'}>
			<header class="drawer-head">
				<div class="drawer-tabs">
					<button class:active={drawer === 'places'} onclick={() => (drawer = 'places')}>Places</button>
					<button class:active={drawer === 'journey'} onclick={() => (drawer = 'journey')}>Journey</button>
					<button class:active={drawer === 'details'} onclick={() => (drawer = 'details')}>Details{#if chosen.length > 1}<span class="tab-count">{chosen.length}</span>{/if}</button>
				</div>
				<button class="drawer-close" aria-label="Close panel" onclick={() => (drawer = null)}>×</button>
			</header>

			{#if drawer === 'places'}
				<div class="drawer-body">
					<section>
						<h3>Home</h3>
						<p class="drawer-note">{board.home ? 'This board opens to a view you chose.' : 'This board opens to whatever fits.'}</p>
						<div class="row-buttons">
							<button class="chip" onclick={setHome}>Set home to this view</button>
							{#if board.home}
								<button class="chip quiet" onclick={clearHome}>Clear</button>
							{/if}
						</div>
					</section>

					<section>
						<h3>Saved views</h3>
						{#if board.viewpoints.length}
							<ul class="place-list">
								{#each board.viewpoints as viewpoint (viewpoint.id)}
									<li>
										{#if renamingViewpointId === viewpoint.id}
											<input
												class="place-rename"
												aria-label="View name"
												value={viewpoint.name}
												oninput={(event) => renameViewpoint(viewpoint.id, (event.currentTarget as HTMLInputElement).value)}
												onblur={() => (renamingViewpointId = null)}
												onkeydown={(event) => { if (event.key === 'Enter' || event.key === 'Escape') (event.currentTarget as HTMLInputElement).blur(); }}
											/>
										{:else}
											<button class="place-name" onclick={() => goToViewpoint(viewpoint)}>
												<span>{viewpoint.name}</span>
												<small>{Math.round(viewpoint.camera.zoom * 100)}%</small>
											</button>
										{/if}
										<button
											class:on={hasStop(board, { kind: 'viewpoint', id: viewpoint.id })}
											class="place-add"
											title="Add this view to the journey"
											aria-label={`Add ${viewpoint.name} to the journey`}
											onclick={() => toggleStop({ kind: 'viewpoint', id: viewpoint.id })}
										>⇉</button>
										<button class="place-edit" aria-label={`Rename ${viewpoint.name}`} onclick={() => { renamingViewpointId = viewpoint.id; void tick().then(() => (window.document.querySelector('.place-rename') as HTMLInputElement | null)?.focus()); }}>✎</button>
										<button class="place-drop" aria-label={`Delete ${viewpoint.name}`} onclick={() => deleteViewpoint(viewpoint.id)}>×</button>
									</li>
								{/each}
							</ul>
						{:else}
							<p class="drawer-note">No saved views yet. Frame something you will want to come back to.</p>
						{/if}
						<div class="row-buttons">
							<input
								class="place-input"
								aria-label="Name for this view"
								placeholder="Name this view"
								bind:value={newViewpointName}
								onkeydown={(event) => { if (event.key === 'Enter') saveViewpointHere(); }}
							/>
							<button class="chip strong" onclick={saveViewpointHere}>Save view</button>
						</div>
					</section>

					<section>
						<h3>Frames</h3>
						{#if sequence.length}
							<ul class="place-list">
								{#each sequence as frame (frame.id)}
									<li>
										<button class:current={frame.id === here?.id} class="place-name" onclick={() => focusFrame(frame)}>
											<span>{frameTitle(frame)}</span>
											{#if frameKey(frame.id)}<small class="key">{frameKey(frame.id)}</small>{/if}
										</button>
										<button
											class:on={hasStop(board, { kind: 'item', id: frame.id })}
											class="place-add"
											title="Add this frame to the journey"
											aria-label={`Add ${frameTitle(frame)} to the journey`}
											onclick={() => toggleStop({ kind: 'item', id: frame.id })}
										>⇉</button>
									</li>
								{/each}
							</ul>
						{:else}
							<p class="drawer-note">Draw a frame to give the board named places.</p>
						{/if}
					</section>
				</div>
			{:else if drawer === 'details'}
				<div class="drawer-body">
					{#if !chosen.length}
						<p class="drawer-empty">Choose something on the board.</p>
					{:else}
						<section>
							<h3>{only ? itemLabel(only) : `${chosen.length} chosen`}</h3>
							<p class="drawer-note">
								{#if only}{only.type}{propertyCount(only) ? ` · ${propertyCount(only)} things said about it` : ''}{:else}What you say here goes to all of them.{/if}
							</p>
						</section>

						{#if only && isPortal(only)}
						<section>
							<h3>Where this goes</h3>
							{#if previewFor(only)?.missing}
								<p class="drawer-note">This doorway points at a board that is no longer on the shelf. Choose another below, or delete the doorway.</p>
							{:else}
								<div class="row-buttons">
									<button class="chip strong" onclick={() => void enterPortal(only)}>Go into “{doorLabel(only)}”</button>
								</div>
							{/if}
							<ul class="place-list door-targets">
								{#each shelvedBoards as entry (entry.id)}
									<li>
										<button class:current={entry.id === only.boardId} class="place-name" onclick={() => pointPortal(only, entry.id)}>
											<span>{boardTitleFallback(entry.title)}</span>
											<small>{boardCountLabel(entry)}</small>
										</button>
									</li>
								{/each}
							</ul>
							{#if trailHasBoard(trail, only.boardId)}
								<p class="drawer-note">This leads back to a board you came through. Going in is allowed.</p>
							{/if}
						</section>
					{/if}

					{#if only && isStack(only)}
							<section>
								<h3>What this stack does</h3>
								<div class="row-buttons">
									{#each STACK_BEHAVIORS as behavior (behavior)}
										<button
											class:active={behaviorOf(only) === behavior}
											class="chip"
											onclick={() => changeBehavior(only.id, behavior)}
										>{behavior}</button>
									{/each}
								</div>
								<p class="drawer-note behavior-note">{BEHAVIOR_NOTES[behaviorOf(only)]}</p>
								<StackColumnsControl stack={only} disabled={isLocked(board.items, only)} change={(value) => only?.type === 'stack' && changeStackColumns(only, value)} />
								{#if behaviorOf(only) === 'status'}
									<div class="row-buttons">
										<button class="chip strong" onclick={() => addColumnBeside(only)}>Add a column beside this</button>
									</div>
								{:else if behaviorOf(only) === 'queue'}
									<div class="row-buttons">
										<button class="chip strong" disabled={!only.cardIds.length} onclick={() => takeTop(only.id)}>Take the top note</button>
									</div>
								{:else if behaviorOf(only) === 'checklist'}
									<p class="drawer-note">{checklistProgress(board.items, only).done} of {checklistProgress(board.items, only).total} ticked.</p>
								{/if}
							</section>
						{/if}

						<section>
							{#if only?.type === 'slip'}
								<button class="chip strong" onclick={() => turnSlipIntoCard(only)}>Turn into Card</button>
							{/if}
							{#if only?.type === 'image'}<button class="chip strong" onclick={() => editingImageId = only.id}>Edit image</button>{/if}
							<h3>Labels</h3>
							{#if only && chipsFor(only).length}
								<div class="chip-row inline">
									{#each chipsFor(only) as label (label.id)}
										<button class="label-chip tint-{label.tint} removable" title={`Take ${label.name} off`} onclick={() => removeLabelFrom(only.id, label.id)}>{label.name}<i aria-hidden="true">×</i></button>
									{/each}
								</div>
							{/if}
							<div class="row-buttons">
								<input
									id="label-draft"
									class="place-input"
									aria-label="Add a label"
									placeholder="Type a label…"
									bind:value={labelDraft}
									onkeydown={(event) => { if (event.key === 'Enter') { event.preventDefault(); applyLabelDraft(); } }}
								/>
								<button class="chip strong" onclick={applyLabelDraft}>Add</button>
							</div>
							{#if suggestLabels(board, only, labelDraft).length}
								<div class="chip-row inline suggestions">
									{#each suggestLabels(board, only, labelDraft).slice(0, 12) as label (label.id)}
										<button class="label-chip tint-{label.tint} ghost" onclick={() => toggleLabelOnSelection(label.id)}>{label.name}</button>
									{/each}
								</div>
							{/if}
						</section>

						<section>
							<h3>Status</h3>
							<div class="row-buttons">
								{#each SUGGESTED_STATUSES as status (status)}
									<button
										class:active={sharedProperty(statusOf) === status}
										class="chip status-pick {status}"
										onclick={() => writeProperty('status', sharedProperty(statusOf) === status ? null : status)}
									><i aria-hidden="true"></i>{status}</button>
								{/each}
							</div>
							<input
								class="place-input wide status-free"
								aria-label="Status"
								placeholder="or a word of your own…"
								value={sharedProperty(statusOf) ?? ''}
								oninput={(event) => writeProperty('status', (event.currentTarget as HTMLInputElement).value)}
							/>
							{#if only && isStackMember(only) && homeStack(only) && behaviorOf(homeStack(only)!) === 'status'}
								<p class="drawer-note">Held by “{homeStack(only)!.title.trim() || 'an unnamed stack'}”, which sets this. Drag the card to another column to change it.</p>
							{/if}
						</section>

						<section>
							<h3>{only?.type === 'connector' ? 'What this line means' : 'Type'}</h3>
							<input
								class="place-input wide"
								aria-label="Type"
								placeholder={only?.type === 'connector' ? 'leads to, blocks, supports…' : 'note, question, reference…'}
								value={sharedProperty(kindOf) ?? ''}
								oninput={(event) => writeProperty('kind', (event.currentTarget as HTMLInputElement).value)}
							/>
						</section>

						{#if only?.artifacts?.length}
							<section>
								<h3>Created from this</h3>
								{#each only.artifacts as ref (`${ref.app}:${ref.kind}:${ref.id}`)}
									{#if artifactHref(ref)}
										<div class="row-buttons">
											<a class="source-link" href={artifactHref(ref) ?? undefined} target="_blank" rel="noreferrer noopener" onclick={(event) => openArtifact(event, ref)}>Open {ref.kind === 'draft' ? 'document' : 'collection'} ↗</a>
											<button class="chip" disabled={isLocked(board.items, only)} onclick={() => only && removeArtifactLink(only, ref)}>Remove link</button>
										</div>
									{/if}
								{/each}
								<p class="drawer-note">These have their own contents. Removing a link keeps the document or collection.</p>
							</section>
						{/if}

						<section>
							<h3>Source</h3>
							<input
								class="place-input wide"
								aria-label="Source"
								placeholder="a link, a book, a conversation…"
								value={sharedProperty(sourceOf) ?? ''}
								oninput={(event) => writeProperty('source', (event.currentTarget as HTMLInputElement).value)}
							/>
							{#if only && sourceOf(only) && sourceLink(sourceOf(only)!)}
								<a class="source-link" href={sourceLink(sourceOf(only)!)} target="_blank" rel="noreferrer noopener">{sourceLabel(sourceOf(only)!)} ↗</a>
							{/if}
						</section>

						<section>
							<h3>Color</h3>
							<div class="swatches">
								{#each TINTS as tint (tint)}
									<button
										class:active={sharedProperty(colorOf) === tint}
										class="swatch tint-{tint}"
										aria-label={tint}
										title={tint}
										onclick={() => writeProperty('tint', sharedProperty(colorOf) === tint ? null : tint)}
									></button>
								{/each}
							</div>
						</section>

						{#if only}
							<section>
								<h3>When</h3>
								<dl class="stamps">
									<dt>Created</dt><dd>{formatStamp(only.createdAt)}</dd>
									<dt>Updated</dt><dd>{formatStamp(only.updatedAt)}</dd>
								</dl>
							</section>
						{/if}
					{/if}
					{#if board.labels.length}
						<section>
							<h3>Labels on this board</h3>
							<ul class="place-list">
								{#each board.labels as label (label.id)}
									<li>
										{#if renamingLabelId === label.id}
											<input
												class="place-rename"
												aria-label="Label name"
												value={label.name}
												oninput={(event) => renameLabelTo(label.id, (event.currentTarget as HTMLInputElement).value)}
												onblur={() => (renamingLabelId = null)}
												onkeydown={(event) => { if (event.key === 'Enter' || event.key === 'Escape') (event.currentTarget as HTMLInputElement).blur(); }}
											/>
										{:else}
											<button class="place-name" onclick={() => searchForLabel(label)}>
												<span class="label-chip tint-{label.tint}">{label.name}</span>
												<small>{labelCount(board, label.id)}</small>
											</button>
										{/if}
										<button class="place-edit" aria-label={`Rename ${label.name}`} onclick={() => { renamingLabelId = label.id; void tick().then(() => (window.document.querySelector('.place-rename') as HTMLInputElement | null)?.focus()); }}>✎</button>
										<button class="place-drop" aria-label={`Delete ${label.name}`} onclick={() => dropLabel(label.id)}>×</button>
									</li>
								{/each}
							</ul>
						</section>
					{/if}
				</div>
			{:else}
				<div class="drawer-body">
					<section>
						<p class="drawer-note">Press Play and the camera walks it.</p>
						{#if stops.length}
							<ol class="stop-list">
								{#each stops as entry, index (entry.stop.id)}
									<li class:playing={playing && index === playIndex}>
										<span class="stop-number">{index + 1}</span>
										<button class="stop-name" onclick={() => beginJourney(index)}>
											<span>{entry.label}</span>
											<small>{entry.kind === 'board' ? 'the whole board' : entry.kind === 'viewpoint' ? 'saved view' : 'on the board'}</small>
										</button>
										<label class="stop-hold">
											<input
												type="number"
												min="1"
												max="30"
												aria-label={`Seconds to rest at ${entry.label}`}
												value={entry.stop.hold}
												oninput={(event) => { beginEdit(`stop-hold:${entry.stop.id}`); board = setStopHold(board, entry.stop.id, Number((event.currentTarget as HTMLInputElement).value)); scheduleSave(); }}
											/>s
										</label>
										<div class="stop-move">
											<button disabled={index === 0} aria-label="Move this stop earlier" onclick={() => { beginEdit(); board = moveStop(board, entry.stop.id, -1); scheduleSave(); }}>▴</button>
											<button disabled={index === stops.length - 1} aria-label="Move this stop later" onclick={() => { beginEdit(); board = moveStop(board, entry.stop.id, 1); scheduleSave(); }}>▾</button>
										</div>
										<button class="place-drop" aria-label={`Remove ${entry.label} from the journey`} onclick={() => { beginEdit(); board = removeStop(board, entry.stop.id); scheduleSave(); }}>×</button>
									</li>
								{/each}
							</ol>
						{:else}
							<p class="drawer-empty">Nothing arranged yet.</p>
						{/if}
					</section>

					<section class="journey-controls">
						<div class="row-buttons">
							<button class="chip strong" onclick={() => beginJourney()}>▶ Play</button>
							<button class="chip" onclick={addSelectionToJourney}>Add selection</button>
							<button class="chip" onclick={() => toggleStop({ kind: 'board' })}>{hasStop(board, { kind: 'board' }) ? 'Remove overview' : 'Add overview'}</button>
						</div>
						<div class="row-buttons">
							<button class="chip" onclick={useSuggestedJourney}>Build from frames</button>
							{#if stops.length}<button class="chip quiet" onclick={clearJourney}>Clear</button>{/if}
						</div>
						<label class="loop-toggle">
							<input type="checkbox" checked={board.journey.loop} onchange={(event) => { beginEdit(); board = setJourneyLoop(board, (event.currentTarget as HTMLInputElement).checked); scheduleSave(); }} />
							loop back to the beginning
						</label>
					</section>
				</div>
			{/if}
		</aside>
	{/if}

	{#if view.minimapOn && !playing}
		<div class="minimap-shell" data-whiteboard-ui>
			<div
				class="minimap"
				role="button"
				tabindex="0"
				aria-label="Board overview — choose a place to move the view there"
				style={`width: ${MINIMAP.width}px; height: ${MINIMAP.height}px;`}
				onpointerdown={handleMinimapPointer}
				onkeydown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); fitBoard(); } }}
			>
				{#each mapMarks as mark (mark.id)}
					{@const box = mapProjection.project(mark.bounds)}
					<span
						class="map-mark mark-{mark.kind}"
						class:here={mark.id === here?.id}
						style={`left: ${box.x}px; top: ${box.y}px; width: ${box.width}px; height: ${box.height}px;`}
					></span>
				{/each}
				<span class="map-view" style={`left: ${mapView.x}px; top: ${mapView.y}px; width: ${mapView.width}px; height: ${mapView.height}px;`}></span>
			</div>
		</div>
	{/if}

	{#if playing}
		<div class="player" data-whiteboard-ui aria-label="Journey">
			<button aria-label="Previous stop" title="Previous stop (←)" onclick={() => stepJourney(-1)}>‹</button>
			<button class="player-play" aria-label={paused ? 'Resume the journey' : 'Pause the journey'} onclick={() => (paused ? resumeJourney() : pauseJourney())}>{paused ? '▶' : '❚❚'}</button>
			<button aria-label="Next stop" title="Next stop (→)" onclick={() => stepJourney(1)}>›</button>
			<p class="player-where">
				<span class="player-count">{playIndex + 1} / {stops.length}</span>
				<span class="player-label">{stops[playIndex]?.label ?? ''}</span>
			</p>
			<button class="player-exit" onclick={exitJourney}>Leave</button>
		</div>
	{/if}

	{#if shelfOpen}
		<div class="shelf-backdrop" data-whiteboard-ui>
			<section class="shelf" aria-label="Your whiteboards">
				<header class="shelf-head">
					<div>
						<h2>Whiteboards</h2>
						<p>Each board is its own space. They are saved on this device as you work.</p>
					</div>
					<button class="shelf-close" aria-label="Close the shelf" onclick={() => { shelfOpen = false; confirmDeleteId = null; }}>×</button>
				</header>
				<ul class="shelf-list">
					{#each shelvedBoards as entry (entry.id)}
						<li class:open={entry.id === board.board.id}>
							<button class="shelf-open" onclick={() => openBoard(entry.id)}>
								<strong>{boardTitleFallback(entry.title)}</strong>
								<small>{boardCountLabel(entry)} · {relativeWhen(entry.updatedAt)}</small>
							</button>
							{#if entry.id === board.board.id}<span class="shelf-badge">open</span>{/if}
							<button class="chip quiet" onclick={() => duplicateBoard(entry.id)}>Duplicate</button>
							<button class="chip quiet" aria-label={`Save ${boardTitleFallback(entry.title)} to a file`} disabled={filing} onclick={() => saveToFile([entry.id], boardTitleFallback(entry.title), [])}>To file</button>
							{#if confirmDeleteId === entry.id}
								<button class="chip danger" onclick={() => deleteBoard(entry.id)}>Delete for good</button>
								<button class="chip quiet" onclick={() => (confirmDeleteId = null)}>Keep</button>
							{:else}
								<button class="chip quiet" onclick={() => (confirmDeleteId = entry.id)}>Delete</button>
							{/if}
						</li>
					{/each}
				</ul>
				{#if shelfNote}<p class="shelf-note" role="status">{shelfNote}</p>{/if}
				<footer class="shelf-foot">
					<button class="chip strong" onclick={startNewBoard}>Start a new whiteboard</button>
					<button class="chip" disabled={filing} onclick={() => boardFileInput?.click()}>Open a file</button>
					<button class="chip" disabled={filing} title="Every board, picture and saved template, in one file" onclick={backUp}>Back up everything</button>
					<button class="chip" onclick={() => { shelfOpen = false; confirmDeleteId = null; }}>Back to “{boardTitleFallback(board.board.title)}”</button>
				</footer>
			</section>
		</div>
	{/if}

	{#if shortcutsOpen && !playing}
		<div class="shortcuts" data-whiteboard-ui aria-label="Keyboard shortcuts">
			<button class="drawer-close shortcuts-close" aria-label="Close keyboard shortcuts" onclick={toggleShortcuts}>×</button>
			<h3>Moving around</h3>
			<dl>
				<dt>/ ⌘K</dt><dd>find anything</dd>
				<dt>I</dt><dd>details of what's chosen</dd>
				<dt>R / L</dt><dd>arrange / layers</dd>
				<dt>⇧← →</dt><dd>move a card a column along</dd>
				<dt>[ ]</dt><dd>previous / next frame</dd>
				<dt>1–9</dt><dd>jump to a frame</dd>
				<dt>0</dt><dd>fit the whole board</dd>
				<dt>H</dt><dd>home</dd>
				<dt>⌥ ← →</dt><dd>back / forward when nothing is chosen</dd>
				<dt>P</dt><dd>play the journey</dd>
				<dt>M</dt><dd>overview map</dd>
				<dt>?</dt><dd>this list</dd>
				<dt>Space</dt><dd>hold to drag the board</dd>
				<dt>⌘S</dt><dd>save now</dd>
			</dl>
			<h3>Editing</h3>
			<dl>
				<dt>⌘Z</dt><dd>undo</dd>
				<dt>T</dt><dd>add lettering</dd>
				<dt>⌘G / ⇧⌘G</dt><dd>group / ungroup</dd>
				<dt>← ↑ → ↓</dt><dd>nudge; Shift for larger steps</dd>
				<dt>⌥ arrows</dt><dd>resize; Shift for larger steps</dd>
				<dt>⇧⌘Z</dt><dd>redo</dd>
				<dt>⌘D</dt><dd>duplicate what's chosen</dd>
				<dt>⌘A</dt><dd>select everything</dd>
				<dt>⌫</dt><dd>delete what's chosen</dd>
			</dl>
		</div>
	{/if}

	{#if viewOpen && !playing}
		<div class="view-card" data-whiteboard-ui aria-label="How this board looks">
			<header class="view-head">
				<h3>Board appearance</h3>
				<button class="drawer-close" aria-label="Close view options" onclick={() => (viewOpen = false)}>×</button>
			</header>

			<details open class="appearance-group">
				<summary>Starting looks</summary>
			<section>
				<div class="row-buttons">
					<button class="chip look-desk" onclick={() => changeSurface({ patternColor: undefined, atmosphere: 'none', paper: 'paper', color: '#f7f3ec', material: 'smooth', edge: 'none', pattern: 'dots', size: 'regular', depth: 'normal' })}>Desk</button>
					<button class="chip look-stargazer" onclick={() => changeSurface({ patternColor: undefined, atmosphere: 'twilight', paper: 'paper', color: '#e2e7f2', material: 'smooth', edge: 'corners', pattern: 'stars', size: 'wide', depth: 'faint' })}>Stargazer</button>
					<button class="chip look-garden" onclick={() => changeSurface({ patternColor: undefined, atmosphere: 'sunlight', paper: 'paper', color: '#e5eddf', material: 'linen', edge: 'frame', pattern: 'stitches', size: 'wide', depth: 'faint' })}>Garden journal</button>
					<button class="chip look-rainbow" onclick={() => changeSurface({ patternColor: undefined, atmosphere: 'none', size: 'regular', paper: 'rainbow', material: 'smooth', edge: 'none', pattern: 'plain', depth: 'normal' })}>Rainbow</button>
				</div>
				<p class="drawer-note">Choose a starting look, then make it your own below.</p>
			</section>

			</details>
			<details open class="appearance-group">
				<summary>Pattern</summary>
			<section>
				<div class="row-buttons">
					{#each SURFACE_PATTERNS as pattern (pattern)}
						<button
							class:active={board.surface.pattern === pattern}
							class="chip"
							onclick={() => changeSurface({ pattern })}
						>{pattern}</button>
					{/each}
				</div>
			</section>

			<section>
				<label class="view-toggle">Pattern color <input type="color" aria-label="Pattern color" disabled={board.surface.pattern === 'plain'} value={board.surface.patternColor ?? '#67564b'} onchange={(event) => changeSurface({ patternColor: event.currentTarget.value })} /></label>
				<button class="chip quiet" disabled={!board.surface.patternColor} onclick={() => changeSurface({ patternColor: undefined })}>Reset pattern color</button>
			</section>

			<section>
				<h4>Size</h4>
				<div class="row-buttons">
					{#each SURFACE_SIZES as size (size)}
						<button
							class:active={board.surface.size === size}
							class="chip"
							disabled={board.surface.pattern === 'plain'}
							onclick={() => changeSurface({ size })}
						>{size}</button>
					{/each}
				</div>
			</section>

			<section>
				<h4>Depth</h4>
				<div class="row-buttons">
					{#each SURFACE_DEPTHS as depth (depth)}
						<button
							class:active={board.surface.depth === depth}
							class="chip"
							disabled={board.surface.pattern === 'plain' && board.surface.paper !== 'rainbow'}
							onclick={() => changeSurface({ depth })}
						>{depth}</button>
					{/each}
				</div>
			</section>

			</details>
			<details open class="appearance-group">
				<summary>Paper and edges</summary>
			<section>
				<h4>Paper</h4>
				<div class="row-buttons">
					{#each SURFACE_PAPERS as paper (paper)}
						<button
							class:active={board.surface.paper === paper}
							class="chip paper-chip paper-{paper}"
							onclick={() => changeSurface({ paper })}
						>{paper}</button>
					{/each}
				</div>
				{#if board.surface.paper === 'paper'}
					<label class="view-toggle">Paper color <input type="color" aria-label="Paper color" value={board.surface.color ?? '#f7f3ec'} onchange={(event) => changeSurface({ color: event.currentTarget.value })} /></label>
				{/if}
				<p class="drawer-note">Saved with this whiteboard, not this device.</p>
			</section>

			<section>
				<h4>Material</h4>
				<div class="row-buttons">
					{#each SURFACE_MATERIALS as material (material)}
						<button class="chip" class:active={(board.surface.material ?? 'smooth') === material} onclick={() => changeSurface({ material })}>{material}</button>
					{/each}
				</div>
			</section>
			<section>
				<h4>Edges</h4>
				<div class="row-buttons">
					{#each SURFACE_EDGES as edge (edge)}
						<button class="chip" class:active={(board.surface.edge ?? 'none') === edge} onclick={() => changeSurface({ edge })}>{edge}</button>
					{/each}
				</div>
			</section>

			</details>
			<details class="appearance-group">
				<summary>Atmosphere</summary>
			<section>
				<div class="row-buttons">
					{#each SURFACE_ATMOSPHERES as atmosphere (atmosphere)}
						<button class="chip" class:active={(board.surface.atmosphere ?? 'none') === atmosphere} onclick={() => changeSurface({ atmosphere })}>{atmosphere}</button>
					{/each}
				</div>
			</section>

			</details>
			<details class="appearance-group">
				<summary>Add a decoration</summary>
			<section>
				<div class="row-buttons">
					<button class="chip" onclick={() => addDecoration('✦')}>✦ Star</button>
					<button class="chip" onclick={() => addDecoration('❀')}>❀ Flower</button>
					<button class="chip" onclick={() => addDecoration('☾')}>☾ Moon</button>
					<button class="chip" onclick={() => addDecoration('❧')}>❧ Flourish</button>
				</div>
			</section>

			</details>
			<details class="appearance-group">
				<summary>Placing new things</summary>
			<section class="placement-options">
				<label class="view-select">Where new things go
					<select value={placementSettings(view).mode} onchange={(event) => setView({ place: (event.currentTarget as HTMLSelectElement).value as PlaceMode })}>
						<option value="below">In a column under the last one</option>
						<option value="flow">Flowing across, then down</option>
						<option value="center">Middle of the screen</option>
					</select>
				</label>
				<label class="view-select">Space between
					<select value={placementSettings(view).gap} onchange={(event) => setView({ gap: (event.currentTarget as HTMLSelectElement).value as PlaceGap })}>
						<option value="tight">Tight</option>
						<option value="normal">Normal</option>
						<option value="roomy">Roomy</option>
					</select>
				</label>
				<label class="view-select">Keep arranging
					<select value={String(placementSettings(view).keep)} onchange={(event) => { const value = (event.currentTarget as HTMLSelectElement).value; setView({ keep: (value === 'moved' ? 'moved' : Number(value)) as PlaceKeep }); }}>
						{#each PLACE_KEEPS as keep (keep)}<option value={String(keep)}>{keep === 'moved' ? 'Until the last one is moved' : `For ${keep} seconds`}</option>{/each}
					</select>
				</label>
				<label class="view-select">Grid
					<select value={String(placementSettings(view).grid)} onchange={(event) => setView({ grid: Number((event.currentTarget as HTMLSelectElement).value) })}>
						{#each GRID_SIZES as size (size)}<option value={String(size)}>{size === 0 ? 'Off' : `${size} — snap and show`}</option>{/each}
					</select>
				</label>
			</section>
			</details>
			<details class="appearance-group">
				<summary>View options</summary>
			<section>
				<label class="view-toggle">
					<input
						type="checkbox"
						checked={view.restChrome}
						onchange={(event) => setView({ restChrome: (event.currentTarget as HTMLInputElement).checked })}
					/>
					let the edges rest
				</label>
				<label class="view-toggle">
					<input
						type="checkbox"
						checked={view.minimapOn}
						onchange={(event) => setView({ minimapOn: (event.currentTarget as HTMLInputElement).checked })}
					/>
					overview map<small>M</small>
				</label>
				<div class="row-buttons">
					<button class="chip quiet" onclick={toggleShortcuts}>Keyboard shortcuts<small>?</small></button>
				</div>
			</section>
			</details>
		</div>
	{/if}

	<div class:hidden={playing} class="tool-dock" data-whiteboard-ui aria-label="Whiteboard tools">
		<button class="tool-button" aria-label="Add slip" title="Slip" onclick={addSlipFromDock}><span aria-hidden="true">▱</span>Slip</button>
		<button class="tool-button" aria-label="Add card" title="Card" onclick={addCardFromDock}><span aria-hidden="true">□</span>Card</button>
		<button class="tool-button" aria-label="Add lettering" title="Lettering (T)" onclick={addLettering}><span aria-hidden="true">T</span>Text</button>
		<button class="tool-button" aria-label="Add image" title="Image" onclick={() => imageInput?.click()}><span aria-hidden="true">▧</span>Image</button>
		<button class:active={tool === 'frame'} class="tool-button" aria-pressed={tool === 'frame'} title="Draw a frame" onclick={() => { tool = tool === 'frame' ? 'select' : 'frame'; connectorSourceId = null; notice = tool === 'frame' ? 'Drag a region for a frame.' : ''; }}><span aria-hidden="true">▢</span>Frame</button>
		<button class="tool-button" aria-label="Add stack" title="Stack" onclick={addStackFromDock}><span aria-hidden="true">▤</span>Stack</button>
		<button class="tool-button" aria-label="Add a way through to another board" title="Portal" onclick={addPortalFromDock}><span aria-hidden="true">◫</span>Portal</button>
		<button class:active={tool === 'line'} class="tool-button" aria-pressed={tool === 'line'} title="Connect two ideas" onclick={() => { tool = tool === 'line' ? 'select' : 'line'; connectorSourceId = null; notice = tool === 'line' ? 'Choose the first idea.' : ''; }}><span aria-hidden="true">⟶</span>Line</button>
	</div>

	<div class:hidden={playing} class="camera-controls" data-whiteboard-ui aria-label="Camera controls">
		<button aria-label="Zoom in" title="Zoom in" onclick={() => changeZoom(1.2)}>+</button>
		<button aria-label="Zoom out" title="Zoom out" onclick={() => changeZoom(1 / 1.2)}>−</button>
		<button class="home-button" aria-label="Fit board in view" title="Fit the whole board (0)" onclick={fitBoard}>⌾</button>
		<button
			class:active={viewOpen}
			class="view-button"
			aria-expanded={viewOpen}
			aria-label="Board appearance"
			title="Board appearance and view options"
			onclick={toggleViewPanel}
		>◍ Board style</button>
		<span>{zoomLabel()}</span>
	</div>

	{#if notice && !playing}
		<p class="notice" data-whiteboard-ui out:fade={{ duration: 180 }}>
			{notice}
			{#if notice === inboxNotice && findInbox(board)}
				<button class="notice-go" onclick={showInbox}>show me</button>
			{/if}
		</p>
	{/if}
	{#if playing}
		<!-- nothing: the board is being presented, not edited -->
	{:else if tool === 'frame'}
		<p class="mode-note" data-whiteboard-ui>drag to make a frame</p>
	{:else if tool === 'line' && connectorSourceId}
		<p class="mode-note" data-whiteboard-ui>choose the other end</p>
	{/if}

	{#if templating && !playing}
		{#key templating.key}
			<TemplateWizard {board} text={templating.text} copyText={templating.copyText} saving={templating.saving} {kits}
				add={addTemplate} revise={reviseFromTemplate} use={useKit} save={saveKit} rename={renameKit} remove={removeKit} close={closeTemplate} />
		{/key}
	{/if}

	<div class="veil" class:up={veil === 1} aria-hidden="true"></div>

	<input bind:this={imageInput} class="image-input" type="file" accept="image/*" multiple onchange={handleImageInput} />
	<input bind:this={boardFileInput} class="image-input" type="file" aria-label="Board file" accept=".json,application/json" onchange={handleBoardFileInput} />
</main>

{#if localContext}
	<ContextMenu label={localContext.label} detail={localContext.detail} items={localContext.items} x={localContext.x} y={localContext.y} onRun={runLocalContext} onClose={closeLocalContext} />
{/if}

{#if editingImage && imageUrls[editingImage.assetId]}
	{#key editingImage.id}
		<ImageEditor item={editingImage} source={imageUrls[editingImage.assetId]} apply={applyImageEdits} cancel={() => editingImageId = null} />
	{/key}
{/if}

<style>
	:global(:root) {
		font-family: var(--font-body, 'DM Sans', ui-sans-serif, system-ui, sans-serif);
		color: #403b38;
		background: #f7f3ec;
	}

	.whiteboard {
		--ink: #403b38;
		--muted: #8e8580;
		--paper: #f7f3ec;
		--surface: rgba(255, 253, 248, 0.82);
		--rule: rgba(90, 75, 67, 0.16);
		--accent: #a76670;
		position: fixed;
		inset: 0;
		/*
		 * `clip` rather than `hidden`: the canvas must not be a scroll
		 * container. With `hidden` it still scrolls programmatically, so
		 * anything that puts an element in view — a browser focusing a field
		 * in a panel — could drag the whole board and every bar on it
		 * sideways by however far the content overflows.
		 */
		overflow: clip;
		isolation: isolate;
		user-select: none;
		touch-action: none;
		/* Paper and pattern are both `surface.ts`'s to write: the colour wash
		   arrives as this element's inline style, the pattern as the layer
		   below. Only the vignette and the drop hint are still CSS's own. */
		background-color: var(--paper);
		cursor: default;
	}

	/*
	 * The pattern, one tile wider than the window on every side. Panning moves
	 * it with a transform — a composited shift of a few pixels — rather than by
	 * repainting a full-screen background every frame; only a change of zoom
	 * redraws the tile itself.
	 */
	.surface-atmosphere, .surface-material, .surface-edge, .surface-grid { position: absolute; inset: 0; pointer-events: none; }
	.surface-grid { background-image: linear-gradient(to right, rgba(98, 80, 70, .09) 1px, transparent 1px), linear-gradient(to bottom, rgba(98, 80, 70, .09) 1px, transparent 1px); }
	.surface-atmosphere.atmosphere-sunlight { background: radial-gradient(ellipse at 12% 4%, rgba(255, 224, 157, .35), transparent 55%); }
	.surface-atmosphere.atmosphere-twilight { background: radial-gradient(ellipse at 85% 8%, rgba(160, 164, 218, .28), transparent 60%); }
	.surface-material.material-linen { background-image: repeating-linear-gradient(0deg, transparent 0 3px, rgba(100, 79, 67, .035) 4px), repeating-linear-gradient(90deg, transparent 0 3px, rgba(100, 79, 67, .035) 4px); }
	.surface-material.material-parchment { background-image: radial-gradient(ellipse at 15% 20%, rgba(168, 127, 82, .10), transparent 38%), radial-gradient(ellipse at 80% 75%, rgba(168, 127, 82, .09), transparent 42%); }
	.surface-edge { z-index: 0; }
	.surface-edge.edge-frame { inset: 14px; border: 1px solid rgba(122, 91, 83, .25); border-radius: 16px; box-shadow: inset 0 0 0 4px rgba(255, 253, 248, .22); }
	.surface-edge.edge-corners { inset: 18px; background: linear-gradient(90deg, #9b7770 1px, transparent 1px) 0 0 / 28px 28px no-repeat, linear-gradient(#9b7770 1px, transparent 1px) 0 0 / 28px 28px no-repeat, linear-gradient(270deg, #9b7770 1px, transparent 1px) 100% 100% / 28px 28px no-repeat, linear-gradient(0deg, #9b7770 1px, transparent 1px) 100% 100% / 28px 28px no-repeat; opacity: .45; }
	.surface-weave {
		position: absolute;
		inset: -96px;
		z-index: 0;
		pointer-events: none;
	}

	.whiteboard::after {
		content: '';
		position: absolute;
		inset: 0;
		pointer-events: none;
		background: radial-gradient(ellipse at center, transparent 55%, rgba(104, 79, 65, 0.08));
		z-index: 50;
	}

	.whiteboard.space-panning,
	.whiteboard.space-panning * { cursor: grab !important; }

	.whiteboard.space-panning:active,
	.whiteboard.space-panning:active * { cursor: grabbing !important; }

	.whiteboard.file-dragging::before {
		content: 'drop images, files or a link';
		position: absolute;
		inset: 18px;
		z-index: 60;
		display: grid;
		place-items: center;
		border: 1.5px dashed rgba(167, 102, 112, 0.6);
		border-radius: 18px;
		background: rgba(255, 252, 247, 0.6);
		color: #7e5159;
		font-family: var(--font-display, Georgia, serif);
		font-size: 1.2rem;
		letter-spacing: 0.02em;
		pointer-events: none;
	}

	.world {
		position: absolute;
		left: 0;
		top: 0;
		width: 1px;
		height: 1px;
		transform-origin: 0 0;
		will-change: transform;
		pointer-events: none;
	}

	.connector-layer {
		position: absolute;
		left: 0;
		top: 0;
		overflow: visible;
		pointer-events: none;
	}

	.connector-layer marker path { fill: #9e7a73; }

	.connector-path {
		fill: none;
		stroke: rgba(139, 111, 103, 0.68);
		stroke-width: 2.25;
		stroke-linecap: round;
		pointer-events: none;
		transition: stroke 140ms ease, stroke-width 140ms ease;
	}

	/* Same six ink tones the label chips already read their text in — a
	   connector's line is a mark, not a fill, so it wants that weight rather
	   than the paler tint used for a card or frame's background. */
	.connector-path.tint-peach { stroke: #7d5340; }
	.connector-path.tint-lavender { stroke: #5d4d7d; }
	.connector-path.tint-aqua { stroke: #3d6d69; }
	.connector-path.tint-gold { stroke: #7a5f26; }
	.connector-path.tint-rose { stroke: #86495a; }
	.connector-path.tint-sage { stroke: #4d6b45; }

	.connector-hit-area {
		fill: none;
		stroke: transparent;
		stroke-width: 15px;
		vector-effect: non-scaling-stroke;
		pointer-events: stroke;
		cursor: pointer;
	}

	.connector-hit-area.locked { pointer-events: none; }
	.connector-path:hover,
	.connector-path.selected-line { stroke: var(--accent); stroke-width: 3.4; }

	.connector-label {
		font-family: var(--font-body, 'DM Sans', ui-sans-serif, system-ui, sans-serif);
		font-size: 11px;
		fill: #6d5c56;
		paint-order: stroke;
		stroke: var(--paper);
		stroke-width: 3px;
		stroke-linejoin: round;
		pointer-events: none;
		user-select: none;
	}

	.board-item {
		position: absolute;
		pointer-events: auto;
		outline: none;
	}
	.board-item[style*="--object-ink:"] :is(.card-title, .card-body, .slip-text, .frame-title, .frame-label input, .stack-header input, .portal-title, .card-kind, .source-chip) { color: var(--object-ink); }
	.board-item[style*="--object-ink:"] :is(.card-title, .card-body, .slip-text)::placeholder { color: var(--object-ink); opacity: .55; }
	.appearance-button { display: grid; place-items: center; width: 44px; height: 44px; padding: 0; border: 0; border-radius: 10px; background: transparent; color: #85515d; cursor: pointer; }
	.appearance-button:hover { background: #f3e7df; }
	.appearance-button:focus-visible { outline: 2px solid #a66670; outline-offset: 3px; }
	.selection-tools { position: absolute; z-index: 90; display: flex; gap: 4px; width: 100px; height: 52px; box-sizing: border-box; padding: 3px; border: 1px solid #d9ccc0; border-radius: 14px; background: #fffdf7; box-shadow: 0 4px 16px #49362e1c; transition: opacity 100ms ease; }
	.selection-tools.interacting { opacity: 0; pointer-events: none; }
	@media(prefers-reduced-motion: reduce) { .selection-tools { transition: none; } }
	.appearance-button:disabled { opacity: .5; cursor: default; }
	.board-item.locked { pointer-events: none; }
	.rotation-handle { position: absolute; z-index: 20000; width: 26px; height: 26px; margin: -13px 0 0 -13px; border: 1px solid #ba8790; border-radius: 50%; color: #85515d; background: #fffdf7; box-shadow: 0 2px 5px #49362e20; cursor: grab; pointer-events: auto; }
	.rotation-handle:focus-visible { outline: 2px solid #a66670; outline-offset: 3px; }
	.alignment-guide { position: absolute; z-index: 21000; background: #a66670; pointer-events: none; }
	.lettering { padding: 12px; background: transparent; border: 0; border-radius: 0; cursor: move; }
	.lettering[data-backing=label] { background: #fff5dc; border: 1px solid #cabb9f; border-radius: 9px; box-shadow: 0 2px 4px #49362e12; }
	.lettering[data-backing=banner] { background: #e9ced1; border-block: 1px solid #c69ba2; box-shadow: 0 4px 0 #a8757d26; }
	.lettering[data-backing=strip] { background: #fffdf8; border-bottom: 2px solid #d7c6ae; box-shadow: 1px 4px 8px #49362e15; }
	.board-item[data-material=paper] { background-color: #fffdf8; border-radius: 6px; box-shadow: 0 3px 9px #49362e14; }
	.board-item[data-material=index] { background-color: #fffaf0; background-image: repeating-linear-gradient(transparent 0 23px, #a2bacb45 23px 24px); background-position: 0 12px; border-radius: 4px; border-top: 3px solid #cfa3a3; }
	.board-item[data-material=sticky] { background-color: #fff0b5; border-color: #bfa94c33; border-radius: 1px 1px 7px 1px; box-shadow: 2px 6px 6px #49362e1c; }
	.board-item[data-material=torn] { background-color: #fffaf0; border-radius: 2px; border-bottom: 0; box-shadow: 0 4px 6px #49362e16; }
	.material-edge { display: none; }
	.board-item[data-material=torn] .material-edge { display: block; position: absolute; left: 0; right: 0; bottom: -5px; height: 7px; background: var(--object-fill, #fffaf0); clip-path: polygon(0 0, 100% 0, 100% 70%, 96% 42%, 91% 88%, 86% 54%, 80% 95%, 74% 44%, 68% 80%, 61% 48%, 54% 100%, 47% 52%, 40% 85%, 34% 40%, 27% 90%, 21% 50%, 15% 82%, 9% 46%, 4% 90%, 0 55%); pointer-events: none; }
	.board-item[data-material=vellum] { background-color: #fffdf89c; backdrop-filter: blur(2px); border-color: #ffffffaa; box-shadow: 0 2px 6px #49362e0a; }
	.photo-viewport { width: 100%; height: 100%; min-height: 0; }
	.image-card.captioned .photo-viewport { height: calc(100% - 28px); }
	.photo-caption { height: 28px; box-sizing: border-box; margin: 0; padding: 8px 4px 0; text-align: center; color: #604c46; font: 11px/16px var(--font-body, system-ui, sans-serif); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.board-item[style*="--type-family:"] :is(.card-title, .card-body, .slip-text) { font-family: var(--type-family); }
	.board-item[style*="--type-size:"] :is(.card-title, .card-body, .slip-text) { font-size: var(--type-size); }
	.board-item[style*="--type-align:"] :is(.card-title, .card-body, .slip-text) { text-align: var(--type-align); }
	.board-item[style*="--type-weight:"] :is(.card-title, .card-body, .slip-text) { font-weight: var(--type-weight); }
	.board-item[style*="--type-style:"] :is(.card-title, .card-body, .slip-text) { font-style: var(--type-style); }
	.board-item[style*="--type-leading:"] :is(.card-title, .card-body, .slip-text) { line-height: var(--type-leading); }
	.board-item[style*="--type-highlight:"] :is(.card-title, .card-body, .slip-text) { background-image: linear-gradient(transparent 50%, var(--type-highlight) 50% 90%, transparent 90%); background-size: 100% calc(var(--type-size, 14px) * var(--type-leading, 1.4)); }

	.board-item.selected::after {
		content: '';
		position: absolute;
		inset: -5px;
		border: 1.5px solid rgba(167, 102, 112, 0.88);
		border-radius: inherit;
		box-shadow: 0 0 0 3px rgba(167, 102, 112, 0.11);
		pointer-events: none;
	}

	.board-item.dragging { filter: drop-shadow(0 14px 18px rgba(70, 51, 43, 0.18)); }

	.frame {
		min-width: 120px;
		min-height: 100px;
		border: 1px solid rgba(137, 103, 89, 0.28);
		border-radius: 18px;
		background: rgba(245, 209, 186, 0.12);
		box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.45);
		cursor: move;
	}

	/* One palette, six names, shared by frames, labels and the Color property. */
	.frame.tint-lavender { background: rgba(204, 193, 232, 0.18); border-color: rgba(113, 94, 150, 0.28); }
	.frame.tint-aqua { background: rgba(172, 220, 216, 0.18); border-color: rgba(66, 136, 133, 0.26); }
	.frame.tint-gold { background: rgba(236, 215, 166, 0.2); border-color: rgba(161, 124, 51, 0.26); }
	.frame.tint-rose { background: rgba(232, 193, 199, 0.2); border-color: rgba(160, 96, 110, 0.26); }
	.frame.tint-sage { background: rgba(196, 216, 190, 0.2); border-color: rgba(97, 133, 92, 0.26); }

	.frame-label {
		position: absolute;
		left: 16px;
		top: 14px;
		max-width: calc(100% - 32px);
	}

	.frame-title,
	.frame-label input {
		max-width: 100%;
		padding: 3px 8px 4px;
		border: 0;
		border-radius: 7px;
		background: rgba(255, 253, 248, 0.55);
		color: #66534e;
		font-family: var(--font-display, Georgia, serif);
		font-size: 16px;
		font-weight: 600;
		line-height: 1.1;
		letter-spacing: 0.01em;
		outline: none;
	}

	.frame-title:hover { background: rgba(255, 253, 248, 0.82); }
	.frame-label input { width: min(230px, 100%); border: 1px solid rgba(167, 102, 112, 0.5); }

	.frame-corner {
		position: absolute;
		width: 10px;
		height: 10px;
		border-color: rgba(130, 98, 84, 0.48);
		border-style: solid;
	}
	.frame-corner.top-left { left: 8px; top: 8px; border-width: 1px 0 0 1px; border-radius: 4px 0 0; }
	.frame-corner.top-right { right: 8px; top: 8px; border-width: 1px 1px 0 0; border-radius: 0 4px 0 0; }
	.frame-corner.bottom-left { left: 8px; bottom: 8px; border-width: 0 0 1px 1px; border-radius: 0 0 0 4px; }
	.frame-corner.bottom-right { right: 8px; bottom: 8px; border-width: 0 1px 1px 0; border-radius: 0 0 4px 0; }

	.stack {
		container-type: inline-size;
		min-width: 180px;
		min-height: 130px;
		border: 1px solid rgba(89, 73, 67, 0.17);
		border-radius: 16px;
		background: rgba(234, 226, 216, 0.58);
		box-shadow: 0 5px 13px rgba(82, 64, 55, 0.06), inset 0 1px rgba(255,255,255,0.75);
		cursor: move;
		transition: border-color 150ms ease, box-shadow 150ms ease;
	}

	.stack.drop-target { border-color: rgba(167, 102, 112, 0.72); box-shadow: 0 0 0 5px rgba(167, 102, 112, 0.12); }

	.stack-header {
		display: flex;
		align-items: center;
		gap: 7px;
		height: 52px;
		padding: 0 13px;
		border-bottom: 1px solid rgba(89, 73, 67, 0.12);
	}

	.stack-grip { color: #aa9e97; letter-spacing: -3px; font-size: 17px; transform: rotate(90deg); }
	.stack-header input {
		min-width: 0;
		flex: 1;
		border: 0;
		background: transparent;
		color: #4c403c;
		font-family: var(--font-display, Georgia, serif);
		font-weight: 600;
		font-size: 16px;
		outline: none;
	}

	.stack-count { color: #9a8d86; font-size: 12px; min-width: 10px; text-align: right; font-variant-numeric: tabular-nums; }
	@container (max-width: 280px) {
		.stack-header { gap: 5px; }
		.stack-header .stack-mode { display: none; }
	}
	.stack-empty { margin: 22px 14px; color: #a69a93; font-size: 12px; font-style: italic; }

	/*
	 * A stack with a behaviour still looks like a stack in the same place. The
	 * only outward difference is a word in the header and what its cards do.
	 */
	.stack-mode {
		flex: none;
		padding: 2px 6px;
		border-radius: 999px;
		background: rgba(120, 96, 88, 0.1);
		color: #8b7a73;
		font-size: 9px;
		letter-spacing: .07em;
		text-transform: uppercase;
		cursor: help;
	}
	.stack.does-status { border-color: rgba(137, 103, 89, 0.3); }
	.stack.does-status .stack-header { border-bottom-width: 2px; border-bottom-color: rgba(137, 103, 89, 0.22); }
	.stack.does-status .stack-header input { font-size: 14px; letter-spacing: .05em; text-transform: uppercase; }

	.queue-take {
		display: block;
		width: calc(100% - 26px);
		margin: 9px 13px 0;
		padding: 5px 8px;
		border: 1px dashed rgba(120, 96, 88, 0.3);
		border-radius: 9px;
		background: transparent;
		color: #7c6a63;
		font-size: 11px;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
		transition: background 130ms ease, border-color 130ms ease;
	}
	.queue-take:hover { border-color: rgba(167, 102, 112, 0.5); background: rgba(219, 178, 178, 0.22); color: #7c4a53; }

	.tick {
		position: absolute;
		left: 15px;
		top: 13px;
		width: 15px;
		height: 15px;
		display: grid;
		place-items: center;
		border: 1.5px solid rgba(120, 96, 88, 0.34);
		border-radius: 5px;
		background: transparent;
		color: transparent;
		font-size: 10px;
		line-height: 1;
		transition: background 130ms ease, border-color 130ms ease, color 130ms ease;
	}
	.tick:hover { border-color: rgba(120, 96, 88, 0.6); color: rgba(120, 96, 88, 0.35); }
	.tick.on { border-color: rgba(122, 152, 132, 0.85); background: rgba(140, 177, 156, 0.5); color: #40624f; }
	.card.laid-checklist .card-title,
	.card.laid-checklist .card-body { padding-left: 24px; }
	.card.ticked .card-title { color: #9a8d86; text-decoration: line-through; text-decoration-color: rgba(120, 96, 88, 0.4); }
	.card.ticked .card-body { color: #a49790; }

	.queue-badge {
		position: absolute;
		left: 16px;
		top: 7px;
		padding: 1px 6px;
		border-radius: 999px;
		font-size: 8.5px;
		font-weight: 700;
		letter-spacing: .09em;
		text-transform: uppercase;
	}
	.queue-badge.now { background: rgba(219, 178, 178, 0.62); color: #7c4a53; }
	.queue-badge.next { background: rgba(120, 96, 88, 0.11); color: #8b7a73; }
	.card.laid-queue .card-topline { display: none; }
	.card.laid-queue .card-title { margin-top: 11px; }

	/* A gallery tile is the same card, read at a glance. Its box is a fixed size,
	   so unlike a free card it clips rather than spilling over its neighbour. */
	.card.tile { min-width: 0; padding: 11px 12px 10px; overflow: hidden; }
	.card.tile .card-topline,
	.card.tile .card-grip,
	.card.tile .card-kind,
	.card.tile .card-body,
	.card.tile .chip-row { display: none; }
	.card.tile .card-title { margin-top: 0; font-size: 12.5px; line-height: 1.3; }

	.slip {
		padding: 10px 12px;
		border: 1px solid rgba(130, 112, 73, .12);
		border-radius: 4px 7px 6px 3px;
		background: #fff7d9;
		box-shadow: 0 2px 3px rgba(73, 54, 46, .07);
		cursor: move;
	}
	.slip-text {
		display: block; width: 100%; min-height: 28px; padding: 3px 0; border: 0;
		resize: none; overflow: hidden; background: transparent; color: var(--ink);
		font: 14px/22px var(--font-body, ui-sans-serif, sans-serif);
		outline: none; overscroll-behavior: contain;
	}
	.slip-text::placeholder { color: #a59873; }
	.slip:focus-within { border-color: #b8a16c; }
	.slip.in-stack { box-shadow: 0 2px 5px #49362e12; }
	.slip.laid-checklist .slip-text { padding-left: 24px; }
	.slip.ticked .slip-text { text-decoration: line-through; text-decoration-color: #89786c80; }
	.stack-insert-marker { position: absolute; z-index: 21000; pointer-events: none; border-radius: 3px; background: #a66670; box-shadow: 0 0 0 3px #fffdf7b3; }

	.card {
		min-width: 150px;
		min-height: 90px;
		display: flex;
		flex-direction: column;
		padding: 17px 18px 16px;
		border: 1px solid rgba(93, 79, 71, 0.14);
		border-radius: 14px;
		background: rgba(255, 253, 248, 0.96);
		box-shadow: 0 4px 11px rgba(73, 54, 46, 0.1), 0 1px 1px rgba(73, 54, 46, 0.05);
		cursor: move;
		overflow: visible;
	}

	.card.in-stack { box-shadow: 0 3px 8px rgba(73, 54, 46, 0.09); }

	/* Colour is a wash over the card's own paper, never a repaint of it. */
	.card.tint-peach { background: rgba(250, 226, 210, 0.94); }
	.card.tint-lavender { background: rgba(230, 224, 245, 0.94); }
	.card.tint-aqua { background: rgba(214, 238, 235, 0.94); }
	.card.tint-gold { background: rgba(246, 233, 202, 0.94); }
	.card.tint-rose { background: rgba(247, 224, 228, 0.94); }
	.card.tint-sage { background: rgba(224, 237, 219, 0.94); }
	.stack.tint-peach { background: rgba(243, 219, 203, 0.6); }
	.stack.tint-lavender { background: rgba(222, 216, 238, 0.6); }
	.stack.tint-aqua { background: rgba(206, 231, 228, 0.6); }
	.stack.tint-gold { background: rgba(239, 226, 195, 0.6); }
	.stack.tint-rose { background: rgba(240, 217, 221, 0.6); }
	.stack.tint-sage { background: rgba(217, 230, 212, 0.6); }

	/* A search result, said quietly on the board itself. */
	.board-item.found::before {
		content: '';
		position: absolute;
		inset: -7px;
		border: 1.5px solid rgba(180, 132, 84, 0.85);
		border-radius: inherit;
		box-shadow: 0 0 0 4px rgba(206, 163, 106, 0.16);
		pointer-events: none;
		animation: found 1.6s ease-in-out infinite alternate;
	}
	@keyframes found { from { opacity: .55; } to { opacity: 1; } }

	.card-kind {
		margin: 3px 0 0;
		color: #9d857c;
		font-size: 9.5px;
		font-weight: 700;
		letter-spacing: .11em;
		text-transform: uppercase;
	}

	.chip-row {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 4px;
		margin-top: 8px;
		pointer-events: auto;
	}
	.chip-row.inline { margin-top: 0; margin-bottom: 8px; }
	.chip-row.suggestions { margin-top: 9px; margin-bottom: 0; }
	.stack-chips { margin: 9px 13px 0; }
	.image-chips { position: absolute; left: 5px; bottom: 5px; margin: 0; }

	.label-chip {
		max-width: 132px;
		padding: 2px 7px;
		border: 1px solid transparent;
		border-radius: 999px;
		font-size: 10.5px;
		line-height: 1.5;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
		transition: filter 130ms ease, border-color 130ms ease;
	}
	button.label-chip:hover { filter: brightness(0.96); border-color: rgba(90, 70, 60, 0.28); }
	.label-chip.tiny { max-width: 88px; font-size: 9.5px; }
	.label-chip.ghost { background: transparent !important; border-color: rgba(120, 96, 88, 0.24); color: #8b7a73 !important; }
	.label-chip.ghost:hover { border-color: rgba(120, 96, 88, 0.5); color: #5f4f49 !important; }
	.label-chip.removable i { margin-left: 4px; font-style: normal; opacity: .55; }

	.label-chip.tint-peach { background: rgba(246, 214, 192, 0.85); color: #7d5340; }
	.label-chip.tint-lavender { background: rgba(220, 212, 240, 0.85); color: #5d4d7d; }
	.label-chip.tint-aqua { background: rgba(199, 230, 226, 0.85); color: #3d6d69; }
	.label-chip.tint-gold { background: rgba(240, 224, 184, 0.85); color: #7a5f26; }
	.label-chip.tint-rose { background: rgba(243, 210, 216, 0.85); color: #86495a; }
	.label-chip.tint-sage { background: rgba(211, 228, 204, 0.85); color: #4d6b45; }

	.status-chip {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		padding: 2px 7px 2px 5px;
		border-radius: 999px;
		background: rgba(120, 96, 88, 0.08);
		color: #7c6a63;
		font-size: 10.5px;
		line-height: 1.5;
	}
	.status-chip i, .status-pick i { width: 6px; height: 6px; border-radius: 50%; background: #b3a49c; }
	.status-chip.idea i, .status-pick.idea i { background: #c2a25f; }
	.status-chip.open i, .status-pick.open i { background: #8ea9c4; }
	.status-chip.doing i, .status-pick.doing i { background: #cf8d6b; }
	.status-chip.done i, .status-pick.done i { background: #8cb19c; }
	.status-chip.parked i, .status-pick.parked i { background: #b0a6a1; }

	/* A captured link reads as the link it is, not as a mark meaning "there is
	   one". Same row, same room — nothing had to grow to hold it. */
	.source-chip {
		display: inline-flex;
		align-items: center;
		gap: 3px;
		max-width: 150px;
		padding: 2px 7px;
		border: 1px solid rgba(120, 96, 88, 0.2);
		border-radius: 999px;
		color: #8a7a72;
		font-size: 10.5px;
		line-height: 1.5;
		text-decoration: none;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
		transition: border-color 130ms ease, color 130ms ease;
	}
	a.source-chip:hover { border-color: rgba(138, 91, 99, 0.5); color: #6f454c; }
	.source-chip span { font-size: 9px; opacity: .7; }
	.source-chip.plain { border-style: dashed; cursor: help; }

	.chip-add {
		width: 20px;
		height: 18px;
		border-radius: 999px;
		background: rgba(120, 96, 88, 0.09);
		color: #8b7a73;
		font-size: 10px;
		line-height: 1;
		transition: background 130ms ease, color 130ms ease;
	}
	.chip-add:hover { background: rgba(218, 188, 181, 0.55); color: #69434a; }

	.card-topline { position: absolute; left: 18px; top: 9px; width: 29px; height: 2px; background: rgba(189, 139, 119, 0.42); border-radius: 3px; }
	.card-grip { position: absolute; right: 11px; top: 7px; color: rgba(93, 79, 71, 0.38); font-size: 14px; line-height: 1; letter-spacing: -3px; }
	.card-title,
	.card-body {
		width: 100%;
		border: 0;
		background: transparent;
		color: var(--ink);
		outline: none;
		resize: none;
	}

	.card-title {
		margin-top: 4px;
		font-family: var(--font-display, Georgia, serif);
		font-size: 17px;
		font-weight: 600;
		line-height: 1.25;
	}

	.card-title::placeholder { color: #b4a7a0; font-weight: 400; }
	.card-body {
		min-height: 0;
		flex: 1;
		margin-top: 8px;
		font-size: 14px;
		line-height: 1.5;
		font-family: var(--font-body, ui-sans-serif, sans-serif);
	}
	.card-body::placeholder { color: #b4aaa5; }
	.card-body { scrollbar-width: none; overscroll-behavior: contain; }
	.card-body::-webkit-scrollbar { display: none; }

	/*
	 * A doorway. The pane shows the board beyond as shapes — the same projection
	 * the overview map uses — so flying into it lands on the arrangement you were
	 * already looking at.
	 */
	.portal {
		min-width: 150px;
		min-height: 120px;
		display: flex;
		flex-direction: column;
		padding: 8px 8px 0;
		border: 1px solid rgba(93, 79, 71, 0.18);
		border-radius: 16px;
		background: rgba(252, 249, 243, 0.96);
		box-shadow: 0 5px 14px rgba(73, 54, 46, 0.12), inset 0 1px rgba(255,255,255,.9);
		cursor: move;
	}
	.portal::after { border-radius: 16px; }
	.portal.missing { border-style: dashed; border-color: rgba(163, 84, 83, 0.42); background: rgba(250, 244, 241, 0.9); }
	.portal.loops { border-color: rgba(137, 103, 89, 0.42); }

	.portal-pane {
		position: relative;
		flex: 1;
		min-height: 0;
		border-radius: 10px;
		background:
			radial-gradient(ellipse at 50% 120%, rgba(167, 102, 112, 0.09), transparent 62%),
			rgba(120, 96, 88, 0.07);
		box-shadow: inset 0 1px 3px rgba(73, 54, 46, 0.09);
		overflow: hidden;
	}
	.door-mark { position: absolute; border-radius: 2px; background: rgba(120, 96, 88, 0.34); }
	.door-mark.mark-frame { border: 1px solid rgba(137, 103, 89, 0.4); border-radius: 3px; background: rgba(219, 186, 163, 0.28); }
	.door-mark.mark-stack { background: rgba(120, 96, 88, 0.3); }
	.door-mark.mark-image { background: rgba(150, 118, 106, 0.44); }
	.door-mark.mark-portal { border: 1px solid rgba(120, 96, 88, 0.4); background: rgba(252, 249, 243, 0.85); }

	.portal-gone,
	.portal-empty { margin: 0; padding: 0 10px; height: 100%; display: grid; place-content: center; text-align: center; font-size: 11px; font-style: italic; }
	.portal-gone { color: #a45554; }
	.portal-trashed { margin: 0; padding: 8px; color: #8b6d5d; text-align: center; font: 11px/1.4 var(--font-mono); }
	.portal-empty { color: #a89a93; }

	.portal-foot { display: flex; align-items: center; gap: 4px; height: 36px; flex: none; }
	.portal-title {
		flex: 1;
		min-width: 0;
		padding: 3px 4px;
		border: 0;
		background: transparent;
		color: #4c403c;
		font-family: var(--font-display, Georgia, serif);
		font-size: 14px;
		font-weight: 600;
		outline: none;
	}
	.portal-title::placeholder { color: #a89a93; font-weight: 400; }
	.portal-go {
		width: 26px;
		height: 26px;
		flex: none;
		border-radius: 8px;
		background: rgba(219, 178, 178, 0.34);
		color: #7c4a53;
		font-size: 14px;
		line-height: 1;
		transition: background 130ms ease, transform 130ms ease;
	}
	.portal-go:hover { background: rgba(219, 178, 178, 0.62); transform: translateX(1px); }

	/* Rises over the board while going through, in either direction. */
	.veil {
		position: absolute;
		inset: 0;
		z-index: 85;
		background: var(--paper);
		opacity: 0;
		pointer-events: none;
		transition: opacity 260ms ease;
	}
	.veil.up { opacity: 1; }

	.climb-out {
		width: 26px;
		height: 26px;
		flex: none;
		border-radius: 8px;
		background: rgba(219, 178, 178, 0.3);
		color: #7c4a53;
		font-size: 14px;
		line-height: 1;
		transition: background 130ms ease;
	}
	.climb-out:hover { background: rgba(219, 178, 178, 0.58); }
	.crumb.above { color: #8a5b63; }
	.crumb.above:hover { background: rgba(219, 178, 178, 0.32); color: #6f454c; }
	.door-targets { margin-top: 9px; max-height: 168px; overflow-y: auto; }

	.image-card {
		min-width: 120px;
		min-height: 80px;
		border: 5px solid rgba(255, 253, 248, 0.96);
		border-radius: 12px;
		background: #e7dfd7;
		box-shadow: 0 6px 16px rgba(73, 54, 46, 0.15);
		cursor: move;
		overflow: visible;
	}

	.image-card.shaped { background: transparent; border-color: transparent; box-shadow: none; }
	.missing-image { width: 100%; height: 100%; display: grid; place-content: center; gap: 7px; text-align: center; color: #8d817c; background: repeating-linear-gradient(45deg, rgba(255,255,255,.28), rgba(255,255,255,.28) 10px, rgba(209,195,186,.2) 10px, rgba(209,195,186,.2) 20px); border-radius: 7px; }
	.missing-image span { font-size: 28px; color: #b08b83; }
	.missing-image p { margin: 0; font-size: 12px; }

	.resize-handle {
		position: absolute;
		right: -7px;
		bottom: -7px;
		width: 15px;
		height: 15px;
		border: 2px solid #fffaf5;
		border-radius: 50%;
		background: var(--accent);
		box-shadow: 0 1px 4px rgba(77, 55, 47, 0.22);
		cursor: nwse-resize;
		z-index: 5;
	}

	.marquee,
	.frame-draft {
		position: absolute;
		pointer-events: none;
	}
	.marquee { border: 1px solid rgba(167, 102, 112, 0.84); background: rgba(167, 102, 112, 0.1); border-radius: 3px; }
	.frame-draft { border: 1.5px dashed rgba(119, 94, 149, 0.7); border-radius: 16px; background: rgba(204, 193, 232, 0.17); }

	/*
	 * One row across the top rather than three pieces pinned independently:
	 * absolute positioning let the breadcrumb drift over the board controls at
	 * middling widths, and a flex row cannot overlap itself at any width.
	 */
	.trash-bar {
		flex-basis: 100%;
		order: -1;
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 12px;
		padding: 8px 14px;
		border-radius: 10px;
		background: #f7e3dc;
		color: #6f2e24;
		font-size: 13px;
		pointer-events: auto;
	}
	.trash-bar button {
		border: 1px solid #d9b1a4;
		border-radius: 7px;
		background: #fffaf7;
		color: #6f2e24;
		padding: 4px 10px;
		font: inherit;
		cursor: pointer;
	}
	.top-deck {
		position: absolute;
		z-index: 70;
		top: 20px;
		left: 22px;
		right: 22px;
		display: flex;
		flex-wrap: wrap;
		align-items: flex-start;
		justify-content: space-between;
		gap: 9px;
		pointer-events: none;
	}
	.top-deck > * { pointer-events: auto; }
	.topbar {
		display: flex;
		align-items: center;
		gap: 13px;
		min-width: 0;
		padding: 8px 10px 8px 8px;
		border: 1px solid rgba(98, 80, 70, 0.13);
		border-radius: 14px;
		background: rgba(255, 253, 248, 0.72);
		box-shadow: 0 5px 19px rgba(76, 57, 48, 0.08), inset 0 1px rgba(255,255,255,.85);
		backdrop-filter: blur(12px);
	}

	.back-link { display: grid; place-items: center; width: 28px; height: 28px; border-radius: 8px; color: #76645d; text-decoration: none; font-size: 18px; }
	.back-link:hover { background: rgba(224, 210, 200, 0.5); color: #4f403b; }
	.board-name { min-width: 0; display: flex; align-items: baseline; gap: 8px; }
	.board-name span { color: #9c8e86; font-size: 10px; font-weight: 700; letter-spacing: .12em; text-transform: uppercase; }
	.board-name input { min-width: 90px; width: clamp(125px, 18vw, 220px); border: 0; background: transparent; color: #443a36; font-family: var(--font-display, Georgia, serif); font-size: 17px; font-weight: 600; outline: none; }
	.save-status { position: relative; display: flex; align-items: center; gap: 5px; margin: 0 0 0 3px; padding-left: 10px; border-left: 1px solid rgba(98,80,70,.13); color: #92847c; font-size: 11px; white-space: nowrap; }
	.save-status.warning { color: #a45554; }
	/* Saved is the ordinary state, and the ordinary state does not need words:
	   the dot carries it, the title attribute says it, and anything worth
	   reading — saving, recovered, a failure — puts them back. */
	.save-status.settled { padding-left: 8px; }
	.save-status.settled .save-word {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip-path: inset(50%);
		white-space: nowrap;
	}
	.save-dot { width: 5px; height: 5px; border-radius: 50%; background: #8cb19c; }
	.save-dot.working { background: #c49b68; animation: breathe 900ms ease-in-out infinite alternate; }
	@keyframes breathe { to { transform: scale(1.65); opacity: .46; } }

	.tool-dock {
		position: absolute;
		z-index: 70;
		left: 50%;
		bottom: 25px;
		display: flex;
		align-items: center;
		gap: 3px;
		padding: 5px;
		border: 1px solid rgba(98, 80, 70, 0.14);
		border-radius: 15px;
		background: rgba(255,253,248,.8);
		box-shadow: 0 8px 26px rgba(76,57,48,.11), inset 0 1px rgba(255,255,255,.9);
		backdrop-filter: blur(15px);
		transform: translateX(-50%);
	}

	.tool-button { display: inline-flex; align-items: center; gap: 6px; min-height: 35px; padding: 0 10px; border-radius: 10px; background: transparent; color: #695953; font-size: 12px; transition: background 130ms ease, color 130ms ease, transform 130ms ease; }
	.tool-button span { color: #9a7770; font-size: 15px; line-height: 1; }
	.tool-button:hover, .tool-button.active { color: #69434a; background: rgba(218, 188, 181, .37); }
	.tool-button:active { transform: scale(.96); }

	.camera-controls {
		position: absolute;
		z-index: 70;
		right: 22px;
		bottom: 25px;
		display: grid;
		grid-template-columns: repeat(3, 35px) auto auto;
		align-items: center;
		gap: 3px;
		padding: 5px;
		border: 1px solid rgba(98,80,70,.14);
		border-radius: 14px;
		background: rgba(255,253,248,.8);
		box-shadow: 0 8px 26px rgba(76,57,48,.11), inset 0 1px rgba(255,255,255,.9);
		backdrop-filter: blur(15px);
	}

	.camera-controls button { width: 35px; height: 35px; border-radius: 9px; background: transparent; color: #695953; font-size: 18px; transition: background 130ms ease, transform 130ms ease; }
	.camera-controls button:hover { background: rgba(218,188,181,.37); }
	.camera-controls button:active { transform: scale(.94); }
	.camera-controls .home-button { font-size: 20px; }
	.camera-controls .view-button { width: auto; padding: 0 9px; font-size: 12px; white-space: nowrap; }
	.camera-controls button.active { background: rgba(218, 188, 181, 0.52); color: #69434a; }
	.camera-controls span { min-width: 40px; padding-left: 5px; color: #978981; font-size: 11px; font-variant-numeric: tabular-nums; }

	.empty-whisper {
		position: absolute;
		z-index: 2;
		left: 50%;
		top: 48%;
		transform: translate(-50%, -50%);
		width: min(340px, calc(100vw - 60px));
		text-align: center;
		color: #91847d;
		pointer-events: none;
		animation: enter 700ms ease both;
	}
	.empty-mark { display: block; margin-bottom: 14px; color: #c69d93; font-size: 27px; }
	.empty-whisper p { margin: 0; color: #6f5f59; font-family: var(--font-display, Georgia, serif); font-size: 21px; }
	.empty-whisper small { display: block; margin-top: 8px; font-size: 12px; }
	@keyframes enter { from { opacity: 0; transform: translate(-50%, -42%); } to { opacity: 1; transform: translate(-50%, -50%); } }

	.notice,
	.mode-note { position: absolute; z-index: 70; left: 50%; bottom: 80px; margin: 0; padding: 7px 12px; border: 1px solid rgba(98,80,70,.12); border-radius: 999px; background: rgba(255,253,248,.82); box-shadow: 0 5px 15px rgba(76,57,48,.08); color: #77665f; font-size: 12px; transform: translateX(-50%); pointer-events: none; backdrop-filter: blur(10px); }
	.mode-note { color: #73586f; }
	.notice { display: flex; align-items: center; gap: 8px; pointer-events: auto; }
	.notice-go { padding: 2px 8px; border-radius: 999px; background: rgba(219, 178, 178, 0.42); color: #7c4a53; font-size: 11px; }
	.notice-go:hover { background: rgba(219, 178, 178, 0.7); }
	.image-input { position: fixed; width: 1px; height: 1px; opacity: 0; pointer-events: none; }

	/* Chrome steps out of the way while a journey is running. */
	.hidden { opacity: 0; pointer-events: none; transform: translateY(-8px); }
	.topbar, .location-bar, .rail, .tool-dock, .camera-controls, .minimap-shell { transition: opacity 260ms ease, transform 260ms ease; }

	/*
	 * …and while nothing is happening at all. Most of this does not need to be
	 * visible all the time: it settles a few seconds after the pointer does,
	 * and the first movement anywhere brings it back. Pointer events go with
	 * the opacity, so nothing invisible is ever in the way of the board.
	 */
	.chrome-resting .topbar,
	.chrome-resting .location-bar,
	.chrome-resting .rail,
	.chrome-resting .tool-dock,
	.chrome-resting .camera-controls,
	.chrome-resting .minimap-shell {
		opacity: 0;
		pointer-events: none;
	}
	.chrome-resting .topbar,
	.chrome-resting .location-bar,
	.chrome-resting .rail { transform: translateY(-6px); }
	.chrome-resting .camera-controls,
	.chrome-resting .minimap-shell { transform: translateY(8px); }
	.chrome-resting .tool-dock { transform: translate(-50%, 8px); }

	.chip {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		min-height: 27px;
		padding: 0 10px;
		border: 1px solid rgba(98, 80, 70, 0.15);
		border-radius: 9px;
		background: rgba(255, 253, 248, 0.7);
		color: #6b5b55;
		font-size: 11.5px;
		white-space: nowrap;
		transition: background 130ms ease, color 130ms ease, border-color 130ms ease;
	}
	.chip:hover { background: rgba(232, 214, 208, 0.62); color: #4f403b; }
	.chip.strong { border-color: rgba(167, 102, 112, 0.38); background: rgba(219, 178, 178, 0.34); color: #7c4a53; }
	.chip.strong:hover { background: rgba(219, 178, 178, 0.52); }
	.chip.quiet { border-color: transparent; background: transparent; color: #8d7f79; }
	.chip.quiet:hover { background: rgba(224, 210, 200, 0.5); }
	.chip.danger { border-color: rgba(163, 84, 83, 0.4); background: rgba(196, 122, 118, 0.2); color: #8f4a48; }
	.chip.active { background: rgba(218, 188, 181, 0.5); color: #69434a; }
	.chip:disabled { opacity: .42; cursor: default; pointer-events: none; }
	.chip-count { padding: 0 5px; border-radius: 6px; background: rgba(120, 96, 88, 0.13); color: #7b6a63; font-size: 10px; font-variant-numeric: tabular-nums; }

	.board-actions { display: flex; align-items: center; gap: 4px; padding-left: 9px; border-left: 1px solid rgba(98,80,70,.13); }

	.location-bar {
		display: flex;
		align-items: center;
		gap: 8px;
		min-width: 0;
		max-width: 560px;
		padding: 5px 9px 5px 5px;
		border: 1px solid rgba(98, 80, 70, 0.13);
		border-radius: 13px;
		background: rgba(255, 253, 248, 0.72);
		box-shadow: 0 5px 19px rgba(76, 57, 48, 0.08), inset 0 1px rgba(255,255,255,.85);
		backdrop-filter: blur(12px);
	}

	.history-pair,
	.frame-steps { display: flex; gap: 1px; }
	.history-pair button,
	.frame-steps button {
		width: 26px;
		height: 26px;
		border-radius: 8px;
		background: transparent;
		color: #77655e;
		font-size: 16px;
		line-height: 1;
		transition: background 130ms ease, color 130ms ease;
	}
	.frame-steps button { font-size: 11px; }
	.history-pair button:hover:not(:disabled),
	.frame-steps button:hover:not(:disabled) { background: rgba(218, 188, 181, 0.4); color: #5a4741; }
	.history-pair button:disabled,
	.frame-steps button:disabled { color: #c8bcb5; cursor: default; }

	.breadcrumb {
		display: flex;
		align-items: center;
		min-width: 0;
		margin: 0;
		padding: 0;
		list-style: none;
		overflow: hidden;
	}
	.breadcrumb li { display: flex; align-items: center; min-width: 0; }
	.crumb {
		max-width: 190px;
		padding: 3px 6px;
		border-radius: 7px;
		background: transparent;
		color: #7d6c65;
		font-size: 12.5px;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
		transition: background 130ms ease, color 130ms ease;
	}
	.crumb:hover { background: rgba(224, 210, 200, 0.55); color: #4f403b; }
	.crumb.root { font-family: var(--font-display, Georgia, serif); font-weight: 600; color: #5d4c46; }
	.crumb.current { color: #7c4a53; font-weight: 600; }
	.crumb-arrow { color: #b8a9a2; font-size: 12px; }

	.scale-word {
		flex: none;
		padding: 2px 7px;
		border-radius: 999px;
		background: rgba(120, 96, 88, 0.09);
		color: #8b7a73;
		font-size: 10px;
		letter-spacing: 0.06em;
		text-transform: uppercase;
		white-space: nowrap;
	}

	.rail {
		display: flex;
		align-items: center;
		gap: 2px;
		padding: 5px;
		border: 1px solid rgba(98, 80, 70, 0.13);
		border-radius: 13px;
		background: rgba(255, 253, 248, 0.72);
		box-shadow: 0 5px 19px rgba(76, 57, 48, 0.08), inset 0 1px rgba(255,255,255,.85);
		backdrop-filter: blur(12px);
	}
	.rail-button {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		min-height: 30px;
		padding: 0 9px;
		border-radius: 9px;
		background: transparent;
		color: #695953;
		font-size: 11.5px;
		transition: background 130ms ease, color 130ms ease;
	}
	.rail-button span { color: #9a7770; font-size: 13px; line-height: 1; }
	.rail-button:hover,
	.rail-button.active { background: rgba(218, 188, 181, 0.4); color: #69434a; }
	.rail-button.play span { color: #a3646e; }

	.drawer {
		position: absolute;
		z-index: 72;
		top: max(66px, calc(var(--chrome-bottom, 0px) + 10px));
		right: 22px;
		bottom: 96px;
		display: flex;
		flex-direction: column;
		width: min(324px, calc(100vw - 44px));
		border: 1px solid rgba(98, 80, 70, 0.14);
		border-radius: 16px;
		background: rgba(255, 253, 248, 0.93);
		box-shadow: 0 14px 40px rgba(76, 57, 48, 0.16), inset 0 1px rgba(255,255,255,.9);
		backdrop-filter: blur(16px);
		animation: drawer-in 220ms ease both;
	}
	@keyframes drawer-in { from { opacity: 0; transform: translateY(-8px); } }

	.drawer-head { display: flex; align-items: center; justify-content: space-between; padding: 9px 9px 8px 11px; border-bottom: 1px solid rgba(98,80,70,.11); }
	.drawer-tabs { display: flex; gap: 2px; }
	.drawer-tabs button { padding: 5px 10px; border-radius: 8px; background: transparent; color: #877771; font-size: 12px; }
	.drawer-tabs button.active { background: rgba(218, 188, 181, 0.42); color: #69434a; font-weight: 600; }
	.drawer-close { width: 26px; height: 26px; border-radius: 8px; background: transparent; color: #8b7a73; font-size: 18px; line-height: 1; }
	.drawer-close:hover { background: rgba(224, 210, 200, 0.55); }

	.drawer-body { flex: 1; overflow-y: auto; padding: 12px 12px 16px; }
	.drawer-body section + section { margin-top: 18px; padding-top: 15px; border-top: 1px solid rgba(98,80,70,.09); }
	.drawer-body h3 { margin: 0 0 7px; color: #6d5c56; font-family: var(--font-display, Georgia, serif); font-size: 13px; font-weight: 600; }
	.drawer-note { margin: 0 0 9px; color: #94867f; font-size: 11.5px; line-height: 1.5; }
	.drawer-empty { margin: 0 0 10px; padding: 14px; border: 1px dashed rgba(120,96,88,.22); border-radius: 11px; color: #9c8e87; font-size: 11.5px; font-style: italic; text-align: center; }
	.view-select { display: grid; gap: 4px; margin-top: 9px; color: #806e65; font-size: 11px; }
	.view-select select { width: 100%; min-height: 32px; padding: 0 8px; border: 1px solid rgba(98, 80, 70, .2); border-radius: 9px; background: rgba(255, 253, 248, .9); color: #584b44; font: inherit; font-size: 12px; }
	.placement-options { padding-top: 2px; }
	.row-buttons { display: flex; flex-wrap: wrap; align-items: center; gap: 5px; margin-top: 8px; }

	.place-list,
	.stop-list { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 3px; }
	.place-list li,
	.stop-list li { display: flex; align-items: center; gap: 3px; border-radius: 9px; }
	.stop-list li.playing { background: rgba(219, 178, 178, 0.26); }

	.place-name,
	.stop-name {
		flex: 1;
		min-width: 0;
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: 8px;
		padding: 6px 8px;
		border-radius: 8px;
		background: transparent;
		color: #5f4f49;
		font-size: 12.5px;
		text-align: left;
	}
	.place-name span,
	.stop-name span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.place-name small,
	.stop-name small { flex: none; color: #a2948d; font-size: 10px; }
	.place-name:hover,
	.stop-name:hover { background: rgba(224, 210, 200, 0.5); }
	.place-name.current { color: #7c4a53; font-weight: 600; }
	.place-name small.key { padding: 1px 5px; border-radius: 5px; background: rgba(120,96,88,.11); font-variant-numeric: tabular-nums; }

	.place-add,
	.place-edit,
	.place-drop { width: 25px; height: 25px; flex: none; border-radius: 7px; background: transparent; color: #a1928b; font-size: 12px; line-height: 1; transition: background 130ms ease, color 130ms ease; }
	.place-drop { font-size: 16px; }
	.place-add:hover, .place-edit:hover, .place-drop:hover { background: rgba(224, 210, 200, 0.6); color: #6b5952; }
	.place-add.on { background: rgba(219, 178, 178, 0.5); color: #7c4a53; }
	.place-rename,
	.place-input { flex: 1; min-width: 0; padding: 5px 8px; border: 1px solid rgba(167, 102, 112, 0.35); border-radius: 8px; background: rgba(255,255,255,.7); color: #4c403c; font-size: 12px; outline: none; }
	.place-input:focus, .place-rename:focus { border-color: rgba(167, 102, 112, 0.7); }

	.stop-number { width: 18px; flex: none; color: #a89a93; font-size: 10.5px; font-variant-numeric: tabular-nums; text-align: center; }
	.stop-hold { display: flex; align-items: center; gap: 1px; color: #a2948d; font-size: 10px; }
	.stop-hold input { width: 32px; padding: 3px 4px; border: 1px solid rgba(98,80,70,.16); border-radius: 6px; background: rgba(255,255,255,.6); color: #6b5b55; font-size: 11px; text-align: center; outline: none; }
	.stop-move { display: flex; flex-direction: column; gap: 1px; }
	.stop-move button { width: 20px; height: 13px; border-radius: 4px; background: transparent; color: #a89a93; font-size: 9px; line-height: 1; }
	.stop-move button:hover:not(:disabled) { background: rgba(224, 210, 200, 0.6); color: #6b5952; }
	.stop-move button:disabled { color: #d2c7c1; cursor: default; }

	.journey-controls .loop-toggle { display: flex; align-items: center; gap: 6px; margin-top: 11px; color: #8b7d76; font-size: 11.5px; }
	.journey-controls .loop-toggle input { accent-color: #a76670; }

	/* Bottom-left: the one corner the dock, the camera controls and the drawer
	   all leave alone, so the overview never has to fight for it. */
	.minimap-shell {
		position: absolute;
		z-index: 68;
		left: 22px;
		bottom: 25px;
		padding: 5px;
		border: 1px solid rgba(98, 80, 70, 0.13);
		border-radius: 13px;
		background: rgba(255, 253, 248, 0.78);
		box-shadow: 0 8px 26px rgba(76,57,48,.11), inset 0 1px rgba(255,255,255,.9);
		backdrop-filter: blur(15px);
	}
	.minimap { position: relative; border-radius: 9px; background: rgba(120, 96, 88, 0.06); overflow: hidden; cursor: crosshair; }
	.minimap:focus-visible { outline: 2px solid rgba(167, 102, 112, 0.7); outline-offset: 2px; }
	/* Kind classes are prefixed: a bare `.frame` here would be the same selector
	   as a frame on the board, and the two are not the same thing. */
	.map-mark { position: absolute; border-radius: 2px; background: rgba(120, 96, 88, 0.34); }
	.map-mark.mark-frame { border: 1px solid rgba(137, 103, 89, 0.42); border-radius: 4px; background: rgba(219, 186, 163, 0.24); }
	.map-mark.mark-stack { background: rgba(120, 96, 88, 0.26); }
	.map-mark.mark-image { background: rgba(150, 118, 106, 0.44); }
	.map-mark.here { border-color: rgba(167, 102, 112, 0.75); background: rgba(219, 178, 178, 0.42); }
	.map-view { position: absolute; border: 1.5px solid rgba(167, 102, 112, 0.85); border-radius: 3px; background: rgba(167, 102, 112, 0.09); pointer-events: none; }

	.player {
		position: absolute;
		z-index: 80;
		left: 50%;
		bottom: 26px;
		display: flex;
		align-items: center;
		gap: 6px;
		max-width: min(520px, calc(100vw - 40px));
		padding: 6px 8px 6px 6px;
		border: 1px solid rgba(98, 80, 70, 0.15);
		border-radius: 15px;
		background: rgba(255, 253, 248, 0.86);
		box-shadow: 0 10px 32px rgba(76,57,48,.15), inset 0 1px rgba(255,255,255,.9);
		backdrop-filter: blur(16px);
		transform: translateX(-50%);
		animation: player-in 300ms ease both;
	}
	@keyframes player-in { from { opacity: 0; transform: translate(-50%, 14px); } }
	.player button { width: 32px; height: 32px; border-radius: 9px; background: transparent; color: #6b5b55; font-size: 16px; line-height: 1; transition: background 130ms ease; }
	.player button:hover { background: rgba(218, 188, 181, 0.45); }
	.player-play { color: #7c4a53 !important; font-size: 13px !important; background: rgba(219, 178, 178, 0.34) !important; }
	.player-where { display: flex; align-items: baseline; gap: 8px; min-width: 0; margin: 0 4px; padding-left: 9px; border-left: 1px solid rgba(98,80,70,.13); }
	.player-count { flex: none; color: #a2948d; font-size: 10.5px; font-variant-numeric: tabular-nums; }
	.player-label { min-width: 0; color: #5c4b45; font-family: var(--font-display, Georgia, serif); font-size: 14px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.player-exit { width: auto !important; padding: 0 10px; color: #8b7a73 !important; font-size: 11.5px !important; }

	.shelf-backdrop {
		position: absolute;
		inset: 0;
		z-index: 90;
		display: grid;
		place-items: center;
		padding: 22px;
		background: rgba(60, 47, 41, 0.24);
		backdrop-filter: blur(4px);
		animation: fade-in 180ms ease both;
	}
	@keyframes fade-in { from { opacity: 0; } }

	.shelf {
		display: flex;
		flex-direction: column;
		width: min(560px, 100%);
		max-height: min(620px, 100%);
		border: 1px solid rgba(98, 80, 70, 0.16);
		border-radius: 20px;
		background: rgba(255, 253, 248, 0.98);
		box-shadow: 0 24px 60px rgba(58, 42, 35, 0.28);
		animation: shelf-in 240ms ease both;
	}
	@keyframes shelf-in { from { opacity: 0; transform: translateY(12px) scale(.99); } }

	.shelf-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; padding: 20px 20px 14px; border-bottom: 1px solid rgba(98,80,70,.1); }
	.shelf-head h2 { margin: 0; color: #4f403b; font-family: var(--font-display, Georgia, serif); font-size: 20px; font-weight: 600; }
	.shelf-head p { margin: 5px 0 0; color: #92847c; font-size: 12px; }
	.shelf-close { width: 30px; height: 30px; flex: none; border-radius: 9px; background: transparent; color: #8b7a73; font-size: 20px; line-height: 1; }
	.shelf-close:hover { background: rgba(224, 210, 200, 0.55); }

	.shelf-list { flex: 1; margin: 0; padding: 10px; list-style: none; overflow-y: auto; }
	.shelf-list li { display: flex; align-items: center; gap: 4px; padding: 3px; border-radius: 12px; }
	.shelf-list li:hover { background: rgba(238, 228, 220, 0.6); }
	.shelf-list li.open { background: rgba(219, 178, 178, 0.18); }
	.shelf-open { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; padding: 9px 11px; border-radius: 10px; background: transparent; text-align: left; }
	.shelf-open strong { color: #4f403b; font-family: var(--font-display, Georgia, serif); font-size: 15px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.shelf-open small { color: #988a82; font-size: 11px; }
	.shelf-badge { flex: none; padding: 2px 7px; border-radius: 999px; background: rgba(167, 102, 112, 0.16); color: #7c4a53; font-size: 9.5px; letter-spacing: .07em; text-transform: uppercase; }
	.shelf-note { margin: 0; padding: 10px 20px; color: #7c4a53; font-size: 12px; line-height: 1.5; }
	.shelf-foot { display: flex; flex-wrap: wrap; gap: 7px; padding: 14px 20px 18px; border-top: 1px solid rgba(98,80,70,.1); }

	.tab-count { margin-left: 4px; padding: 0 4px; border-radius: 5px; background: rgba(120, 96, 88, 0.16); font-size: 9.5px; font-variant-numeric: tabular-nums; }
	.place-input.wide { width: 100%; }
	.source-link { display: inline-block; margin-top: 7px; color: #8a5b63; font-size: 11px; text-decoration: none; border-bottom: 1px solid rgba(138, 91, 99, .3); }
	.source-link:hover { color: #6f454c; }

	.status-pick { gap: 5px; padding: 0 9px; }
	.status-pick.active { border-color: rgba(167, 102, 112, 0.42); background: rgba(219, 178, 178, 0.34); color: #7c4a53; }

	.swatches { display: flex; flex-wrap: wrap; gap: 6px; }
	.swatch { width: 26px; height: 26px; border: 1.5px solid rgba(98, 80, 70, 0.16); border-radius: 8px; transition: transform 130ms ease, border-color 130ms ease; }
	.swatch:hover { transform: scale(1.08); }
	.swatch.active { border-color: rgba(167, 102, 112, 0.85); box-shadow: 0 0 0 3px rgba(167, 102, 112, 0.14); }
	.swatch.tint-peach { background: rgba(246, 214, 192, 0.95); }
	.swatch.tint-lavender { background: rgba(220, 212, 240, 0.95); }
	.swatch.tint-aqua { background: rgba(199, 230, 226, 0.95); }
	.swatch.tint-gold { background: rgba(240, 224, 184, 0.95); }
	.swatch.tint-rose { background: rgba(243, 210, 216, 0.95); }
	.swatch.tint-sage { background: rgba(211, 228, 204, 0.95); }

	.stamps { display: grid; grid-template-columns: 62px 1fr; gap: 4px 10px; margin: 0; }
	.stamps dt { color: #a2948d; font-size: 10.5px; }
	.stamps dd { margin: 0; color: #6b5b55; font-size: 11.5px; }

	.finder {
		position: absolute;
		z-index: 88;
		left: 50%;
		top: 84px;
		display: flex;
		flex-direction: column;
		width: min(560px, calc(100vw - 44px));
		max-height: calc(100vh - 180px);
		border: 1px solid rgba(98, 80, 70, 0.16);
		border-radius: 16px;
		background: rgba(255, 253, 248, 0.95);
		box-shadow: 0 18px 46px rgba(70, 52, 44, 0.2), inset 0 1px rgba(255,255,255,.9);
		backdrop-filter: blur(18px);
		transform: translateX(-50%);
	}

	.finder-field { display: flex; align-items: center; gap: 7px; padding: 9px 9px 9px 13px; }
	.finder-mark { color: #a4938b; font-size: 16px; line-height: 1; }
	.finder-field input {
		flex: 1;
		min-width: 0;
		border: 0;
		background: transparent;
		color: #4c403c;
		font-family: var(--font-display, Georgia, serif);
		font-size: 16px;
		outline: none;
	}
	.finder-field input::placeholder { color: #b4a7a0; font-family: var(--font-body, sans-serif); font-size: 14px; }
	.finder-close { width: 26px; height: 26px; flex: none; border-radius: 8px; background: transparent; color: #8b7a73; font-size: 18px; line-height: 1; }
	.finder-close:hover { background: rgba(224, 210, 200, 0.55); }

	.finder-results { margin: 0; padding: 4px 6px 6px; list-style: none; overflow-y: auto; border-top: 1px solid rgba(98,80,70,.1); }
	.finder-result {
		width: 100%;
		display: flex;
		align-items: center;
		gap: 9px;
		padding: 7px 9px;
		border-radius: 10px;
		background: transparent;
		text-align: left;
	}
	.finder-result.current { background: rgba(219, 178, 178, 0.28); }
	.finder-kind { flex: none; color: #a4938b; font-size: 12px; }
	.finder-text { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 1px; }
	.finder-text strong { color: #4f403b; font-size: 13px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.finder-text small { color: #988a82; font-size: 11px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.finder-where { flex: none; color: #b0a29b; font-size: 9.5px; letter-spacing: .06em; text-transform: uppercase; }
	.finder-hint { margin: 0; padding: 10px 13px 12px; border-top: 1px solid rgba(98,80,70,.08); color: #a2948d; font-size: 11px; }
	.finder-empty { margin: 0; padding: 16px 13px 18px; border-top: 1px solid rgba(98,80,70,.1); color: #9c8e87; font-size: 12px; font-style: italic; text-align: center; }

	/*
	 * The View card and the shortcuts card share this corner and take turns in
	 * it — two cards stacked here would be exactly the clutter this one exists
	 * to reduce.
	 */
	.view-card {
		position: absolute;
		z-index: 74;
		right: 22px;
		bottom: 76px;
		width: 248px;
		max-height: calc(100dvh - var(--chrome-bottom, 66px) - 96px);
		overflow-y: auto;
		padding: 11px 14px 14px;
		border: 1px solid rgba(98, 80, 70, 0.14);
		border-radius: 14px;
		background: rgba(255, 253, 248, 0.95);
		box-shadow: 0 12px 34px rgba(76,57,48,.15);
		backdrop-filter: blur(14px);
		animation: card-in 180ms ease both;
	}
	@keyframes card-in { from { opacity: 0; transform: translateY(6px); } }
	.view-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 4px; }
	.view-head h3 { margin: 0; color: #5d4c46; font-family: var(--font-display, Georgia, serif); font-size: 14px; font-weight: 600; }
	.view-card .appearance-group { border-top: 1px solid rgba(98,80,70,.1); padding: 8px 0; }
	.view-card .appearance-group summary { cursor: pointer; color: #76635b; font-size: 11px; font-weight: 650; }
	.view-card .appearance-group summary:focus-visible { outline: 2px solid #a66670; outline-offset: 3px; border-radius: 3px; }
	.view-card .appearance-group section:first-of-type { border-top: 0; }
	.view-card section { padding: 9px 0 0; border-top: 1px solid rgba(98,80,70,.08); }
	.view-card section:first-of-type { border-top: 0; }
	.view-card h4 { margin: 0 0 6px; color: #9c8e86; font-size: 9.5px; font-weight: 700; letter-spacing: .12em; text-transform: uppercase; }
	.view-card .row-buttons { gap: 4px; }
	.view-card .look-desk::before, .view-card .look-stargazer::before, .view-card .look-garden::before, .view-card .look-rainbow::before { content: ''; display: inline-block; width: 12px; height: 12px; margin-right: 5px; vertical-align: -2px; border: 1px solid rgba(98,80,70,.2); border-radius: 3px; }
	.view-card .look-desk::before { background: #f7f3ec; }
	.view-card .look-stargazer::before { background: radial-gradient(circle, #968ab6 1px, transparent 2px) 0 0 / 5px 5px, #e2e7f2; }
	.view-card .look-garden::before { background: repeating-linear-gradient(45deg, #cad7c2 0 1px, #e5eddf 1px 4px); }
	.view-card .look-rainbow::before { background: linear-gradient(110deg, #f6b8c0, #f4ecae, #bfe3bd, #b6dcef, #e7bfe4); }
	.view-card .chip { min-height: 25px; padding: 0 9px; font-size: 11px; }
	.view-card .drawer-note { margin-top: 8px; }
	/* The paper choices show what they mean rather than only naming it. */
	.paper-chip::before { content: ''; width: 11px; height: 11px; border: 1px solid rgba(98,80,70,.2); border-radius: 3px; }
	.paper-chip.paper-paper::before { background: #f7f3ec; }
	.paper-chip.paper-rainbow::before {
		background: linear-gradient(105deg, #f6b8c0, #f8d3a8, #f4ecae, #bfe3bd, #b6dcef, #c6c4ef, #e7bfe4);
	}
	.view-toggle { display: flex; align-items: center; gap: 7px; margin-bottom: 5px; color: #6b5b55; font-size: 11.5px; cursor: pointer; }
	.view-toggle input { accent-color: #a76670; }
	.view-toggle small,
	.view-card .chip small { padding: 1px 5px; border-radius: 5px; background: rgba(120,96,88,.11); color: #8b7a73; font-size: 9.5px; }
	.view-toggle small { margin-left: auto; }

	/*
	 * Colour blocking. On rainbow paper the chrome stops being one cream:
	 * every panel takes the band of the spectrum it is standing on, so the
	 * furniture reads as part of the paper rather than as glass laid over it.
	 * The paper runs rose → lilac across the board and the panels follow it —
	 * the topbar in the rose the left edge is washed in, the rail in the lilac
	 * the right edge ends on, the dock in the leaf it sits over.
	 *
	 * Every state inside a block is the same band drawn harder (`--deep-*`),
	 * never the warm rose the whole app used to hover in — that rose on a cool
	 * panel reads as a smudge rather than as a choice. `.chip.strong` is the
	 * exception on purpose: it is the one action colour, and an action should
	 * look the same wherever it is.
	 *
	 * Every rule here is behind `.on-rainbow`, which is the same condition
	 * that puts the `--block-*` properties on the canvas, so the variables can
	 * never be missing where they are read. The board's own material — cards,
	 * frames, stacks, images — is deliberately untouched: the paper and the
	 * furniture are the room, and the room is not what you came to read.
	 */
	.on-rainbow .topbar { background: rgba(var(--block-rose), 0.88); border-color: rgba(var(--deep-rose), 0.72); }
	.on-rainbow .location-bar { background: rgba(var(--block-butter), 0.88); border-color: rgba(var(--deep-butter), 0.72); }
	.on-rainbow .rail { background: rgba(var(--block-lilac), 0.88); border-color: rgba(var(--deep-lilac), 0.72); }
	.on-rainbow .minimap-shell { background: rgba(var(--block-apricot), 0.9); border-color: rgba(var(--deep-apricot), 0.72); }
	.on-rainbow .tool-dock { background: rgba(var(--block-leaf), 0.9); border-color: rgba(var(--deep-leaf), 0.72); }
	.on-rainbow .camera-controls { background: rgba(var(--block-iris), 0.9); border-color: rgba(var(--deep-iris), 0.72); }
	.on-rainbow .drawer { background: rgba(var(--block-sky), 0.96); border-color: rgba(var(--deep-sky), 0.72); }
	.on-rainbow .finder { background: rgba(var(--block-butter), 0.96); border-color: rgba(var(--deep-butter), 0.72); }
	.on-rainbow .view-card { background: rgba(var(--block-lilac), 0.96); border-color: rgba(var(--deep-lilac), 0.72); }
	.on-rainbow .shortcuts { background: rgba(var(--block-iris), 0.96); border-color: rgba(var(--deep-iris), 0.72); }
	.on-rainbow .player { background: rgba(var(--block-leaf), 0.93); border-color: rgba(var(--deep-leaf), 0.72); }
	.on-rainbow .shelf { background: rgba(var(--block-apricot), 0.98); }
	.on-rainbow .notice,
	.on-rainbow .mode-note { background: rgba(var(--block-leaf), 0.9); border-color: rgba(var(--deep-leaf), 0.6); }
	/* The minimap's own field is the board it stands for, so it keeps a paler
	   draw of the block rather than taking the panel's. */
	.on-rainbow .minimap { background: rgba(var(--deep-apricot), 0.34); }

	.on-rainbow .back-link:hover,
	.on-rainbow .topbar .chip:not(.strong):hover,
	.on-rainbow .topbar .chip.active:not(.strong) { background: rgba(var(--deep-rose), 0.6); }
	.on-rainbow .crumb:hover,
	.on-rainbow .history-pair button:hover:not(:disabled),
	.on-rainbow .frame-steps button:hover:not(:disabled) { background: rgba(var(--deep-butter), 0.72); }
	.on-rainbow .scale-word { background: rgba(var(--deep-butter), 0.5); }
	.on-rainbow .rail-button:hover,
	.on-rainbow .rail-button.active { background: rgba(var(--deep-lilac), 0.7); }
	.on-rainbow .tool-button:hover,
	.on-rainbow .tool-button.active { background: rgba(var(--deep-leaf), 0.72); }
	.on-rainbow .camera-controls button:hover,
	.on-rainbow .camera-controls button.active { background: rgba(var(--deep-iris), 0.72); }
	.on-rainbow .drawer .chip:not(.strong):hover,
	.on-rainbow .drawer .chip.active:not(.strong),
	.on-rainbow .drawer-tabs button.active,
	.on-rainbow .place-name:hover { background: rgba(var(--deep-sky), 0.62); }
	.on-rainbow .finder-result:hover,
	.on-rainbow .finder-result.current { background: rgba(var(--deep-butter), 0.6); }
	.on-rainbow .view-card .chip:not(.strong):hover,
	.on-rainbow .view-card .chip.active:not(.strong) { background: rgba(var(--deep-lilac), 0.7); }
	.on-rainbow .shelf-open:hover { background: rgba(var(--deep-apricot), 0.55); }

	/*
	 * The quietest inks step down a shade on a block. A whisper that clears
	 * 5.4:1 on cream falls to 4.0 on the strongest band, and the small
	 * readouts — the crumb, the step arrows, the zoom figure — are exactly
	 * where that matters. `#665650` holds 5:1 against every band at every
	 * depth. The exclusions keep the states that own their colour: a disabled
	 * arrow stays disabled, and the crumb you are standing in keeps the
	 * accent that says so.
	 */
	.on-rainbow .crumb:not(.current):not(.root),
	.on-rainbow .scale-word,
	.on-rainbow .history-pair button:not(:disabled),
	.on-rainbow .frame-steps button:not(:disabled),
	.on-rainbow .camera-controls span { color: #665650; }

	.shortcuts {
		position: absolute;
		z-index: 74;
		right: 22px;
		bottom: 76px;
		width: 232px;
		max-height: calc(100dvh - var(--chrome-bottom, 66px) - 96px);
		overflow-y: auto;
		padding: 13px 15px 15px;
		border: 1px solid rgba(98, 80, 70, 0.14);
		border-radius: 14px;
		background: rgba(255, 253, 248, 0.95);
		box-shadow: 0 12px 34px rgba(76,57,48,.15);
		backdrop-filter: blur(14px);
	}
	.shortcuts-close { position: absolute; top: 8px; right: 9px; }
	.shortcuts h3 { margin: 0 0 9px; color: #6d5c56; font-family: var(--font-display, Georgia, serif); font-size: 13px; font-weight: 600; }
	.shortcuts dl + h3 { margin-top: 14px; }
	.shortcuts dl { display: grid; grid-template-columns: 58px 1fr; gap: 5px 9px; margin: 0; }
	.shortcuts dt { color: #7c6a63; font-size: 10.5px; font-variant-numeric: tabular-nums; }
	.shortcuts dd { margin: 0; color: #948680; font-size: 10.5px; }

	@media (max-width: 1360px) {
		/* The eyebrow is the first thing worth losing to keep the top one row. */
		.board-name span { display: none; }
	}

	@media (max-width: 1240px) {
		/* Centred, the dock runs into the camera controls once the canvas narrows
		   (a window, or HomeSuite's inspector taking a column). From here it is
		   pinned between the left edge and the controls, and scrolls if it must. */
		.tool-dock { left: 22px; right: 307px; width: fit-content; max-width: calc(100% - 329px); overflow-x: auto; scrollbar-width: none; transform: none; }
		.tool-dock::-webkit-scrollbar { display: none; }
		.tool-button { flex: 0 0 auto; }
		.chrome-resting .tool-dock { transform: translateY(8px); }
	}

	@media (max-width: 1120px) {
		/* The breadcrumb drops to its own line before anything has to shrink. */
		.location-bar { order: 3; }
		.topbar { flex: 1 1 auto; }
	}

	@media (max-width: 650px) {
		.shelf-list li { flex-wrap: wrap; justify-content: flex-end; }
		.shelf-open { flex-basis: 100%; }
		.top-deck { left: 12px; right: 12px; top: 12px; gap: 7px; }
		.save-status { display: none; }
		/* The eyebrow is decoration; the title needs every pixel it can have. */
		.board-name { flex: 1 1 auto; }
		.board-name span { display: none; }
		.board-name input { min-width: 0; width: 100%; }
		/* Pinned between the left edge and the camera controls rather than
		   centred, so the two can never land on top of each other. */
		.tool-dock { left: 12px; right: 232px; bottom: 12px; width: auto; max-width: none; overflow-x: auto; transform: none; }
		.tool-button { padding: 0 8px; }
		.tool-button span { display: none; }
		.camera-controls { right: 12px; bottom: 12px; grid-template-columns: repeat(3, 31px) auto; }
		.camera-controls button { width: 31px; height: 31px; }
		.camera-controls span { display: none; }
		.location-bar { max-width: 100%; }
		.crumb { max-width: 118px; }
		.scale-word { display: none; }
		.rail-button { padding: 0 7px; font-size: 0; gap: 0; }
		.rail-button span { font-size: 15px; }
		.drawer { top: 112px; right: 12px; bottom: 66px; width: calc(100vw - 24px); }
		.minimap-shell { display: none; }
		.shortcuts { right: 12px; bottom: 60px; }
		.view-card { right: 12px; bottom: 60px; max-height: calc(100vh - 130px); }
		.board-actions { padding-left: 6px; gap: 3px; }
		.shelf-list li { flex-wrap: wrap; }
	}

	@media (prefers-reduced-motion: reduce) {
		*, *::before, *::after { animation-duration: 1ms !important; transition-duration: 1ms !important; }
	}
</style>


<script lang="ts">
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import { appById, entityHref, primaryDestination } from '@woodles/app-manifest';
	import { subscribePeople } from '@woodles/mycelium';
	import { isHomeSuiteShellMessage, postHomeSuiteFlushed, postHomeSuiteNavigate, postHomeSuitePaletteRequest, postHomeSuiteRenameRequest, postHomeSuiteState, type HomeSuiteSurfaceState, type WoodlesRef } from '@shared/homesuiteBridge';
	import { createHomeSuiteContext, type ContextAction } from '@shared/homesuiteContext';
	import { boardLibrary } from '../../../whiteboard/src/lib/library';
	import FieldDialog from '$lib/FieldDialog.svelte';
	import FindBar from '$lib/FindBar.svelte';
	import OptionCell from '$lib/OptionCell.svelte';
	import NumberCell from '$lib/NumberCell.svelte';
	import { formatNumber, NUMBER_FORMATS, type NumberFormat } from '$lib/numberFormat';
	import { groupKey, groupRecords, queryRecords, type RecordGroup } from '$lib/viewQuery';
	import { chipStyle, OPTION_SHAPES } from '$lib/multiSelect';
	import EmptyBar from '$lib/EmptyBar.svelte';
	import { emptyFieldIds, emptyRecordIds, removeFields, removeRecords } from '$lib/emptiness';
	import ReferenceDialog from '$lib/ReferenceDialog.svelte';
	import TableToolbar from '$lib/TableToolbar.svelte';
	import RecordSheet from '$lib/RecordSheet.svelte';
	import ContextMenu from '@shared/ContextMenu.svelte';
	import InspectorPanel from '@shared/InspectorPanel.svelte';
	import ScrollFrame from '$lib/ScrollFrame.svelte';
	import { HOMESUITE_TRASH_KEY, isHomeSuiteTrashed } from '@shared/homesuiteTrash';
	import { candidatesFor, refreshReferenceSources, shelfSource, type ReferenceCandidate } from '../../../write/src/lib/references.svelte';
	import { mergePulledRows, pullCollectionSources, readStackRows } from '$lib/sourceSync';
	import { findMatches, isSearchableField, matchStats, replaceMatches, type FieldTally, type FindMatch } from '$lib/findReplace';
	import { changeFieldType, clearCells, CONVERTIBLE_TYPES, parseClipboard, pasteGrid, serializeGrid } from '$lib/paste';
	import {
		addField, addRecord, insertRecord, moveRecords, cloneJson, deleteField, duplicateField, duplicateRecord, exportCollections, importCollections,
		isCollection, loadCollections, mirrorStack, setNumberFormat, setSort, setFilters, setGroup, addOption, removeOption, moveOption, cycleOptionTint, optionSwatch, removeRecord, renameField, resizeColumn, saveCollection, setCellValue, setFrozen, setHidden, showAllHidden,
		type Collection, type CollectionField, type FieldType, type FieldValue, type FilterRule, type GroupRule, type SortRule
	} from '$lib/collections';
	import '@shared/homesuiteTheme.css';
	import './data.css';

	let collection = $state<Collection | null>(null);
	let ready = $state(false);
	let saveIssue = $state('');
	let notice = $state('');
	let noticeTimer: ReturnType<typeof setTimeout> | null = null;
	let selectedField = $state('');
	let selectedRecord = $state('');
	let selectedCell = $state<{ recordId: string; fieldId: string } | null>(null);
	/** Rows gathered by a shift-click or shift-drag, in table order; the anchor is where the gesture began. */
	let rangeRecords = $state<string[]>([]);
	/** The record open in the record view, and the field it opened on. */
	let sheet = $state<{ recordId: string; fieldId?: string } | null>(null);
	let dragRecords = $state<string[]>([]);
	let dropAt = $state<{ recordId: string; side: 'before' | 'after' } | null>(null);
	let rangeAnchor = $state('');
	let rangeDragging = $state(false);
	/** How long each row waits before its fill pours in, so a jump fills as a wave from the anchor. */
	let rangeWave = $state<Record<string, number>>({});
	let suppressClick = false;
	let emptyOpen = $state(false);
	let addFieldOpen = $state(false);
	let pickerFor = $state<{ recordId: string; fieldId: string } | null>(null);
	let pickerQuery = $state('');
	let refs = $state<ReferenceCandidate[]>([]);
	let undoStack: Collection[] = [];
	let redoStack: Collection[] = [];
	let saveTimer: ReturnType<typeof setTimeout> | null = null;
	let textBurstTimer: ReturnType<typeof setTimeout> | null = null;
	let lastTextKey = '';
	let dragField = '';
	let heldRecord = $state<Collection['records'][number] | null>(null);
	let viewRequest = $state<{ panel: 'sort' | 'filter' | 'group'; fieldId?: string; at: number } | null>(null);
	let syncBusy = $state(false);
	let pickerLoading = $state(false);
	let sourceStatus = $state('');
	let trashRevision = $state(0);
	let findOpen = $state(false);
	let findQuery = $state('');
	let findReplacement = $state('');
	let findMatchCase = $state(false);
	let findWholeCell = $state(false);
	let findScopeField = $state('');
	let findIndex = $state(0);
	/** The state an empty-replacement Replace all was asked about; any change to it withdraws the question. */
	let findConfirmKey = $state('');
	const context = createHomeSuiteContext();
	const ROW_HEAD_WIDTH = 42;

	function suiteCandidates(): ReferenceCandidate[] {
		return [
			...boardLibrary.list().map((board) => ({ app: 'whiteboard', kind: 'board', id: board.id, text: board.title.trim() || 'Untitled board', hint: 'Whiteboard' })),
			...loadCollections().collections.map((entry) => ({ app: 'data', kind: 'collection', id: entry.id, text: entry.title, hint: 'Data' }))
		];
	}

	/** Owner-backed candidates always come from their current stores. */
	function refreshCandidates(snapshots: ReferenceCandidate[]): void {
		refs = [
			...candidatesFor('#', ''),
			...snapshots.filter((entry) => entry.app !== 'mycelium' && entry.app !== 'thinking-about' && entry.app !== 'write')
		];
	}

	function openDataContext(point: { x: number; y: number }, recordId = selectedRecord, fieldId = selectedField || selectedCell?.fieldId || ''): void {
		if (!collection) return;
		const ownerId = collection.id;
		if (multiRange && rangeSet.has(recordId)) {
			const count = rangeRecords.length;
			const run = (id: string) => { if (collection?.id === ownerId && multiRange) command(id); };
			showContext(point, { label: `${count} records`, detail: 'Shift-click or drag to change the selection' }, [
				{ id: 'view:hide-record', label: `Hide ${count} records`, detail: 'Show them again from the toolbar', group: 'view', run: () => run('view:hide-record') },
				{ id: 'record:delete', label: `Delete ${count} records`, detail: 'Referenced items stay in their apps · undo to restore', group: 'danger', run: () => run('record:delete') }
			]);
			return;
		}
		const record = collection.records.find((entry) => entry.id === recordId);
		const field = collection.fields.find((entry) => entry.id === fieldId);
		const reselect = () => { if (record && field) selectCell(record.id, field.id); else if (record) selectRecord(record.id); else if (field) selectField(field.id); };
		reselect();
		const run = (id: string) => {
			if (collection?.id !== ownerId) return;
			if (record && !collection.records.some((entry) => entry.id === record.id)) return;
			if (field && !collection.fields.some((entry) => entry.id === field.id)) return;
			reselect();
			command(id);
		};
		const actions: ContextAction[] = [];
		let ref = record?.sourceRef;
		let detail = record ? (record.sourceRef ? 'Reference in this collection · local notes stay here' : 'Record in this collection · undoable edits') : field ? `${field.primary ? 'Primary · ' : ''}${field.sourceKey ? 'Synced · ' : ''}${field.type} field` : 'Collection';
		if (record) {
			if (field?.type === 'relation' && !field.sourceKey) {
				const value = record.values[field.id];
				if (isRef(value)) ref = value;
				actions.push({ id: 'relation:choose', label: isRef(value) ? 'Change reference…' : 'Choose reference…', group: 'edit', run: () => {
					if (collection?.id === ownerId && collection.records.some((entry) => entry.id === record.id)) openRelationPicker(record.id, field.id);
				} });
				if (isRef(value)) {
					detail = `Reference in ${field.name} · ${primaryLabel(record)}`;
					actions.push({ id: 'relation:remove', label: 'Remove reference', group: 'danger', run: () => run('relation:remove') });
				}
			}
			actions.push(...viewActions(record, field));
			actions.push({ id: 'record:open', label: 'Open record', detail: 'Every field, with room for long text · ⇧↵', group: 'edit', run: () => openRecord(record.id, field?.id) });
			actions.push({ id: 'record:insert-above', label: 'Insert record above', enabled: canReorder, detail: canReorder ? undefined : 'Clear the sort first', group: 'edit', run: () => run('record:insert-above') });
			actions.push({ id: 'record:insert-below', label: 'Insert record below', enabled: canReorder, detail: canReorder ? undefined : 'Clear the sort first', group: 'edit', run: () => run('record:insert-below') });
			actions.push({ id: 'record:move-up', label: 'Move up', enabled: canReorder, detail: canReorder ? '⌥↑ · or drag its number' : 'Clear the sort first', group: 'edit', run: () => run('record:move-up') });
			actions.push({ id: 'record:move-down', label: 'Move down', enabled: canReorder, detail: canReorder ? '⌥↓' : 'Clear the sort first', group: 'edit', run: () => run('record:move-down') });
			if (!record.sourceRef) actions.push({ id: 'record:duplicate', label: 'Duplicate record', group: 'edit', run: () => run('record:duplicate') });
			actions.push({ id: 'record:delete', label: record.sourceRef ? 'Remove from collection' : 'Delete record', detail: record.sourceRef ? 'Keeps the source item' : 'Undo to restore', group: 'danger', run: () => run('record:delete') });
		} else if (field) {
			actions.push({ id: 'field:new', label: 'Add field…', group: 'edit', run: () => run('field:new') });
			actions.push(...viewActions(undefined, field));
			actions.push({ id: 'field:duplicate', label: 'Duplicate field', detail: field.sourceKey ? 'Copies the values as a local field' : 'Copies every value · undoable', group: 'edit', run: () => run('field:duplicate') });
			actions.push({ id: 'field:delete', label: 'Delete field', enabled: !field.primary, detail: field.primary ? 'The Primary field is required' : 'Removes this column and its values · undoable', group: 'danger', run: () => run('field:delete') });
		} else {
			for (const [id, label] of [['record:new', 'New record'], ['field:new', 'New field…'], ['reference:add', 'Add Woodles reference…'], ['collection:export', 'Export collection'], ['empty:open', 'Find empty rows and fields…']]) actions.push({ id, label, group: 'edit', run: () => run(id) });
			actions.push(...viewActions());
		}
		showContext(point, { label: record ? primaryLabel(record) : field?.name ?? collection.title, detail, ref }, actions);

		/** Freeze and hide verbs for whatever was right-clicked, plus the way back from each. */
		function viewActions(record?: Collection['records'][number], field?: CollectionField): ContextAction[] {
			if (!collection) return [];
			const table = collection.views.table;
			const view: ContextAction[] = [];
			const add = (id: string, label: string, detail?: string, enabled = true) => view.push({ id, label, detail, enabled, group: 'view', run: () => run(id) });
			if (record) {
				const through = collection.records.findIndex((entry) => entry.id === record.id) + 1;
				if ((table.frozenRows ?? 0) !== through) add('view:freeze-rows', 'Freeze up to this row', through === 1 ? 'Keeps it under the header' : `Keeps rows 1–${through} under the header`);
			}
			if (field) {
				const through = table.columnOrder.indexOf(field.id) + 1;
				if ((table.frozenColumns ?? 0) !== through) add('view:freeze-columns', 'Freeze up to this field', through === 1 ? 'Keeps it in view while scrolling' : `Keeps the first ${through} fields in view`);
			}
			if (table.frozenRows) add('view:unfreeze-rows', 'Unfreeze rows');
			if (table.frozenColumns) add('view:unfreeze-columns', 'Unfreeze fields');
			if (record) add('view:hide-record', 'Hide record', 'Show it again from the toolbar or this menu');
			if (field) add('view:hide-field', 'Hide field', field.primary ? 'The Primary field stays visible' : 'Values are kept', !field.primary);
			if (field && !record) {
				add('view:sort-asc', 'Sort ascending', 'Replaces the current sort');
				add('view:sort-desc', 'Sort descending', 'Replaces the current sort');
				add('view:filter-field', 'Filter by this field…');
				if (table.group?.fieldId !== field.id) add('view:group-field', 'Group by this field', table.group ? 'Replaces the current grouping' : 'Gathers records under each value');
			}
			if (table.group) add('view:clear-group', 'Remove grouping');
			if (table.sort?.length) add('view:clear-sort', 'Clear sort', 'Back to the order records were added');
			if (table.filters?.length) add('view:clear-filters', 'Clear filters', 'Shows every unhidden record');
			if (hiddenRecordCount) add('view:show-records', `Show hidden records (${hiddenRecordCount})`);
			if (hiddenFieldCount) add('view:show-fields', `Show hidden fields (${hiddenFieldCount})`);
			return view;
		}
	}

	/**
	 * What a right-click inside the current selection should act on: the whole
	 * selection, not the cell under the pointer. Null outside it.
	 */
	function selectionUnder(target: Element): { recordId: string; fieldId: string } | null {
		const rowId = target.closest<HTMLElement>('tr[data-record]')?.dataset.record ?? '';
		const fieldId = target.closest<HTMLElement>('th[data-field]')?.dataset.field ?? target.closest<HTMLElement>('[data-cell]')?.dataset.cell?.split(':')[1] ?? '';
		if (multiRange && rangeSet.has(rowId)) return { recordId: rowId, fieldId: '' };
		if (selectedField && fieldId === selectedField) return { recordId: '', fieldId: selectedField };
		if (selectedRecord && !selectedCell && rowId === selectedRecord) return { recordId: selectedRecord, fieldId: '' };
		return null;
	}

	function dataContextEvent(event: MouseEvent): void {
		if (!(event.target instanceof Element) || !event.target.closest('.data-table')) return;
		const kept = selectionUnder(event.target);
		if (kept) { event.preventDefault(); openDataContext({ x: event.clientX, y: event.clientY }, kept.recordId, kept.fieldId); return; }
		if (event.target.closest('input, textarea, select, [contenteditable="true"]')) return;
		const row = event.target.closest<HTMLElement>('[data-record]');
		const cell = event.target.closest<HTMLElement>('[data-cell]');
		const head = event.target.closest<HTMLElement>('[data-field]');
		event.preventDefault();
		openDataContext({ x: event.clientX, y: event.clientY }, row?.dataset.record ?? '', head?.dataset.field ?? cell?.dataset.cell?.split(':')[1] ?? '');
	}

	function recordContext(event: MouseEvent, recordId: string): void {
		const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
		openDataContext({ x: rect.left, y: rect.bottom }, recordId, '');
	}

	const collectionId = $derived(page.url.searchParams.get('collection'));
	const homeSuite = $derived(page.url.searchParams.has('homesuite'));
	const orderedFields = $derived.by(() => {
		if (!collection) return [];
		return collection.views.table.columnOrder.map((id) => collection!.fields.find((entry) => entry.id === id)).filter((entry): entry is CollectionField => !!entry);
	});
	const hiddenFieldIds = $derived(new Set(collection?.views.table.hiddenFields ?? []));
	const hiddenRecordIds = $derived(new Set(collection?.views.table.hiddenRecords ?? []));
	const visibleFields = $derived(orderedFields.filter((field) => field.primary || !hiddenFieldIds.has(field.id)));
	const hiddenFieldCount = $derived(orderedFields.length - visibleFields.length);
	/**
	 * Each visible record with its place in the whole Collection, which its row
	 * number shows: unhidden, through the view's filters and sort, frozen rows
	 * first. The record being edited is held as it was, so it stays put.
	 */
	const recordNumbers = $derived(new Map((collection?.records ?? []).map((record, index) => [record.id, index + 1])));
	const queriedRecords = $derived.by(() => {
		if (!collection) return [];
		const table = collection.views.table;
		const shown = queryRecords(collection.records.filter((record) => !hiddenRecordIds.has(record.id)), collection.fields, table, displayText, heldRecord);
		const frozen = table.frozenRows ?? 0;
		const rows = shown.map((record) => ({ record, number: recordNumbers.get(record.id)! }));
		return [...rows.filter(({ number }) => number <= frozen), ...rows.filter(({ number }) => number > frozen)];
	});
	const groupRule = $derived(collection?.views.table.group ?? null);
	const groupField = $derived(groupRule ? collection?.fields.find((entry) => entry.id === groupRule.fieldId) : undefined);
	const collapsedGroups = $derived(new Set(groupRule?.collapsed ?? []));
	/** Frozen rows stay pinned above the groups; the rest gather under the group field's values. */
	const recordGroups = $derived.by((): RecordGroup[] | null => {
		if (!groupRule || !groupField) return null;
		const frozen = collection?.views.table.frozenRows ?? 0;
		return groupRecords(queriedRecords.filter(({ number }) => number > frozen).map(({ record }) => record), groupField, groupRule.direction, displayText, heldRecord);
	});
	/** Each record on screen, in screen order, with its place in the whole Collection, which its row number shows. Rows in a collapsed group are left out. */
	const visibleRecords = $derived.by(() => {
		if (!recordGroups) return queriedRecords;
		const frozen = collection?.views.table.frozenRows ?? 0;
		const open = recordGroups.flatMap((group) => collapsedGroups.has(group.key) ? [] : group.records.map((record) => ({ record, number: recordNumbers.get(record.id)! })));
		return [...queriedRecords.filter(({ number }) => number <= frozen), ...open];
	});
	const rowIndexOf = $derived(new Map(visibleRecords.map(({ record }, index) => [record.id, index])));
	const unhiddenCount = $derived((collection?.records.length ?? 0) - (collection?.records.filter((record) => hiddenRecordIds.has(record.id)).length ?? 0));
	const filtering = $derived(!!collection?.views.table.filters?.length && queriedRecords.length !== unhiddenCount);
	const hiddenFieldList = $derived(orderedFields.filter((entry) => hiddenFieldIds.has(entry.id)).map((entry) => ({ id: entry.id, label: entry.name })));
	const hiddenRecordList = $derived((collection?.records ?? []).filter((record) => hiddenRecordIds.has(record.id)).map((record) => ({ id: record.id, label: primaryLabel(record) })));
	const hiddenRecordCount = $derived((collection?.records.length ?? 0) - unhiddenCount);
	const frozenRecords = $derived(visibleRecords.filter(({ number }) => number <= (collection?.views.table.frozenRows ?? 0)));
	const scrollingRecords = $derived(visibleRecords.filter(({ number }) => number > (collection?.views.table.frozenRows ?? 0)));
	/** Sticky `left` for each frozen field, after the row numbers and the frozen fields before it. */
	const frozenOffsets = $derived.by(() => {
		const offsets = new Map<string, number>();
		if (!collection) return offsets;
		const frozen = new Set(collection.views.table.columnOrder.slice(0, collection.views.table.frozenColumns ?? 0));
		let left = ROW_HEAD_WIDTH;
		for (const field of visibleFields) {
			if (!frozen.has(field.id)) break;
			offsets.set(field.id, left);
			left += collection.views.table.columnWidths[field.id] ?? 160;
		}
		return offsets;
	});
	const lastFrozenField = $derived([...frozenOffsets.keys()].at(-1) ?? '');
	/** Find and replace works on what is showing, so hidden records and fields are never changed. */
	const findScope = $derived({ recordIds: visibleRecords.map(({ record }) => record.id), fieldIds: findScopeField ? [findScopeField] : visibleFields.map((entry) => entry.id) });
	const findFields = $derived(visibleFields.filter(isSearchableField));
	const findOptions = $derived({ matchCase: findMatchCase, wholeCell: findWholeCell });
	const findList = $derived(collection && findOpen ? findMatches(collection, findQuery, findOptions, findScope) : []);
	const findCurrent = $derived(findList.length ? findList[Math.min(findIndex, findList.length - 1)] : null);
	const findOccurrences = $derived(findList.reduce((sum, match) => sum + match.occurrences, 0));
	const findSignature = $derived(JSON.stringify([findQuery, findReplacement, findMatchCase, findWholeCell, findScopeField, findList.length, findOccurrences]));
	const findConfirming = $derived(findOpen && findConfirmKey === findSignature && !!findList.length);
	const findTally = $derived(collection && findConfirming ? matchStats(collection, findList) : []);
	const findHits = $derived(new Set(findList.map((match) => `${match.recordId}:${match.fieldId}`)));
	const rangeSet = $derived(new Set(rangeRecords));
	/** What is empty among what is showing; the striping shows only while the Empty bar is open. */
	const emptyRows = $derived(collection ? emptyRecordIds(collection, visibleRecords.map(({ record }) => record.id)) : []);
	const emptyFields = $derived(collection ? emptyFieldIds(collection, visibleFields.map((entry) => entry.id)) : []);
	const emptyRowSet = $derived(new Set(emptyOpen ? emptyRows : []));
	const emptyFieldSet = $derived(new Set(emptyOpen ? emptyFields : []));
	const multiRange = $derived(rangeRecords.length > 1);
	const activeField = $derived(collection?.fields.find((entry) => entry.id === selectedField) ?? null);
	const activeRecord = $derived(collection?.records.find((entry) => entry.id === selectedRecord) ?? null);
	const candidates = $derived.by(() => {
		const query = pickerQuery.trim().toLowerCase();
		const synced = refs.filter((entry) => (entry.app === 'bestiary' || entry.app === 'marginalia') && (!query || `${entry.text} ${entry.hint ?? ''}`.toLowerCase().includes(query)));
		const suite = suiteCandidates().filter((entry) => !isHomeSuiteTrashed(entry) && (!query || `${entry.text} ${entry.hint}`.toLowerCase().includes(query)));
		return [...candidatesFor('#', pickerQuery), ...suite, ...synced].slice(0, 8);
	});

	function updateLibrary(next: Collection, recordHistory = true): void {
		if (!collection) return;
		if (recordHistory && !isCollection(next)) return;
		if (recordHistory) {
			undoStack = [...undoStack.slice(-49), cloneJson(collection)];
			redoStack = [];
		}
		collection = next;
		if (saveTimer) clearTimeout(saveTimer);
		saveTimer = setTimeout(() => {
			saveTimer = null;
			persist();
			publishState();
		}, 120);
		publishState();
	}

	/** Writes only this Collection; the rest of the library is re-read, never replaced. */
	function persist(): void {
		if (!collection) return;
		const result = saveCollection(collection);
		saveIssue = result.ok ? '' : result.issue?.message ?? 'Could not save this Collection.';
	}

	function replaceCollection(next: Collection): void {
		collection = next;
		persist();
		publishState();
	}

	function flushPendingSave(): void {
		if (!saveTimer) return;
		clearTimeout(saveTimer);
		saveTimer = null;
		persist();
	}

	/** A run of keystrokes into one place is one undo step, not one per key. */
	function recordBurst(key: string): void {
		if (lastTextKey !== key || !textBurstTimer) {
			if (collection) undoStack = [...undoStack.slice(-49), cloneJson(collection)];
			redoStack = [];
		}
		lastTextKey = key;
		if (textBurstTimer) clearTimeout(textBurstTimer);
		textBurstTimer = setTimeout(() => { textBurstTimer = null; lastTextKey = ''; }, 700);
	}

	function setText(recordId: string, fieldId: string, value: string): void {
		recordBurst(`${recordId}:${fieldId}`);
		if (collection) updateLibrary(setCellValue(collection, recordId, fieldId, value), false);
	}

	function setNumber(recordId: string, field: CollectionField, value: number | null): void {
		if (!collection) return;
		selectedCell = { recordId, fieldId: field.id };
		selectedRecord = recordId;
		recordBurst(`${recordId}:${field.id}`);
		updateLibrary(setCellValue(collection, recordId, field.id, value), false);
	}

	function mutateCell(recordId: string, field: CollectionField, value: FieldValue): void {
		if (!collection) return;
		selectedCell = { recordId, fieldId: field.id };
		selectedRecord = recordId;
		updateLibrary(setCellValue(collection, recordId, field.id, value));
	}

	/** A label typed in the option picker becomes a new option, chosen in the same step so one undo takes both back. */
	function createOption(recordId: string, field: CollectionField, label: string): void {
		if (!collection) return;
		const added = addOption(collection, field.id, label);
		if (!added.option) return;
		const current = collection.records.find((entry) => entry.id === recordId)?.values[field.id];
		selectedCell = { recordId, fieldId: field.id };
		selectedRecord = recordId;
		const next = field.type === 'select' ? added.option.id : [...(Array.isArray(current) ? current : []), added.option.id];
		updateLibrary(setCellValue(added.collection, recordId, field.id, next));
	}

	function removeRelation(recordId: string, field: CollectionField): void {
		if (!collection) return;
		updateLibrary(setCellValue(collection, recordId, field.id, null));
	}

	function undo(): void {
		if (!collection || !undoStack.length) return;
		redoStack = [...redoStack, cloneJson(collection)];
		const previous = undoStack.at(-1)!;
		undoStack = undoStack.slice(0, -1);
		replaceCollection(previous);
	}
	function redo(): void {
		if (!collection || !redoStack.length) return;
		undoStack = [...undoStack, cloneJson(collection)];
		const next = redoStack.at(-1)!;
		redoStack = redoStack.slice(0, -1);
		replaceCollection(next);
	}

	/** How a cell reads, for sorting and filtering: option labels, a reference's name, a number as formatted. */
	function displayText(record: Collection['records'][number], field: CollectionField): string {
		const value = record.values[field.id];
		if (field.primary) return record.sourceRef ? (sourceCandidate(record.sourceRef)?.text ?? '') : typeof value === 'string' ? value : '';
		const named = (id: string) => field.config?.options?.find((option) => option.id === id)?.label ?? '';
		switch (field.type) {
			case 'select': return typeof value === 'string' ? named(value) : '';
			case 'multi-select': return Array.isArray(value) ? value.map(named).join(', ') : '';
			case 'relation': return isRef(value) ? referenceLabel(value) : '';
			case 'number': return typeof value === 'number' ? formatNumber(value, field.config?.format) : '';
			case 'checkbox': return value === true ? 'Yes' : '';
			default: return typeof value === 'string' ? value : '';
		}
	}

	/** Keeps the record being worked on where it is, judged as it was when it was picked up. */
	function hold(recordId: string): void {
		if (heldRecord?.id === recordId) return;
		const record = collection?.records.find((entry) => entry.id === recordId);
		heldRecord = record ? cloneJson(record) : null;
	}

	/** Folding a group is a way of looking, not an edit: it saves with the view but leaves undo alone. */
	function applyGroup(rule: GroupRule | null): void {
		if (!collection) return;
		const current = collection.views.table.group;
		const next = setGroup(collection, rule);
		if (rule && current && rule.fieldId === current.fieldId && rule.direction === current.direction) { updateLibrary(next, false); return; }
		setView('group', next);
	}

	function toggleGroup(key: string): void {
		if (!groupRule) return;
		const shut = collapsedGroups.has(key);
		applyGroup({ ...groupRule, collapsed: shut ? (groupRule.collapsed ?? []).filter((entry) => entry !== key) : [...(groupRule.collapsed ?? []), key] });
	}

	/** What a new record takes to land in a group: the group's own value, where the field can hold one. */
	function groupPreset(group: RecordGroup): FieldValue | undefined {
		const field = groupField;
		if (!field || field.sourceKey || (field.type === 'relation' && !field.primary) || !group.key) return undefined;
		if (field.primary) return group.label;
		switch (field.type) {
			case 'checkbox': return group.key === 'checked' ? true : undefined;
			case 'select': return group.key;
			case 'multi-select': return group.key.split('|');
			case 'number': return Number(group.key);
			case 'date': return group.key;
			default: return group.label;
		}
	}

	/** Records keep the order you give them; a sort shows another order, so moving waits until it is cleared. */
	const canReorder = $derived(!collection?.views.table.sort?.length);

	function openRecord(recordId: string, fieldId?: string): void {
		if (!collection?.records.some((entry) => entry.id === recordId)) return;
		hold(recordId);
		selectedRecord = recordId;
		sheet = { recordId, fieldId };
	}

	function stepRecord(by: -1 | 1, fieldId?: string): void {
		if (!sheet) return;
		const at = rowIndexOf.get(sheet.recordId);
		const next = at === undefined ? undefined : visibleRecords[at + by]?.record;
		if (!next) return;
		selectCell(next.id, fieldId ?? sheet.fieldId ?? '');
		if (!fieldId) selectedCell = null;
		sheet = { recordId: next.id, fieldId: fieldId ?? sheet.fieldId };
	}

	function closeRecord(): void {
		const was = sheet;
		sheet = null;
		if (was?.fieldId) requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-cell="${was.recordId}:${was.fieldId}"] :is(input, button)`)?.focus());
	}

	/** Moved records take on the group they land in, when the group field is one they can hold. */
	function joinGroup(next: Collection, ids: readonly string[], neighborId: string): Collection {
		const field = groupField;
		if (!field || field.sourceKey || field.primary || field.type === 'relation') return next;
		const neighbor = next.records.find((entry) => entry.id === neighborId);
		if (!neighbor) return next;
		const key = groupKey(neighbor, field, displayText);
		return ids.reduce((acc, id) => {
			const record = acc.records.find((entry) => entry.id === id);
			return record && groupKey(record, field, displayText) !== key ? setCellValue(acc, id, field.id, cloneJson(neighbor.values[field.id] ?? null)) : acc;
		}, next);
	}

	function placeRecords(ids: string[], targetId: string, side: 'before' | 'after'): boolean {
		if (!collection || !canReorder || !ids.length) return false;
		const moved = joinGroup(moveRecords(collection, ids, targetId, side), ids, targetId);
		if (moved === collection) return false;
		heldRecord = null;
		updateLibrary(moved);
		return true;
	}

	/** Up or down past the next row on screen, so hidden and filtered-out records never make a move look stuck. */
	function moveSelected(by: -1 | 1, fieldId?: string): void {
		if (!collection || !selectedRecord) return;
		if (!canReorder) { say('Records are sorted. Clear the sort to move them by hand.'); return; }
		const ids = multiRange ? rangeRecords : [selectedRecord];
		const places = ids.map((id) => rowIndexOf.get(id)).filter((at): at is number => at !== undefined);
		if (!places.length) return;
		const neighbor = visibleRecords[by < 0 ? Math.min(...places) - 1 : Math.max(...places) + 1]?.record;
		if (!neighbor) return;
		if (placeRecords(ids, neighbor.id, by < 0 ? 'before' : 'after') && fieldId) {
			requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-cell="${selectedRecord}:${fieldId}"] :is(input, button)`)?.focus());
		}
	}

	function insertNear(recordId: string, side: 'before' | 'after'): void {
		if (!collection) return;
		if (!canReorder) { say('Records are sorted, so a new one would not stay where you put it. Clear the sort first.'); return; }
		const before = new Set(collection.records.map((entry) => entry.id));
		let next = insertRecord(collection, recordId, side);
		const fresh = next.records.find((entry) => !before.has(entry.id));
		if (!fresh) return;
		next = joinGroup(next, [fresh.id], recordId);
		heldRecord = next.records.find((entry) => entry.id === fresh.id) ?? null;
		updateLibrary(next);
		const primary = collection.fields.find((entry) => entry.primary)?.id ?? '';
		selectedRecord = fresh.id;
		selectedCell = { recordId: fresh.id, fieldId: primary };
		requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-cell="${fresh.id}:${primary}"] input`)?.focus());
	}

	function startDrag(event: DragEvent, recordId: string): void {
		if (!canReorder) { event.preventDefault(); say('Records are sorted. Clear the sort to drag them into place.'); return; }
		dragRecords = multiRange && rangeSet.has(recordId) ? [...rangeRecords] : [recordId];
		event.dataTransfer?.setData('text/plain', dragRecords.map((id) => primaryLabel(collection!.records.find((entry) => entry.id === id)!)).join('\n'));
		if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move';
	}

	function dragOver(event: DragEvent, recordId: string): void {
		if (!dragRecords.length) return;
		event.preventDefault();
		if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
		const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
		const side = event.clientY < box.top + box.height / 2 ? 'before' : 'after';
		dropAt = dragRecords.includes(recordId) ? null : { recordId, side };
	}

	function dropRecords(event: DragEvent): void {
		event.preventDefault();
		const target = dropAt, ids = dragRecords;
		endDrag();
		if (!target) return;
		if (placeRecords(ids, target.recordId, target.side) && ids.length > 1) say(`Moved ${ids.length} records.`);
	}

	function endDrag(): void { dragRecords = []; dropAt = null; }

	function setView(change: 'sort' | 'filters' | 'group', next: Collection): void {
		if (!collection) return;
		heldRecord = null;
		// Typing a filter's value is one change for undo, not one per key.
		recordBurst(`view:${change}`);
		updateLibrary(next, false);
	}

	function primaryLabel(record: Collection['records'][number]): string {
		if (!collection) return '';
		if (record.sourceRef) {
			const candidate = sourceCandidate(record.sourceRef);
			return candidate?.text ?? 'Unavailable source';
		}
		const primary = collection.fields.find((entry) => entry.primary);
		const value = primary ? record.values[primary.id] : null;
		return typeof value === 'string' && value.trim() ? value : 'Untitled record';
	}

	function sourceCandidate(ref: WoodlesRef): ReferenceCandidate | null {
		if (ref.app === 'whiteboard' || ref.app === 'data') return suiteCandidates().find((entry) => entry.app === ref.app && entry.kind === ref.kind && entry.id === ref.id) ?? null;
		return refs.find((entry) => entry.app === ref.app && entry.kind === ref.kind && entry.id === ref.id) ?? null;
	}

	function referenceLabel(ref: WoodlesRef): string {
		void trashRevision;
		const label = sourceCandidate(ref)?.text ?? 'Unavailable reference';
		return isHomeSuiteTrashed(ref) ? `${label} · in Trash` : label;
	}

	function openSource(ref: WoodlesRef): void {
		// Inside HomeSuite the shell opens it, in place when it is one of its own.
		if (ref.kind !== 'app' && homeSuite && postHomeSuiteNavigate(ref)) return;
		try {
			const href = ref.kind === 'app'
				? primaryDestination(appById[ref.app])
				: entityHref(ref.app, ref.kind, ref.id);
			window.open(href, '_blank', 'noopener');
		} catch { /* A cold reference remains visible. */ }
	}

	function addNewRecord(group?: RecordGroup): void {
		if (!collection) return;
		let next = addRecord(collection);
		const preset = group ? groupPreset(group) : undefined;
		const fresh = next.records.at(-1);
		if (fresh && groupField && preset !== undefined) next = setCellValue(next, fresh.id, groupField.id, preset);
		if (group && collapsedGroups.has(group.key) && groupRule) next = setGroup(next, { ...groupRule, collapsed: groupRule.collapsed?.filter((key) => key !== group.key) });
		// Held before it shows, so a filter can't hide the row you are about to fill in.
		heldRecord = next.records.at(-1) ?? null;
		updateLibrary(next);
		selectedRecord = next.records.at(-1)?.id ?? '';
		selectedCell = selectedRecord ? { recordId: selectedRecord, fieldId: collection.fields.find((entry) => entry.primary)?.id ?? '' } : null;
		// Straight into its first cell, so you can type its name.
		const cell = selectedCell;
		if (cell) requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-cell="${cell.recordId}:${cell.fieldId}"] input`)?.focus());
	}

	function addExternal(candidate: ReferenceCandidate): void {
		if (!collection) return;
		const next = addRecord(collection, { app: candidate.app, kind: candidate.kind, id: candidate.id });
		updateLibrary(next);
		selectedRecord = next.records.at(-1)?.id ?? '';
		pickerFor = null;
	}

	function createField(name: string, type: FieldType, options: string[] = []): void {
		if (!collection) return;
		updateLibrary(addField(collection, name, type, options));
		addFieldOpen = false;
	}

	// ── table interaction, named so the markup below stays readable ──

	function selectField(fieldId: string): void {
		rangeRecords = [];
		selectedField = fieldId;
		selectedRecord = '';
		selectedCell = null;
		publishState();
	}

	function selectRecord(recordId: string): void {
		hold(recordId);
		rangeRecords = [];
		selectedRecord = recordId;
		selectedField = '';
		selectedCell = null;
		publishState();
	}

	function selectCell(recordId: string, fieldId: string): void {
		hold(recordId);
		rangeRecords = [];
		selectedRecord = recordId;
		selectedField = '';
		selectedCell = { recordId, fieldId };
		publishState();
	}

	function dropField(targetId: string): void {
		if (!collection || !dragField || dragField === targetId) return;
		const ids = orderedFields.map((item) => item.id);
		ids.splice(ids.indexOf(dragField), 1);
		ids.splice(ids.indexOf(targetId), 0, dragField);
		updateLibrary({ ...collection, views: { table: { ...collection.views.table, columnOrder: ids } } });
		dragField = '';
	}

	function openFind(): void {
		if (!collection) return;
		// A column selected by its header becomes the scope; clicking elsewhere keeps the last one.
		if (!findOpen && selectedField && findFields.some((entry) => entry.id === selectedField)) findScopeField = selectedField;
		if (findScopeField && !findFields.some((entry) => entry.id === findScopeField)) findScopeField = '';
		findOpen = true;
		requestAnimationFrame(() => document.querySelector<HTMLInputElement>('[data-find-input]')?.select());
	}

	function closeFind(): void {
		findOpen = false;
		findConfirmKey = '';
	}

	/** Moves to a match: selects its cell and brings it into view, leaving focus in the find bar. */
	function revealMatch(match: FindMatch | null | undefined): void {
		if (!match) return;
		selectCell(match.recordId, match.fieldId);
		requestAnimationFrame(() => document.querySelector(`[data-cell="${match.recordId}:${match.fieldId}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' }));
	}

	function findChanged(): void {
		findIndex = 0;
		revealMatch(findList[0]);
	}

	function findStep(direction: 1 | -1): void {
		if (!findList.length) return;
		findIndex = (Math.min(findIndex, findList.length - 1) + direction + findList.length) % findList.length;
		revealMatch(findList[findIndex]);
	}

	/** Replaces the current cell's matches, then moves to the next cell after it. */
	function findReplaceCurrent(): void {
		const current = findCurrent;
		if (!collection || !current) return;
		const result = replaceMatches(collection, findQuery, findReplacement, findOptions, findScope, { recordId: current.recordId, fieldId: current.fieldId });
		if (result.collection === collection) { findStep(1); return; }
		updateLibrary(result.collection);
		const rest = findMatches(result.collection, findQuery, findOptions, findScope);
		const next = rest.findIndex((match) => match.row > current.row || (match.row === current.row && match.col > current.col));
		findIndex = next === -1 ? 0 : next;
		revealMatch(rest[findIndex]);
	}

	/** Replacing with nothing deletes, so that asks first unless `confirmed`. */
	function findReplaceAll(confirmed = false): void {
		if (!collection || !findList.length) return;
		if (!findReplacement && !confirmed) { findConfirmKey = findSignature; return; }
		const query = findQuery;
		const result = replaceMatches(collection, query, findReplacement, findOptions, findScope);
		findConfirmKey = '';
		if (result.collection === collection) { say('Nothing to replace — the replacement is already what is there.'); return; }
		updateLibrary(result.collection);
		findIndex = 0;
		const by = (tally: FieldTally[]) => tally.map((entry) => `${entry.name} ${entry.occurrences}`).join(', ');
		say(`${findReplacement ? 'Replaced' : 'Deleted'} ${result.occurrences} ${result.occurrences === 1 ? 'match' : 'matches'} of “${query}” in ${result.cells} ${result.cells === 1 ? 'cell' : 'cells'}${result.byField.length > 1 ? ` (${by(result.byField)})` : result.byField.length === 1 ? ` in ${result.byField[0].name}` : ''}. Undo restores it.`);
	}

	function openRelationPicker(recordId: string, fieldId: string): void {
		pickerFor = { recordId, fieldId };
		pickerQuery = '';
		selectCell(recordId, fieldId);
	}

	/** A pick either adds a referenced record or sets the Relation it was opened from. */
	function pickCandidate(candidate: ReferenceCandidate): void {
		if (!pickerFor || !collection) return;
		if (pickerFor.recordId === '$new' || pickerFor.recordId === '') { addExternal(candidate); return; }
		const { recordId, fieldId } = pickerFor;
		const field = collection.fields.find((entry) => entry.id === fieldId);
		if (!field || !collection.records.some((entry) => entry.id === recordId)) return;
		mutateCell(recordId, field, { app: candidate.app, kind: candidate.kind, id: candidate.id });
		pickerFor = null;
	}

	function relationSelected(): boolean {
		if (!collection || !selectedCell) return false;
		const field = collection.fields.find((entry) => entry.id === selectedCell?.fieldId);
		return field?.type === 'relation' && isRef(activeRecord?.values[field.id] ?? null);
	}

	/** The arrow a sorted field's header carries, numbered when several fields sort. */
	function sortMark(field: CollectionField): { text: string; title: string } | null {
		const rules = collection?.views.table.sort ?? [];
		const at = rules.findIndex((rule) => rule.fieldId === field.id);
		if (at === -1) return null;
		const many = rules.length > 1;
		return { text: `${rules[at].direction === 'asc' ? '↑' : '↓'}${many ? at + 1 : ''}`, title: `Sorted ${rules[at].direction === 'asc' ? 'ascending' : 'descending'}${many ? `, rule ${at + 1} of ${rules.length}` : ''}` };
	}

	function fieldGlyph(field: CollectionField): string {
		if (field.primary) return '◆';
		return field.type === 'checkbox' ? '□' : field.type === 'relation' ? '↗' : field.type === 'date' ? '◷' : '·';
	}

	function cellLabel(field: CollectionField, record: Collection['records'][number]): string {
		return `${field.name}, ${primaryLabel(record)}`;
	}

	function deleteSelectedField(): void {
		if (!collection || !activeField || activeField.primary) return;
		updateLibrary(deleteField(collection, activeField.id));
		selectedField = '';
	}

	function command(id: string): void {
		if (id === 'record:new') addNewRecord();
		else if (id === 'field:new') { addFieldOpen = true; }
		else if (id === 'record:delete' && collection && multiRange) {
			const count = rangeRecords.length;
			updateLibrary(rangeRecords.reduce((next, recordId) => removeRecord(next, recordId), collection));
			rangeRecords = []; selectedRecord = ''; selectedCell = null;
			say(`Removed ${count} records. Undo restores them.`);
		}
		else if (id === 'record:delete' && collection && selectedRecord) { updateLibrary(removeRecord(collection, selectedRecord)); selectedRecord = ''; }
		else if (id === 'relation:remove' && collection && selectedCell) { const field = collection.fields.find((entry) => entry.id === selectedCell?.fieldId); if (field?.type === 'relation') removeRelation(selectedCell.recordId, field); }
		else if (id === 'record:open' && selectedRecord) openRecord(selectedRecord, selectedCell?.fieldId);
		else if ((id === 'record:insert-above' || id === 'record:insert-below') && selectedRecord) insertNear(selectedRecord, id === 'record:insert-above' ? 'before' : 'after');
		else if ((id === 'record:move-up' || id === 'record:move-down') && selectedRecord) moveSelected(id === 'record:move-up' ? -1 : 1);
		else if (id === 'record:duplicate' && collection && selectedRecord && !multiRange) {
			const at = collection.records.findIndex((entry) => entry.id === selectedRecord);
			const next = duplicateRecord(collection, selectedRecord);
			updateLibrary(next);
			if (at !== -1 && next.records.length > collection.records.length) selectRecord(next.records[at + 1].id);
		}
		else if (id === 'field:duplicate' && collection && activeField) {
			const next = duplicateField(collection, activeField.id);
			updateLibrary(next);
			selectField(next.fields.at(-1)?.id ?? activeField.id);
		}
		else if (id === 'field:delete') deleteSelectedField();
		else if ((id.startsWith('field:option-up:') || id.startsWith('field:option-down:')) && collection && activeField) {
			const up = id.startsWith('field:option-up:');
			updateLibrary(moveOption(collection, activeField.id, id.slice(up ? 'field:option-up:'.length : 'field:option-down:'.length), up ? -1 : 1));
		}
		else if (id.startsWith('field:option-color:') && collection && activeField) updateLibrary(cycleOptionTint(collection, activeField.id, id.slice('field:option-color:'.length)));
		else if (id.startsWith('field:remove-option:') && collection && activeField) {
			const optionId = id.slice('field:remove-option:'.length);
			const option = activeField.config?.options?.find((entry) => entry.id === optionId);
			const removed = removeOption(collection, activeField.id, optionId);
			if (option && removed.collection !== collection) {
				updateLibrary(removed.collection);
				say(`Removed “${option.label}”${removed.cleared ? ` and cleared it from ${removed.cleared} ${removed.cleared === 1 ? 'record' : 'records'}` : ''}. Undo brings it back.`);
			}
		}
		else if (id === 'field:add-option' && collection && activeField) {
			const added = addOption(collection, activeField.id);
			if (added.option) { updateLibrary(added.collection); say(`Added “${added.option.label}” to ${activeField.name}. Rename it in the panel.`); }
		}
		else if (id === 'collection:rename' && collection) {
			// In HomeSuite the name is edited where it is shown, in the shell's title.
			if (homeSuite && postHomeSuiteRenameRequest()) return;
			const title = window.prompt('Collection name', collection.title);
			if (title?.trim()) renameCollection(title);
		}
		else if (id === 'source:open' && activeRecord?.sourceRef) openSource(activeRecord.sourceRef);
		else if (id === 'find:open') openFind();
		else if (id === 'empty:open') { emptyOpen = !emptyOpen; }
		else if (id === 'empty:select-rows') selectEmptyRows();
		else if (id === 'empty:delete-rows' && collection && emptyRows.length) {
			const count = emptyRows.length;
			updateLibrary(removeRecords(collection, emptyRows));
			rangeRecords = []; selectedRecord = ''; selectedCell = null;
			say(`Deleted ${count} empty ${count === 1 ? 'row. Undo restores it.' : 'rows. Undo restores them.'}`);
		}
		else if (id === 'empty:delete-fields' && collection && emptyFields.length) {
			const count = emptyFields.length;
			updateLibrary(removeFields(collection, emptyFields));
			selectedField = ''; selectedCell = null;
			say(`Deleted ${count} empty ${count === 1 ? 'field. Undo restores it.' : 'fields. Undo restores them.'}`);
		}
		else if (id === 'collection:export' && collection) exportCollection(collection);
		else if (id === 'reference:add') { pickerFor = { recordId: '', fieldId: '' }; pickerQuery = ''; void refreshPickerSources(); }
		else if (id === 'source:sync') void syncSources();
		else if (id.startsWith('view:')) viewCommand(id);
	}

	function viewCommand(id: string): void {
		if (!collection) return;
		const fieldId = selectedField || selectedCell?.fieldId || '';
		const recordIndex = collection.records.findIndex((entry) => entry.id === selectedRecord);
		const fieldIndex = collection.views.table.columnOrder.indexOf(fieldId);
		let next = collection;
		if (id === 'view:freeze-rows' && recordIndex !== -1) next = setFrozen(collection, 'rows', recordIndex + 1);
		else if (id === 'view:freeze-columns' && fieldIndex !== -1) next = setFrozen(collection, 'columns', fieldIndex + 1);
		else if (id === 'view:unfreeze-rows') next = setFrozen(collection, 'rows', 0);
		else if (id === 'view:unfreeze-columns') next = setFrozen(collection, 'columns', 0);
		else if (id === 'view:hide-record' && multiRange) next = rangeRecords.reduce((acc, recordId) => setHidden(acc, 'rows', recordId, true), collection);
		else if (id === 'view:hide-record' && selectedRecord) next = setHidden(collection, 'rows', selectedRecord, true);
		else if (id === 'view:hide-field' && fieldId) next = setHidden(collection, 'columns', fieldId, true);
		else if (id === 'view:show-records') next = showAllHidden(collection, 'rows');
		else if (id === 'view:show-fields') next = showAllHidden(collection, 'columns');
		else if ((id === 'view:sort-asc' || id === 'view:sort-desc') && fieldId) next = setSort(collection, [{ fieldId, direction: id === 'view:sort-asc' ? 'asc' : 'desc' }]);
		else if (id === 'view:clear-sort') next = setSort(collection, []);
		else if (id === 'view:clear-filters') next = setFilters(collection, []);
		else if (id === 'view:filter-field' && fieldId) { viewRequest = { panel: 'filter', fieldId, at: Date.now() }; return; }
		else if (id === 'view:group-field' && fieldId) next = setGroup(collection, { fieldId, direction: 'asc' });
		else if (id === 'view:clear-group') next = setGroup(collection, null);
		else if (id.startsWith('view:show-field:')) next = setHidden(collection, 'columns', id.slice('view:show-field:'.length), false);
		else if (id.startsWith('view:show-record:')) next = setHidden(collection, 'rows', id.slice('view:show-record:'.length), false);
		if (next === collection) return;
		if (id === 'view:hide-record') { selectedRecord = ''; selectedCell = null; rangeRecords = []; }
		if (id === 'view:hide-field') { selectedField = ''; selectedCell = null; }
		if (id.startsWith('view:sort') || id.startsWith('view:clear') || id === 'view:group-field') heldRecord = null;
		updateLibrary(next);
	}

	function exportCollection(target: Collection): void {
		const blob = new Blob([exportCollections([target])], { type: 'application/json' });
		const anchor = document.createElement('a');
		anchor.href = URL.createObjectURL(blob);
		anchor.download = `${target.title || 'collection'}.json`;
		anchor.click();
		URL.revokeObjectURL(anchor.href);
	}

	function renameCollection(title: string): void {
		if (!collection || !title.trim() || title.trim() === collection.title) return;
		updateLibrary({ ...collection, title: title.trim(), updatedAt: new Date().toISOString() });
	}

	async function syncSources(): Promise<void> {
		if (!collection?.sources?.length || syncBusy) return;
		syncBusy = true;
		try {
			const link = collection.stackLink;
			const stackRowsNow = link ? readStackRows(link) : null;
			if (link && !stackRowsNow) {
				// The board or Stack cannot be read. Keep the rows as they are
				// rather than reading a missing Stack as an empty one.
				sourceStatus = 'Stack not found on this device';
				return;
			}
			const rows = link ? [] : await pullCollectionSources(collection.sources);
			if (!collection) return;
			const next = stackRowsNow ? mirrorStack(collection, stackRowsNow) : mergePulledRows(collection, rows);
			// An unchanged pull saves nothing, so a Collection that is only being
			// looked at keeps its place in HomeSuite's recent order.
			if (next !== collection) {
				const saved = saveCollection(next);
				if (!saved.ok) {
					saveIssue = saved.issue?.message ?? 'Could not refresh source data.';
					sourceStatus = 'Refresh failed';
					return;
				}
				collection = next;
				saveIssue = '';
			}
			const pulledRefs = rows.map((row) => ({ app: row.ref.app, kind: row.ref.kind, id: row.ref.id, text: row.label, hint: row.hint }));
			if (!link) refreshCandidates(pulledRefs);
			sourceStatus = stackRowsNow ? `Following a Stack · ${stackRowsNow.length} ${stackRowsNow.length === 1 ? 'note' : 'notes'}` : rows.length ? `Refreshed ${rows.length} source records` : 'No source records found on this device';
			publishState();
		} catch {
			sourceStatus = 'Refresh failed';
		} finally {
			syncBusy = false;
		}
	}

	async function refreshPickerSources(): Promise<void> {
		pickerLoading = true;
		try {
			const rows = await pullCollectionSources([
				'woodles-apps',
				'bestiary-creatures', 'marginalia-life', 'marginalia-field-notes',
				'marginalia-arcade-games', 'marginalia-arcade-primitives', 'marginalia-arcade-copy'
			]);
			const synced = rows.map((row) => ({ app: row.ref.app, kind: row.ref.kind, id: row.ref.id, text: row.label, hint: row.hint }));
			refreshCandidates(synced);
		} finally {
			pickerLoading = false;
		}
	}

	async function importFile(file: File | undefined): Promise<void> {
		if (!file) return;
		const result = importCollections(await file.text());
		if (!result.collections.length) { saveIssue = result.issue?.message ?? 'This file contains no readable Collections.'; return; }
		const source = cloneJson(result.collections[0]);
		const fieldIds = new Map(source.fields.map((field) => [field.id, `${field.primary ? 'field-primary' : 'field'}-${crypto.randomUUID()}`]));
		source.id = `collection-${crypto.randomUUID()}`;
		source.fields = source.fields.map((field) => ({ ...field, id: fieldIds.get(field.id)!, config: field.config ? cloneJson(field.config) : undefined }));
		const recordIds = new Map(source.records.map((record) => [record.id, `record-${crypto.randomUUID()}`]));
		source.records = source.records.map((record) => ({ ...record, id: recordIds.get(record.id)!, values: Object.fromEntries(Object.entries(record.values).map(([id, value]) => [fieldIds.get(id) ?? id, value])) }));
		source.views.table.columnOrder = source.views.table.columnOrder.map((id) => fieldIds.get(id) ?? id);
		source.views.table.columnWidths = Object.fromEntries(Object.entries(source.views.table.columnWidths).map(([id, width]) => [fieldIds.get(id) ?? id, width]));
		if (source.views.table.hiddenFields) source.views.table.hiddenFields = source.views.table.hiddenFields.map((id) => fieldIds.get(id) ?? id);
		if (source.views.table.hiddenRecords) source.views.table.hiddenRecords = source.views.table.hiddenRecords.map((id) => recordIds.get(id) ?? id);
		const saved = saveCollection(source);
		if (!saved.ok) { saveIssue = saved.issue?.message ?? 'Could not import this Collection.'; return; }
		saveIssue = `Imported “${source.title}”. It is now in the HomeSuite index.`;
		publishState();
	}

	/**
	 * Spreadsheet cells pasted onto the table fill across rows and columns from
	 * the selected cell. One cell pasted into a text box is left to the browser.
	 */
	function onPaste(event: ClipboardEvent): void {
		const data = event.clipboardData;
		if (!collection || !data || event.defaultPrevented) return;
		const target = event.target instanceof Element ? event.target : null;
		if (target?.closest('[role="dialog"]')) return;
		const editing = target?.closest('input, textarea, select, [contenteditable="true"]') ?? null;
		if (editing && !editing.closest('.data-table')) return;
		const grid = parseClipboard(data.getData('text/html'), data.getData('text/plain'));
		if (!grid) return;
		const single = grid.length === 1 && grid[0].length === 1;
		const cellField = collection.fields.find((entry) => entry.id === selectedCell?.fieldId);
		if (editing && single && (cellField?.type === 'text' || cellField?.type === 'url') && !grid[0][0].href) return;

		const recordIds = visibleRecords.map(({ record }) => record.id);
		const fieldIds = visibleFields.map((entry) => entry.id);
		let row = 0, col = 0;
		if (selectedCell) { row = recordIds.indexOf(selectedCell.recordId); col = fieldIds.indexOf(selectedCell.fieldId); }
		else if (selectedRecord) { row = recordIds.indexOf(selectedRecord); }
		else if (selectedField) { col = fieldIds.indexOf(selectedField); }
		// With nothing selected, a paste only lands in a Collection that is still empty.
		else if (collection.records.length) return;
		if (row === -1 || col === -1) return;

		event.preventDefault();
		const result = pasteGrid(collection, grid, { recordIds, fieldIds, row, col });
		if (result.collection === collection) return;
		updateLibrary(result.collection);
		const size = `${result.rows} ${result.rows === 1 ? 'row' : 'rows'} × ${result.columns} ${result.columns === 1 ? 'column' : 'columns'}`;
		const added = [result.newRecords && `${result.newRecords} new ${result.newRecords === 1 ? 'record' : 'records'}`, result.newFields && `${result.newFields} new ${result.newFields === 1 ? 'field' : 'fields'}`].filter(Boolean).join(', ');
		const kept = result.skipped ? ` ${result.skipped} ${result.skipped === 1 ? 'cell' : 'cells'} did not fit their field and kept what they had.` : '';
		say(`Pasted ${size}${added ? ` · ${added}` : ''}. Undo restores it.${kept}`);
	}

	/**
	 * Ctrl/⌘ C and X on a selected column or row. Cells and text boxes keep the
	 * browser's own copy. Cut clears the values rather than removing anything.
	 */
	function onCopyEvent(event: ClipboardEvent): void { onCopy(event); }

	function onCopy(event: ClipboardEvent, cut = false): void {
		if (!collection || !event.clipboardData || event.defaultPrevented) return;
		const target = event.target instanceof Element ? event.target : null;
		if (target?.closest('[role="dialog"], input, textarea, select, [contenteditable="true"]')) return;
		if (window.getSelection()?.toString()) return;
		const rows = selectedField ? visibleRecords.map(({ record }) => record) : multiRange ? visibleRecords.map(({ record }) => record).filter((record) => rangeSet.has(record.id)) : selectedRecord && !selectedCell ? visibleRecords.map(({ record }) => record).filter((record) => record.id === selectedRecord) : [];
		const fields = selectedField ? visibleFields.filter((entry) => entry.id === selectedField) : selectedRecord && !selectedCell ? visibleFields : [];
		if (!rows.length || !fields.length) return;
		const { text, html } = serializeGrid(rows, fields, (record, field) => {
			const value = record.values[field.id];
			if (field.type === 'relation' && isRef(value ?? null)) return referenceLabel(value as WoodlesRef);
			return record.sourceRef && field.primary ? primaryLabel(record) : undefined;
		});
		event.clipboardData.setData('text/plain', text);
		event.clipboardData.setData('text/html', html);
		event.preventDefault();
		const what = selectedField ? `“${fields[0].name}”` : rows.length > 1 ? `${rows.length} rows` : 'the row';
		if (!cut) { say(`Copied ${what}.`); return; }
		const result = clearCells(collection, rows.map((record) => record.id), fields.map((entry) => entry.id));
		if (!result.cleared) { say(`Copied ${what}. Synced values cannot be cleared, so nothing was cut.`); return; }
		updateLibrary(result.collection);
		say(`Cut ${what}: its values are cleared. Undo restores them.`);
	}

	/** A short note that the save status, which the next autosave clears, cannot carry. */
	function say(message: string): void {
		notice = message;
		if (noticeTimer) clearTimeout(noticeTimer);
		noticeTimer = setTimeout(() => { notice = ''; noticeTimer = null; }, 8000);
	}

	function inspectorChange(controlId: string, value: string): void {
		if (!collection || !activeField) return;
		if (controlId === 'field:format') {
			updateLibrary(setNumberFormat(collection, activeField.id, value as NumberFormat));
			publishState();
			return;
		}
		if (controlId === 'field:type') {
			const from = activeField;
			const changed = changeFieldType(collection, from.id, value as FieldType);
			if (changed.collection !== collection) {
				updateLibrary(changed.collection);
				say(`${from.name} is now ${typeName(value as FieldType)}.${changed.lost ? ` ${changed.lost} ${changed.lost === 1 ? 'value' : 'values'} couldn’t carry over and ${changed.lost === 1 ? 'was' : 'were'} cleared.` : ''} Undo changes it back.`);
			}
			publishState();
			return;
		}
		recordBurst(`inspector:${activeField.id}:${controlId}`);
		if (controlId === 'field:name') updateLibrary(renameField(collection, activeField.id, value), false);
		else if (controlId.startsWith('option:')) {
			const optionId = controlId.slice('option:'.length);
			const fields = collection.fields.map((entry) => entry.id === activeField.id ? { ...entry, config: { ...entry.config, options: (entry.config?.options ?? []).map((item) => item.id === optionId ? { ...item, label: value } : item) } } : entry);
			updateLibrary({ ...collection, fields }, false);
		}
		publishState();
	}

	function typeName(type: FieldType): string { return type === 'multi-select' ? 'Multi-select' : type === 'url' ? 'URL' : type[0].toUpperCase() + type.slice(1); }

	/** A field's type changes from the panel, except where its values can't follow: the Primary, a synced column, a Relation. */
	function typeControl(field: CollectionField) {
		if (field.primary) return { id: 'field:type', label: 'Type', value: 'Primary · Text', readonly: true };
		if (field.sourceKey || !CONVERTIBLE_TYPES.includes(field.type)) return { id: 'field:type', label: 'Type', value: typeName(field.type), readonly: true };
		return { id: 'field:type', label: 'Type', value: field.type, kind: 'select' as const, options: CONVERTIBLE_TYPES.map((type) => ({ value: type, label: typeName(type) })) };
	}

	function hasOptions(field: CollectionField): boolean { return field.type === 'select' || field.type === 'multi-select'; }

	function selectedFieldForView(): CollectionField | null {
		const fieldId = selectedField || selectedCell?.fieldId;
		return collection?.fields.find((entry) => entry.id === fieldId) ?? null;
	}

	function publishState(): void {
		if (!homeSuite) return;
		const state = surfaceState();
		if (state) postHomeSuiteState(state);
	}

	/** Shown by the HomeSuite shell around this surface, or by the page itself when it is opened on its own. */
	function surfaceState(): HomeSuiteSurfaceState | null {
		if (!collection) return null;
		const rangeCount = multiRange ? rangeRecords.length : 0;
		const selected = rangeCount
			? { kind: 'records', label: `${rangeCount} records`, count: rangeCount }
			: activeField
			? { kind: 'field', label: activeField.name }
			: activeRecord
				? { kind: activeRecord.sourceRef ? 'referenced record' : 'record', label: primaryLabel(activeRecord) }
				: null;
		const rows = rangeCount
			? [{ label: 'Selected', value: `${rangeCount} of ${visibleRecords.length} records` }, { label: 'Extend', value: 'Shift-click or shift-drag' }]
			: activeField
			? [{ label: 'Type', value: typeName(activeField.type) }, { label: 'Primary', value: activeField.primary ? 'Yes' : 'No' }, { label: 'Field id', value: activeField.id }]
			: activeRecord
				? [
					{ label: 'Identity', value: activeRecord.sourceRef ? `${activeRecord.sourceRef.app} · ${activeRecord.sourceRef.kind}` : 'Native record' },
					{ label: 'Created', value: new Date(activeRecord.createdAt).toLocaleDateString() },
					...(activeRecord.sourceRef ? [{ label: 'Source', value: sourceCandidate(activeRecord.sourceRef)?.text ?? 'Unavailable' }] : [])
				]
				: [
					{ label: 'Records', value: hiddenRecordCount ? `${collection.records.length} · ${hiddenRecordCount} hidden` : String(collection.records.length) },
					{ label: 'Fields', value: hiddenFieldCount ? `${collection.fields.length} · ${hiddenFieldCount} hidden` : String(collection.fields.length) },
					{ label: 'Created', value: new Date(collection.createdAt).toLocaleDateString() }
				];
		const controls = activeField
			? [
				{ id: 'field:name', label: 'Field name', value: activeField.name },
				typeControl(activeField),
				...(activeField.type === 'number' && !activeField.sourceKey ? [{ id: 'field:format', label: 'Show numbers as', value: activeField.config?.format ?? 'plain', kind: 'select' as const, options: NUMBER_FORMATS.map((entry) => ({ value: entry.value, label: entry.label })) }] : []),
				...(activeField.config?.options ?? []).map((option, index, all) => ({
					id: `option:${option.id}`, label: `Option ${index + 1}`, value: option.label,
					swatch: optionSwatch(option.tint, index).solid,
					tools: [
						{ commandId: `field:option-color:${option.id}`, label: `Change “${option.label}” color`, icon: 'swatch' as const },
						...(index > 0 ? [{ commandId: `field:option-up:${option.id}`, label: `Move “${option.label}” up`, icon: 'up' as const }] : []),
						...(index < all.length - 1 ? [{ commandId: `field:option-down:${option.id}`, label: `Move “${option.label}” down`, icon: 'down' as const }] : [])
					],
					action: { commandId: `field:remove-option:${option.id}`, label: `Remove option “${option.label}”` }
				}))
			]
			: undefined;
		const actions = rangeCount
			? [{ commandId: 'view:hide-record', label: `Hide ${rangeCount} records` }, { commandId: 'record:delete', label: `Delete ${rangeCount} records` }]
			: activeField && !activeField.primary
			? [...(hasOptions(activeField) ? [{ commandId: 'field:add-option', label: 'Add option' }] : []), { commandId: 'view:hide-field', label: 'Hide field' }, { commandId: 'field:delete', label: 'Delete field' }]
			: activeRecord?.sourceRef
				? [{ commandId: 'source:open', label: 'Open source' }, { commandId: 'record:delete', label: 'Remove from collection' }]
				: activeRecord ? [{ commandId: 'record:delete', label: 'Delete record' }] : [];
		const commands: HomeSuiteSurfaceState['commands'] = [
			{ id: 'record:new', label: 'New record', shortcut: '⌘ ↵' }, { id: 'field:new', label: 'New field' },
			...(collection.sources?.length ? [{ id: 'source:sync', label: 'Refresh connected sources', context: 'artifact' as const, group: 'connect' as const }] : []),
			{ id: 'collection:rename', label: 'Rename collection' }, { id: 'collection:export', label: 'Export collection', context: 'artifact', group: 'connect' },
			{ id: 'find:open', label: 'Find and replace', shortcut: '⌘ H' },
			{ id: 'empty:open', label: 'Find empty rows and fields' },
			{ id: 'empty:select-rows', label: `Select empty rows${emptyRows.length ? ` (${emptyRows.length})` : ''}`, enabled: emptyRows.length > 0 },
			{ id: 'empty:delete-rows', label: `Delete empty rows${emptyRows.length ? ` (${emptyRows.length})` : ''}`, enabled: emptyRows.length > 0 },
			{ id: 'empty:delete-fields', label: `Delete empty fields${emptyFields.length ? ` (${emptyFields.length})` : ''}`, enabled: emptyFields.length > 0 },
		{ id: 'record:open', label: 'Open record', shortcut: '⇧ ↵', enabled: !!selectedRecord && !rangeCount },
			{ id: 'record:insert-above', label: 'Insert record above', enabled: !!selectedRecord && !rangeCount && canReorder },
			{ id: 'record:insert-below', label: 'Insert record below', enabled: !!selectedRecord && !rangeCount && canReorder },
			{ id: 'record:move-up', label: rangeCount ? `Move ${rangeCount} records up` : 'Move record up', shortcut: '⌥ ↑', enabled: !!selectedRecord && canReorder },
			{ id: 'record:move-down', label: rangeCount ? `Move ${rangeCount} records down` : 'Move record down', shortcut: '⌥ ↓', enabled: !!selectedRecord && canReorder },
			{ id: 'record:duplicate', label: 'Duplicate record', enabled: !!selectedRecord && !rangeCount },
			{ id: 'record:delete', label: rangeCount ? `Delete ${rangeCount} records` : activeRecord?.sourceRef ? 'Remove from collection' : 'Delete record', enabled: !!selectedRecord },
			{ id: 'relation:remove', label: 'Remove reference', enabled: relationSelected() },
			{ id: 'field:duplicate', label: 'Duplicate field', enabled: !!activeField },
			{ id: 'field:add-option', label: 'Add option', enabled: !!activeField && hasOptions(activeField) },
			{ id: 'field:delete', label: 'Delete field', enabled: !!activeField && !activeField.primary },
			{ id: 'source:open', label: 'Open source', enabled: !!activeRecord?.sourceRef },
			{ id: 'reference:add', label: 'Add Woodles reference' },
			{ id: 'view:freeze-rows', label: 'Freeze up to this row', enabled: !!activeRecord, group: 'view' },
			{ id: 'view:freeze-columns', label: 'Freeze up to this field', enabled: !!(activeField ?? selectedCell), group: 'view' },
			{ id: 'view:unfreeze-rows', label: 'Unfreeze rows', enabled: !!collection.views.table.frozenRows, group: 'view' },
			{ id: 'view:unfreeze-columns', label: 'Unfreeze fields', enabled: !!collection.views.table.frozenColumns, group: 'view' },
			{ id: 'view:hide-record', label: rangeCount ? `Hide ${rangeCount} records` : 'Hide record', enabled: !!activeRecord, group: 'view' },
			{ id: 'view:hide-field', label: 'Hide field', enabled: !!selectedFieldForView() && !selectedFieldForView()?.primary, group: 'view' },
			{ id: 'view:show-records', label: `Show hidden records${hiddenRecordCount ? ` (${hiddenRecordCount})` : ''}`, enabled: hiddenRecordCount > 0, group: 'view' },
			{ id: 'view:show-fields', label: `Show hidden fields${hiddenFieldCount ? ` (${hiddenFieldCount})` : ''}`, enabled: hiddenFieldCount > 0, group: 'view' },
			{ id: 'view:sort-asc', label: 'Sort by this field, ascending', enabled: !!selectedFieldForView(), group: 'view' },
			{ id: 'view:sort-desc', label: 'Sort by this field, descending', enabled: !!selectedFieldForView(), group: 'view' },
			{ id: 'view:filter-field', label: 'Filter by this field…', enabled: !!selectedFieldForView(), group: 'view' },
			{ id: 'view:clear-sort', label: 'Clear sort', enabled: !!collection.views.table.sort?.length, group: 'view' },
			{ id: 'view:clear-filters', label: 'Clear filters', enabled: !!collection.views.table.filters?.length, group: 'view' },
			{ id: 'view:group-field', label: 'Group by this field', enabled: !!selectedFieldForView(), group: 'view' },
			{ id: 'view:clear-group', label: 'Remove grouping', enabled: !!collection.views.table.group, group: 'view' }
		];
		const state: HomeSuiteSurfaceState = {
			artifact: { id: collection.id, kind: 'collection', title: collection.title }, selection: selected,
			inspector: { title: rangeCount ? `${rangeCount} records` : activeField?.name ?? (activeRecord ? primaryLabel(activeRecord) : collection.title), rows, controls, actions },
			modes: [], activeMode: 'table', commands, canUndo: undoStack.length > 0, canRedo: redoStack.length > 0
		};
		return state;
	}

	// Opened on its own, the page keeps its own inspector and menus, the ones HomeSuite would show around it.
	const standaloneState = $derived(!homeSuite && collection ? surfaceState() : null);
	let panelOpen = $state(false);
	let localMenu = $state<{ label: string; detail: string; x: number; y: number; items: ContextAction[]; returnTo: HTMLElement | null } | null>(null);
	const PANEL_KEY = 'woodles.data.inspector';

	function setPanelOpen(open: boolean): void {
		panelOpen = open;
		try { localStorage.setItem(PANEL_KEY, open ? 'open' : 'closed'); } catch { /* The panel still works without storage. */ }
	}

	function showContext(point: { x: number; y: number }, target: { label: string; detail: string; ref?: WoodlesRef }, actions: ContextAction[]): void {
		if (homeSuite) { context.open(point, target, actions); return; }
		const items = [...actions];
		if (!panelOpen) items.push({ id: 'context:inspector', label: 'Show inspector', group: 'view', run: () => setPanelOpen(true) });
		const order = ['edit', 'connect', 'view', 'danger'];
		items.sort((a, b) => order.indexOf(a.group ?? 'edit') - order.indexOf(b.group ?? 'edit'));
		localMenu = { label: target.label, detail: target.detail, ...point, items, returnTo: document.activeElement instanceof HTMLElement ? document.activeElement : null };
	}

	function runLocalMenu(id: string): void {
		const menu = localMenu;
		closeLocalMenu(true);
		const item = menu?.items.find((entry) => entry.id === id);
		if (item && item.enabled !== false) item.run();
	}

	function closeLocalMenu(restoreFocus: boolean): void {
		const menu = localMenu;
		localMenu = null;
		if (restoreFocus && menu?.returnTo?.isConnected) menu.returnTo.focus({ preventScroll: true });
	}

	function onShellMessage(event: MessageEvent): void {
		if (event.origin !== window.location.origin || event.source !== window.parent || !isHomeSuiteShellMessage(event.data)) return;
		const message = event.data;
		if (context.handle(message)) return;
		if (message.action === 'context-open') { openDataContext({ x: 16, y: 16 }); return; }
		if (message.action === 'add-reference' && collection) {
			const ref = message.ref;
			if (!collection.records.some((entry) => entry.sourceRef?.app === ref.app && entry.sourceRef.kind === ref.kind && entry.sourceRef.id === ref.id)) updateLibrary(addRecord(collection, ref));
			return;
		}
		if (message.action === 'flush') { flushPendingSave(); postHomeSuiteFlushed(); }
		else if (message.action === 'rename') renameCollection(message.title);
		else if (message.action === 'undo') undo();
		else if (message.action === 'redo') redo();
		else if (message.action === 'command') command(message.commandId);
		else if (message.action === 'inspector') inspectorChange(message.controlId, message.value);
		else if (message.action === 'focus') document.querySelector<HTMLElement>('.data-table input')?.focus();
	}

	/** Sideways arrows leave a cell unless they would move a text caret; number, date, and button cells have none. */
	function caretAt(target: EventTarget | null, edge: 'start' | 'end'): boolean {
		if (!(target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) || target.selectionStart === null) return true;
		if (target.selectionStart !== target.selectionEnd) return false;
		return edge === 'start' ? target.selectionStart === 0 : target.selectionStart === target.value.length;
	}

	function cellKeydown(event: KeyboardEvent, rowIndex: number, colIndex: number, recordId: string, fieldId: string): void {
		if (!collection) return;
		if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') { event.preventDefault(); event.shiftKey ? redo() : undo(); return; }
		if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); addNewRecord(); return; }
		if (event.key === 'Enter' && event.shiftKey) { event.preventDefault(); openRecord(recordId, fieldId); return; }
		if (event.altKey && !event.shiftKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
			event.preventDefault();
			if (!rangeSet.has(recordId)) { rangeRecords = []; selectedRecord = recordId; }
			moveSelected(event.key === 'ArrowUp' ? -1 : 1, fieldId);
			return;
		}
		let nextRow = rowIndex, nextCol = colIndex;
		const rows = visibleRecords.map(({ record }) => record);
		if (event.key === 'ArrowDown') nextRow = Math.min(rows.length - 1, rowIndex + 1);
		else if (event.key === 'ArrowUp') nextRow = Math.max(0, rowIndex - 1);
		else if (event.key === 'ArrowRight' && caretAt(event.target, 'end')) nextCol = Math.min(visibleFields.length - 1, colIndex + 1);
		else if (event.key === 'ArrowLeft' && caretAt(event.target, 'start')) nextCol = Math.max(0, colIndex - 1);
		else if (event.key === 'Tab') { nextCol = colIndex + (event.shiftKey ? -1 : 1); if (nextCol < 0) { nextCol = visibleFields.length - 1; nextRow = Math.max(0, rowIndex - 1); } if (nextCol >= visibleFields.length) { nextCol = 0; nextRow++; if (nextRow >= rows.length) { addNewRecord(); return; } } }
		else if (event.key === 'Enter') { nextRow = Math.min(rows.length, rowIndex + 1); if (nextRow === rows.length) { addNewRecord(); return; } }
		else return;
		event.preventDefault();
		if (event.key === 'Tab' || event.key === 'Enter' || event.key.startsWith('Arrow')) {
			const record = rows[nextRow];
			const field = visibleFields[nextCol];
			if (!record || !field) return;
			selectedRecord = record.id; selectedCell = { recordId: record.id, fieldId: field.id }; selectedField = ''; rangeRecords = [];
			requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-cell="${record.id}:${field.id}"] input, [data-cell="${record.id}:${field.id}"] button`)?.focus());
		}
	}

	/** Gathers the empty rows into the range selection, wherever they sit, pouring in from the first. */
	function selectEmptyRows(): void {
		if (!emptyRows.length) return;
		selectedField = ''; selectedCell = null;
		if (emptyRows.length === 1) { selectRecord(emptyRows[0]); return; }
		rangeAnchor = emptyRows[0];
		rangeWave = Object.fromEntries(emptyRows.map((id, index) => [id, Math.min(index, 12) * 26]));
		rangeRecords = [...emptyRows];
		selectedRecord = emptyRows.at(-1)!;
		publishState();
		requestAnimationFrame(() => document.querySelector(`[data-record="${emptyRows[0]}"]`)?.scrollIntoView({ block: 'nearest' }));
	}

	/** The row a shift gesture starts on, unless the press is extending a text selection in the cell being edited. */
	function rangeRow(event: MouseEvent): HTMLElement | null {
		if (!event.shiftKey || event.button !== 0 || !(event.target instanceof Element)) return null;
		const row = event.target.closest<HTMLElement>('tr[data-record]');
		const editing = document.activeElement;
		if (!row || (editing instanceof HTMLElement && editing.matches('input, textarea, select') && editing.contains(event.target))) return null;
		return row;
	}

	function setRange(toId: string): void {
		const ids = visibleRecords.map(({ record }) => record.id);
		const from = ids.indexOf(rangeAnchor), to = ids.indexOf(toId);
		if (from === -1 || to === -1) return;
		const next = ids.slice(Math.min(from, to), Math.max(from, to) + 1);
		// Rows joining in this step pour in one after another, nearest the anchor first, so a long jump arrives as a wave.
		const before = new Set(rangeRecords);
		const added = next.filter((id) => !before.has(id)).sort((a, b) => Math.abs(ids.indexOf(a) - from) - Math.abs(ids.indexOf(b) - from));
		const wave: Record<string, number> = {};
		for (const id of next) wave[id] = rangeWave[id] ?? 0;
		added.forEach((id, index) => { wave[id] = Math.min(index, 12) * 26; });
		rangeWave = wave;
		rangeRecords = next;
		selectedRecord = toId; selectedCell = null; selectedField = '';
	}

	/** Shift-press on a row starts a range from the current row and keeps growing it while the pointer drags. */
	function rangePointerdown(event: PointerEvent): void {
		const row = rangeRow(event);
		const startId = row?.dataset.record;
		if (!row || !startId) return;
		// Focus and text selection are held back by the matching mousedown, which is the event that starts them.
		if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
		const ids = visibleRecords.map(({ record }) => record.id);
		if (!rangeRecords.length || !ids.includes(rangeAnchor)) rangeAnchor = ids.includes(selectedRecord) ? selectedRecord : startId;
		setRange(startId);
		rangeDragging = true;
		suppressClick = true;
		const scroller = row.closest<HTMLElement>('.table-scroll');
		let x = event.clientX, y = event.clientY, frame = 0;
		const track = () => {
			const box = scroller?.getBoundingClientRect();
			const px = box ? Math.min(Math.max(x, box.left + 4), box.right - 4) : x;
			const py = box ? Math.min(Math.max(y, box.top + 4), box.bottom - 4) : y;
			const id = document.elementFromPoint(px, py)?.closest<HTMLElement>('tr[data-record]')?.dataset.record;
			if (id && id !== selectedRecord) setRange(id);
		};
		// Near the top or bottom edge the table scrolls on its own, faster the closer the pointer gets.
		const autoscroll = () => {
			frame = 0;
			if (!scroller) return;
			const box = scroller.getBoundingClientRect();
			const top = scroller.querySelector('thead')?.getBoundingClientRect().bottom ?? box.top;
			const edge = 40;
			const step = y > box.bottom - edge ? (y - (box.bottom - edge)) / 3 : y < top + edge ? -(top + edge - y) / 3 : 0;
			if (!step) return;
			scroller.scrollTop += Math.max(-24, Math.min(24, step));
			track();
			frame = requestAnimationFrame(autoscroll);
		};
		const onMove = (move: PointerEvent) => { x = move.clientX; y = move.clientY; track(); if (!frame) frame = requestAnimationFrame(autoscroll); };
		const onUp = () => {
			window.removeEventListener('pointermove', onMove);
			window.removeEventListener('pointerup', onUp);
			window.removeEventListener('pointercancel', onUp);
			if (frame) cancelAnimationFrame(frame);
			rangeDragging = false;
			if (rangeRecords.length === 1) selectRecord(rangeRecords[0]); else publishState();
			// The click that follows this release belongs to the gesture, not to the cell under it.
			setTimeout(() => { suppressClick = false; });
		};
		window.addEventListener('pointermove', onMove);
		window.addEventListener('pointerup', onUp);
		window.addEventListener('pointercancel', onUp);
	}

	function beginResize(event: PointerEvent, field: CollectionField): void {
		if (!collection) return;
		event.preventDefault();
		const before = cloneJson(collection);
		const startX = event.clientX;
		const startWidth = collection.views.table.columnWidths[field.id] ?? 160;
		const onMove = (move: PointerEvent) => { if (collection) collection = resizeColumn(before, field.id, startWidth + move.clientX - startX); };
		const onUp = () => { window.removeEventListener('pointermove', onMove); window.removeEventListener('pointerup', onUp); if (collection) { undoStack = [...undoStack.slice(-49), before]; redoStack = []; persist(); publishState(); } };
		window.addEventListener('pointermove', onMove); window.addEventListener('pointerup', onUp);
	}

	function fieldValue(record: Collection['records'][number], field: CollectionField): FieldValue { return record.values[field.id] ?? (field.type === 'checkbox' ? false : field.type === 'multi-select' ? [] : null); }
	function isRef(value: FieldValue): value is WoodlesRef { return !!value && typeof value === 'object' && !Array.isArray(value) && 'app' in value; }

	onMount(() => {
		if (!homeSuite) {
			let saved: string | null = null;
			try { saved = localStorage.getItem(PANEL_KEY); } catch { /* no storage: fall back to the screen size */ }
			panelOpen = saved ? saved === 'open' : window.matchMedia('(min-width: 1000px)').matches;
		}
		const loaded = loadCollections();
		if (loaded.issue) saveIssue = loaded.issue.message;
		collection = loaded.collections.find((entry) => entry.id === collectionId) ?? null;
		ready = true;
		void refreshReferenceSources().then(() => {
			const synced = collection?.records.filter((record) => record.sourceRef).map((record) => ({ app: record.sourceRef!.app, kind: record.sourceRef!.kind, id: record.sourceRef!.id, text: primaryLabel(record), hint: record.sourceRef!.app })) ?? [];
			refreshCandidates(synced);
			publishState();
		});
		if (collection) { shelfSource.loadLocal(); refs = candidatesFor('#', ''); publishState(); }
		if (collection?.records.some((record) => record.sourceRef?.app === 'bestiary' || record.sourceRef?.app === 'marginalia')) void refreshPickerSources();
		window.addEventListener('message', onShellMessage);
		window.addEventListener('contextmenu', dataContextEvent);
		window.addEventListener('keydown', globalKeydown);
		window.addEventListener('paste', onPaste);
		const onCut = (event: ClipboardEvent) => onCopy(event, true);
		window.addEventListener('copy', onCopyEvent);
		window.addEventListener('cut', onCut);
		const onTrashChange = (event: StorageEvent) => { if (event.key === HOMESUITE_TRASH_KEY || event.key === null) trashRevision += 1; };
		window.addEventListener('storage', onTrashChange);
		const stopPeople = subscribePeople(() => {
			refreshCandidates(refs);
			if (collection?.sources?.includes('mycelium-people')) void syncSources();
		});
		// HomeSuite closes a Collection by removing its frame, which never runs the
		// cleanup below; `pagehide` still fires, so the pending save lands.
		const flushWhenHidden = () => { if (document.visibilityState === 'hidden') flushPendingSave(); };
		window.addEventListener('pagehide', flushPendingSave);
		document.addEventListener('visibilitychange', flushWhenHidden);
		const teardown = () => {
			stopPeople();
			window.removeEventListener('message', onShellMessage);
			window.removeEventListener('contextmenu', dataContextEvent);
			window.removeEventListener('keydown', globalKeydown);
			window.removeEventListener('paste', onPaste);
			window.removeEventListener('copy', onCopyEvent);
			window.removeEventListener('cut', onCut);
			window.removeEventListener('storage', onTrashChange);
			window.removeEventListener('pagehide', flushPendingSave);
			document.removeEventListener('visibilitychange', flushWhenHidden);
			flushPendingSave();
		};
		if (collection?.sources?.length) {
			void syncSources();
			const interval = window.setInterval(() => { if (document.visibilityState === 'visible') void syncSources(); }, 60_000);
			const refreshOnFocus = () => { if (document.visibilityState === 'visible') void syncSources(); };
			window.addEventListener('focus', refreshOnFocus);
			window.addEventListener('visibilitychange', refreshOnFocus);
			return () => { window.removeEventListener('focus', refreshOnFocus); window.removeEventListener('visibilitychange', refreshOnFocus); window.clearInterval(interval); teardown(); };
		}
		return teardown;
	});

	function globalKeydown(event: KeyboardEvent): void {
		if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
			if (event.target instanceof Element && event.target.closest('input, textarea, select, [contenteditable="true"]')) return;
			event.preventDefault(); openDataContext({ x: 16, y: 16 }); return;
		}
		if (homeSuite && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') { event.preventDefault(); postHomeSuitePaletteRequest(); return; }
		if ((event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey && event.key.toLowerCase() === 'h' && collection && !(event.target instanceof Element && event.target.closest('[role="dialog"]'))) { event.preventDefault(); openFind(); return; }
		if (event.key === 'Escape') { pickerFor = null; addFieldOpen = false; closeFind(); emptyOpen = false; if (multiRange) { rangeRecords = []; publishState(); } }
		// In a cell, undo is handled with the cell's own keys; this is for a header, row number, or the page.
		if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z' && collection && !(event.target instanceof Element && event.target.closest('input, textarea, select, [contenteditable="true"], [role="dialog"]'))) {
			event.preventDefault(); event.shiftKey ? redo() : undo(); return;
		}
		if (event.key === 'F2' && collection && !(event.target instanceof Element && event.target.closest('[role="dialog"]'))) { event.preventDefault(); addFieldOpen = true; }
		if ((event.key === 'Delete' || event.key === 'Backspace') && collection && selectedRecord) {
			const target = event.target as HTMLElement | null;
			if (target?.closest('input, textarea, select, [contenteditable="true"], [role="dialog"]')) return;
			event.preventDefault();
			// A key pressed in a cell clears that cell; only a selected row, by its number, deletes the record.
			const cell = target?.closest<HTMLElement>('td[data-cell]');
			if (cell) {
				const key = cell.dataset.cell ?? '';
				const recordId = key.slice(0, key.lastIndexOf(':')), fieldId = key.slice(key.lastIndexOf(':') + 1);
				const field = collection.fields.find((entry) => entry.id === fieldId);
				const record = collection.records.find((entry) => entry.id === recordId);
				if (!field || !record || (field.primary && record.sourceRef)) return;
				if (field.type === 'checkbox' && record.values[field.id] === true) mutateCell(recordId, field, false);
				else if (field.type === 'relation' && isRef(record.values[field.id] ?? null)) removeRelation(recordId, field);
				return;
			}
			const selectedRelation = selectedCell && collection.fields.find((field) => field.id === selectedCell?.fieldId);
			if (selectedRelation?.type === 'relation' && isRef(activeRecord?.values[selectedRelation.id] ?? null)) command('relation:remove');
			else command('record:delete');
		}
	}
</script>

{#snippet recordRow(record: Collection['records'][number], rowIndex: number, number: number)}
	<tr
		class:selected-row={selectedRecord === record.id}
		class:whole-row={selectedRecord === record.id && !selectedCell && !multiRange}
		class:range-row={multiRange && rangeSet.has(record.id)}
		class:range-first={multiRange && rangeSet.has(record.id) && !rangeSet.has(visibleRecords[rowIndex - 1]?.record.id ?? '')}
		class:range-last={multiRange && rangeSet.has(record.id) && !rangeSet.has(visibleRecords[rowIndex + 1]?.record.id ?? '')}
		class:empty-row={emptyRowSet.has(record.id)}
		class:range-head={multiRange && selectedRecord === record.id}
		class:frozen-edge={frozenRecords.at(-1)?.record.id === record.id}
		class:dragging={dragRecords.includes(record.id)}
		class:drop-before={dropAt?.recordId === record.id && dropAt.side === 'before'}
		class:drop-after={dropAt?.recordId === record.id && dropAt.side === 'after'}
		style={`--wave:${rangeWave[record.id] ?? 0}ms`}
		data-record={record.id}
		ondragover={(event) => dragOver(event, record.id)}
		ondrop={dropRecords}
	>
		<td class="row-number">
			<button
				aria-label={`Select ${primaryLabel(record)}`}
				title={canReorder ? 'Select · drag to move' : undefined}
				draggable={canReorder}
				class:grabbable={canReorder}
				onclick={() => selectRecord(record.id)}
				ondragstart={(event) => startDrag(event, record.id)}
				ondragend={endDrag}
			>{number}</button>
		</td>
		{#each visibleFields as field, colIndex (field.id)}
			{@const value = fieldValue(record, field)}
			{@const onkeydown = (event: KeyboardEvent) => cellKeydown(event, rowIndex, colIndex, record.id, field.id)}
			<td
				class:primary-cell={field.primary}
				class:active-cell={selectedCell?.recordId === record.id && selectedCell.fieldId === field.id}
				class:find-hit={findHits.has(`${record.id}:${field.id}`)}
				class:find-current={findCurrent?.recordId === record.id && findCurrent.fieldId === field.id}
				class:selected-col={selectedField === field.id}
				class:empty-col={emptyFieldSet.has(field.id)}
				class:frozen-col={frozenOffsets.has(field.id)}
				class:frozen-col-edge={lastFrozenField === field.id}
				style={`--col:${colIndex + 1}${frozenOffsets.has(field.id) ? `;left:${frozenOffsets.get(field.id)}px` : ''}`}
				data-cell={`${record.id}:${field.id}`}
				onclick={() => selectCell(record.id, field.id)}
			>
				{#if record.sourceRef && field.primary}
					<button class="source-value" title={referenceLabel(record.sourceRef)} onclick={(event) => { event.stopPropagation(); selectRecord(record.id); }}>
						{referenceLabel(record.sourceRef)}{#if !sourceCandidate(record.sourceRef)} <span class="cold">cold</span>{/if}
					</button>
				{:else if field.type === 'text' || field.type === 'url'}
					{@const lines = typeof value === 'string' && value.includes('\n')}
					<input
						aria-label={cellLabel(field, record)}
						value={typeof value === 'string' ? (lines ? value.replace(/\s*\n\s*/g, ' ⏎ ') : value) : ''}
						placeholder={field.primary ? 'Name this record' : '—'}
						readonly={!!field.sourceKey || lines}
						class:multiline={lines}
						title={field.sourceKey ? 'Synced from its source app' : lines ? 'Several lines · Enter or double-click to open' : undefined}
						onfocus={() => selectCell(record.id, field.id)}
						oninput={(event) => setText(record.id, field.id, event.currentTarget.value)}
						ondblclick={() => { if (lines) openRecord(record.id, field.id); }}
						onkeydown={(event) => { if (lines && event.key === 'Enter' && !event.shiftKey && !event.metaKey && !event.ctrlKey) { event.preventDefault(); openRecord(record.id, field.id); return; } onkeydown(event); }}
					/>
					{#if field.type === 'url' && typeof value === 'string' && value}
						<a class="url-open" href={value} target="_blank" rel="noreferrer" aria-label={`Open ${value}`} onclick={(event) => event.stopPropagation()}>↗</a>
					{/if}
				{:else if field.type === 'number'}
					<NumberCell
						value={typeof value === 'number' ? value : null}
						format={field.config?.format}
						label={cellLabel(field, record)}
						onchange={(next) => setNumber(record.id, field, next)}
						onfocus={() => selectCell(record.id, field.id)}
						{onkeydown}
					/>
				{:else if field.type === 'checkbox'}
					<button
						class="checkbox-cell"
						class:checked={value === true}
						role="checkbox"
						aria-checked={value === true}
						aria-label={cellLabel(field, record)}
						onclick={(event) => { event.stopPropagation(); mutateCell(record.id, field, value !== true); }}
						{onkeydown}
					>{value === true ? '✓' : ''}</button>
				{:else if field.type === 'date'}
					<input
						type="date"
						aria-label={cellLabel(field, record)}
						value={typeof value === 'string' ? value : ''}
						onfocus={() => selectCell(record.id, field.id)}
						onchange={(event) => mutateCell(record.id, field, event.currentTarget.value || null)}
						{onkeydown}
					/>
				{:else if field.type === 'select' || field.type === 'multi-select'}
					<OptionCell
						single={field.type === 'select'}
						options={field.config?.options ?? []}
						value={Array.isArray(value) ? value : typeof value === 'string' && value ? [value] : []}
						width={collection?.views.table.columnWidths[field.id] ?? 160}
						label={cellLabel(field, record)}
						onchange={(ids) => mutateCell(record.id, field, field.type === 'select' ? ids[0] ?? null : ids)}
						oncreate={(label) => createOption(record.id, field, label)}
						onfocus={() => selectCell(record.id, field.id)}
						{onkeydown}
					/>
				{:else if field.type === 'relation'}
					<div class="relation-wrap">
						<button class="relation-cell" aria-label={`Set ${field.name} relation`} onclick={(event) => { event.stopPropagation(); openRelationPicker(record.id, field.id); }}>
							{isRef(value) ? referenceLabel(value) : '＋ Add relation'}
						</button>
						{#if isRef(value)}
							<button class="remove-reference" aria-label="Remove reference" title="Remove reference" onclick={(event) => { event.stopPropagation(); selectCell(record.id, field.id); removeRelation(record.id, field); }}>×</button>
						{/if}
					</div>
				{/if}
				{#if field.primary}
					<button class="row-open" aria-label={`Open ${primaryLabel(record) || 'record'}`} title="Open record (⇧↵)" onclick={(event) => { event.stopPropagation(); openRecord(record.id, field.id); }}>
						<svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M7 1.5h3.5V5M10.5 1.5 6.5 5.5M5 10.5H1.5V7M1.5 10.5l4-4" /></svg>
					</button>
				{/if}
			</td>
		{/each}
		<td class="row-actions" style={`--col:${visibleFields.length + 1}`}>
			<button aria-label={`Actions for ${primaryLabel(record)}`} title="Record actions" aria-haspopup="menu" onclick={(event) => recordContext(event, record.id)}>⋯</button>
		</td>
	</tr>
{/snippet}

<svelte:head><title>{collection?.title ?? 'Data'} · HomeSuite</title></svelte:head>

{#if !ready}
	<main class="loading">Opening Data…</main>
{:else if !collection}
	<main class="missing"><span>Collection unavailable</span><h1>This Collection is not on this device.</h1><a href="/homesuite">Back to HomeSuite</a></main>
{:else}
	<div class="data-frame">
	<main class="data-surface">
		<TableToolbar
			{collection} {sourceStatus} {syncBusy} hiddenFields={hiddenFieldList} hiddenRecords={hiddenRecordList} onCommand={command} onImport={importFile}
			fields={orderedFields} sort={collection.views.table.sort ?? []} filters={collection.views.table.filters ?? []} {viewRequest}
			shown={filtering ? queriedRecords.length : null}
			onSort={(rules: SortRule[]) => collection && setView('sort', setSort(collection, rules))}
			onFilters={(rules: FilterRule[]) => collection && setView('filters', setFilters(collection, rules))}
			panel={homeSuite ? null : { open: panelOpen, toggle: () => setPanelOpen(!panelOpen) }}
			group={groupField ? groupRule : null} groupKeys={recordGroups?.map((group) => group.key) ?? []} onGroup={applyGroup}
		/>
		{#if saveIssue}<div class="save-issue" role="status">{saveIssue}</div>{/if}
		{#if notice}<div class="save-issue notice" role="status">{notice}</div>{/if}
		{#if findOpen}
			<FindBar
				bind:query={findQuery} bind:replacement={findReplacement} bind:matchCase={findMatchCase} bind:wholeCell={findWholeCell} bind:scopeField={findScopeField}
				fields={findFields} cells={findList.length} occurrences={findOccurrences}
				confirming={findConfirming} tally={findTally}
				position={findCurrent ? findList.indexOf(findCurrent) + 1 : 0}
				onChange={findChanged} onStep={findStep} onReplace={findReplaceCurrent} onReplaceAll={() => findReplaceAll()} onConfirm={() => findReplaceAll(true)} onCancel={() => { findConfirmKey = ''; }} onClose={closeFind}
			/>
		{/if}
		{#if emptyOpen}
			<EmptyBar
				rows={emptyRows.length} fields={emptyFields.length}
				onSelectRows={() => command('empty:select-rows')} onDeleteRows={() => command('empty:delete-rows')} onDeleteFields={() => command('empty:delete-fields')}
				onClose={() => { emptyOpen = false; }}
			/>
		{/if}
		<ScrollFrame label={`${collection.title} scrollable table`}>
			<!-- svelte-ignore a11y_no_noninteractive_element_interactions (Shift-drag is a pointer shortcut; every row stays selectable from its own controls.) -->
			<table
				class="data-table"
				class:range-dragging={rangeDragging}
				aria-label={`${collection.title} table`}
				onpointerdown={rangePointerdown}
				onmousedown={(event) => {
					// A right-press would focus the cell under it, which selects that cell; inside a selection, keep the selection instead.
					if (rangeRow(event) || (event.button === 2 && event.target instanceof Element && selectionUnder(event.target))) event.preventDefault();
				}}
				onclickcapture={(event) => { if (suppressClick) { suppressClick = false; event.stopPropagation(); event.preventDefault(); } }}
			>
				<thead>
					<tr>
						<th class="row-head">#</th>
						{#each visibleFields as field (field.id)}
							{@const width = collection.views.table.columnWidths[field.id] ?? 160}
							{@const left = frozenOffsets.get(field.id)}
							<th data-field={field.id} class:primary={field.primary} class:selected-col={selectedField === field.id} class:empty-col={emptyFieldSet.has(field.id)} class:frozen-col={left !== undefined} class:frozen-col-edge={lastFrozenField === field.id} style={`width:${width}px;min-width:${width}px${left !== undefined ? `;left:${left}px` : ''}`}>
								<button
									class="field-head"
									aria-pressed={selectedField === field.id}
									draggable="true"
									onclick={() => selectField(field.id)}
									ondragstart={() => { dragField = field.id; }}
									ondragover={(event) => event.preventDefault()}
									ondrop={(event) => { event.preventDefault(); dropField(field.id); }}
								>
									<span class="field-type">{fieldGlyph(field)}</span>
									<span>{field.name}</span>
									{#if field.sourceKey}<small class="synced-field" title="Refreshed from its source app">sync</small>{/if}
									{#if sortMark(field)}<small class="head-mark sort-mark" title={sortMark(field)!.title}>{sortMark(field)!.text}</small>{/if}
									{#if collection.views.table.filters?.some((rule) => rule.fieldId === field.id)}<small class="head-mark filter-mark" title="Filtered by this field">⚲</small>{/if}
									{#if groupRule?.fieldId === field.id}<small class="head-mark group-mark" title="Grouped by this field">▤</small>{/if}
								</button>
								<span class="resize-grip" onpointerdown={(event) => beginResize(event, field)} aria-hidden="true"></span>
							</th>
						{/each}
						<th class="add-field-head"><button aria-label="Add field" title="Add field" onclick={() => { addFieldOpen = true; }}>＋</button></th>
					</tr>
					{#each frozenRecords as { record, number }, index (record.id)}
						{@render recordRow(record, index, number)}
					{/each}
				</thead>
				<tbody>
					{#if recordGroups}
						{#each recordGroups as group (group.key)}
							{@const shut = collapsedGroups.has(group.key)}
							<tr class="group-row" class:shut data-group={group.key}>
								<td colspan={visibleFields.length + 2}>
									<div class="group-head">
										<button class="group-toggle" aria-expanded={!shut} onclick={() => toggleGroup(group.key)}>
											<svg class="group-caret" aria-hidden="true" width="10" height="10" viewBox="0 0 10 10"><path d="M3 1.5 7 5 3 8.5" /></svg>
											{#if group.options && groupField}
												<span class="group-chips">
													{#each group.options as optionId (optionId)}
														{@const at = (groupField.config?.options ?? []).findIndex((entry) => entry.id === optionId)}
														{#if at !== -1}
															{@const chip = chipStyle(groupField.config!.options![at], at)}
															<span class="ms-chip" style={chip.style}><svg class="ms-mark" aria-hidden="true" width="10" height="10" viewBox="0 0 12 12"><path d={OPTION_SHAPES[chip.shape]} /></svg><span>{chip.label}</span></span>
														{/if}
													{/each}
												</span>
											{:else}
												<span class="group-label" class:blank={!group.key || group.key === 'unchecked'}>{group.label}</span>
											{/if}
										</button>
										<span class="group-count">{group.records.length}</span>
										<button class="group-add" title={`New record in ${group.label}`} aria-label={`New record in ${group.label}`} onclick={() => addNewRecord(group)}>＋</button>
									</div>
								</td>
							</tr>
							{#if !shut}
								{#each group.records as record (record.id)}
									{@render recordRow(record, rowIndexOf.get(record.id) ?? 0, recordNumbers.get(record.id) ?? 0)}
								{/each}
							{/if}
						{/each}
					{:else}
						{#each scrollingRecords as { record, number }, index (record.id)}
							{@render recordRow(record, frozenRecords.length + index, number)}
						{/each}
					{/if}
					<tr class="new-record-row">
						<td></td>
						<td colspan={Math.max(1, visibleFields.length + 1)}><button onclick={() => addNewRecord()}>＋ New record</button></td>
					</tr>
				</tbody>
			</table>
		</ScrollFrame>
		{#if addFieldOpen}
			<FieldDialog onCreate={createField} onClose={() => { addFieldOpen = false; }} />
		{/if}
		{#if sheet}
			{@const open = collection.records.find((entry) => entry.id === sheet?.recordId)}
			{#if open}
				<RecordSheet
					record={open}
					fields={orderedFields}
					hidden={hiddenFieldIds}
					title={primaryLabel(open)}
					place={rowIndexOf.has(open.id) ? { index: rowIndexOf.get(open.id)!, total: visibleRecords.length } : null}
					focusField={sheet.fieldId}
					textOf={(field) => displayText(open, field)}
					onText={(fieldId, value) => setText(open.id, fieldId, value)}
					onNumber={(field, value) => setNumber(open.id, field, value)}
					onValue={(field, value) => mutateCell(open.id, field, value)}
					onCreateOption={(field, label) => createOption(open.id, field, label)}
					onRelation={(field) => openRelationPicker(open.id, field.id)}
					onStep={stepRecord}
					onClose={closeRecord}
				/>
			{/if}
		{/if}
		{#if pickerFor}
			<ReferenceDialog
				bind:query={pickerQuery}
				relating={!!pickerFor.recordId && pickerFor.recordId !== '$new'}
				browsing={pickerFor.recordId === '$new'}
				{candidates}
				loading={pickerLoading}
				onBrowse={() => { pickerFor = { recordId: '$new', fieldId: '' }; }}
				onPick={pickCandidate}
				onClose={() => { pickerFor = null; }}
			/>
		{/if}
	</main>
	{#if standaloneState && panelOpen}
		<aside class="inspector-slot data-inspector" aria-label="Inspector">
			<button class="inspector-close" aria-label="Hide inspector" title="Hide inspector" onclick={() => setPanelOpen(false)}>×</button>
			<InspectorPanel
				inspector={standaloneState.inspector}
				title={standaloneState.inspector?.title || collection.title}
				kind={standaloneState.selection?.kind || 'collection'}
				emptyText="Select a field, record or cell to see it here."
				onControl={inspectorChange}
				onCommand={command}
			/>
		</aside>
	{/if}
	</div>
	{#if localMenu}
		{#key localMenu}
			<ContextMenu label={localMenu.label} detail={localMenu.detail} items={localMenu.items} x={localMenu.x} y={localMenu.y} onRun={runLocalMenu} onClose={closeLocalMenu} />
		{/key}
	{/if}
{/if}

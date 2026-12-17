<script lang="ts">
	import type { Collection, CollectionField, FilterRule, GroupRule, SortRule } from './collections';
	import ViewControls from './ViewControls.svelte';

	let {
		collection,
		sourceStatus,
		syncBusy,
		hiddenFields,
		hiddenRecords,
		onCommand,
		onImport,
		fields,
		sort,
		filters,
		group,
		groupKeys,
		viewRequest,
		shown,
		onSort,
		onFilters,
		onGroup,
		panel = null
	}: {
		collection: Collection;
		sourceStatus: string;
		syncBusy: boolean;
		/** What is hidden, in table order, so each can be shown on its own. */
		hiddenFields: { id: string; label: string }[];
		hiddenRecords: { id: string; label: string }[];
		onCommand: (id: string) => void;
		onImport: (file: File | undefined) => void;
		fields: CollectionField[];
		sort: SortRule[];
		filters: FilterRule[];
		group: GroupRule | null;
		groupKeys: string[];
		viewRequest: { panel: 'sort' | 'filter' | 'group'; fieldId?: string; at: number } | null;
		/** Records left after filtering, when a filter is narrowing them; null when none is. */
		shown: number | null;
		onSort: (rules: SortRule[]) => void;
		onFilters: (rules: FilterRule[]) => void;
		onGroup: (rule: GroupRule | null) => void;
		/** Opened on its own, the page has its own inspector to show or hide. */
		panel?: { open: boolean; toggle: () => void } | null;
	} = $props();

	let menu = $state<'fields' | 'records' | null>(null);

	function show(command: string): void {
		// The menu stays open while there is more to show, so several can come back in a row. Counted before the command, which shrinks the list.
		const left = (menu === 'fields' ? hiddenFields : hiddenRecords).length - 1;
		onCommand(command);
		if (left <= 0 || command === 'view:show-fields' || command === 'view:show-records') menu = null;
	}

	$effect(() => {
		if (!menu) return;
		const open = () => document.querySelector<HTMLElement>(`.hidden-menu[data-menu="${menu}"]`);
		const outside = (event: PointerEvent) => { if (!(event.target instanceof Node && open()?.contains(event.target))) menu = null; };
		const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') { open()?.querySelector<HTMLElement>('[aria-expanded]')?.focus(); menu = null; } };
		window.addEventListener('pointerdown', outside, true);
		window.addEventListener('keydown', escape);
		return () => { window.removeEventListener('pointerdown', outside, true); window.removeEventListener('keydown', escape); };
	});

	const connected = $derived(!!collection.sources?.length);
	const status = $derived(
		sourceStatus ||
			(collection.sourceSyncedAt ? `Updated ${new Date(collection.sourceSyncedAt).toLocaleTimeString()}` : 'Pulling source data…')
	);
</script>

<div class="table-toolbar">
	<div class="table-intro">
		<span>COLLECTION</span>
		<strong>{#if shown !== null}<span class="filtered-count">{shown} of {collection.records.length} records</span>{:else}{collection.records.length} records{/if} <i>·</i> {collection.fields.length} fields</strong>
		{#if connected}<small class="source-status" role="status">{status}</small>{/if}
	</div>
	<div class="table-tools">
		<ViewControls {fields} {sort} {filters} {group} {groupKeys} request={viewRequest} {onSort} {onFilters} {onGroup} />
		{#each [{ kind: 'records' as const, items: hiddenRecords, one: 'record', many: 'records', each: 'view:show-record:', all: 'view:show-records' }, { kind: 'fields' as const, items: hiddenFields, one: 'field', many: 'fields', each: 'view:show-field:', all: 'view:show-fields' }] as group (group.kind)}
			{#if group.items.length}
				<div class="hidden-menu" data-menu={group.kind}>
					<button class="show-hidden" aria-haspopup="true" aria-expanded={menu === group.kind} onclick={() => (menu = menu === group.kind ? null : group.kind)} title={`Choose hidden ${group.many} to show`}>
						{group.items.length} hidden {group.items.length === 1 ? group.one : group.many} ▾
					</button>
					{#if menu === group.kind}
						<div class="hidden-list" role="group" aria-label={`Hidden ${group.many}`}>
							{#each group.items as item (item.id)}
								<button onclick={() => show(group.each + item.id)}><span>{item.label || 'Untitled'}</span><small>Show</small></button>
							{/each}
							{#if group.items.length > 1}<button class="show-all" onclick={() => show(group.all)}>Show all {group.items.length}</button>{/if}
						</div>
					{/if}
				</div>
			{/if}
		{/each}
		{#if connected}
			<button onclick={() => onCommand('source:sync')} disabled={syncBusy} title="Refresh records from their source apps">
				{syncBusy ? '↻ Refreshing' : '↻ Refresh sources'}
			</button>
		{/if}
		<button onclick={() => onCommand('empty:open')} title="Find empty rows and fields, and delete them">▢ Empty</button>
		<button onclick={() => onCommand('find:open')} title="Find and replace (Ctrl/⌘ H)">⌕ Find</button>
		<button onclick={() => onCommand('reference:add')} title="Add an existing Woodles thing">↗ Add existing</button>
		<label class="import-button" title="Import a Collection JSON backup">
			⇧ Import<input type="file" accept="application/json,.json" onchange={(event) => onImport(event.currentTarget.files?.[0])} />
		</label>
		<button onclick={() => onCommand('collection:export')} title="Export this Collection">⇩ Export</button>
		{#if panel}
			<button class="panel-toggle" class:active={panel.open} aria-pressed={panel.open} aria-label={panel.open ? 'Hide inspector' : 'Show inspector'} title={panel.open ? 'Hide inspector' : 'Show inspector · rename fields, change types, edit options'} onclick={panel.toggle}>☷ Inspector</button>
		{/if}
	</div>
</div>

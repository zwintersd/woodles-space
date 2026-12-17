<script lang="ts">
	import { tick, untrack } from 'svelte';
	import type { CollectionField, FilterOp, FilterRule, GroupRule, SortRule } from './collections';
	import { defaultFilter, filterOps, isActive, needsValue } from './viewQuery';

	let {
		fields,
		sort,
		filters,
		group,
		groupKeys,
		request,
		onSort,
		onFilters,
		onGroup
	}: {
		/** Every field, hidden ones included: a view can sort or filter by what it doesn't show. */
		fields: CollectionField[];
		sort: SortRule[];
		filters: FilterRule[];
		/** Set from outside (a header's menu) to open a panel, with a field to start a filter on. */
		group: GroupRule | null;
		/** Every group the view shows now, for collapsing them all at once. */
		groupKeys: string[];
		request: { panel: 'sort' | 'filter' | 'group'; fieldId?: string; at: number } | null;
		onSort: (rules: SortRule[]) => void;
		onFilters: (rules: FilterRule[]) => void;
		onGroup: (rule: GroupRule | null) => void;
	} = $props();

	const MAX_SORTS = 3;
	let open = $state<'sort' | 'filter' | 'group' | null>(null);
	const byId = $derived(new Map(fields.map((entry) => [entry.id, entry])));
	const liveSort = $derived(sort.filter((rule) => byId.has(rule.fieldId)));
	const activeFilters = $derived(filters.filter((rule) => isActive(rule, byId.get(rule.fieldId))).length);
	const groupField = $derived(group ? byId.get(group.fieldId) : undefined);
	const allShut = $derived(groupKeys.length > 0 && groupKeys.every((key) => group?.collapsed?.includes(key)));
	const unsorted = $derived(fields.filter((entry) => !liveSort.some((rule) => rule.fieldId === entry.id)));

	function directionLabels(field: CollectionField | undefined): [string, string] {
		if (!field || field.primary) return ['A → Z', 'Z → A'];
		switch (field.type) {
			case 'number': return ['1 → 9', '9 → 1'];
			case 'date': return ['Oldest first', 'Newest first'];
			case 'checkbox': return ['Unchecked first', 'Checked first'];
			case 'select': case 'multi-select': return ['Option order', 'Reverse order'];
			default: return ['A → Z', 'Z → A'];
		}
	}

	async function focusLast(): Promise<void> {
		await tick();
		const rows = document.querySelectorAll<HTMLElement>(`.view-panel[data-panel="${open}"] .view-rule`);
		rows[rows.length - 1]?.querySelector<HTMLElement>('input, select')?.focus();
	}

	function addSort(fieldId: string): void {
		if (!fieldId) return;
		onSort([...liveSort, { fieldId, direction: 'asc' }]);
	}

	function addFilter(fieldId?: string): void {
		const field = byId.get(fieldId ?? '') ?? fields[0];
		if (!field) return;
		onFilters([...filters, defaultFilter(field)]);
		focusLast();
	}

	function updateFilter(id: string, change: Partial<FilterRule>): void {
		onFilters(filters.map((rule) => {
			if (rule.id !== id) return rule;
			const next = { ...rule, ...change };
			const field = byId.get(next.fieldId);
			// A new field or comparison starts its value over; an option id or a date means nothing to another field.
			if (change.fieldId && field) return { ...defaultFilter(field), id };
			if (field && !needsValue(field, next.op)) delete next.value;
			else if (next.value === undefined) next.value = '';
			return next;
		}));
	}

	$effect(() => {
		const asked = request;
		if (!asked) return;
		untrack(() => {
			open = asked.panel;
			if (asked.panel === 'filter' && asked.fieldId) addFilter(asked.fieldId);
			if (asked.panel === 'group' && asked.fieldId) onGroup({ fieldId: asked.fieldId, direction: 'asc' });
		});
	});

	$effect(() => {
		if (!open) return;
		const panel = () => document.querySelector<HTMLElement>(`.view-control[data-control="${open}"]`);
		const outside = (event: PointerEvent) => { if (!(event.target instanceof Node && panel()?.contains(event.target))) open = null; };
		const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') { panel()?.querySelector<HTMLElement>('[aria-expanded]')?.focus(); open = null; } };
		window.addEventListener('pointerdown', outside, true);
		window.addEventListener('keydown', escape);
		return () => { window.removeEventListener('pointerdown', outside, true); window.removeEventListener('keydown', escape); };
	});
</script>

<div class="view-control" data-control="sort">
	<button class:active={liveSort.length > 0} aria-haspopup="dialog" aria-expanded={open === 'sort'} onclick={() => (open = open === 'sort' ? null : 'sort')} title="Sort records">
		⇅ Sort{#if liveSort.length}<b>{liveSort.length}</b>{/if}
	</button>
	{#if open === 'sort'}
		<div class="view-panel" data-panel="sort" role="dialog" aria-label="Sort records">
			<p class="view-hint">{liveSort.length ? 'Sorted by, in order' : 'Records are in the order they were added.'}</p>
			{#each liveSort as rule, index (rule.fieldId)}
				{@const field = byId.get(rule.fieldId)}
				{@const [up, down] = directionLabels(field)}
				<div class="view-rule">
					<span class="view-step">{index ? 'then' : 'by'}</span>
					<select aria-label="Sort field" value={rule.fieldId} onchange={(event) => onSort(liveSort.map((entry, at) => at === index ? { ...entry, fieldId: event.currentTarget.value } : entry))}>
						{#each fields as option (option.id)}
							{#if option.id === rule.fieldId || !liveSort.some((entry) => entry.fieldId === option.id)}<option value={option.id}>{option.name}</option>{/if}
						{/each}
					</select>
					<select aria-label="Sort direction" value={rule.direction} onchange={(event) => onSort(liveSort.map((entry, at) => at === index ? { ...entry, direction: event.currentTarget.value as SortRule['direction'] } : entry))}>
						<option value="asc">{up}</option>
						<option value="desc">{down}</option>
					</select>
					<button class="view-remove" aria-label={`Stop sorting by ${field?.name ?? 'this field'}`} onclick={() => onSort(liveSort.filter((_, at) => at !== index))}>×</button>
				</div>
			{/each}
			<div class="view-foot">
				{#if liveSort.length < MAX_SORTS && unsorted.length}
					<select class="view-add" aria-label="Add a sort" value="" onchange={(event) => { addSort(event.currentTarget.value); event.currentTarget.value = ''; }}>
						<option value="" disabled>+ {liveSort.length ? 'Then sort by…' : 'Sort by…'}</option>
						{#each unsorted as option (option.id)}<option value={option.id}>{option.name}</option>{/each}
					</select>
				{/if}
				{#if liveSort.length}<button class="view-clear" onclick={() => onSort([])}>Clear sort</button>{/if}
			</div>
		</div>
	{/if}
</div>

<div class="view-control" data-control="filter">
	<button class:active={activeFilters > 0} aria-haspopup="dialog" aria-expanded={open === 'filter'} onclick={() => (open = open === 'filter' ? null : 'filter')} title="Filter records">
		⚲ Filter{#if activeFilters}<b>{activeFilters}</b>{/if}
	</button>
	{#if open === 'filter'}
		<div class="view-panel wide" data-panel="filter" role="dialog" aria-label="Filter records">
			<p class="view-hint">{filters.length ? 'Showing records that match all of these' : 'Show only the records that match.'}</p>
			{#each filters as rule, index (rule.id)}
				{@const field = byId.get(rule.fieldId)}
				<div class="view-rule" class:idle={!isActive(rule, field)}>
					<span class="view-step">{index ? 'and' : 'where'}</span>
					<select aria-label="Filter field" value={rule.fieldId} onchange={(event) => updateFilter(rule.id, { fieldId: event.currentTarget.value })}>
						{#if !field}<option value={rule.fieldId} disabled>Deleted field</option>{/if}
						{#each fields as option (option.id)}<option value={option.id}>{option.name}</option>{/each}
					</select>
					{#if field}
						<select aria-label="Comparison" value={rule.op} onchange={(event) => updateFilter(rule.id, { op: event.currentTarget.value as FilterOp })}>
							{#each filterOps(field) as entry (entry.op)}<option value={entry.op}>{entry.label}</option>{/each}
						</select>
						{#if needsValue(field, rule.op)}
							{#if (field.type === 'select' || field.type === 'multi-select') && !field.primary}
								<select aria-label="Value" value={rule.value ?? ''} onchange={(event) => updateFilter(rule.id, { value: event.currentTarget.value })}>
									<option value="" disabled>Choose…</option>
									{#each field.config?.options ?? [] as option (option.id)}<option value={option.id}>{option.label}</option>{/each}
								</select>
							{:else}
								<input aria-label="Value" type={field.type === 'date' && !field.primary ? 'date' : 'text'} inputmode={field.type === 'number' ? 'decimal' : undefined} placeholder={field.type === 'number' ? 'Number' : 'Value'} value={rule.value ?? ''} oninput={(event) => updateFilter(rule.id, { value: event.currentTarget.value })} />
							{/if}
						{:else}
							<span class="view-spacer"></span>
						{/if}
					{/if}
					<button class="view-remove" aria-label="Remove this filter" onclick={() => onFilters(filters.filter((entry) => entry.id !== rule.id))}>×</button>
				</div>
			{/each}
			<div class="view-foot">
				<button class="view-add" onclick={() => addFilter()}>+ Add filter</button>
				{#if filters.length}<button class="view-clear" onclick={() => onFilters([])}>Clear filters</button>{/if}
			</div>
		</div>
	{/if}
</div>

<div class="view-control" data-control="group">
	<button class:active={!!groupField} aria-haspopup="dialog" aria-expanded={open === 'group'} onclick={() => (open = open === 'group' ? null : 'group')} title="Group records">
		▤ Group{#if groupField}<b>1</b>{/if}
	</button>
	{#if open === 'group'}
		<div class="view-panel" data-panel="group" role="dialog" aria-label="Group records">
			<p class="view-hint">{groupField ? 'Records gathered under each value of' : 'Gather records under each value of a field.'}</p>
			{#if group && groupField}
				{@const [up, down] = directionLabels(groupField)}
				<div class="view-rule">
					<span class="view-step">by</span>
					<select aria-label="Group field" value={group.fieldId} onchange={(event) => onGroup({ fieldId: event.currentTarget.value, direction: 'asc' })}>
						{#each fields as option (option.id)}<option value={option.id}>{option.name}</option>{/each}
					</select>
					<select aria-label="Group order" value={group.direction} onchange={(event) => onGroup({ ...group, direction: event.currentTarget.value as GroupRule['direction'] })}>
						<option value="asc">{up}</option>
						<option value="desc">{down}</option>
					</select>
					<button class="view-remove" aria-label="Stop grouping" onclick={() => onGroup(null)}>×</button>
				</div>
				<div class="view-foot">
					<button class="view-add" disabled={!groupKeys.length} onclick={() => onGroup({ ...group, collapsed: allShut ? [] : [...groupKeys] })}>{allShut ? 'Expand all' : 'Collapse all'}</button>
					<button class="view-clear" onclick={() => onGroup(null)}>Remove grouping</button>
				</div>
			{:else}
				<div class="view-foot">
					<select class="view-add" aria-label="Group by" value="" onchange={(event) => { if (event.currentTarget.value) onGroup({ fieldId: event.currentTarget.value, direction: 'asc' }); event.currentTarget.value = ''; }}>
						<option value="" disabled>+ Group by…</option>
						{#each fields as option (option.id)}<option value={option.id}>{option.name}</option>{/each}
					</select>
				</div>
			{/if}
		</div>
	{/if}
</div>

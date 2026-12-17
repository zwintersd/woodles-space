<script lang="ts">
	import { tick } from 'svelte';
	import { modal } from '@shared/modal';
	import type { CollectionField, CollectionRecord, FieldValue } from './collections';
	import NumberCell from './NumberCell.svelte';
	import OptionCell from './OptionCell.svelte';

	let {
		record,
		fields,
		hidden,
		title,
		place,
		focusField,
		textOf,
		onText,
		onNumber,
		onValue,
		onCreateOption,
		onRelation,
		onStep,
		onClose
	}: {
		record: CollectionRecord;
		/** Every field in table order, hidden ones too: this is where a whole record is read. */
		fields: CollectionField[];
		hidden: Set<string>;
		title: string;
		/** Where the record sits among the rows on screen, for stepping through them. */
		place: { index: number; total: number } | null;
		/** The field to start in, from the cell it was opened from. */
		focusField?: string;
		/** How a value reads: a reference's name, a synced record's title. */
		textOf: (field: CollectionField) => string;
		onText: (fieldId: string, value: string) => void;
		onNumber: (field: CollectionField, value: number | null) => void;
		onValue: (field: CollectionField, value: FieldValue) => void;
		onCreateOption: (field: CollectionField, label: string) => void;
		onRelation: (field: CollectionField) => void;
		onStep: (by: -1 | 1, fieldId?: string) => void;
		onClose: () => void;
	} = $props();

	let body = $state<HTMLElement>();

	// Opening on a cell, or stepping to another record, lands in that field.
	// Keyed on the id, not the record: an edit replaces the record, and must not pull the cursor away.
	const recordId = $derived(record.id);
	$effect(() => {
		const id = focusField;
		void recordId;
		tick().then(() => body?.querySelector<HTMLElement>(`[data-sheet-field="${id}"] :is(textarea, input, button)`)?.focus());
	});

	function keydown(event: KeyboardEvent): void {
		if (event.key === 'Escape' && !event.defaultPrevented) { event.preventDefault(); onClose(); return; }
		const typing = event.target instanceof HTMLTextAreaElement || (event.target instanceof HTMLInputElement && event.target.type !== 'checkbox');
		if (event.altKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown') && !typing) { event.preventDefault(); step(event.key === 'ArrowUp' ? -1 : 1); }
		if ((event.metaKey || event.ctrlKey) && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) { event.preventDefault(); step(event.key === 'ArrowUp' ? -1 : 1); }
	}

	/** Steps keep you in the same field, so a column can be read down record by record. */
	function step(by: -1 | 1): void {
		onStep(by, document.activeElement?.closest<HTMLElement>('[data-sheet-field]')?.dataset.sheetField);
	}

	function fieldValue(field: CollectionField): FieldValue | undefined { return record.values[field.id]; }
	const typeName = (field: CollectionField) => (field.primary ? 'Primary' : field.type === 'multi-select' ? 'Multi-select' : field.type[0].toUpperCase() + field.type.slice(1));
</script>

<div class="modal-shade record-shade" role="presentation" onclick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
	<div class="record-sheet" role="dialog" aria-modal="true" aria-label={`Record: ${title || 'Untitled'}`} use:modal onkeydown={keydown} tabindex="-1">
		<header class="sheet-head">
			<div class="sheet-title">
				<span>RECORD{#if place}{` · ${place.index + 1} OF ${place.total}`}{/if}</span>
				<h2 class:untitled={!title}>{title || 'Untitled record'}</h2>
			</div>
			<div class="sheet-nav">
				<button aria-label="Previous record" title="Previous record (⌘↑)" disabled={!place || place.index === 0} onclick={() => step(-1)}>
					<svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 7.5 6 4l3.5 3.5" /></svg>
				</button>
				<button aria-label="Next record" title="Next record (⌘↓)" disabled={!place || place.index >= place.total - 1} onclick={() => step(1)}>
					<svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 4.5 6 8l3.5-3.5" /></svg>
				</button>
				<button class="sheet-close" aria-label="Close" title="Close (Esc)" onclick={onClose}>×</button>
			</div>
		</header>
		<div class="sheet-body" bind:this={body}>
			{#each fields as field (field.id)}
				{@const value = fieldValue(field)}
				{@const locked = !!field.sourceKey || (field.primary && !!record.sourceRef)}
				<div class="sheet-field" data-sheet-field={field.id} class:wide={field.type === 'text' || field.primary}>
					<div class="sheet-label">
						<span id={`sheet-${field.id}`}>{field.name}</span>
						<small>{typeName(field)}{#if hidden.has(field.id)} · hidden{/if}{#if field.sourceKey} · synced{/if}</small>
					</div>
					<div class="sheet-value">
						{#if locked}
							<p class="sheet-static">{textOf(field) || '—'}</p>
						{:else if field.primary}
							<input class="sheet-name" aria-labelledby={`sheet-${field.id}`} placeholder="Name this record" value={typeof value === 'string' ? value : ''} oninput={(event) => onText(field.id, event.currentTarget.value)} />
						{:else if field.type === 'text'}
							<textarea
								aria-labelledby={`sheet-${field.id}`}
								rows="3"
								placeholder="Write as much as you like"
								value={typeof value === 'string' ? value : ''}
								oninput={(event) => onText(field.id, event.currentTarget.value)}
							></textarea>
						{:else if field.type === 'url'}
							<div class="sheet-url">
								<input aria-labelledby={`sheet-${field.id}`} type="url" placeholder="https://" value={typeof value === 'string' ? value : ''} oninput={(event) => onText(field.id, event.currentTarget.value)} />
								{#if typeof value === 'string' && value}<a href={value} target="_blank" rel="noreferrer" aria-label={`Open ${value}`}>↗</a>{/if}
							</div>
						{:else if field.type === 'number'}
							<div class="sheet-box"><NumberCell value={typeof value === 'number' ? value : null} format={field.config?.format} label={field.name} onchange={(next) => onNumber(field, next)} onfocus={() => {}} onkeydown={() => {}} /></div>
						{:else if field.type === 'checkbox'}
							<button class="checkbox-cell sheet-check" class:checked={value === true} role="checkbox" aria-checked={value === true} aria-labelledby={`sheet-${field.id}`} onclick={() => onValue(field, value !== true)}>{value === true ? '✓' : ''}</button>
						{:else if field.type === 'date'}
							<input aria-labelledby={`sheet-${field.id}`} type="date" value={typeof value === 'string' ? value : ''} onchange={(event) => onValue(field, event.currentTarget.value || null)} />
						{:else if field.type === 'select' || field.type === 'multi-select'}
							<div class="sheet-box">
								<OptionCell
									single={field.type === 'select'}
									options={field.config?.options ?? []}
									value={Array.isArray(value) ? value : typeof value === 'string' && value ? [value] : []}
									width={420}
									label={field.name}
									onchange={(ids) => onValue(field, field.type === 'select' ? ids[0] ?? null : ids)}
									oncreate={(label) => onCreateOption(field, label)}
									onfocus={() => {}}
									onkeydown={() => {}}
								/>
							</div>
						{:else if field.type === 'relation'}
							<div class="sheet-relation">
								<button class="relation-cell" onclick={() => onRelation(field)}>{textOf(field) || '＋ Add relation'}</button>
								{#if textOf(field)}<button class="remove-reference" aria-label="Remove reference" title="Remove reference" onclick={() => onValue(field, null)}>×</button>{/if}
							</div>
						{/if}
					</div>
				</div>
			{/each}
		</div>
	</div>
</div>

<script lang="ts">
	let {
		rows,
		fields,
		onSelectRows,
		onDeleteRows,
		onDeleteFields,
		onClose
	}: {
		rows: number;
		fields: number;
		onSelectRows: () => void;
		onDeleteRows: () => void;
		onDeleteFields: () => void;
		onClose: () => void;
	} = $props();

	const plural = (count: number, word: string) => `${count} empty ${word}${count === 1 ? '' : 's'}`;
	const summary = $derived(!rows && !fields ? 'Nothing empty here — every row and field holds something.' : [rows ? plural(rows, 'row') : '', fields ? plural(fields, 'field') : ''].filter(Boolean).join(' · '));
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<div class="find-bar empty-bar" role="region" aria-label="Empty rows and fields" onkeydown={(event) => { if (event.key === 'Escape') { event.preventDefault(); onClose(); } }}>
	<div class="find-row">
		<span class="empty-swatch" aria-hidden="true"></span>
		<span class="empty-summary" role="status">{summary}</span>
		<button onclick={onSelectRows} disabled={!rows} title="Select the empty rows, to look them over or copy them">Select rows</button>
		<button class="empty-delete" onclick={onDeleteRows} disabled={!rows} title="Delete every empty row · undoable">Delete {rows ? plural(rows, 'row') : 'rows'}</button>
		<button class="empty-delete" onclick={onDeleteFields} disabled={!fields} title="Delete every empty field · undoable">Delete {fields ? plural(fields, 'field') : 'fields'}</button>
		<button class="find-close" onclick={onClose} aria-label="Close empty rows and fields" title="Close (Esc)" data-empty-close>×</button>
	</div>
	<p class="empty-note">Shown striped in the table. Referenced records, synced fields, and the Primary field are never counted; a 0 or a value in a hidden field keeps its row.</p>
</div>

<script lang="ts">
	import { untrack } from 'svelte';
	import { editText, formatNumber, parseNumberInput, type NumberFormat } from './numberFormat';

	let {
		value,
		format = 'plain',
		label,
		onchange,
		onfocus,
		onkeydown
	}: {
		value: number | null;
		format?: NumberFormat;
		label: string;
		onchange: (value: number | null) => void;
		onfocus: () => void;
		onkeydown: (event: KeyboardEvent) => void;
	} = $props();

	// While focused the cell holds what is being typed, which may not be a number yet ("-").
	let draft = $state<string | null>(null);
	const invalid = $derived(draft !== null && parseNumberInput(draft, format) === undefined);
	const shown = $derived(draft ?? formatNumber(value, format));

	// A value changed from outside while editing (a paste, an undo) replaces what was being typed.
	$effect(() => {
		const current = value;
		untrack(() => { if (draft !== null && parseNumberInput(draft, format) !== current) draft = editText(current, format); });
	});

	function input(text: string): void {
		draft = text;
		const parsed = parseNumberInput(text, format);
		if (parsed !== undefined && parsed !== value) onchange(parsed);
	}
</script>

<input
	class="number-cell"
	class:invalid
	inputmode="decimal"
	aria-label={label}
	aria-invalid={invalid}
	title={invalid ? 'Not a number yet; leaving the cell keeps the last number' : undefined}
	value={shown}
	onfocus={() => { draft = editText(value, format); onfocus(); }}
	onblur={() => { draft = null; }}
	oninput={(event) => input(event.currentTarget.value)}
	{onkeydown}
/>

<script lang="ts">
	import { tick } from 'svelte';
	import type { OptionShape, SelectOption } from './collections';
	import { chipStyle, chipsThatFit, creatableLabel, filterOptions, railFits, toggleOption } from './multiSelect';

	let {
		options,
		value,
		width,
		label,
		onchange,
		oncreate,
		onfocus,
		onkeydown,
		single = false
	}: {
		options: SelectOption[];
		value: string[];
		/** The column's width, which decides between the rail and chips. */
		width: number;
		label: string;
		onchange: (ids: string[]) => void;
		/** Adds an option with this label and chooses it. */
		oncreate: (label: string) => void;
		onfocus: () => void;
		/** The table's own keys: moving between cells. */
		onkeydown: (event: KeyboardEvent) => void;
		/** A select field: choosing an option replaces the one before, and the palette closes. */
		single?: boolean;
	} = $props();

	const SHAPES: Record<OptionShape, string> = {
		circle: 'M6 1.5a4.5 4.5 0 1 1 0 9 4.5 4.5 0 0 1 0-9z',
		triangle: 'M6 1.5 10.8 10H1.2z',
		square: 'M1.8 1.8h8.4v8.4H1.8z',
		diamond: 'M6 .8 11.2 6 6 11.2.8 6z',
		star: 'M6 .8l1.6 3.4 3.7.4-2.8 2.5.8 3.7L6 9 2.7 10.8l.8-3.7L.7 4.6l3.7-.4z',
		hex: 'M3.2 1.2h5.6L11.4 6 8.8 10.8H3.2L.6 6z'
	};
	// The rail keeps room for its + button.
	const PLUS = 30;

	const styled = $derived(options.map((option, index) => chipStyle(option, index)));
	const chosen = $derived(styled.filter((chip) => value.includes(chip.id)));
	const rail = $derived(railFits(options, width - PLUS));
	const shown = $derived(chipsThatFit(chosen.map((chip) => chip.label), width));

	let open = $state(false);
	let query = $state('');
	let highlight = $state(0);
	let place = $state('');
	let anchor = $state<HTMLElement | null>(null);
	let panel = $state<HTMLElement | null>(null);
	let input = $state<HTMLInputElement | null>(null);

	const matches = $derived(filterOptions(options, query));
	const fresh = $derived(creatableLabel(options, query));
	// With nothing typed, the last row starts a new option.
	const rows = $derived(matches.length + (fresh || !query.trim() ? 1 : 0));
	let naming = $state(false);

	function toggle(id: string): void {
		if (!single) { onchange(toggleOption(options, value, id)); return; }
		onchange(value.includes(id) ? [] : [id]);
		close();
	}

	async function openPalette(from: HTMLElement, seed = ''): Promise<void> {
		onfocus();
		anchor = from;
		query = seed;
		highlight = 0;
		naming = false;
		const cell = (from.closest('td') ?? from).getBoundingClientRect();
		const panelWidth = Math.min(340, Math.max(280, cell.width));
		const left = Math.max(8, Math.min(cell.left, window.innerWidth - panelWidth - 8));
		const below = window.innerHeight - cell.bottom;
		place = below > 320 || below > cell.top
			? `left:${left}px;top:${cell.bottom + 6}px;width:${panelWidth}px;max-height:${Math.max(160, below - 16)}px`
			: `left:${left}px;bottom:${window.innerHeight - cell.top + 6}px;width:${panelWidth}px;max-height:${Math.max(160, cell.top - 16)}px`;
		open = true;
		await tick();
		input?.focus();
	}

	function close(refocus = true): void {
		if (!open) return;
		open = false;
		query = '';
		if (refocus) anchor?.focus();
	}

	function pick(row: number): void {
		if (row < matches.length) toggle(matches[row].id);
		else if (fresh) { oncreate(fresh); query = ''; highlight = 0; naming = false; if (single) close(); }
		else if (naming) { oncreate(''); highlight = 0; naming = false; if (single) close(); }
		else startNaming();
	}

	function startNaming(): void {
		naming = true;
		highlight = matches.length;
		input?.focus();
	}

	function triggerKeydown(event: KeyboardEvent): void {
		const plain = !event.ctrlKey && !event.metaKey && !event.altKey;
		if (plain && (event.key === 'Enter' || event.key === ' ' || (event.key === 'ArrowDown' && event.altKey))) {
			event.preventDefault(); openPalette(event.currentTarget as HTMLElement); return;
		}
		// A digit toggles (or, in a select, chooses) that option without opening anything.
		if (plain && /^[1-9]$/.test(event.key) && options[Number(event.key) - 1]) {
			event.preventDefault(); toggle(options[Number(event.key) - 1].id); return;
		}
		if (plain && (event.key === 'Delete' || event.key === 'Backspace')) {
			event.preventDefault(); event.stopPropagation();
			if (value.length) onchange([]);
			return;
		}
		// Typing starts a search for an option.
		if (plain && event.key.length === 1 && event.key !== ' ') {
			event.preventDefault(); openPalette(event.currentTarget as HTMLElement, event.key); return;
		}
		onkeydown(event);
	}

	function railKeydown(event: KeyboardEvent): void {
		if (event.key === 'Delete' || event.key === 'Backspace') { event.preventDefault(); event.stopPropagation(); if (value.length) onchange([]); return; }
		const buttons = [...((event.currentTarget as HTMLElement).closest('.ms-rail')?.querySelectorAll<HTMLButtonElement>('button') ?? [])];
		const at = buttons.indexOf(event.currentTarget as HTMLButtonElement);
		if (event.key === 'ArrowRight' && at < buttons.length - 1) { event.preventDefault(); buttons[at + 1].focus(); return; }
		if (event.key === 'ArrowLeft' && at > 0) { event.preventDefault(); buttons[at - 1].focus(); return; }
		if (event.key === 'Enter' || event.key === ' ') return;
		onkeydown(event);
	}

	function paletteKeydown(event: KeyboardEvent): void {
		if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(); return; }
		if (event.key === 'Tab') { event.preventDefault(); close(); return; }
		if (event.key === 'ArrowDown') { event.preventDefault(); highlight = Math.min(rows - 1, highlight + 1); return; }
		if (event.key === 'ArrowUp') { event.preventDefault(); highlight = Math.max(0, highlight - 1); return; }
		if (event.key === 'Enter') { event.preventDefault(); if (naming && (fresh || !query.trim())) pick(matches.length); else if (rows) pick(Math.min(highlight, rows - 1)); return; }
		if (!query && !naming && /^[1-9]$/.test(event.key) && !event.ctrlKey && !event.metaKey && options[Number(event.key) - 1]) {
			event.preventDefault(); toggle(options[Number(event.key) - 1].id);
		}
	}

	$effect(() => {
		if (!open) return;
		const outside = (event: Event) => {
			const target = event.target as Node | null;
			if (target && (panel?.contains(target) || anchor?.contains(target))) return;
			close(false);
		};
		// The panel is fixed in place, so it closes when the table scrolls out from under it.
		const scrolled = (event: Event) => { if (!(event.target instanceof Node && panel?.contains(event.target))) close(false); };
		window.addEventListener('pointerdown', outside, true);
		window.addEventListener('scroll', scrolled, true);
		window.addEventListener('resize', scrolled);
		return () => {
			window.removeEventListener('pointerdown', outside, true);
			window.removeEventListener('scroll', scrolled, true);
			window.removeEventListener('resize', scrolled);
		};
	});
</script>

{#snippet mark(shape: OptionShape)}
	<svg class="ms-mark" aria-hidden="true" width="10" height="10" viewBox="0 0 12 12"><path d={SHAPES[shape]} /></svg>
{/snippet}

{#if rail}
	<div class="ms-rail" role="group" aria-label={label}>
		{#each styled as chip (chip.id)}
			{@const on = value.includes(chip.id)}
			<button class="ms-toggle" class:on style={chip.style} aria-pressed={on} onfocus={onfocus} onclick={(event) => { event.stopPropagation(); toggle(chip.id); }} onkeydown={railKeydown}>{chip.label}</button>
		{/each}
		<button class="ms-more-options" aria-label={`Edit ${label} options`} title="Search or add options" aria-haspopup="dialog" aria-expanded={open} onfocus={onfocus} onclick={(event) => { event.stopPropagation(); openPalette(event.currentTarget); }} onkeydown={railKeydown}>
			<svg aria-hidden="true" width="12" height="12" viewBox="0 0 12 12"><path d="M6 2v8M2 6h8" /></svg>
		</button>
	</div>
{:else}
	<button
		class="ms-trigger"
		aria-label={`${label}: ${chosen.map((chip) => chip.label).join(', ') || 'none'}`}
		aria-haspopup="dialog"
		aria-expanded={open}
		onfocus={onfocus}
		onclick={(event) => { event.stopPropagation(); if (open) close(); else openPalette(event.currentTarget); }}
		onkeydown={triggerKeydown}
	>
		{#each chosen.slice(0, shown) as chip (chip.id)}
			<span class="ms-chip" style={chip.style}>{@render mark(chip.shape)}<span>{chip.label}</span></span>
		{/each}
		{#if chosen.length > shown}<span class="ms-count" title={chosen.slice(shown).map((chip) => chip.label).join(', ')}>+{chosen.length - shown}</span>{/if}
		{#if !chosen.length}<span class="ms-add" aria-hidden="true"><svg width="11" height="11" viewBox="0 0 12 12"><path d="M6 2v8M2 6h8" /></svg></span>{/if}
	</button>
{/if}

{#if open}
	<div class="ms-palette" role="dialog" aria-label={`Choose ${label}`} style={place} bind:this={panel} onkeydown={paletteKeydown} tabindex="-1">
		<div class="ms-search">
			<svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16"><circle cx="7" cy="7" r="4.8" /><path d="m10.6 10.6 3.4 3.4" /></svg>
			<input bind:this={input} bind:value={query} oninput={() => (highlight = naming ? Number.MAX_SAFE_INTEGER : 0)} aria-label="Filter or create an option" placeholder={naming ? 'Name the new option, then press ↵' : 'Filter, or type to create…'} />
			<span class="ms-picked">{single ? (chosen.length ? '1 chosen' : 'none') : `${chosen.length} picked`}</span>
		</div>
		<div class="ms-options">
			{#each matches as option, row (option.id)}
				{@const chip = styled[options.indexOf(option)]}
				{@const on = value.includes(option.id)}
				<button class="ms-option" class:on class:hl={row === highlight} style={chip.style} aria-pressed={on} onclick={() => toggle(option.id)} onpointermove={() => (highlight = row)}>
					<span class="ms-box" class:ms-radio={single} aria-hidden="true"><svg width="11" height="11" viewBox="0 0 12 12"><path d="M2.5 6.3 5 8.7 9.5 3.5" /></svg></span>
					{@render mark(chip.shape)}
					<span class="ms-label">{option.label}</span>
					{#if !query && options.indexOf(option) < 9}<kbd>{options.indexOf(option) + 1}</kbd>{/if}
				</button>
			{/each}
			{#if fresh}
				<button class="ms-option ms-create" class:hl={highlight >= matches.length} onclick={() => pick(matches.length)} onpointermove={() => (highlight = matches.length)}>
					<span class="ms-box" aria-hidden="true"><svg width="11" height="11" viewBox="0 0 12 12"><path d="M6 2v8M2 6h8" /></svg></span>
					<span class="ms-label">Create “{fresh}”</span>
				</button>
			{:else if !query.trim()}
				<button class="ms-option ms-create" class:hl={highlight === matches.length} onclick={startNaming} onpointermove={() => (highlight = matches.length)}>
					<span class="ms-box" aria-hidden="true"><svg width="11" height="11" viewBox="0 0 12 12"><path d="M6 2v8M2 6h8" /></svg></span>
					<span class="ms-label">{naming ? 'Type a name above, or press ↵ for a blank one' : 'Add option'}</span>
				</button>
			{:else if !matches.length}
				<p class="ms-empty">No match.</p>
			{/if}
		</div>
		<div class="ms-foot">
			<span><kbd>1–9</kbd> {single ? 'choose' : 'toggle'} · <kbd>↵</kbd> pick · <kbd>esc</kbd> done</span>
			<button onclick={() => onchange([])} disabled={!value.length}>{single ? 'Clear' : 'Clear all'}</button>
		</div>
	</div>
{/if}

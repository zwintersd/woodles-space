<script lang="ts">
	import { onDestroy, onMount } from 'svelte';
	import type { WhiteboardDocument } from './model';
	import { isRevision, planRevision, type RevisionPlan, type RevisionRow } from './revision';
	import { blankTemplate, parseTemplate, type ParsedTemplate, type TemplateEntry } from './template';

	let { board, text = '', copyText = '', add, revise, close }: {
		/** The board a reply is read against: ids in it are matched to what is here. */
		board: WhiteboardDocument;
		/** A template that arrived by paste or drop, if one did. */
		text?: string;
		/** A template to hand out, shown when the clipboard would not take it. */
		copyText?: string;
		add: (parsed: ParsedTemplate, files: Map<number, File>) => Promise<void>;
		/** Does the ticked rows of a revision. */
		revise: (parsed: ParsedTemplate, accepted: Set<string>, files: Map<number, File>) => Promise<void>;
		close: () => void;
	} = $props();

	// svelte-ignore state_referenced_locally — the wizard is remounted for each new arrival.
	let draft = $state(text || copyText);
	// svelte-ignore state_referenced_locally
	let parsed = $state.raw<ParsedTemplate | null>(text ? parseTemplate(text, board) : null);
	/** What a reply about things already here would do; null when it only adds. */
	// svelte-ignore state_referenced_locally
	let plan = $state.raw<RevisionPlan | null>(planFor(parsed));
	// svelte-ignore state_referenced_locally
	let accepted = $state.raw<Set<string>>(startingTicks(plan));
	let files = $state(new Map<number, File>());
	let previews = $state<Record<number, string>>({});
	/** Which picture is being asked for; past the last one means the summary. */
	let step = $state(0);
	let message = $state('');
	let busy = $state(false);
	let panel: HTMLDivElement;

	const images = $derived(parsed?.template.images ?? []);
	const asking = $derived(images[step] ?? null);
	const sections = $derived(([['change', 'Changes'], ['add', 'New'], ['remove', 'Removals']] as const)
		.map(([kind, title]) => ({ title, rows: plan?.rows.filter((row) => row.kind === kind) ?? [] }))
		.filter((section) => section.rows.length));
	const problems = $derived([...(parsed?.problems ?? []), ...(plan?.problems ?? [])]);
	const counts = $derived(tally(parsed?.template.entries ?? []));

	onMount(() => panel.focus({ preventScroll: true }));
	onDestroy(() => Object.values(previews).forEach((url) => URL.revokeObjectURL(url)));

	function tally(entries: TemplateEntry[], into: Map<string, number> = new Map()): Map<string, number> {
		for (const entry of entries) {
			into.set(entry.type, (into.get(entry.type) ?? 0) + 1);
			if (entry.type === 'stack') tally(entry.cards, into);
			if (entry.type === 'frame') tally(entry.items, into);
		}
		return into;
	}

	function planFor(next: ParsedTemplate | null): RevisionPlan | null {
		return next && isRevision(board, next.template) ? planRevision(board, next.template) : null;
	}

	function startingTicks(next: RevisionPlan | null): Set<string> {
		return new Set(next?.rows.filter((row) => row.on).map((row) => row.key));
	}

	function toggle(row: RevisionRow) {
		const next = new Set(accepted);
		if (!next.delete(row.key)) next.add(row.key);
		accepted = next;
	}

	function read(value: string) {
		draft = value;
		const next = parseTemplate(value, board);
		if (!next) {
			message = 'No template found in that. It needs a "whiteboard": "template/1" line.';
			return;
		}
		message = '';
		parsed = next;
		plan = planFor(next);
		accepted = startingTicks(plan);
		step = 0;
	}

	async function copyBlank() {
		try {
			await navigator.clipboard.writeText(blankTemplate());
			message = 'Copied. Give it to an agent, then paste the answer here.';
		} catch {
			draft = blankTemplate();
			message = 'Copy the text below.';
		}
	}

	function supply(file: File | undefined) {
		if (!file || !asking) return;
		if (!file.type.startsWith('image/')) {
			message = 'That is not an image.';
			return;
		}
		message = '';
		const slot = asking.slot;
		if (previews[slot]) URL.revokeObjectURL(previews[slot]);
		previews = { ...previews, [slot]: URL.createObjectURL(file) };
		files = new Map(files).set(slot, file);
	}

	function skip() {
		if (!asking) return;
		const next = new Map(files);
		next.delete(asking.slot);
		files = next;
		step += 1;
	}

	function paste(event: ClipboardEvent) {
		event.stopPropagation();
		if (parsed && asking) {
			event.preventDefault();
			supply([...(event.clipboardData?.files ?? [])][0]);
		} else if (!parsed && !(event.target instanceof HTMLTextAreaElement)) {
			event.preventDefault();
			read(event.clipboardData?.getData('text/plain') ?? '');
		}
	}

	async function confirm() {
		if (!parsed || busy) return;
		busy = true;
		if (plan) await revise(parsed, accepted, files);
		else await add(parsed, files);
	}
</script>

<div class="backdrop" data-whiteboard-ui>
	<div
		bind:this={panel}
		class="wizard"
		role="dialog"
		aria-modal="true"
		aria-label="Board template"
		tabindex="-1"
		onpaste={paste}
		onkeydown={(event) => { event.stopPropagation(); if (event.key === 'Escape') close(); }}
		ondragover={(event) => { event.preventDefault(); event.stopPropagation(); }}
		ondrop={(event) => { event.preventDefault(); event.stopPropagation(); supply(event.dataTransfer?.files[0]); }}
	>
		<header>
			<h2>{plan ? 'Review changes' : parsed ? parsed.template.title || 'From a template' : 'Template'}</h2>
			<button class="close" aria-label="Close template" onclick={close}>×</button>
		</header>

		{#if !parsed}
			<p>Paste a filled template to add it, or an edited copy to review its changes.</p>
			<textarea aria-label="Template" rows="10" value={draft} oninput={(event) => (draft = event.currentTarget.value)} placeholder={'{ "whiteboard": "template/1", "items": [ … ] }'}></textarea>
			<footer>
				<button onclick={copyBlank}>Copy a blank template</button>
				<button class="primary" disabled={!draft.trim()} onclick={() => read(draft)}>Continue</button>
			</footer>
		{:else if asking}
			<p class="step">Picture {step + 1} of {images.length}</p>
			<p class="ask">{asking.ask}</p>
			{#if previews[asking.slot] && files.has(asking.slot)}<img src={previews[asking.slot]} alt="Chosen for this spot" />{/if}
			<label class="choose">
				{files.has(asking.slot) ? 'Choose a different image' : 'Choose an image'}
				<input type="file" accept="image/*" onchange={(event) => { supply(event.currentTarget.files?.[0]); event.currentTarget.value = ''; }} />
			</label>
			<small>or drop or paste one here</small>
			<footer>
				{#if step > 0}<button onclick={() => (step -= 1)}>Back</button>{/if}
				<button onclick={skip}>Skip</button>
				<button class="primary" disabled={!files.has(asking.slot)} onclick={() => (step += 1)}>Next</button>
			</footer>
		{:else}
			{#if plan}
				{#each sections as section (section.title)}
					<fieldset>
						<legend>{section.title}</legend>
						{#each section.rows as row (row.key)}
							<label class="row">
								<input type="checkbox" checked={accepted.has(row.key)} onchange={() => toggle(row)} />
								<span class="what">
									<span class="name">{row.name}</span> <small>{row.type}</small>
									{#each row.fields as field (field.name)}
										<span class="field"><b>{field.name}</b>{#if field.before}<del>{field.before}</del>{/if}{#if field.after}<ins>{field.after}</ins>{:else}<em>emptied</em>{/if}</span>
									{/each}
									{#if row.note}<span class="note">{row.note}</span>{/if}
									{#if row.stale && row.kind !== 'add'}<span class="note warn">Edited here since it was copied. Accepting uses the reply’s version.</span>{/if}
								</span>
							</label>
						{/each}
					</fieldset>
				{:else}
					<p>Nothing here differs from the board.</p>
				{/each}
			{:else if counts.size}
				<ul class="counts">
					{#each [...counts] as [type, count]}<li>{count} {type}{count === 1 ? '' : 's'}</li>{/each}
				</ul>
				{#if images.length > files.size}<p>{images.length - files.size} skipped {images.length - files.size === 1 ? 'picture becomes a card' : 'pictures become cards'} saying what was wanted.</p>{/if}
			{:else}
				<p>There is nothing here to add.</p>
			{/if}
			{#if problems.length}
				<ul class="problems">{#each problems as problem}<li>{problem}</li>{/each}</ul>
			{/if}
			<footer>
				<button onclick={() => { if (images.length) step = images.length - 1; else { parsed = null; plan = null; } }}>Back</button>
				{#if plan}
					<button class="primary" disabled={!accepted.size || busy} onclick={confirm}>Apply {accepted.size} {accepted.size === 1 ? 'change' : 'changes'}</button>
				{:else}
					<button class="primary" disabled={!counts.size || busy} onclick={confirm}>Add to board</button>
				{/if}
			</footer>
		{/if}
		<p class="message" role="status">{message}</p>
	</div>
</div>

<style>
	.backdrop { position: absolute; inset: 0; z-index: 200; display: grid; place-items: center; padding: 12px; background: #49362e40; touch-action: auto; }
	.wizard { box-sizing: border-box; width: min(440px, 100%); max-height: 100%; overflow-y: auto; padding: 16px 18px; border: 1px solid #d9ccc0; border-radius: 18px; background: #fffdf7; color: #584b44; font: 13px/1.5 var(--font-body, system-ui, sans-serif); box-shadow: 0 14px 45px #49362e33; }
	header, footer { display: flex; align-items: center; gap: 8px; }
	header { justify-content: space-between; }
	footer { justify-content: flex-end; flex-wrap: wrap; margin-top: 14px; }
	h2 { margin: 0; font: 21px Georgia, serif; overflow-wrap: anywhere; }
	button, textarea, .choose { border: 1px solid #dfd2c5; border-radius: 8px; background: #faf5eb; color: #584b44; font: inherit; }
	button, .choose { min-height: 36px; padding: 6px 12px; cursor: pointer; }
	button:disabled { opacity: .45; cursor: default; }
	button.primary { background: #a66670; border-color: #a66670; color: #fff; }
	.close { min-height: 30px; border: 0; background: transparent; font-size: 20px; }
	textarea { box-sizing: border-box; width: 100%; padding: 8px 10px; background: #fff; font: 12px/1.5 ui-monospace, monospace; resize: vertical; }
	button:focus-visible, textarea:focus-visible, .choose:focus-within { outline: 2px solid #a66670; outline-offset: 2px; }
	.step, small { color: #806e65; font-size: 11px; }
	.step { margin-bottom: 0; }
	.ask { margin-top: 2px; font: 17px/1.4 Georgia, serif; }
	img { display: block; max-width: 100%; max-height: 220px; margin-bottom: 10px; border-radius: 10px; }
	.choose { display: inline-block; margin-right: 8px; }
	.choose input { position: absolute; width: 1px; height: 1px; opacity: 0; }
	fieldset { margin: 12px 0 0; padding: 0; border: 0; }
	legend { padding: 0; font: 15px Georgia, serif; }
	.row { display: flex; gap: 10px; padding: 9px 0; border-bottom: 1px solid #eee3d8; cursor: pointer; }
	.row input { flex: none; width: 17px; height: 17px; margin: 2px 0 0; accent-color: #a66670; }
	.row input:focus-visible { outline: 2px solid #a66670; outline-offset: 2px; }
	.what { min-width: 0; overflow-wrap: anywhere; }
	.name { font-weight: 600; }
	.field, .note { display: block; margin-top: 3px; }
	.field b { margin-right: 6px; color: #806e65; font-size: 11px; font-weight: 600; }
	.field del, .field ins { display: -webkit-box; overflow: hidden; -webkit-box-orient: vertical; -webkit-line-clamp: 6; line-clamp: 6; white-space: pre-wrap; padding: 1px 6px; border-radius: 5px; }
	.field del { background: #f7e4df; color: #8a4b3f; }
	.field ins { margin-top: 2px; background: #e5efe0; color: #40624f; text-decoration: none; }
	.note { color: #806e65; font-size: 12px; }
	.note.warn { color: #8a4b3f; }
	.counts { display: flex; flex-wrap: wrap; gap: 6px; padding: 0; list-style: none; }
	.counts li { padding: 3px 10px; border-radius: 999px; background: #f3e7df; }
	.problems { padding-left: 18px; color: #8a4b3f; }
	.message { margin: 8px 0 0; color: #806e65; }
	.message:empty { display: none; }
</style>

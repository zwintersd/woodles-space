<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { HomeSuiteSurfaceState } from './homesuiteBridge';
	import './inspector.css';

	/** The inspector's contents: what is selected, its controls and actions. HomeSuite shows it beside a surface; a surface opened on its own shows it itself. */
	let { inspector, title, kind, emptyText, onControl, onCommand, children }: {
		inspector: HomeSuiteSurfaceState['inspector'];
		title: string;
		kind: string;
		emptyText: string;
		onControl: (controlId: string, value: string) => void;
		onCommand: (commandId: string) => void;
		children?: Snippet;
	} = $props();

	/**
	 * Keep a field in step with what the surface reports, but never under the
	 * caret: an echo of an earlier keystroke would otherwise land after a later
	 * one and undo it. It catches up once focus leaves.
	 */
	function controlValue(node: HTMLInputElement | HTMLSelectElement, value: string) {
		let latest = value;
		node.value = value;
		const catchUp = () => { node.value = latest; };
		node.addEventListener('blur', catchUp);
		return {
			update(next: string) {
				latest = next;
				if (node instanceof HTMLSelectElement || document.activeElement !== node) node.value = next;
			},
			destroy() { node.removeEventListener('blur', catchUp); }
		};
	}
</script>

<div class="inspector-panel">
	<div class="inspector-kicker">INSPECTOR</div>
	<h2>{title}</h2>
	<p class="inspector-kind">{kind}</p>
	{#if inspector?.rows.length}
		<dl>
			{#each inspector.rows as row}
				<div><dt>{row.label}</dt><dd>{row.value}</dd></div>
			{/each}
		</dl>
	{:else}
		<p class="inspector-empty">{emptyText}</p>
	{/if}
	{#if inspector?.controls?.length}
		<div class="inspector-controls">
			{#each inspector.controls as control (control.id)}
				{@const grouped = !!(control.tools?.length || control.swatch)}
				{#snippet field()}
					{#if control.kind === 'select'}
						<select use:controlValue={control.value} disabled={control.readonly} aria-labelledby={grouped ? `control-${control.id}` : undefined} onchange={(event) => onControl(control.id, event.currentTarget.value)}>
							{#each control.options ?? [] as option (option.value)}<option value={option.value}>{option.label}</option>{/each}
						</select>
					{:else}
						<span class="control-row">
							<input type={control.kind ?? 'text'} use:controlValue={control.value} placeholder={control.placeholder} readonly={control.readonly} aria-labelledby={grouped ? `control-${control.id}` : undefined} oninput={(event) => onControl(control.id, event.currentTarget.value)} />
							{#if control.action}
								{@const controlAction = control.action}
								<button class="control-action" type="button" aria-label={controlAction.label} title={controlAction.label} onclick={(event) => { event.preventDefault(); onCommand(controlAction.commandId); }}>
									<svg aria-hidden="true" width="12" height="12" viewBox="0 0 12 12"><path d="M3 3l6 6M9 3l-6 6" /></svg>
								</button>
							{/if}
						</span>
					{/if}
				{/snippet}
				{#if grouped}
					<!-- Its buttons sit in the label's row, so this is no <label>: a label would hand its clicks to the first button. -->
					<div class="control-group">
						<span class="control-head">
							{#if control.swatch}<i class="control-swatch" style={`background:${control.swatch}`} aria-hidden="true"></i>{/if}
							<span id={`control-${control.id}`}>{control.label}</span>
							<span class="control-tools">
								{#each control.tools ?? [] as tool (tool.commandId)}
									<button type="button" aria-label={tool.label} title={tool.label} onclick={() => onCommand(tool.commandId)}>
										{#if tool.icon === 'swatch'}<svg aria-hidden="true" width="12" height="12" viewBox="0 0 12 12"><path d="M6 1.5a4.5 4.5 0 1 0 0 9c.8 0 1.2-.5 1.2-1.1 0-.7-.6-.9-.6-1.5 0-.5.4-.9 1-.9h1.1c1.2 0 1.8-.8 1.8-1.9C10.5 3.1 8.5 1.5 6 1.5z" /><circle cx="3.8" cy="5.4" r=".6" /><circle cx="5.6" cy="3.7" r=".6" /><circle cx="7.9" cy="4.1" r=".6" /></svg>
										{:else}<svg aria-hidden="true" width="12" height="12" viewBox="0 0 12 12"><path d={tool.icon === 'up' ? 'M3 7.5 6 4.5l3 3' : 'M3 4.5 6 7.5l3-3'} /></svg>{/if}
									</button>
								{/each}
							</span>
						</span>
						{@render field()}
					</div>
				{:else}
					<label>{control.label}{@render field()}</label>
				{/if}
			{/each}
		</div>
	{/if}
	{#if inspector?.actions?.length}
		<div class="inspector-actions">
			{#each inspector.actions as action}
				<button disabled={action.enabled === false} onclick={() => onCommand(action.commandId)}>{action.label}</button>
			{/each}
		</div>
	{/if}
	{@render children?.()}
</div>

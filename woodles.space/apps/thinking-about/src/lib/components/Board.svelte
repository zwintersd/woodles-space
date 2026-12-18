<script lang="ts">
	import { COLUMNS } from '$lib/constants';
	import { thinkingAbout } from '$lib/thinkingAbout.svelte';
	import Column from './Column.svelte';

	let isEmpty = $derived(thinkingAbout.entries.length === 0);
</script>

<div class="board-shell">
	{#if isEmpty}
		<p class="empty-guide">Start with one thing that keeps orbiting.</p>
	{/if}

	<div class="board">
		{#each COLUMNS as column, i (column.key)}
			<Column {column} index={i} />
		{/each}
	</div>
</div>

<style>
	.board-shell {
		display: flex;
		flex-direction: column;
		gap: 0.75rem;
	}

	/* the one hint an empty board gives: a plain line, not a banner — the
	   section rows below already name what goes where */
	.empty-guide {
		margin: 0 0.2rem;
		font-family: var(--ta-font-sans);
		font-size: 0.82rem;
		color: var(--ta-muted);
		animation: ta-rise 0.5s var(--ta-ease-spring) both;
	}

	.board {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		background: var(--ta-surface);
		border: 1px solid rgba(255, 255, 255, 0.9);
		border-radius: var(--ta-radius-md);
		box-shadow: var(--ta-shadow-lg);
		overflow: hidden;
		animation: ta-board-in 0.55s var(--ta-ease-glide) both;
	}

	/* the card itself settles first and everything inside it arrives on top
	   of that — see Column for the rest of the cascade */
	@keyframes ta-board-in {
		from {
			opacity: 0;
			transform: translateY(12px) scale(0.992);
		}
		to {
			opacity: 1;
			transform: none;
		}
	}

	@media (max-width: 860px) {
		.board {
			grid-template-columns: 1fr;
		}
	}
</style>

import { optionSwatch, type OptionShape, type SelectOption } from './collections';

/** Rough rendered widths at the cell's 12.5px type: chips carry a mark, rail buttons only padding. */
const CHAR = 6.6;
const CHIP_PAD = 30;
const RAIL_PAD = 18;
const GAP = 5;
const CELL_PAD = 20;
const MORE = 34;
const RAIL_MAX = 5;

export type ChipStyle = { label: string; id: string; style: string; shape: OptionShape };

export function chipStyle(option: SelectOption, index: number): ChipStyle {
	const swatch = optionSwatch(option.tint, index);
	return { id: option.id, label: option.label, shape: swatch.shape, style: `--opt-fill:${swatch.fill};--opt-solid:${swatch.solid};--opt-ink:${swatch.ink};--opt-on:${swatch.on}` };
}

/** A short field shows every option as a toggle when they all fit across the column. */
export function railFits(options: readonly SelectOption[], width: number): boolean {
	if (options.length < 2 || options.length > RAIL_MAX) return false;
	const needed = options.reduce((sum, option) => sum + option.label.length * CHAR + RAIL_PAD, 0) + GAP * (options.length - 1);
	return needed <= width - CELL_PAD;
}

/** How many of the chosen chips fit before the rest fold into a +N counter. Always at least one. */
export function chipsThatFit(labels: readonly string[], width: number): number {
	let used = 0;
	for (let index = 0; index < labels.length; index += 1) {
		const chip = labels[index].length * CHAR + CHIP_PAD + (index ? GAP : 0);
		const reserve = index < labels.length - 1 ? MORE + GAP : 0;
		if (index > 0 && used + chip + reserve > width - CELL_PAD) return index;
		used += chip;
	}
	return labels.length;
}

/** The chosen ids in the field's option order, so chips never reshuffle as they are toggled. */
export function toggleOption(options: readonly SelectOption[], chosen: readonly string[], id: string): string[] {
	const next = chosen.includes(id) ? chosen.filter((entry) => entry !== id) : [...chosen, id];
	const order = new Map(options.map((option, index) => [option.id, index]));
	return next.filter((entry) => order.has(entry)).sort((a, b) => order.get(a)! - order.get(b)!);
}

export function filterOptions(options: readonly SelectOption[], query: string): SelectOption[] {
	const wanted = query.trim().toLowerCase();
	return wanted ? options.filter((option) => option.label.toLowerCase().includes(wanted)) : [...options];
}

/** A query names a new option only when no option already has that label. */
export function creatableLabel(options: readonly SelectOption[], query: string): string | null {
	const label = query.trim();
	if (!label) return null;
	return options.some((option) => option.label.trim().toLowerCase() === label.toLowerCase()) ? null : label;
}

/** Each option's mark, so options differ by shape as well as color. */
export const OPTION_SHAPES: Record<OptionShape, string> = {
	circle: 'M6 1.5a4.5 4.5 0 1 1 0 9 4.5 4.5 0 0 1 0-9z',
	triangle: 'M6 1.5 10.8 10H1.2z',
	square: 'M1.8 1.8h8.4v8.4H1.8z',
	diamond: 'M6 .8 11.2 6 6 11.2.8 6z',
	star: 'M6 .8l1.6 3.4 3.7.4-2.8 2.5.8 3.7L6 9 2.7 10.8l.8-3.7L.7 4.6l3.7-.4z',
	hex: 'M3.2 1.2h5.6L11.4 6 8.8 10.8H3.2L.6 6z'
};

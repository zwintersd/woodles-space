export type NumberFormat = 'plain' | 'percent' | 'currency';

export const NUMBER_FORMATS: readonly { value: NumberFormat; label: string }[] = [
	{ value: 'plain', label: 'Plain · 1200.5' },
	{ value: 'percent', label: 'Percent · 45%' },
	{ value: 'currency', label: 'Currency · $1,200.50' }
];

/** Percent is stored as a fraction, as a spreadsheet does: 45% is 0.45. */
export function formatNumber(value: number | null, format: NumberFormat = 'plain'): string {
	if (value === null || !Number.isFinite(value)) return '';
	if (format === 'percent') return new Intl.NumberFormat('en-US', { style: 'percent', maximumFractionDigits: 2 }).format(value);
	if (format === 'currency') return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(value);
	return String(value);
}

/** What the cell shows while it is edited: the number as typed, a percent in hundreds. */
export function editText(value: number | null, format: NumberFormat = 'plain'): string {
	if (value === null || !Number.isFinite(value)) return '';
	return format === 'percent' ? `${Number((value * 100).toPrecision(12))}%` : String(value);
}

/**
 * Reads what was typed: null for nothing, undefined for something that isn't a
 * number yet ("-", "1.2.3"). Symbols and thousands commas are allowed; in a
 * percent field "45" and "45%" both mean 45%, and "0.45" stays 0.45%.
 */
export function parseNumberInput(text: string, format: NumberFormat = 'plain'): number | null | undefined {
	const trimmed = text.trim();
	if (!trimmed) return null;
	const negative = /^\(.*\)$/.test(trimmed);
	const bare = trimmed.replace(/^\(|\)$/g, '').replace(/[$€£¥%\s]/g, '').replace(/,(?=\d{3}(\D|$))/g, '');
	if (!/^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(bare)) return undefined;
	const number = Number(bare) * (negative ? -1 : 1);
	if (!Number.isFinite(number)) return undefined;
	return format === 'percent' ? Number((number / 100).toPrecision(12)) : number;
}

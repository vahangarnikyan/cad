/** Sizes of distribution boards as sold: [rows, modules per row]. A module is 18 mm wide. */
export type BoardSize = [rows: number, cols: number];
export interface BoardRange {
  id: string;
  maker: string;
  name: string;
  sizes: BoardSize[];
}

/** Only sizes found in the makers' or their dealers' listings (December 2026); other sizes can be entered as custom. */
export const RANGES: BoardRange[] = [
  { id: 'abb-mistral41f', maker: 'ABB', name: 'Mistral41F', sizes: [[1, 4], [1, 6], [1, 12], [1, 18], [2, 12], [2, 18], [3, 12], [3, 18], [4, 12], [4, 18]] },
  { id: 'legrand-practibox-s', maker: 'Legrand', name: 'Practibox S', sizes: [[1, 12], [1, 18], [2, 12], [2, 18], [3, 12], [3, 18], [4, 12], [4, 18]] },
  { id: 'legrand-drivia', maker: 'Legrand', name: 'Drivia', sizes: [[1, 13], [1, 18], [2, 13], [2, 18], [3, 13], [3, 18], [4, 13], [4, 18]] },
  { id: 'schneider-easy9', maker: 'Schneider Electric', name: 'Easy9', sizes: [[1, 8], [2, 12], [3, 12]] },
  { id: 'schneider-resi9', maker: 'Schneider Electric', name: 'Resi9', sizes: [[1, 13], [2, 13], [2, 18], [3, 13], [3, 18], [3, 24], [4, 13]] },
  { id: 'hager-volta', maker: 'Hager', name: 'Volta', sizes: [[2, 12], [3, 12], [4, 12], [5, 12]] },
  { id: 'hager-golf', maker: 'Hager', name: 'Golf', sizes: [[1, 8], [1, 12], [1, 18], [2, 12], [2, 18], [3, 12], [3, 18], [4, 12], [4, 18]] },
];
export const CUSTOM = 'custom';
export const CUSTOM_LIMITS = { rows: [1, 6], cols: [4, 36] } as const;

/** The sizes of a range from small to large; for a custom board, the ones with rows as wide as now come first. */
export function sizesOf(range: string, cols = 12): BoardSize[] {
  const known = RANGES.find((r) => r.id === range)?.sizes;
  if (known) return [...known].sort((a, b) => a[0] * a[1] - b[0] * b[1] || a[0] - b[0]);
  const sizes: BoardSize[] = [];
  for (let c = cols; c <= CUSTOM_LIMITS.cols[1]; c++) for (let r = CUSTOM_LIMITS.rows[0]; r <= CUSTOM_LIMITS.rows[1]; r++) sizes.push([r, c]);
  return sizes;
}

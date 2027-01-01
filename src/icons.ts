// Small line drawings for the order buttons.
const icon = (body: string) => `<svg viewBox="0 0 24 24" aria-hidden="true">${body}</svg>`;
const men = (spots: [number, number][]) => spots.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="1.5" fill="currentColor" stroke="none"/>`).join('');
export const ICONS: Record<string, string> = {
  ready: icon('<path d="M12 21V3M12 3l-1 3M9 21h6l-1-6h-4z"/>'),
  aim: icon('<path d="M2 15l4-3h16M2 15v3l5-3 3-3M17 8v8M13.5 12h7"/>'),
  fire: icon('<path d="M2 14h9M14 14l7-6M15 14h7M14 14l6 5M13 10l2-5M13 18l2 3"/>'),
  reload: icon('<path d="M9 21V9h6v12M12 2v12M9.5 11.5L12 14l2.5-2.5M10 2h4"/>'),
  atWill: icon('<path d="M4 12a8 8 0 0 1 14-5l2 2M20 4v5h-5M20 12a8 8 0 0 1-14 5l-2-2M4 20v-5h5"/>'),
  charge: icon('<path d="M4 20L18 6M18 6l2-3-3 2M20 20L6 6M6 6L4 3l3 2M5 16l3 3M19 16l-3 3"/>'),
  line: icon(men([[3, 12], [7.5, 12], [12, 12], [16.5, 12], [21, 12]])),
  column: icon(men([[9, 5], [15, 5], [9, 10], [15, 10], [9, 15], [15, 15], [9, 20], [15, 20]])),
  square: icon(men([[5, 5], [12, 5], [19, 5], [5, 12], [19, 12], [5, 19], [12, 19], [19, 19]])),
  skirmish: icon(men([[3, 8], [12, 8], [21, 8], [7.5, 16], [16.5, 16]])),
  face: icon('<path d="M5 21V13a6 6 0 0 1 6-6h9M16 3l4 4-4 4M2 21h6"/>'),
  dig: icon('<path d="M2 20c3-7 8-9 11-9s6 3 9 9zM12 2v9M9 2h6M9.5 8L12 11l2.5-3"/>'),
  build: icon('<path d="M4 21L14 10M10 6l4-3 7 7-3 4zM10 6l4 4"/>'),
  stakes: icon('<path d="M3 21L9 6M9 21l6-15M15 21l6-15M2 15h17"/>'),
  replay: icon('<path d="M4 12a8 8 0 1 0 3-6M7 2v4h4M10 9l5 3-5 3z"/>'),
  chop: icon('<path d="M5 21L15 6M12 4l3 2 5-1-1 7-6-3-3-2z"/>'),
  bridge: icon('<path d="M2 9h20M2 13h20M5 9v11M12 9v11M19 9v11M2 5v4M22 5v4"/>'),
  stop: icon('<path d="M8 3h8l5 5v8l-5 5H8l-5-5V8zM8 12h8"/>'),
  general: icon('<path d="M2 15c3-7 7-9 10-9s7 2 10 9c-6-3-14-3-20 0zM12 6v5M6 18h12"/>'),
  reinforce: icon('<path d="M5 21V3h11l-2 4 2 4H5M18 14v7M14.5 17.5h7"/>'),
  truce: icon('<path d="M6 22V2M6 3h13v9H6M10 20l3-3 3 2 4-4"/>'),
  surrender: icon('<path d="M5 22V3M5 4c5-3 8 3 15 0v10c-7 3-10-3-15 0"/>'),
};

const ICONS = {
  panelLeft:
    '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16"/>',
  bookmark:
    '<path d="M6.5 4.5A1.5 1.5 0 0 1 8 3h8a1.5 1.5 0 0 1 1.5 1.5V21L12 17.4 6.5 21V4.5Z"/>',
  bookmarkFilled:
    '<path d="M6.5 4.5A1.5 1.5 0 0 1 8 3h8a1.5 1.5 0 0 1 1.5 1.5V21L12 17.4 6.5 21V4.5Z" fill="currentColor" stroke="none"/>',
  chevronLeft: '<path d="m14.5 6-6 6 6 6"/>',
  chevronRight: '<path d="m9.5 6 6 6-6 6"/>',
  chevronDown: '<path d="m6 9.5 6 6 6-6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  palette:
    '<path d="M12 3a9 9 0 1 0 0 18c1.2 0 2.1-.9 2.1-2 0-.5-.2-1-.6-1.4-.3-.4-.5-.8-.5-1.3 0-1.1.9-2 2-2h1.9A4.1 4.1 0 0 0 21 10.2C21 6.2 17 3 12 3Z"/><circle cx="7.7" cy="11.2" r="1" fill="currentColor" stroke="none"/><circle cx="10.2" cy="7.6" r="1" fill="currentColor" stroke="none"/><circle cx="14.5" cy="7.5" r="1" fill="currentColor" stroke="none"/>',
  check: '<path d="m5 12.5 4.2 4.2L19 7"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  pencil:
    '<path d="M4 20h4l10.3-10.3a2.1 2.1 0 0 0-3-3L5 17v3Z"/><path d="m13.8 8.2 3 3"/>',
  trash:
    '<path d="M4 7h16M9 7V4.5h6V7M6.5 7l.8 12.2a1.5 1.5 0 0 0 1.5 1.3h6.4a1.5 1.5 0 0 0 1.5-1.3L18.5 7M10 11v5.5M14 11v5.5"/>',
  list:
    '<path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r=".9" fill="currentColor" stroke="none"/><circle cx="4.5" cy="12" r=".9" fill="currentColor" stroke="none"/><circle cx="4.5" cy="18" r=".9" fill="currentColor" stroke="none"/>',
  lock:
    '<rect x="5" y="10.5" width="14" height="10" rx="2"/><path d="M8 10.5V7.8a4 4 0 0 1 8 0v2.7M12 14.5v2.5"/>',
  eye:
    '<path d="M2.5 12S6 5.8 12 5.8 21.5 12 21.5 12 18 18.2 12 18.2 2.5 12 2.5 12Z"/><circle cx="12" cy="12" r="2.8"/>',
  eyeOff:
    '<path d="m3 3 18 18M10.6 6.1c.5-.2.9-.3 1.4-.3 6 0 9.5 6.2 9.5 6.2a17 17 0 0 1-2.7 3.4M6.5 6.9A16 16 0 0 0 2.5 12S6 18.2 12 18.2c1.3 0 2.5-.3 3.6-.8M9.9 9.9a3 3 0 0 0 4.2 4.2"/>',
  alert:
    '<path d="M10.3 4.2 2.8 17.3A2 2 0 0 0 4.5 20h15a2 2 0 0 0 1.7-2.7L13.7 4.2a2 2 0 0 0-3.4 0Z"/><path d="M12 9v4.5M12 16.8h.01"/>',
  fileText:
    '<path d="M6 3h8l4 4v14H6V3Z"/><path d="M14 3v4h4M9 12h6M9 16h6"/>',
  folderOpen:
    '<path d="M3.5 7.5V6a1.5 1.5 0 0 1 1.5-1.5h4.2l2 2H18A1.5 1.5 0 0 1 19.5 8v1.5"/><path d="M4.2 9.5h16l-2.2 9H2l2.2-9Z"/>',
  refresh:
    '<path d="M20 11a8 8 0 0 0-14.5-4M4 5v4h4M4 13a8 8 0 0 0 14.5 4M20 19v-4h-4"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 7.6h.01"/>',
  bookOpen:
    '<path d="M12 7c-2.8-2-6.4-2.4-9-1.5v12c2.6-.9 6.2-.5 9 1.5 2.8-2 6.4-2.4 9-1.5v-12c-2.6-.9-6.2-.5-9 1.5Z"/><path d="M12 7v12"/>',
  maximize:
    '<path d="M8 3H5a2 2 0 0 0-2 2v3M21 8V5a2 2 0 0 0-2-2h-3M3 16v3a2 2 0 0 0 2 2h3M16 21h3a2 2 0 0 0 2-2v-3"/>',
  minimize:
    '<path d="M8 3v3a2 2 0 0 1-2 2H3M21 8h-3a2 2 0 0 1-2-2V3M3 16h3a2 2 0 0 1 2 2v3M16 21v-3a2 2 0 0 1 2-2h3"/>',
  sparkles:
    '<path d="m12 3-1.9 5.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3Z"/><path d="M5 3v4M3 5h4M6 17v4M4 19h4"/>',
  globe:
    '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
  pointer:
    '<path d="m5 3 14 7-6.2 1.8L10.6 18 5 3Z"/><path d="m13 13 5 6"/>',
  highlighter:
    '<path d="m14.5 4 5.5 5.5L10 19.5H5.5V15L14.5 4Z"/><path d="m11.5 7 5.5 5.5M3.5 21h17"/>',
  type:
    '<path d="M5 5h14M12 5v14M8.5 19h7"/>',
  undo:
    '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5a5.5 5.5 0 0 1-5.5 5.5H11"/>',
  redo:
    '<path d="m15 14 5-5-5-5"/><path d="M20 9H9.5A5.5 5.5 0 0 0 4 14.5 5.5 5.5 0 0 0 9.5 20H13"/>',
  save:
    '<path d="M5 3h11l3 3v15H5V3Z"/><path d="M8 3v6h8V3M8 21v-7h8v7"/>',
  comment:
    '<path d="M5 4h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-7l-4 3v-3H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z"/><path d="M7.5 9h9M7.5 13h6"/>',
} as const;

export type IconName = keyof typeof ICONS;

/** Inline icon markup. Only constants from ICONS are inserted as HTML. */
export function icon(name: IconName, size = 18, extraClass = ''): string {
  const className = `icon${extraClass ? ` ${extraClass}` : ''}`;
  return `<svg class="${className}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${ICONS[name]}</svg>`;
}

/** Utilidades visuales compartidas (avatares, nombres, pills de etiquetas) */

const AVATAR = [
  { bg: '#dbeafe', fg: '#1d4ed8' }, // azul
  { bg: '#e0e7ff', fg: '#4338ca' }, // índigo
  { bg: '#ccfbf1', fg: '#0f766e' }, // teal
  { bg: '#d1fae5', fg: '#047857' }, // esmeralda
  { bg: '#fef3c7', fg: '#b45309' }, // ámbar
  { bg: '#ede9fe', fg: '#6d28d9' }, // violeta
];

function hash(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h);
}

export function avatarColors(seed: string) {
  return AVATAR[hash(seed) % AVATAR.length];
}

export function initials(name: string): string {
  const parts = name
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (!parts.length) return '';
  const a = parts[0][0] ?? '';
  const b = parts.length > 1 ? parts[parts.length - 1][0] : parts[0][1] ?? '';
  return (a + b).toUpperCase();
}

/** "tomas" → "Tomas"; no toca siglas ni nombres ya escritos con mayúsculas */
export function niceName(name: string): string {
  const t = name.trim();
  if (!t) return t;
  if (t === t.toLowerCase()) return t.charAt(0).toUpperCase() + t.slice(1);
  return t;
}

/** Fondo y texto legibles a partir del color de la etiqueta */
export function tint(color: string) {
  return {
    backgroundColor: `color-mix(in srgb, ${color} 13%, white)`,
    color: `color-mix(in srgb, ${color} 62%, #0f172a)`,
    borderColor: `color-mix(in srgb, ${color} 30%, white)`,
  };
}

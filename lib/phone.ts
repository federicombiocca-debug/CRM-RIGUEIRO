/**
 * Normalización de teléfonos al formato que usa WhatsApp (solo dígitos).
 * Argentina (celulares): 54 + 9 + código de área + número  → 13 dígitos. Ej: 5492235551234
 *
 * Acepta formas habituales:
 *   +54 9 223 555-1234 · +54 223 555-1234 · 0223 15 555-1234 · 223 15 5551234
 *   15 555-1234 (usa el código de área por defecto) · 555-1234 (idem)
 *   Números de otros países con "+" o "00" adelante se guardan tal cual.
 */

export const DEFAULT_AREA_CODE = (process.env.NEXT_PUBLIC_DEFAULT_AREA_CODE ?? '223').replace(/\D/g, '');

function fixArgentine(national: string, area: string, fromInternational: boolean): string | null {
  let n = national;

  // Con prefijo internacional: el "9" de celular puede venir o no
  if (fromInternational && n.startsWith('9') && (n.length === 11 || n.length === 13)) n = n.slice(1);

  // Prefijo de larga distancia nacional
  if (n.startsWith('0')) n = n.slice(1);

  // Quitar el "15" que va después del código de área (área de 2, 3 o 4 dígitos)
  if (n.length === 12) {
    for (const a of [2, 3, 4]) {
      if (n.slice(a, a + 2) === '15') {
        n = n.slice(0, a) + n.slice(a + 2);
        break;
      }
    }
  }

  // "15" sin código de área (número local)
  if (n.startsWith('15') && n.length < 12 && area && area.length + n.length - 2 === 10) n = n.slice(2);

  // Número local sin código de área
  if (n.length < 10 && area && area.length + n.length === 10) n = area + n;

  if (n.length !== 10) return null;
  return '549' + n;
}

export function normalizePhone(raw: string | null | undefined, area: string = DEFAULT_AREA_CODE): string | null {
  if (!raw) return null;
  const s = String(raw).split(':::')[0].trim(); // Google Contacts separa varios números con ":::"
  if (!s) return null;

  const hasPlus = s.startsWith('+');
  const hasDoubleZero = /^00/.test(s.replace(/[^\d]/g, '')) && !hasPlus;
  let d = s.replace(/\D/g, '');
  if (hasDoubleZero) d = d.slice(2);
  if (!d) return null;

  const international = hasPlus || hasDoubleZero;

  if (international) {
    if (d.startsWith('54')) return fixArgentine(d.slice(2), area, true);
    return d.length >= 8 && d.length <= 15 ? d : null;
  }

  // Sin "+": si ya viene completo con 54
  if (d.startsWith('549') && d.length === 13) return d;
  if (d.startsWith('54') && (d.length === 12 || d.length === 14)) return fixArgentine(d.slice(2), area, true);

  return fixArgentine(d, area, false);
}

/** Formato legible: 5492235551234 → +54 9 223 555-1234 (aprox. para área de 3 dígitos) */
export function formatPhone(phone: string): string {
  if (/^549\d{10}$/.test(phone)) {
    const n = phone.slice(3);
    if (n.startsWith('11')) return `+54 9 11 ${n.slice(2, 6)}-${n.slice(6)}`;
    return `+54 9 ${n.slice(0, 3)} ${n.slice(3, 6)}-${n.slice(6)}`;
  }
  return `+${phone}`;
}

'use client';

/** Comandos que viajan entre pantallas: en Contactos se ejecutan directo, en otras se navega */
export type CrmCommand =
  | { type: 'open-contact'; id: string }
  | { type: 'new-contact' }
  | { type: 'view'; view: string }
  | { type: 'import' }
  | { type: 'template' }
  | { type: 'whatsapp' };

export function sendCommand(cmd: CrmCommand) {
  if (window.location.pathname === '/') {
    window.dispatchEvent(new CustomEvent<CrmCommand>('crm:command', { detail: cmd }));
    return;
  }
  const q = new URLSearchParams();
  if (cmd.type === 'open-contact') q.set('contacto', cmd.id);
  else if (cmd.type === 'view') q.set('vista', cmd.view);
  else q.set('abrir', cmd.type);
  window.location.href = `/?${q.toString()}`;
}


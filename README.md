# CRM Inmobiliario

Contactos, etiquetas, notas y envío rápido por WhatsApp (`wa.me`).
Hecho con Next.js + Tailwind + Supabase. Se publica gratis en Vercel.

## Estructura

```
crm-inmobiliario/
├── app/
│   ├── api/webhook/whatsapp/route.ts   ← webhook de Evolution API (opcional, para más adelante)
│   ├── globals.css
│   ├── layout.tsx
│   └── page.tsx                        ← pantalla principal
├── components/
│   ├── AuthGate.tsx                    ← pantalla de ingreso (email + contraseña)
│   ├── CrmApp.tsx                      ← lógica principal: paginación, filtros, tiempo real
│   ├── ContactList.tsx                 ← lista con botón "Escribir"
│   ├── ContactPanel.tsx                ← ficha lateral (nombre, estado, etiquetas, notas)
│   ├── Filters.tsx                     ← búsqueda, estado y etiquetas
│   ├── ImportModal.tsx                 ← importar CSV / pegar lista
│   ├── LabelChip.tsx
│   ├── Modal.tsx
│   ├── NewContactModal.tsx             ← carga rápida manual
│   └── TemplateBar.tsx                 ← plantilla de mensaje con {nombre}
├── lib/
│   ├── data.ts                         ← todas las consultas a Supabase
│   ├── format.ts                       ← fechas, plantilla, enlace wa.me
│   ├── importParse.ts                  ← lectura de CSV y listas pegadas
│   ├── phone.ts                        ← normalización de teléfonos argentinos
│   ├── supabase.ts                     ← conexión
│   └── types.ts
├── supabase/schema.sql                 ← base de datos (se ejecuta en Supabase)
├── .env.example                        ← variables necesarias
├── next.config.ts · package.json · postcss.config.mjs · tsconfig.json
```

---

## Guía para dejarlo andando (≈ 30 minutos)

### Paso 1 · Supabase (la base de datos)

1. Entrá a **supabase.com** → *Start your project* → creá una cuenta.
2. **New project** → nombre `crm-inmobiliario`, una contraseña (guardala) y región **São Paulo** (la más cercana).
3. Esperá 1–2 minutos a que se cree.
4. Menú izquierdo → **SQL Editor** → *New query* → pegá **todo** el contenido de `supabase/schema.sql` → **Run**.
   Tiene que decir *Success*. (Se puede volver a ejecutar sin perder datos.)
5. Menú → **Authentication → Users → Add user → Create new user**: tu email y una contraseña. Marcá *Auto Confirm User*.
   Ese es tu usuario para entrar al CRM.
6. Menú → **Authentication → Sign In / Providers**: desactivá **Allow new users to sign up** (así nadie más puede registrarse).
7. Menú → **Project Settings → API Keys** (o el botón **Connect** arriba). Copiá y guardá:
   - **Project URL** (ej. `https://abcd1234.supabase.co`)
   - **Publishable key** (empieza con `sb_publishable_`) — si solo ves *anon key*, sirve igual.

### Paso 2 · GitHub (donde se guarda el código)

1. Entrá a **github.com** → creá una cuenta.
2. Arriba a la derecha **+ → New repository** → nombre `crm-inmobiliario` → **Private** → *Create repository*.
3. En la página nueva, tocá **uploading an existing file**.
4. Descomprimí el `.zip` en tu computadora, abrí la carpeta `crm-inmobiliario` y **arrastrá todo su contenido** (las carpetas `app`, `components`, `lib`, `supabase` y los archivos sueltos) al navegador.
5. Abajo → **Commit changes**.

### Paso 3 · Vercel (publicarlo en internet)

1. Entrá a **vercel.com** → *Sign Up* → **Continue with GitHub**.
2. **Add New… → Project** → buscá `crm-inmobiliario` → **Import** (si no aparece, tocá *Adjust GitHub App Permissions* y dale acceso).
3. Abrí **Environment Variables** y cargá estas tres (nombre exacto, valor tuyo):

   | Name | Value |
   |---|---|
   | `NEXT_PUBLIC_SUPABASE_URL` | la Project URL del paso 1.7 |
   | `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | la Publishable key (o anon key) |
   | `NEXT_PUBLIC_DEFAULT_AREA_CODE` | `223` (tu característica) |

4. **Deploy**. En 1–2 minutos te da una dirección tipo `crm-inmobiliario-xxxx.vercel.app`.
5. Abrila, entrá con el email y la contraseña del paso 1.5. Listo.

> Si cambiás una variable después, hay que volver a publicar: *Deployments → ⋯ → Redeploy*.

### Paso 4 · Cargar tus contactos

**Desde Google Contactos:** contacts.google.com → *Exportar* → **CSV de Google** → en el CRM: **Importar CSV / Pegar lista** → elegí el archivo. Las columnas se detectan solas; revisá la vista previa, elegí una etiqueta si querés y tocá **Importar**.

**Desde Excel:** dejá una columna de nombre y una de teléfono → *Guardar como → CSV* → igual que arriba.

**Pegando:** una persona por línea, ej. `Juan Pérez, 223 555-1234`.

Los teléfonos se convierten solos al formato de WhatsApp (`+54 9 …`). Los repetidos no se duplican.

### Uso diario

1. Escribí el mensaje de la propiedad arriba (usá `{nombre}` para el nombre del cliente).
2. Filtrá por etiqueta (ej. **2 Ambientes** + **Activo**) o buscá por texto.
3. Tocá **Escribir** en cada cliente: se abre WhatsApp con el mensaje listo, vos lo enviás. El CRM marca *Contactado hoy*.

---

## Más adelante (opcional): sincronizar con WhatsApp vía Evolution API

El webhook ya está en `app/api/webhook/whatsapp/route.ts`. Para activarlo:

1. En Vercel agregá `SUPABASE_SERVICE_ROLE_KEY` (Supabase → API Keys → *Secret key*), `WEBHOOK_SECRET` (una clave larga inventada) y, opcional, `EVOLUTION_INSTANCE`.
2. En Evolution API configurá el webhook apuntando a `https://TU-APP.vercel.app/api/webhook/whatsapp` con el encabezado `x-webhook-secret` y los eventos `MESSAGES_UPSERT`, `LABELS_EDIT`, `LABELS_ASSOCIATION` (detalle al inicio del archivo).

⚠️ Evolution API no es oficial de WhatsApp: existe riesgo de suspensión del número.

**Nota:** las etiquetas que crees o asignes desde el CRM quedan en el CRM; no se copian a tu WhatsApp Business.

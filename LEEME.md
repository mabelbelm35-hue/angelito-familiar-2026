# Angelito Familiar

Aplicación web estática para organizar un intercambio familiar de regalos con restricciones mutuas, asignaciones cifradas de extremo a extremo y lista de deseos individual. El sitio público se sirve desde GitHub Pages y delega el almacenamiento y el sorteo en una Edge Function de Supabase.

## Propósito y características

- Panel de organización protegido por una clave aleatoria generada en el navegador.
- Alta de participantes con enlaces individuales de invitación de un solo uso.
- Reglas mutuas de exclusión entre parejas de participantes (por ejemplo, padres e hijos o cónyuges).
- Lista de deseos opcional por participante (hasta 600 caracteres), editable tanto al inscribirse como antes o después del sorteo.
- Privacidad criptográfica: cada participante protege su clave privada RSA con su contraseña mediante PBKDF2 y AES-GCM en su propio dispositivo. La función de servidor cifra la asignación con RSA-OAEP y verifica las ediciones de la lista de deseos con firmas RSA-PSS, sin recibir nunca la contraseña ni registrar quién consulta la lista de quién.

## Estructura del proyecto

- `index.html`: documento principal, cabeceras de seguridad (`no-referrer`), estructura semántica y regiones vivas accesibles.
- `styles.css`: hoja de estilos adaptable (escritorio, tableta y teléfono) con contraste verificado según WCAG AA y objetivos táctiles de al menos 44 px.
- `app.js`: cliente web sin dependencias externas, encargado del cifrado local, las firmas RSA-PSS y las vistas de organización, invitación y consulta.
- `supabase/config.toml`: configuración de la función `angelito` (`verify_jwt = false` porque la función autentica claves de administración, invitaciones y firmas RSA).
- `supabase/migrations/202612210001_angelito.sql`: esquema completo de tablas (`angelito_events`, `angelito_participants`, `angelito_exclusions`) con seguridad a nivel de fila (RLS) cerrada al acceso público directo.
- `supabase/migrations/202612220001_lista_deseos.sql`: migración incremental e idempotente para añadir la columna `wishlist` a proyectos ya creados.
- `supabase/functions/angelito/index.ts`: lógica del servidor en Deno para crear sorteos, gestionar participantes y reglas, guardar listas de deseos firmadas y ejecutar el sorteo cifrado.
- `tests/angelito.test.mjs`: batería de pruebas automatizadas sobre Node.js para validar el flujo criptográfico, la lista de deseos y la higiene de interfaz.
- `.github/workflows/static.yml`: despliegue automático del sitio estático en GitHub Pages al publicar en la rama `main`.

## Flujo de trabajo y arquitectura

```mermaid
sequenceDiagram
    participant Org as Organizadora
    participant Inv as Familiar A (Navegador)
    participant Amigo as Familiar B (Navegador)
    participant Edge as Supabase Edge Function
    participant BD as Tablas PostgreSQL (RLS)

    Org->>Edge: create_event / add_participants
    Edge->>BD: Guarda hash de administración e invitaciones
    Inv->>Inv: Genera par RSA-3072 y cifra clave privada con contraseña
    Inv->>Edge: enroll (clave pública + clave privada cifrada + lista de deseos)
    Edge->>BD: Registra inscripción y deseos de Familiar A
    Org->>Edge: draw (ejecuta asignación respetando exclusiones)
    Edge->>BD: Cifra "Familiar A" con la clave pública de Familiar B
    Amigo->>Edge: get_result (solicita su sobre cifrado y listas del evento)
    Amigo->>Amigo: Descifra "Familiar A" localmente con su contraseña
    Amigo->>Amigo: Muestra en pantalla la lista de deseos de Familiar A
    Inv->>Inv: Firma cambios de su lista con RSA-PSS
    Inv->>Edge: save_wishlist (texto + marca temporal + firma)
    Edge->>BD: Verifica firma con clave pública y actualiza wishlist
```

## Dependencias

Este proyecto no instala paquetes locales (`node_modules`) ni herramientas globales obligatorias:

- **Cliente web**: HTML5, CSS3 y JavaScript estándar con la API nativa `Web Crypto` del navegador.
- **Servidor**: Supabase (PostgreSQL con `pgcrypto` y Supabase Edge Functions sobre Deno).
- **Pruebas locales (opcional para mantenimiento)**: Node.js 20 o superior utilizando únicamente sus módulos integrados (`node:test`, `node:assert`, `node:vm`, `crypto`).

## Instalación desde cero

### Paso 1: Crear la base de datos en Supabase

1. Crea un proyecto en <https://supabase.com/dashboard>.
2. Abre **SQL Editor**, copia el contenido íntegro de `supabase/migrations/202612210001_angelito.sql` y ejecútalo con **Run**.
3. En **Project Settings > API Keys**, copia el **Project URL** y la **Publishable key** (nunca copies la clave secreta al cliente web).

### Paso 2: Configurar el cliente web

1. Abre `app.js` y actualiza el bloque `CONFIG` al inicio del archivo con tu `supabaseUrl` y tu `publishableKey`.
2. Guarda el archivo.

### Paso 3: Publicar la función `angelito` en Supabase

Puedes desplegarla desde el panel web de Supabase (**Edge Functions > angelito**, pegando el contenido de `supabase/functions/angelito/index.ts` y desactivando la verificación de JWT en la configuración de la función) o mediante Supabase CLI si prefieres usarlo localmente.

### Paso 4: Publicar la web en GitHub Pages

1. Sube el repositorio a GitHub en la rama `main`.
2. En **Settings > Pages**, selecciona **GitHub Actions** como origen de publicación para que `.github/workflows/static.yml` despliegue el sitio automáticamente.

## Actualizar un proyecto Supabase ya existente para activar la lista de deseos

Si el proyecto de Supabase se creó con la versión anterior sin columna `wishlist`, quien administre Supabase solo debe realizar estos dos pasos desde el navegador (no borra sorteos ni participantes existentes):

1. En **SQL Editor** de Supabase, pegar y ejecutar el contenido de `supabase/migrations/202612220001_lista_deseos.sql`:

```sql
alter table public.angelito_participants
  add column if not exists wishlist text not null default ''
  check (char_length(wishlist) <= 600);
```

2. En **Edge Functions > angelito** dentro del panel de Supabase, reemplazar el código por el contenido actualizado de `supabase/functions/angelito/index.ts` y pulsar **Deploy**.

## Uso

1. **Crear el sorteo**: abre la página principal, define el nombre del sorteo y copia la clave de organización en un lugar seguro.
2. **Invitar participantes**: añade los nombres (uno por línea) y envía a cada persona su enlace individual de invitación.
3. **Inscribirse y anotar deseos**: cada participante abre su invitación, elige una contraseña privada de al menos 6 caracteres, escribe opcionalmente su lista de deseos y guarda su enlace personal.
4. **Configurar restricciones y sortear**: añade las parejas que no deban tocarse entre sí y, cuando todos estén inscritos, pulsa **Realizar el sorteo**.
5. **Consultar resultado y deseos**: cada participante abre su enlace personal, introduce su contraseña y ve a quién le tocó junto con la lista de deseos de esa persona, además de un cuadro para actualizar su propia lista cuando lo necesite.

## Mantenimiento y pruebas

Para ejecutar las pruebas automatizadas del flujo completo y la verificación de accesibilidad e higiene:

```powershell
node --test tests/angelito.test.mjs
```

### Privacidad y límites técnicos

- La contraseña de cada participante nunca sale de su navegador; si la olvida, no es posible recuperar su clave privada.
- El panel de organización indica si un participante ya completó su inscripción y si dejó lista de deseos, pero no muestra asignaciones del sorteo.
- Quien posea acceso administrativo directo a la cuenta de Supabase controla el código del servidor; el esquema protege frente a consultas del panel y lecturas de la base de datos.

## Desinstalación completa

Al ser un proyecto autocontenido, no deja archivos, variables de entorno ni configuraciones en el sistema operativo:

1. **Equipo local**: elimina la carpeta `angelito-familiar-2026`.
2. **GitHub**: desactiva GitHub Pages en **Settings > Pages** o elimina el repositorio si ya no se necesita.
3. **Supabase**: elimina el proyecto desde **Project Settings > General > Delete Project**, o ejecuta `drop table if exists public.angelito_exclusions, public.angelito_participants, public.angelito_events cascade;` en **SQL Editor** y borra la función `angelito` en **Edge Functions**.

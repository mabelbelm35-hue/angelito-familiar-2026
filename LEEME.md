# Angelito Familiar 🎄

Una página web estática para organizar un intercambio de regalos con exclusiones entre familiares. El sitio se publica en GitHub Pages y usa una Supabase Edge Function para gestionar el sorteo.

## Qué incluye

- Creación de un sorteo y panel de organización protegido por una clave aleatoria.
- Participantes añadidos por nombre, con invitaciones individuales para inscribirse.
- Restricciones mutuas entre dos participantes (por ejemplo, madre ↔ hijo o pareja ↔ pareja).
- Sorteo uno-a-uno: nadie se asigna a sí mismo y cada persona recibe un único regalo.
- Un enlace personal por participante, consultable varias veces.
- Cada participante crea su propia contraseña. Su clave privada se cifra en el navegador con PBKDF2 + AES-GCM. La Edge Function cifra el nombre asignado con su clave pública RSA-OAEP.
- El panel organizador no tiene una función para consultar resultados y la base de datos no guarda asignaciones en texto claro.

## Antes de empezar

Necesitas:

1. Una cuenta de GitHub.
2. Una cuenta de Supabase: <https://supabase.com/dashboard>.
3. Supabase CLI instalado en tu computadora. Guía oficial: <https://supabase.com/docs/guides/cli>.

## Paso 1 — Crear el proyecto en Supabase

1. Entra en <https://database.new> y crea un proyecto.
2. Guarda la contraseña de base de datos en un lugar seguro.
3. Espera a que el proyecto termine de crearse.
4. En el menú del proyecto, abre **SQL Editor** y crea una consulta nueva.
5. Abre `supabase/migrations/202612210001_angelito.sql` de esta carpeta, copia todo el contenido, pégalo en SQL Editor y pulsa **Run**.
6. En **Project Settings → API Keys**, copia el **Project URL** y la **Publishable key**. No copies la Secret key para el sitio web.

## Paso 2 — Conectar la página a Supabase

1. Abre `app.js`.
2. Al principio del archivo, reemplaza estos dos valores:

```js
const CONFIG = {
  supabaseUrl: "PON_AQUI_TU_URL_DE_SUPABASE",
  publishableKey: "PON_AQUI_TU_CLAVE_PUBLICABLE_DE_SUPABASE",
  functionName: "angelito"
};
```

3. Usa tu Project URL en `supabaseUrl` y la Publishable key en `publishableKey`.
4. Guarda el archivo.

La Publishable key está diseñada para estar en el navegador. **Nunca pongas una Secret key ni una service-role key en `app.js`, GitHub o cualquier archivo público.**

## Paso 3 — Desplegar la Edge Function

Abre una terminal dentro de la carpeta `angelito-familiar` y ejecuta:

```bash
supabase login
supabase link --project-ref TU_PROJECT_REF
supabase functions deploy angelito
```

El `PROJECT_REF` es el identificador del proyecto que aparece en el URL del dashboard. Por ejemplo, si la dirección es `https://abcdefgh.supabase.co`, el ref es `abcdefgh`.

El archivo `supabase/config.toml` configura `verify_jwt = false` porque la función valida sus propias invitaciones y claves. La función usa las variables secretas que Supabase proporciona en su entorno; no debes copiar la clave secreta al frontend.

Documentación oficial:
- <https://supabase.com/docs/guides/functions/deploy>
- <https://supabase.com/docs/guides/functions/secrets>

## Paso 4 — Publicar en GitHub Pages

1. Crea un repositorio nuevo en GitHub, por ejemplo `angelito-familiar`.
2. Sube el contenido de esta carpeta al nivel principal del repositorio. Deben quedar `index.html`, `styles.css`, `app.js` y la carpeta `supabase` en la raíz.
3. En el repositorio, abre **Settings → Pages**.
4. En **Build and deployment**, elige **Deploy from a branch**.
5. Selecciona la rama `main` y la carpeta `/(root)`, y guarda.
6. GitHub mostrará la dirección pública de la página. Ábrela para comprobar que carga.

Guía oficial: <https://docs.github.com/en/pages/quickstart>.

## Paso 5 — Crear y repartir el angelito

1. Abre la página publicada y crea el sorteo.
2. Escribe los nombres de los participantes, uno por línea.
3. Copia cada invitación y envíasela directamente a su destinatario.
4. Cada familiar abre su invitación y crea su contraseña privada. Después debe guardar el enlace personal que aparece en pantalla.
5. Añade las restricciones mutuas necesarias en el panel (por ejemplo, madre ↔ hijo).
6. Cuando todos hayan completado su inscripción, el botón **Sortear los angelitos** se habilitará.
7. Realiza el sorteo una sola vez. Cada familiar vuelve a abrir su enlace personal, introduce su contraseña y consulta su asignación. Puede repetir la consulta cuando quiera.

## Importante: privacidad y límites

- La página no ofrece a la organizadora una lista de asignaciones. Los resultados se guardan cifrados, y cada participante necesita su contraseña para descifrar su propia asignación.
- La contraseña de un participante no se envía al servidor. Si la olvida, no existe recuperación; debe conservarla.
- La invitación se utiliza una sola vez para crear el acceso. El enlace personal sirve para consultas posteriores, pero también requiere la contraseña.
- La organizadora puede ver nombres, estado de inscripción y restricciones, pero no los resultados desde la interfaz.
- **Límite de confianza técnica:** quien tenga permisos de propietaria/administradora del proyecto Supabase puede modificar o sustituir el código de la Edge Function antes de un sorteo futuro. Por tanto, este diseño protege frente a la consulta normal del panel y frente a la lectura directa de la base de datos, pero no es una garantía contra una administradora técnica maliciosa que altere el backend. Para una garantía independiente de ese tipo haría falta una auditoría externa o un protocolo de sorteo verificable por terceros.
- GitHub Pages publica el código del sitio en Internet. No subas al repositorio contraseñas, claves secretas, listas familiares ni enlaces de invitación.

## Solución de problemas

- **“La página todavía no está conectada a Supabase”**: comprueba los valores de `supabaseUrl` y `publishableKey` en `app.js`.
- **Error al conectar con la función**: comprueba que ejecutaste `supabase functions deploy angelito` en el proyecto correcto.
- **Error de tabla inexistente**: vuelve a ejecutar el SQL de la migración en el SQL Editor.
- **No se habilita el sorteo**: revisa que todos los participantes abrieron su invitación y completaron la creación de contraseña.
- **No existe una combinación válida**: algunas restricciones se contradicen. Quita una o más parejas de exclusión y vuelve a intentar.

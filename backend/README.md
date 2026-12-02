# API

Backend Express y TypeScript. La configuración local se carga desde
`backend/.env`; parte de [`.env.example`](./.env.example) y completa la conexión
a MariaDB y un `JWT_SECRET` aleatorio y estable.

## Inicio local

Desde este directorio:

```bash
npm ci
npm run dev
```

La API escucha por defecto en `127.0.0.1:3001`. `/api/health` comprueba la
conexión con MariaDB. Para compilar:

```bash
npm run build
```

## Correo con Google

El envío utiliza Gmail API con autorización OAuth de Google y el alcance
`gmail.send`; no usa contraseña SMTP ni contraseña de aplicación. Para
configurarlo:

1. En Google Cloud crea un proyecto, habilita **Gmail API** y configura la
   pantalla de consentimiento OAuth.
2. Crea un cliente OAuth de tipo aplicación web y agrega como URI de redirección
   el valor de `GOOGLE_OAUTH_REDIRECT_URI` (por defecto
   `http://localhost:3000/api/admin/correo/google/callback`).
3. Define `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET` y
   `GOOGLE_OAUTH_REDIRECT_URI` en `backend/.env`.
4. Aplica `base-de-datos/migracion_cuentas_google.sql` en una instalación
   existente. En una instalación nueva, el esquema inicial ya crea las tablas.
5. En **Administración → Correo y notificaciones**, conecta la cuenta Google,
   pruébala y selecciónala como remitente activo.

En modo de prueba de Google Cloud, agrega la cuenta remitente como usuario de
prueba. Mientras la aplicación OAuth permanezca en ese modo, Google puede
revocar los refresh tokens de prueba después de siete días; reconecta la cuenta
si ocurre. Para uso externo, completa los requisitos de publicación y
verificación de Google para los alcances solicitados. Los tokens de acceso se
guardan cifrados en MariaDB. Define una clave estable
`GOOGLE_TOKEN_ENCRYPTION_KEY`; si se omite, se deriva de `JWT_SECRET`. Cambiar
o perder esa clave impide descifrar tokens ya guardados.

Los correos OTP, avisos de cambios de estado y recordatorios semanales usan la
cuenta activa. En desarrollo, si no hay una cuenta Google activa, los códigos
OTP se simulan; en producción el envío requiere una cuenta autorizada.

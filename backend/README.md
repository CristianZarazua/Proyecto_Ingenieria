# API

Backend Express y TypeScript. La configuración local se carga desde
`backend/.env`; parte de [`.env.example`](./.env.example) y completa los datos
de conexión a MariaDB y un `JWT_SECRET` aleatorio.

## Desarrollo

Desde este directorio:

```bash
npm ci
npm run dev
```

La API escucha por defecto en `127.0.0.1:3001`. El endpoint
`/api/health` permite comprobar que la API puede conectarse a MariaDB.

## SMTP

El Administrador puede guardar varios perfiles SMTP desde **Administración →
Correo y notificaciones**, probarlos y seleccionar el remitente activo. La
contraseña se cifra antes de guardarse en MariaDB y nunca se devuelve a la
interfaz. Para cifrarla se usa `SMTP_ENCRYPTION_KEY`; si no se define, se
deriva la clave de `JWT_SECRET`. Mantén estable y respaldada la clave elegida:
si cambia, las credenciales guardadas pueden dejar de ser legibles.

Las variables `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` y `SMTP_FROM`
de `backend/.env` sirven como respaldo si no hay perfil SMTP activo. Las
notificaciones de estado y los recordatorios semanales usan la configuración
SMTP activa.

Para validar cambios:

```bash
npm run build
```

# Sistema de Seguimiento a la Mejora Continua

Aplicación académica para la Unidad de Planeación y las Jefaturas de Programa
de la FES Acatlán. Permite administrar ciclos de acreditación y dar seguimiento
a Planes de Mejora Continua e Informes.

## Tecnologías

- **Interfaz:** Next.js, React, TypeScript y Tailwind CSS.
- **API:** Node.js, Express y TypeScript.
- **Base de datos:** MariaDB.

## Funciones principales

- Acceso institucional con código OTP por correo.
- Gestión de cuentas y permisos para Administrador, Planeador y Jefatura.
- Captura, borradores, revisión y validación de Planes e Informes.
- Seguimiento independiente por acción, con porcentaje, observaciones y evidencias PDF o enlaces.
- Estado global de Planes e Informes derivado de la validación de todos sus elementos.
- Exportación de reportes en Word y PDF.
- Autorización de una cuenta Google para correos OTP, avisos y recordatorios.

## Requisitos

Node.js 20.9 o posterior, npm y MariaDB. El backend y el frontend se ejecutan
en terminales separadas.

## Instalación local

1. Inicia MariaDB y crea una base nueva con el esquema y datos de demostración:

   ```bash
   sudo mariadb < base-de-datos/esquema_sprint1.sql
   sudo mariadb < base-de-datos/semilla_sprint1.sql
   ```

   **El esquema inicial elimina y vuelve a crear la base
   `mejora_continua_acatlan`. No lo ejecutes sobre una base con datos que deban
   conservarse.** Para actualizar una base existente, consulta
   [base-de-datos/README.md](./base-de-datos/README.md).

2. Crea un usuario MariaDB para la aplicación con permisos limitados de lectura
   y escritura sobre `mejora_continua_acatlan`. No uses las credenciales de
   administración de MariaDB en el backend.

3. Configura e inicia el backend:

   ```bash
   cd backend
   cp .env.example .env
   # Completa las variables locales de base de datos y JWT_SECRET.
   npm ci
   npm run dev
   ```

4. En otra terminal, inicia el frontend:

   ```bash
   cd frontend
   npm ci
   npm run dev
   ```

5. Abre `http://localhost:3000`. El frontend reenvía las peticiones `/api` al
   backend en `http://127.0.0.1:3001`.

## Correo y OTP

En desarrollo, el Administrador puede ingresar sin OTP salvo que se active
`FORCE_ADMIN_OTP=true`; si no hay una cuenta Google activa, los códigos se
simulan localmente. Para enviar correos reales, configura OAuth de Google y
conecta el remitente desde **Administración → Correo y notificaciones**. La
aplicación usa Gmail API con permiso de envío y cifra los tokens autorizados en
MariaDB. Los recordatorios semanales se procesan los lunes a las 9:00, hora de
Ciudad de México, mientras el backend está en ejecución.

Los pasos de Google Cloud, variables de entorno y límites del modo de prueba
se describen en [backend/README.md](./backend/README.md). Para actualizar una
base existente, aplica la migración de cuentas Google según
[base-de-datos/README.md](./base-de-datos/README.md).

## Validación

Desde cada módulo:

```bash
# backend/
npm run build

# frontend/
npm run lint
npm run build
```

Consulta los pasos y migraciones de base de datos en
[base-de-datos/README.md](./base-de-datos/README.md), y los detalles del
servidor en [backend/README.md](./backend/README.md).

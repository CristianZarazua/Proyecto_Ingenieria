# Interfaz web

Frontend del Sistema de Seguimiento a la Mejora Continua. Está construido con
Next.js App Router, React, TypeScript y Tailwind CSS.

## Desarrollo local

Desde este directorio:

```bash
npm ci
npm run dev
```

Abre `http://localhost:3000`. Las rutas `/api/*` se reenvían al backend local
en `http://127.0.0.1:3001`; inicia primero el backend y configura sus variables
de entorno según [backend/README.md](../backend/README.md).

## Comprobaciones

```bash
npm run lint
npm run build
```

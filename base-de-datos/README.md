# Base de datos

La aplicación utiliza MariaDB y la base `mejora_continua_acatlan`.

## Instalación nueva

Desde la raíz del repositorio:

```bash
sudo mariadb < base-de-datos/esquema_sprint1.sql
sudo mariadb < base-de-datos/semilla_sprint1.sql
```

**`esquema_sprint1.sql` elimina y recrea la base indicada. No lo ejecutes sobre
una instalación con información que deba conservarse.**

Después, crea un usuario de aplicación con permisos `SELECT`, `INSERT`,
`UPDATE` y `DELETE` únicamente sobre esta base. Usa esas credenciales en
`backend/.env`; no configures el backend con el usuario administrador de
MariaDB.

Ejemplo SQL; sustituye la contraseña de ejemplo por una propia y no la guardes
en el repositorio:

```sql
CREATE USER 'acatlan_app'@'127.0.0.1' IDENTIFIED BY 'CAMBIAR_POR_UNA_CLAVE_LOCAL';
GRANT SELECT, INSERT, UPDATE, DELETE
  ON mejora_continua_acatlan.* TO 'acatlan_app'@'127.0.0.1';
```

## Actualizar una base existente

Realiza primero un respaldo de la base. Aplica las migraciones pendientes desde
la raíz, en este orden:

```bash
sudo mariadb < base-de-datos/migracion_informes_borradores_evidencias.sql
sudo mariadb < base-de-datos/migracion_seguimiento_por_accion.sql
sudo mariadb < base-de-datos/migracion_rol_planeador.sql
sudo mariadb < base-de-datos/migracion_notificaciones_correo.sql
sudo mariadb < base-de-datos/migracion_cuentas_google.sql
```

Las migraciones listadas son aditivas; no reemplazan el esquema completo. La
aplicación actual envía exclusivamente con Google OAuth. La migración
`migracion_cuentas_google.sql` crea las tablas de autorización y selección del
remitente sin borrar configuraciones SMTP previas. La migración
`migracion_configuracion_smtp.sql` se conserva solo para instalaciones que
necesiten copiar datos SMTP heredados; no es necesaria para el correo de la
versión actual. Mantén una copia de seguridad antes de aplicar migraciones.

Si el tablero no puede consultar el Informe de Seguimiento, comprueba que las
tablas del seguimiento por acción existan:

```sql
SELECT TABLE_NAME
FROM information_schema.tables
WHERE TABLE_SCHEMA = DATABASE()
  AND TABLE_NAME IN ('acciones_mejora', 'seguimiento_acciones', 'evidencias_accion');
```

En una base existente, aplica `migracion_seguimiento_por_accion.sql` si falta
alguna de ellas.

## Datos de demostración

`semilla_sprint1.sql` crea cuentas y registros de ejemplo para desarrollo. En
modo de desarrollo, el Administrador puede ingresar sin OTP por defecto; las
otras cuentas necesitan un código de correo o el código simulado local cuando
no hay una cuenta Google activa. No uses las cuentas de demostración en
producción.

Para preparar la guía de entrega en una base local existente, primero aplica
las migraciones pendientes y después ejecuta:

```bash
sudo mariadb < base-de-datos/demo_actuaria_suayed.sql
```

La carga es idempotente y no elimina ni modifica registros de otras
licenciaturas. Crea Actuaría SUAYED, su ciclo del 31 de mayo de 2024 al 30 de
mayo de 2029, una cuenta local de Jefatura y las recomendaciones de la guía.
Usa CIEES como organismo de referencia porque la guía no especifica uno. Para
las fechas de cumplimiento que solo indican mes y año se usa el último día de
ese mes; confirma las fechas antes de usar información institucional real.
Las menciones a Diseño Gráfico se adaptan a Actuaría SUAYED para que el
contenido de la demostración sea coherente con el programa.

La cuenta de Jefatura de demostración es
`jefatura.actuaria.suayed.demo@pcpuma.acatlan.unam.mx`. La aplicación usa
códigos de acceso por correo, no contraseñas. En desarrollo sin una cuenta
Google conectada se entrega un código simulado; sustituye el correo por uno
institucional real antes de usar la cuenta fuera del entorno local.

Para mostrar la renovación de la acreditación, registra desde
**Administración → Ciclos** el periodo del 2 de junio de 2029 al 1 de junio de
2034. El sistema deja vigente el nuevo ciclo y conserva el anterior como
histórico; las cuentas de Jefatura también pueden consultar ambos.

## Entidades principales

- `usuarios`, `licenciaturas` y `ciclos_acreditacion`: acceso, programas y
  periodos de acreditación.
- `recomendaciones_plan` y `borradores_plan`: Planes y capturas privadas.
- `acciones_mejora`, `seguimiento_acciones` y `evidencias_accion`: acciones
  individuales con su propio avance, observaciones y evidencias. La migración
  conserva los seguimientos existentes como una primera acción por recomendación.
- `cuentas_google` y `configuracion_google_activa`: tokens OAuth cifrados y
  selección del remitente Google.
- `configuraciones_smtp` y `configuracion_smtp_activa`: datos heredados de
  versiones anteriores; no se usan para enviar correos en la aplicación actual.

Los archivos PDF se guardan fuera de la base de datos, en la ruta indicada por
`EVIDENCE_STORAGE_DIR`.

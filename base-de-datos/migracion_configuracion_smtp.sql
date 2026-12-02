USE mejora_continua_acatlan;

CREATE TABLE IF NOT EXISTS configuraciones_smtp (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  host VARCHAR(255) NOT NULL,
  puerto SMALLINT UNSIGNED NOT NULL,
  usuario VARCHAR(255) NOT NULL,
  remitente VARCHAR(255) NOT NULL,
  clave_cifrada TEXT NOT NULL,
  actualizado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS configuracion_smtp_activa (
  id TINYINT UNSIGNED NOT NULL PRIMARY KEY,
  perfil_id INT UNSIGNED NULL,
  CONSTRAINT fk_smtp_activo_perfil FOREIGN KEY (perfil_id)
    REFERENCES configuraciones_smtp(id) ON DELETE SET NULL
) ENGINE=InnoDB;

INSERT IGNORE INTO configuracion_smtp_activa (id, perfil_id) VALUES (1, NULL);

SET @smtp_legado_existe = (
  SELECT COUNT(*) FROM information_schema.tables
  WHERE table_schema = DATABASE() AND table_name = 'configuracion_smtp'
);
SET @smtp_copiar_sql = IF(
  @smtp_legado_existe > 0,
  'INSERT IGNORE INTO configuraciones_smtp (id,host,puerto,usuario,remitente,clave_cifrada) SELECT id,host,puerto,usuario,remitente,clave_cifrada FROM configuracion_smtp WHERE id=1',
  'SELECT 1'
);
PREPARE smtp_copiar FROM @smtp_copiar_sql;
EXECUTE smtp_copiar;
DEALLOCATE PREPARE smtp_copiar;

SET @smtp_activar_sql = IF(
  @smtp_legado_existe > 0,
  'UPDATE configuracion_smtp_activa SET perfil_id=1 WHERE id=1 AND perfil_id IS NULL AND EXISTS (SELECT 1 FROM configuraciones_smtp WHERE id=1)',
  'SELECT 1'
);
PREPARE smtp_activar FROM @smtp_activar_sql;
EXECUTE smtp_activar;
DEALLOCATE PREPARE smtp_activar;

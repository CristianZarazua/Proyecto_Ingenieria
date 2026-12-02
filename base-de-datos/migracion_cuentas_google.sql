USE mejora_continua_acatlan;

CREATE TABLE IF NOT EXISTS cuentas_google (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  google_sub VARCHAR(255) NOT NULL UNIQUE,
  correo VARCHAR(255) NOT NULL,
  refresh_token_cifrado TEXT NOT NULL,
  conectada_por INT NULL,
  conectada_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY idx_cuentas_google_correo (correo),
  CONSTRAINT fk_cuenta_google_admin FOREIGN KEY (conectada_por)
    REFERENCES usuarios(id) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS configuracion_google_activa (
  id TINYINT UNSIGNED NOT NULL PRIMARY KEY,
  cuenta_id INT UNSIGNED NULL,
  CONSTRAINT fk_google_activo_cuenta FOREIGN KEY (cuenta_id)
    REFERENCES cuentas_google(id) ON DELETE SET NULL
) ENGINE=InnoDB;

INSERT IGNORE INTO configuracion_google_activa (id, cuenta_id) VALUES (1, NULL);

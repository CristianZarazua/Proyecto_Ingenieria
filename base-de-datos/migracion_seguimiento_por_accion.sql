USE mejora_continua_acatlan;

CREATE TABLE IF NOT EXISTS acciones_mejora (
  id INT AUTO_INCREMENT PRIMARY KEY,
  recomendacion_id INT NOT NULL,
  descripcion TEXT NOT NULL,
  meta TEXT NOT NULL,
  area_responsable_id INT NOT NULL,
  fecha_cumplimiento DATE NOT NULL,
  orden SMALLINT UNSIGNED NOT NULL DEFAULT 1,
  creado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_acciones_recomendacion (recomendacion_id, orden),
  CONSTRAINT fk_accion_recomendacion FOREIGN KEY (recomendacion_id)
    REFERENCES recomendaciones_plan(id) ON DELETE CASCADE,
  CONSTRAINT fk_accion_area FOREIGN KEY (area_responsable_id)
    REFERENCES cat_areas_responsables(id)
);

INSERT INTO acciones_mejora
  (recomendacion_id, descripcion, meta, area_responsable_id, fecha_cumplimiento, orden)
SELECT rp.id, rp.acciones, rp.meta, rp.area_responsable_id, rp.fecha_cumplimiento, 1
FROM recomendaciones_plan rp
WHERE NOT EXISTS (
  SELECT 1 FROM acciones_mejora am WHERE am.recomendacion_id=rp.id
);

CREATE TABLE IF NOT EXISTS seguimiento_acciones (
  id INT AUTO_INCREMENT PRIMARY KEY,
  accion_id INT NOT NULL UNIQUE,
  porcentaje_id INT NULL,
  observaciones TEXT NULL,
  estatus ENUM('BORRADOR', 'ENVIADO', 'DEVUELTO', 'VALIDADO') NOT NULL DEFAULT 'BORRADOR',
  observaciones_planeacion TEXT NULL,
  actualizado_por INT NULL,
  creado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  actualizado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_seguimiento_accion FOREIGN KEY (accion_id)
    REFERENCES acciones_mejora(id) ON DELETE CASCADE,
  CONSTRAINT fk_seguimiento_accion_porcentaje FOREIGN KEY (porcentaje_id)
    REFERENCES cat_porcentajes_avance(id),
  CONSTRAINT fk_seguimiento_accion_usuario FOREIGN KEY (actualizado_por)
    REFERENCES usuarios(id) ON DELETE SET NULL
);

INSERT INTO seguimiento_acciones
  (accion_id, porcentaje_id, observaciones, estatus, observaciones_planeacion, actualizado_por, creado_en, actualizado_en)
SELECT am.id, sr.porcentaje_id, sr.observaciones, sr.estatus, sr.observaciones_planeacion,
  sr.actualizado_por, sr.creado_en, sr.actualizado_en
FROM seguimiento_recomendaciones sr
JOIN acciones_mejora am ON am.recomendacion_id=sr.recomendacion_id
WHERE NOT EXISTS (
  SELECT 1 FROM seguimiento_acciones sa WHERE sa.accion_id=am.id
);

CREATE TABLE IF NOT EXISTS evidencias_accion (
  id INT AUTO_INCREMENT PRIMARY KEY,
  accion_id INT NOT NULL,
  tipo ENUM('PDF', 'ENLACE') NOT NULL,
  titulo VARCHAR(255) NOT NULL,
  nombre_archivo VARCHAR(255) NULL,
  ruta_archivo VARCHAR(500) NULL,
  url_externa VARCHAR(2048) NULL,
  tamano_bytes INT UNSIGNED NULL,
  creado_por INT NOT NULL,
  creado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_evidencia_accion (accion_id),
  CONSTRAINT fk_evidencia_accion FOREIGN KEY (accion_id)
    REFERENCES acciones_mejora(id) ON DELETE CASCADE,
  CONSTRAINT fk_evidencia_accion_usuario FOREIGN KEY (creado_por)
    REFERENCES usuarios(id)
);

INSERT INTO evidencias_accion
  (id, accion_id, tipo, titulo, nombre_archivo, ruta_archivo, url_externa, tamano_bytes, creado_por, creado_en)
SELECT e.id, am.id, e.tipo, e.titulo, e.nombre_archivo, e.ruta_archivo, e.url_externa,
  e.tamano_bytes, e.creado_por, e.creado_en
FROM evidencias_recomendacion e
JOIN acciones_mejora am ON am.recomendacion_id=e.recomendacion_id
WHERE NOT EXISTS (
  SELECT 1 FROM evidencias_accion ea WHERE ea.id=e.id
);

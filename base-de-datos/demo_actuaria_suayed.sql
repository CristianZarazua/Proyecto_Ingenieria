USE mejora_continua_acatlan;

-- Datos locales de demostracion. Ejecutar despues de crear las tablas de seguimiento por accion.
-- Las fechas de cumplimiento que la guia expresa solo por mes usan el ultimo dia de ese mes.
-- La acreditadora CIEES se usa como referencia porque la guia no indica un organismo.

INSERT INTO licenciaturas (nombre)
SELECT 'Actuaría SUAYED'
WHERE NOT EXISTS (
  SELECT 1 FROM licenciaturas WHERE nombre='Actuaría SUAYED'
);

SET @licenciatura_id = (
  SELECT id FROM licenciaturas WHERE nombre='Actuaría SUAYED' LIMIT 1
);
SET @organismo_id = (
  SELECT id FROM cat_organismos WHERE siglas='CIEES' LIMIT 1
);

INSERT INTO usuarios (nombre, email, rol, tipo_cuenta, licenciatura_id)
SELECT 'Jefatura Actuaría SUAYED (demo)',
  'jefatura.actuaria.suayed.demo@pcpuma.acatlan.unam.mx',
  'JEFATURA', 'TITULAR', @licenciatura_id
WHERE NOT EXISTS (
  SELECT 1 FROM usuarios
  WHERE email='jefatura.actuaria.suayed.demo@pcpuma.acatlan.unam.mx'
);

INSERT INTO cat_areas_responsables (nombre)
SELECT 'Programa de Actuaría SUAYED / Academias'
WHERE NOT EXISTS (
  SELECT 1 FROM cat_areas_responsables
  WHERE nombre='Programa de Actuaría SUAYED / Academias'
);

INSERT INTO cat_areas_responsables (nombre)
SELECT 'Programa de Actuaría SUAYED / Academias / Planta Docente'
WHERE NOT EXISTS (
  SELECT 1 FROM cat_areas_responsables
  WHERE nombre='Programa de Actuaría SUAYED / Academias / Planta Docente'
);

INSERT INTO cat_areas_responsables (nombre)
SELECT 'División SUAYED / Programa de Actuaría SUAYED'
WHERE NOT EXISTS (
  SELECT 1 FROM cat_areas_responsables
  WHERE nombre='División SUAYED / Programa de Actuaría SUAYED'
);

INSERT INTO cat_areas_responsables (nombre)
SELECT 'Programa de Actuaría SUAYED'
WHERE NOT EXISTS (
  SELECT 1 FROM cat_areas_responsables
  WHERE nombre='Programa de Actuaría SUAYED'
);

INSERT INTO ciclos_acreditacion
  (licenciatura_id, organismo_id, fecha_acreditacion, fecha_fin_acreditacion, activo)
SELECT @licenciatura_id, @organismo_id, '2024-05-31', '2029-05-30', 1
WHERE @organismo_id IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM ciclos_acreditacion
    WHERE licenciatura_id=@licenciatura_id
      AND fecha_acreditacion='2024-05-31'
      AND fecha_fin_acreditacion='2029-05-30'
  );

SET @ciclo_id = (
  SELECT id FROM ciclos_acreditacion
  WHERE licenciatura_id=@licenciatura_id
    AND fecha_acreditacion='2024-05-31'
    AND fecha_fin_acreditacion='2029-05-30'
  LIMIT 1
);
SET @jefatura_id = (
  SELECT id FROM usuarios
  WHERE email='jefatura.actuaria.suayed.demo@pcpuma.acatlan.unam.mx'
  LIMIT 1
);
SET @area_academias = (
  SELECT id FROM cat_areas_responsables
  WHERE nombre='Programa de Actuaría SUAYED / Academias'
);
SET @area_docente = (
  SELECT id FROM cat_areas_responsables
  WHERE nombre='Programa de Actuaría SUAYED / Academias / Planta Docente'
);
SET @area_division = (
  SELECT id FROM cat_areas_responsables
  WHERE nombre='División SUAYED / Programa de Actuaría SUAYED'
);
SET @area_programa = (
  SELECT id FROM cat_areas_responsables
  WHERE nombre='Programa de Actuaría SUAYED'
);

INSERT INTO recomendaciones_plan
  (ciclo_id, licenciatura_id, categoria_id, indicador_id, area_responsable_id,
   recomendacion, acciones, meta, fecha_cumplimiento, estatus, creado_por)
SELECT @ciclo_id, @licenciatura_id, 1, 1, @area_academias,
  'Diseñar una matriz de progresión de saberes que establezca el nivel de complejidad esperado por semestre para cada área disciplinar del programa.',
  'Diseñar una matriz de progresión de saberes que establezca los niveles de complejidad esperados por semestre en las principales áreas disciplinares de Actuaría SUAYED.',
  'Contar con una matriz de progresión de saberes por área disciplinar y semestre como insumo para la actualización curricular.',
  '2027-08-31', 'ENVIADO', @jefatura_id
WHERE NOT EXISTS (
  SELECT 1 FROM recomendaciones_plan
  WHERE ciclo_id=@ciclo_id AND licenciatura_id=@licenciatura_id
    AND recomendacion='Diseñar una matriz de progresión de saberes que establezca el nivel de complejidad esperado por semestre para cada área disciplinar del programa.'
);

INSERT INTO recomendaciones_plan
  (ciclo_id, licenciatura_id, categoria_id, indicador_id, area_responsable_id,
   recomendacion, acciones, meta, fecha_cumplimiento, estatus, creado_por)
SELECT @ciclo_id, @licenciatura_id, 1, 1, @area_docente,
  'Establecer proyectos integradores por semestre que articulen los talleres con las materias teóricas correspondientes, con criterios y evidencias de evaluación compartidas.',
  'Establecer proyectos integradores que articulen las actividades curriculares de Actuaría con las asignaturas teóricas y metodológicas correspondientes, favoreciendo la aplicación contextualizada de los conocimientos.',
  'Implementar al menos un proyecto integrador por semestre, con criterios y evidencias de evaluación compartidos entre las asignaturas participantes.',
  '2028-07-31', 'ENVIADO', @jefatura_id
WHERE NOT EXISTS (
  SELECT 1 FROM recomendaciones_plan
  WHERE ciclo_id=@ciclo_id AND licenciatura_id=@licenciatura_id
    AND recomendacion='Establecer proyectos integradores por semestre que articulen los talleres con las materias teóricas correspondientes, con criterios y evidencias de evaluación compartidas.'
);

INSERT INTO recomendaciones_plan
  (ciclo_id, licenciatura_id, categoria_id, indicador_id, area_responsable_id,
   recomendacion, acciones, meta, fecha_cumplimiento, estatus, creado_por)
SELECT @ciclo_id, @licenciatura_id, 2, 2, @area_programa,
  'Que el proceso de actualización considere la participación de docentes, estudiantes, egresados y empleadores.',
  'Continuar con el trabajo colegiado de las academias y los representantes de las áreas del conocimiento.\nPropiciar sesiones de trabajo de las academias.\nIncorporar temas y especialistas en el Curso-Taller de la División SUAYED.\nArticular semestralmente los temas del Curso-Taller.\nPropiciar espacios de trabajo colaborativo con el alumnado.',
  'Promover la participación de la planta docente con una asistencia objetivo del 70%.\nPropiciar 3 sesiones de trabajo al semestre.\nIncorporar temas y especialistas sobre actualización curricular.\nAbordar cada semestre un tema distinto de manera progresiva.\nRealizar de 5 a 8 talleres por periodo intersemestral.',
  '2029-08-31', 'ENVIADO', @jefatura_id
WHERE NOT EXISTS (
  SELECT 1 FROM recomendaciones_plan
  WHERE ciclo_id=@ciclo_id AND licenciatura_id=@licenciatura_id
    AND recomendacion='Que el proceso de actualización considere la participación de docentes, estudiantes, egresados y empleadores.'
);

SET @recomendacion_1 = (
  SELECT id FROM recomendaciones_plan
  WHERE ciclo_id=@ciclo_id AND recomendacion LIKE 'Diseñar una matriz de progresión%'
  LIMIT 1
);
SET @recomendacion_2 = (
  SELECT id FROM recomendaciones_plan
  WHERE ciclo_id=@ciclo_id AND recomendacion LIKE 'Establecer proyectos integradores%'
  LIMIT 1
);
SET @recomendacion_3 = (
  SELECT id FROM recomendaciones_plan
  WHERE ciclo_id=@ciclo_id AND recomendacion LIKE 'Que el proceso de actualización%'
  LIMIT 1
);

INSERT INTO acciones_mejora
  (recomendacion_id, descripcion, meta, area_responsable_id, fecha_cumplimiento, orden)
SELECT @recomendacion_1,
  'Diseñar una matriz de progresión de saberes con los niveles de complejidad esperados por semestre para las principales áreas disciplinares de Actuaría SUAYED.',
  'Contar con una matriz de progresión de saberes por área disciplinar y semestre como insumo para la actualización curricular.',
  @area_academias, '2027-08-31', 1
WHERE NOT EXISTS (SELECT 1 FROM acciones_mejora WHERE recomendacion_id=@recomendacion_1 AND orden=1)
UNION ALL
SELECT @recomendacion_2,
  'Establecer proyectos integradores que articulen las actividades curriculares de Actuaría con las asignaturas teóricas y metodológicas.',
  'Implementar al menos un proyecto integrador por semestre, con criterios y evidencias de evaluación compartidos entre las asignaturas participantes.',
  @area_docente, '2028-07-31', 1
WHERE NOT EXISTS (SELECT 1 FROM acciones_mejora WHERE recomendacion_id=@recomendacion_2 AND orden=1)
UNION ALL
SELECT @recomendacion_3,
  'Continuar el trabajo colegiado de las academias y los representantes de las áreas del conocimiento.',
  'Promover la participación de la planta docente en las jornadas de trabajo académico, con una asistencia objetivo del 70%.',
  @area_programa, '2029-08-31', 1
WHERE NOT EXISTS (SELECT 1 FROM acciones_mejora WHERE recomendacion_id=@recomendacion_3 AND orden=1)
UNION ALL
SELECT @recomendacion_3,
  'Propiciar sesiones de trabajo de las academias y representantes de las áreas del conocimiento.',
  'Realizar 3 sesiones de trabajo al semestre.',
  @area_programa, '2029-08-31', 2
WHERE NOT EXISTS (SELECT 1 FROM acciones_mejora WHERE recomendacion_id=@recomendacion_3 AND orden=2)
UNION ALL
SELECT @recomendacion_3,
  'Organizar el Curso-Taller de la División SUAYED sobre actualización curricular y fortalecimiento del plan de estudios.',
  'Incorporar en el Curso-Taller temas y especialistas relacionados con la actualización curricular.',
  @area_division, '2027-08-31', 3
WHERE NOT EXISTS (SELECT 1 FROM acciones_mejora WHERE recomendacion_id=@recomendacion_3 AND orden=3)
UNION ALL
SELECT @recomendacion_3,
  'Articular progresivamente los temas del Curso-Taller de la División SUAYED.',
  'Abordar cada semestre un tema distinto para propiciar una visión integral de la docencia.',
  @area_division, '2027-08-31', 4
WHERE NOT EXISTS (SELECT 1 FROM acciones_mejora WHERE recomendacion_id=@recomendacion_3 AND orden=4)
UNION ALL
SELECT @recomendacion_3,
  'Propiciar espacios de trabajo colaborativo con el alumnado sobre la actualización curricular.',
  'Realizar de 5 a 8 talleres de formación complementaria por periodo intersemestral.',
  @area_programa, '2027-02-28', 5
WHERE NOT EXISTS (SELECT 1 FROM acciones_mejora WHERE recomendacion_id=@recomendacion_3 AND orden=5);

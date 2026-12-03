import { Router, Response } from 'express';
import { ResultSetHeader, RowDataPacket } from 'mysql2';
import { pool } from '../config/db.js';
import { AuthRequest, verificarToken, requerirRoles } from '../middlewares/auth.js';
import { notificarJefaturas, notificarPlaneacion } from '../services/notificacionesEmail.js';
const router = Router();
router.use(verificarToken);

type EstadoPlan = 'BORRADOR' | 'ENVIADO' | 'DEVUELTO' | 'VALIDADO';
interface EstadoPlanRow extends RowDataPacket {
  licenciaturaId: number;
  licenciaturaNombre: string;
  estatus: EstadoPlan;
}

interface AccionMejoraBody {
  id?: unknown;
  descripcion?: unknown;
  meta?: unknown;
  areaResponsableId?: unknown;
  fechaCumplimiento?: unknown;
}

interface AccionMejoraNormalizada {
  id: number | null;
  descripcion: string;
  meta: string;
  areaResponsableId: number;
  fechaCumplimiento: string;
}

function normalizarAcciones(valor: unknown): AccionMejoraNormalizada[] | null {
  if (!Array.isArray(valor) || valor.length === 0) return null;
  const acciones = valor.map((item: AccionMejoraBody) => {
    const id = item.id === undefined || item.id === null || item.id === ''
      ? null
      : Number(item.id);
    const fechaCumplimiento = String(item.fechaCumplimiento || '');
    const fecha = /^\d{4}-\d{2}-\d{2}$/.test(fechaCumplimiento)
      ? new Date(`${fechaCumplimiento}T00:00:00.000Z`)
      : null;
    const fechaNormalizada = fecha && Number.isFinite(fecha.getTime())
      ? fecha.toISOString().slice(0, 10)
      : '';
    return {
      id,
      descripcion: String(item.descripcion || '').trim(),
      meta: String(item.meta || '').trim(),
      areaResponsableId: Number(item.areaResponsableId),
      fechaCumplimiento,
      fechaValida: fechaNormalizada === fechaCumplimiento,
    };
  });
  if (acciones.some((accion) =>
    (accion.id !== null && (!Number.isSafeInteger(accion.id) || accion.id < 1)) ||
    !accion.descripcion || !accion.meta ||
    !Number.isSafeInteger(accion.areaResponsableId) || accion.areaResponsableId < 1 ||
    !accion.fechaValida
  )) return null;
  const ids = acciones.flatMap((accion) => accion.id === null ? [] : [accion.id]);
  if (new Set(ids).size !== ids.length) return null;
  return acciones.map(({ fechaValida: _fechaValida, ...accion }) => accion);
}

router.get('/', async (req: AuthRequest, res: Response) => {
  try {
    const u = req.usuario!; const reqLic = req.query.licenciaturaId ? Number(req.query.licenciaturaId) : null;
    if (u.rol === 'JEFATURA' && reqLic && reqLic !== u.licenciaturaId) { res.status(403).json({ mensaje: 'Acceso denegado a otra licenciatura.' }); return; }
    const f = u.rol === 'JEFATURA' ? u.licenciaturaId : reqLic;
    const restriction = u.rol === 'JEFATURA'
      ? "(rp.estatus<>'BORRADOR' AND rp.licenciatura_id=?) OR (rp.estatus='BORRADOR' AND rp.creado_por=?)"
      : `((rp.estatus<>'BORRADOR'${f ? ' AND rp.licenciatura_id=?' : ''}) OR (rp.estatus='BORRADOR' AND rp.creado_por=?))`;
    const parameters = u.rol === 'JEFATURA'
      ? [u.licenciaturaId, u.id]
      : f ? [f, u.id] : [u.id];
    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT rp.id,rp.ciclo_id AS cicloId,
        CONCAT(o.siglas,' (',DATE_FORMAT(c.fecha_acreditacion,'%Y-%m-%d'),' al ',
          DATE_FORMAT(c.fecha_fin_acreditacion,'%Y-%m-%d'),')') AS cicloEtiqueta,
        rp.licenciatura_id AS licenciaturaId,l.nombre AS licenciaturaNombre,
        rp.categoria_id AS categoriaId,cat.nombre AS categoriaNombre,
        rp.indicador_id AS indicadorId,ind.nombre AS indicadorNombre,
        rp.area_responsable_id AS areaResponsableId,ar.nombre AS areaResponsableNombre,
        rp.recomendacion,rp.acciones,rp.meta,
        DATE_FORMAT(rp.fecha_cumplimiento,'%Y-%m-%d') AS fechaCumplimiento,
        DATE_FORMAT(rp.creado_en,'%Y-%m-%d') AS fechaRegistro,
        rp.estatus,rp.observaciones_planeacion AS observacionesPlaneacion
       FROM recomendaciones_plan rp
       JOIN ciclos_acreditacion c ON rp.ciclo_id=c.id
       JOIN cat_organismos o ON c.organismo_id=o.id
       JOIN licenciaturas l ON rp.licenciatura_id=l.id
       JOIN cat_categorias cat ON rp.categoria_id=cat.id
       JOIN cat_indicadores ind ON rp.indicador_id=ind.id
       JOIN cat_areas_responsables ar ON rp.area_responsable_id=ar.id
       WHERE ${restriction} ORDER BY rp.id DESC`,
      parameters
    );
    const estadosCiclo = new Map<number, string>();
    if (rows.length) {
      const cicloIds = [...new Set(rows.map((row) => Number(row.cicloId)))];
      const [estados] = await pool.query<RowDataPacket[]>(
        `SELECT ciclo_id AS cicloId,
          CASE
            WHEN SUM(estatus='VALIDADO')=COUNT(*) THEN 'VALIDADO'
            WHEN SUM(estatus='DEVUELTO')>0 THEN 'DEVUELTO'
            WHEN SUM(estatus='ENVIADO')>0 THEN 'EN_REVISION'
            ELSE 'BORRADOR'
          END AS estadoPlanGlobal
         FROM recomendaciones_plan
         WHERE ciclo_id IN (${cicloIds.map(() => '?').join(',')})
         GROUP BY ciclo_id`,
        cicloIds
      );
      for (const estado of estados) estadosCiclo.set(Number(estado.cicloId), String(estado.estadoPlanGlobal));
    }

    const accionesPorRecomendacion = new Map<number, RowDataPacket[]>();
    if (rows.length) {
      const ids = rows.map((row) => Number(row.id));
      const [acciones] = await pool.query<RowDataPacket[]>(
        `SELECT am.id, am.recomendacion_id AS recomendacionId, am.descripcion, am.meta,
          am.area_responsable_id AS areaResponsableId,
          ar.nombre AS areaResponsableNombre,
          DATE_FORMAT(am.fecha_cumplimiento,'%Y-%m-%d') AS fechaCumplimiento, am.orden
         FROM acciones_mejora am
         JOIN cat_areas_responsables ar ON ar.id=am.area_responsable_id
         WHERE am.recomendacion_id IN (${ids.map(() => '?').join(',')})
         ORDER BY am.recomendacion_id, am.orden, am.id`,
        ids
      );
      for (const accion of acciones) {
        const lista = accionesPorRecomendacion.get(Number(accion.recomendacionId)) || [];
        lista.push(accion);
        accionesPorRecomendacion.set(Number(accion.recomendacionId), lista);
      }
    }
    res.json(rows.map((row) => ({
      ...row,
      accionesMejora: accionesPorRecomendacion.get(Number(row.id)) || [],
      estadoPlanGlobal: estadosCiclo.get(Number(row.cicloId)) || 'SIN_CAPTURA',
    })));
  } catch (e) {
    console.error(e);
    res.status(500).json({ mensaje: 'Error al consultar planes.' });
  }
});

router.patch('/:id/estado', async (req: AuthRequest, res: Response) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) { res.status(400).json({ mensaje: 'Identificador de recomendación inválido.' }); return; }

  try {
    const usuario = req.usuario!;
    const [rows] = await pool.query<EstadoPlanRow[]>(
      `SELECT rp.licenciatura_id AS licenciaturaId,l.nombre AS licenciaturaNombre,rp.estatus
       FROM recomendaciones_plan rp JOIN licenciaturas l ON l.id=rp.licenciatura_id WHERE rp.id=?`,
      [id]
    );
    if (!rows.length) { res.status(404).json({ mensaje: 'Recomendación no encontrada.' }); return; }
    const actual = rows[0].estatus;

    if (usuario.rol === 'ADMINISTRADOR' || usuario.rol === 'PLANEADOR') {
      const siguiente = req.body.estatus;
      if (siguiente !== 'VALIDADO' && siguiente !== 'DEVUELTO') {
        res.status(400).json({ mensaje: 'El administrador solo puede validar o devolver una recomendación.' }); return;
      }
      if (actual !== 'ENVIADO') {
        res.status(409).json({ mensaje: 'Solo se pueden revisar recomendaciones enviadas.' }); return;
      }
      const observaciones = String(req.body.observacionesPlaneacion || '').trim();
      if (siguiente === 'DEVUELTO' && !observaciones) {
        res.status(400).json({ mensaje: 'Indique el motivo de la devolución.' }); return;
      }
      const [result] = await pool.query<ResultSetHeader>(
        "UPDATE recomendaciones_plan SET estatus=?, observaciones_planeacion=? WHERE id=? AND estatus='ENVIADO'",
        [siguiente, observaciones || null, id]
      );
      if (!result.affectedRows) { res.status(409).json({ mensaje: 'La recomendación cambió; actualice la pantalla e intente de nuevo.' }); return; }
      const estadoTexto = siguiente === 'VALIDADO' ? 'validada' : 'devuelta';
      const aviso = await notificarJefaturas(
        rows[0].licenciaturaId,
        `Plan ${estadoTexto} - Seguimiento a la Mejora Continua`,
        `La recomendación ${id} del Plan de ${rows[0].licenciaturaNombre} fue ${estadoTexto} por Planeación.${observaciones ? `\nObservaciones: ${observaciones}` : ''}`
      );
      res.json({
        mensaje: `${siguiente === 'VALIDADO' ? 'Recomendación validada.' : 'Recomendación devuelta a la jefatura.'}${aviso ? ` ${aviso}` : ''}`,
      });
      return;
    }

    if (Number(rows[0].licenciaturaId) !== usuario.licenciaturaId) {
      res.status(403).json({ mensaje: 'Solo puede modificar recomendaciones de su licenciatura.' }); return;
    }
    if (req.body.estatus !== 'ENVIADO') {
      res.status(400).json({ mensaje: 'La jefatura solo puede enviar recomendaciones.' }); return;
    }

    if (actual === 'BORRADOR') {
      const [result] = await pool.query<ResultSetHeader>(
        "UPDATE recomendaciones_plan SET estatus='ENVIADO' WHERE id=? AND licenciatura_id=? AND estatus='BORRADOR'",
        [id, usuario.licenciaturaId]
      );
      if (!result.affectedRows) { res.status(409).json({ mensaje: 'La recomendación cambió; actualice la pantalla e intente de nuevo.' }); return; }
      const aviso = await notificarPlaneacion(
        'Nuevo Plan enviado a Planeación - Seguimiento a la Mejora Continua',
        `La recomendación ${id} del Plan de ${rows[0].licenciaturaNombre} fue enviada a Planeación.`
      );
      res.json({ mensaje: `Recomendación enviada a Planeación.${aviso ? ` ${aviso}` : ''}` });
      return;
    }

    if (actual !== 'DEVUELTO') {
      res.status(409).json({ mensaje: 'Solo se pueden enviar recomendaciones en borrador o devueltas.' }); return;
    }

    const recomendacion = String(req.body.recomendacion || '').trim();
    const acciones = normalizarAcciones(req.body.accionesMejora);
    if (!recomendacion || !acciones) {
      res.status(400).json({ mensaje: 'Complete la recomendación y cada acción, meta, área y fecha antes de reenviar.' }); return;
    }
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const [result] = await conn.query<ResultSetHeader>(
        "UPDATE recomendaciones_plan SET recomendacion=?, acciones=?, meta=?, area_responsable_id=?, fecha_cumplimiento=?, estatus='ENVIADO', observaciones_planeacion=NULL WHERE id=? AND licenciatura_id=? AND estatus='DEVUELTO'",
        [recomendacion, acciones.map((accion) => accion.descripcion).join('\n'), acciones.map((accion) => accion.meta).join('\n'),
          acciones[0].areaResponsableId, acciones[0].fechaCumplimiento, id, usuario.licenciaturaId]
      );
      if (!result.affectedRows) {
        await conn.rollback();
        res.status(409).json({ mensaje: 'La recomendación cambió; actualice la pantalla e intente de nuevo.' });
        return;
      }
      const [existentes] = await conn.query<RowDataPacket[]>(
        'SELECT id FROM acciones_mejora WHERE recomendacion_id=?',
        [id]
      );
      const idsExistentes = new Set(existentes.map((existente) => Number(existente.id)));
      const idsRecibidos = new Set(acciones.flatMap((accion) => accion.id === null ? [] : [accion.id]));
      if ([...idsRecibidos].some((accionId) => !idsExistentes.has(accionId))) {
        await conn.rollback();
        res.status(400).json({ mensaje: 'Una de las acciones no pertenece a esta recomendación.' });
        return;
      }
      const idsEliminados = existentes
        .map((existente) => Number(existente.id))
        .filter((existenteId) => !idsRecibidos.has(existenteId));
      if (idsEliminados.length) {
        const [conSeguimiento] = await conn.query<RowDataPacket[]>(
          `SELECT am.id FROM acciones_mejora am
           LEFT JOIN seguimiento_acciones sa ON sa.accion_id=am.id
           LEFT JOIN evidencias_accion ea ON ea.accion_id=am.id
           WHERE am.id IN (${idsEliminados.map(() => '?').join(',')})
             AND (sa.id IS NOT NULL OR ea.id IS NOT NULL)
           LIMIT 1`,
          idsEliminados
        );
        if (conSeguimiento.length) {
          await conn.rollback();
          res.status(409).json({ mensaje: 'No se puede quitar una acción que ya tiene avance o evidencias; edítala sin eliminarla.' });
          return;
        }
        for (const eliminadaId of idsEliminados) {
          await conn.query('DELETE FROM acciones_mejora WHERE id=? AND recomendacion_id=?', [eliminadaId, id]);
        }
      }
      for (const [indice, accion] of acciones.entries()) {
        if (accion.id === null) {
          await conn.query(
            `INSERT INTO acciones_mejora
             (recomendacion_id, descripcion, meta, area_responsable_id, fecha_cumplimiento, orden)
             VALUES (?, ?, ?, ?, ?, ?)`,
            [id, accion.descripcion, accion.meta, accion.areaResponsableId, accion.fechaCumplimiento, indice + 1]
          );
        } else {
          await conn.query<ResultSetHeader>(
            `UPDATE acciones_mejora SET descripcion=?, meta=?, area_responsable_id=?, fecha_cumplimiento=?, orden=?
             WHERE id=? AND recomendacion_id=?`,
            [accion.descripcion, accion.meta, accion.areaResponsableId, accion.fechaCumplimiento, indice + 1, accion.id, id]
          );
        }
      }
      await conn.commit();
    } catch (error) {
      await conn.rollback();
      throw error;
    } finally {
      conn.release();
    }
    const aviso = await notificarPlaneacion(
      'Plan reenviado a Planeación - Seguimiento a la Mejora Continua',
      `La recomendación ${id} del Plan de ${rows[0].licenciaturaNombre} fue corregida y reenviada a Planeación.`
    );
    res.json({ mensaje: `Correcciones guardadas y recomendación reenviada a Planeación.${aviso ? ` ${aviso}` : ''}` });
  } catch (e) {
    console.error(e);
    res.status(500).json({ mensaje: 'Error al actualizar el estado de la recomendación.' });
  }
});

router.post('/', requerirRoles('JEFATURA', 'ADMINISTRADOR'), async (req: AuthRequest, res: Response) => {
  const conn = await pool.getConnection();
  try {
    const u = req.usuario!; const { cicloId, licenciaturaId, categoriaId, indicadorId, recomendaciones } = req.body;
    const target = u.rol === 'JEFATURA' ? u.licenciaturaId : Number(licenciaturaId);
    if (u.rol === 'JEFATURA' && Number(licenciaturaId) !== u.licenciaturaId) { res.status(403).json({ mensaje: 'Solo puede capturar para su licenciatura.' }); return; }
    if (!Array.isArray(recomendaciones) || recomendaciones.length === 0 ||
      recomendaciones.some((item: unknown) => !item || typeof item !== 'object' || Array.isArray(item))) {
      res.status(400).json({ mensaje: 'Agrega al menos una recomendación.' }); return;
    }
    const normalizadas = recomendaciones.map((item: Record<string, unknown>) => {
      const accionesEntrada = item.accionesMejora;
      const legacyAccion = [{
        descripcion: item.acciones,
        meta: item.meta,
        areaResponsableId: item.areaResponsableId,
        fechaCumplimiento: item.fechaCumplimiento,
      }];
      return {
        recomendacion: String(item.recomendacion || '').trim(),
        acciones: normalizarAcciones(accionesEntrada ?? legacyAccion),
      };
    });
    if (normalizadas.some((item) => !item.recomendacion || !item.acciones)) {
      res.status(400).json({ mensaje: 'Completa cada recomendación y sus acciones, metas, áreas y fechas.' }); return;
    }
    await conn.beginTransaction();
    for (const item of normalizadas) {
      const primera = item.acciones![0];
      const [result] = await conn.query<ResultSetHeader>(
        `INSERT INTO recomendaciones_plan
         (ciclo_id,licenciatura_id,categoria_id,indicador_id,area_responsable_id,recomendacion,acciones,meta,fecha_cumplimiento,creado_por)
         VALUES (?,?,?,?,?,?,?,?,?,?)`,
        [Number(cicloId), target, Number(categoriaId), Number(indicadorId), primera.areaResponsableId,
          item.recomendacion, item.acciones!.map((accion) => accion.descripcion).join('\n'),
          item.acciones!.map((accion) => accion.meta).join('\n'), primera.fechaCumplimiento, u.id]
      );
      for (const [indice, accion] of item.acciones!.entries()) {
        await conn.query(
          `INSERT INTO acciones_mejora
           (recomendacion_id, descripcion, meta, area_responsable_id, fecha_cumplimiento, orden)
           VALUES (?, ?, ?, ?, ?, ?)`,
          [result.insertId, accion.descripcion, accion.meta, accion.areaResponsableId, accion.fechaCumplimiento, indice + 1]
        );
      }
    }
    await conn.commit();
    res.status(201).json({ mensaje: `Se guardaron ${normalizadas.length} recomendación(es).` });
  } catch (e) { await conn.rollback(); console.error(e); res.status(500).json({ mensaje: 'Error al guardar.' }); }
  finally { conn.release(); }
});
export default router;

import { Router, Response } from 'express';
import { RowDataPacket } from 'mysql2';
import { pool } from '../config/db.js';
import { AuthRequest, verificarToken } from '../middlewares/auth.js';
import { FilaReporte, generarPdf, generarWord, ModeloReporte } from '../services/reportes.js';

const router = Router();
router.use(verificarToken);

interface CicloReporteRow extends RowDataPacket {
  licenciaturaId: number;
  licenciatura: string;
  organismo: string;
  fechaInicio: string;
  fechaFin: string;
}

interface FilaReporteRow extends RowDataPacket {
  id: number;
  accionId: number;
  categoria: string;
  indicador: string;
  recomendacion: string;
  acciones: string;
  meta: string;
  areaResponsable: string;
  fechaCumplimiento: string;
  porcentaje: string | null;
  observaciones: string | null;
}

router.get('/:tipo/:formato', async (req: AuthRequest, res: Response) => {
  const { tipo, formato } = req.params;
  const cicloId = Number(req.query.cicloId);
  const licenciaturaSolicitada = req.query.licenciaturaId ? Number(req.query.licenciaturaId) : null;
  if ((tipo !== 'plan' && tipo !== 'informe') || (formato !== 'docx' && formato !== 'pdf') ||
    !Number.isSafeInteger(cicloId) || cicloId < 1 ||
    (licenciaturaSolicitada !== null && (!Number.isSafeInteger(licenciaturaSolicitada) || licenciaturaSolicitada < 1))) {
    res.status(400).json({ mensaje: 'Tipo, formato o filtro de reporte inválido.' }); return;
  }
  const usuario = req.usuario!;
  if (usuario.rol === 'JEFATURA' && licenciaturaSolicitada !== null &&
    licenciaturaSolicitada !== usuario.licenciaturaId) {
    res.status(403).json({ mensaje: 'No puedes generar reportes de otra licenciatura.' }); return;
  }
  const licenciaturaId = usuario.rol === 'JEFATURA'
    ? usuario.licenciaturaId
    : licenciaturaSolicitada;
  if (!licenciaturaId) { res.status(400).json({ mensaje: 'Selecciona la licenciatura del reporte.' }); return; }

  try {
    const [ciclos] = await pool.query<CicloReporteRow[]>(
      `SELECT c.licenciatura_id AS licenciaturaId,l.nombre AS licenciatura,
        o.nombre AS organismo,DATE_FORMAT(c.fecha_acreditacion,'%Y-%m-%d') AS fechaInicio,
        DATE_FORMAT(c.fecha_fin_acreditacion,'%Y-%m-%d') AS fechaFin
       FROM ciclos_acreditacion c
       JOIN licenciaturas l ON l.id=c.licenciatura_id
       JOIN cat_organismos o ON o.id=c.organismo_id
       WHERE c.id=? AND c.licenciatura_id=?`,
      [cicloId, licenciaturaId]
    );
    if (!ciclos.length) { res.status(404).json({ mensaje: 'El ciclo no pertenece a la licenciatura seleccionada.' }); return; }
    const ciclo = ciclos[0];
    const [rows] = await pool.query<FilaReporteRow[]>(
      `SELECT rp.id,am.id AS accionId,cat.nombre AS categoria,ind.nombre AS indicador,
        rp.recomendacion,am.descripcion AS acciones,am.meta,ar.nombre AS areaResponsable,
        DATE_FORMAT(am.fecha_cumplimiento,'%Y-%m-%d') AS fechaCumplimiento,
        CONCAT(COALESCE(p.valor,0),'%') AS porcentaje,sa.observaciones
       FROM recomendaciones_plan rp
       JOIN acciones_mejora am ON am.recomendacion_id=rp.id
       JOIN cat_categorias cat ON cat.id=rp.categoria_id
       JOIN cat_indicadores ind ON ind.id=rp.indicador_id
       JOIN cat_areas_responsables ar ON ar.id=am.area_responsable_id
       LEFT JOIN seguimiento_acciones sa ON sa.accion_id=am.id
       LEFT JOIN cat_porcentajes_avance p ON p.id=sa.porcentaje_id
       WHERE rp.ciclo_id=? AND rp.licenciatura_id=?
         AND (rp.estatus<>'BORRADOR' OR (rp.creado_por=? AND ?='JEFATURA'))
       ORDER BY rp.id,am.orden,am.id`,
      [cicloId, licenciaturaId, usuario.id, usuario.rol]
    );

    let evidenciasPorAccion = new Map<number, string[]>();
    if (tipo === 'informe' && rows.length) {
      const ids = rows.map((row) => row.accionId);
      const [evidencias] = await pool.query<RowDataPacket[]>(
        `SELECT accion_id AS accionId,titulo,url_externa AS urlExterna
         FROM evidencias_accion WHERE accion_id IN (${ids.map(() => '?').join(',')})
         ORDER BY creado_en`,
        ids
      );
      for (const evidencia of evidencias) {
        const entry = String(evidencia.urlExterna || evidencia.titulo);
        const lista = evidenciasPorAccion.get(Number(evidencia.accionId)) || [];
        lista.push(entry);
        evidenciasPorAccion.set(Number(evidencia.accionId), lista);
      }
    }

    const filas: FilaReporte[] = rows.map((row) => ({
      recomendacionId: row.id,
      categoria: row.categoria,
      indicador: row.indicador,
      recomendacion: row.recomendacion,
      acciones: row.acciones,
      meta: row.meta,
      areaResponsable: row.areaResponsable,
      fechaCumplimiento: row.fechaCumplimiento,
      ...(tipo === 'informe' ? {
        porcentajeAvance: row.porcentaje || '0%',
        observaciones: row.observaciones || 'Ninguna',
        evidencias: (evidenciasPorAccion.get(row.accionId) || ['Sin evidencias'])
          .map((item, index) => `${index + 1}. ${item}`)
          .join('\n'),
      } : {}),
    }));
    const modelo: ModeloReporte = {
      tipo: tipo === 'plan' ? 'PLAN' : 'INFORME',
      licenciatura: ciclo.licenciatura,
      organismo: ciclo.organismo,
      fechaInicio: ciclo.fechaInicio,
      fechaFin: ciclo.fechaFin,
      filas,
    };
    const buffer = formato === 'docx'
      ? await generarWord(modelo)
      : await generarPdf(modelo);
    const nombre = `${tipo}-${licenciaturaId}-ciclo-${cicloId}.${formato}`;
    res.setHeader('Content-Type', formato === 'docx'
      ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      : 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${nombre}"`);
    res.send(buffer);
  } catch (error) {
    console.error(error);
    res.status(500).json({ mensaje: 'No se pudo generar el reporte solicitado.' });
  }
});

export default router;

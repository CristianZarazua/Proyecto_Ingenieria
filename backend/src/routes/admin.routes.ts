import { Router, Response } from 'express';
import { randomInt } from 'node:crypto';
import { RowDataPacket, ResultSetHeader } from 'mysql2';
import { pool } from '../config/db.js';
import { AuthRequest, PayloadUsuario, firmarToken, verificarToken, requerirRoles } from '../middlewares/auth.js';
import { normalizarCorreoInstitucional } from '../utils/correoInstitucional.js';
import { enviarCorreo, enviarCorreoOtp } from '../config/mailer.js';
const router = Router();
router.use(verificarToken);

type RolAlta = 'PLANEADOR' | 'JEFATURA';
type RolGestionable = PayloadUsuario['rol'];
type TipoCuentaJefatura = 'TITULAR' | 'AUXILIAR';

interface CambioCorreoRow extends RowDataPacket {
  emailNuevo: string;
  codigoOtp: string;
  intentosFallidos: number;
  vigente: number;
}

interface UsuarioAdminRow extends RowDataPacket {
  id: number;
  nombre: string;
  email: string;
  rol: PayloadUsuario['rol'];
  tipoCuenta: PayloadUsuario['tipoCuenta'];
  licenciaturaId: number | null;
  licenciaturaNombre: string | null;
  activo: number;
  bloqueado: number;
}

router.post('/admin/correo/cambio', requerirRoles('ADMINISTRADOR'), async (req: AuthRequest, res: Response) => {
  const email = normalizarCorreoInstitucional(req.body.email);
  if (!email) {
    res.status(400).json({ mensaje: 'Indique un correo válido @pcpuma.acatlan.unam.mx.' });
    return;
  }
  if (email === req.usuario!.email.toLowerCase()) {
    res.status(400).json({ mensaje: 'El correo indicado ya es el correo de esta cuenta.' });
    return;
  }

  try {
    const [existentes] = await pool.query<RowDataPacket[]>(
      'SELECT id FROM usuarios WHERE LOWER(email)=? AND id<>?',
      [email, req.usuario!.id]
    );
    if (existentes.length) {
      res.status(409).json({ mensaje: 'Ese correo ya está asociado a otra cuenta.' });
      return;
    }

    const codigo = randomInt(100000, 1000000).toString();
    const [pendiente] = await pool.query<ResultSetHeader>(
      `UPDATE cambios_correo_admin
       SET email_nuevo=?,codigo_otp=?,expira_en=DATE_ADD(NOW(), INTERVAL 10 MINUTE),intentos_fallidos=0
       WHERE usuario_id=?`,
      [email, codigo, req.usuario!.id]
    );
    if (!pendiente.affectedRows) {
      await pool.query(
        `INSERT INTO cambios_correo_admin (usuario_id,email_nuevo,codigo_otp,expira_en,intentos_fallidos)
         VALUES (?,?,?,DATE_ADD(NOW(), INTERVAL 10 MINUTE),0)`,
        [req.usuario!.id, email, codigo]
      );
    }

    const enviado = await enviarCorreoOtp(email, codigo);
    res.json({
      mensaje: enviado
        ? 'Se envió un código al nuevo correo. Expira en 10 minutos.'
        : 'No hay una cuenta Google activa; use el código simulado solo para pruebas locales.',
      ...(!enviado && process.env.NODE_ENV !== 'production' ? { codigoSimulado: codigo } : {}),
    });
  } catch (error) {
    console.error('Error al solicitar el cambio de correo del Administrador:', error);
    const detalle = error as { code?: string };
    if (detalle.code === 'ER_DUP_ENTRY') {
      res.status(409).json({ mensaje: 'Ese correo ya tiene un cambio pendiente en otra cuenta.' });
      return;
    }
    res.status(502).json({ mensaje: 'No se pudo enviar el código al nuevo correo.' });
  }
});

router.post('/admin/correo/cambio/verificar', requerirRoles('ADMINISTRADOR'), async (req: AuthRequest, res: Response) => {
  const codigo = String(req.body.codigo || '').trim();
  if (!/^\d{6}$/.test(codigo)) {
    res.status(400).json({ mensaje: 'Indique el código de verificación de 6 dígitos.' });
    return;
  }

  const conexion = await pool.getConnection();
  try {
    await conexion.beginTransaction();
    const [cambios] = await conexion.query<CambioCorreoRow[]>(
      `SELECT email_nuevo AS emailNuevo,codigo_otp AS codigoOtp,intentos_fallidos AS intentosFallidos,
        (expira_en>=NOW()) AS vigente
       FROM cambios_correo_admin WHERE usuario_id=? FOR UPDATE`,
      [req.usuario!.id]
    );
    if (!cambios.length) {
      await conexion.rollback();
      res.status(404).json({ mensaje: 'No hay un cambio de correo pendiente.' });
      return;
    }

    const cambio = cambios[0];
    if (!cambio.vigente) {
      await conexion.query('DELETE FROM cambios_correo_admin WHERE usuario_id=?', [req.usuario!.id]);
      await conexion.commit();
      res.status(410).json({ mensaje: 'El código expiró. Solicite otro para continuar.' });
      return;
    }
    if (cambio.codigoOtp !== codigo) {
      const intentos = Number(cambio.intentosFallidos) + 1;
      if (intentos >= 3) {
        await conexion.query('DELETE FROM cambios_correo_admin WHERE usuario_id=?', [req.usuario!.id]);
      } else {
        await conexion.query(
          'UPDATE cambios_correo_admin SET intentos_fallidos=? WHERE usuario_id=?',
          [intentos, req.usuario!.id]
        );
      }
      await conexion.commit();
      res.status(intentos >= 3 ? 403 : 401).json({
        mensaje: intentos >= 3 ? 'Se agotaron los intentos; solicite un código nuevo.' : `Código incorrecto (${intentos}/3).`,
      });
      return;
    }

    await conexion.query(
      `UPDATE usuarios SET email=?,codigo_otp=NULL,otp_expira_en=NULL,intentos_fallidos=0
       WHERE id=? AND rol='ADMINISTRADOR' AND activo=1`,
      [cambio.emailNuevo, req.usuario!.id]
    );
    await conexion.query('DELETE FROM cambios_correo_admin WHERE usuario_id=?', [req.usuario!.id]);
    const [usuarios] = await conexion.query<UsuarioAdminRow[]>(
      `SELECT u.id,u.nombre,u.email,u.rol,u.tipo_cuenta AS tipoCuenta,
        u.licenciatura_id AS licenciaturaId,l.nombre AS licenciaturaNombre,u.activo,u.bloqueado
       FROM usuarios u LEFT JOIN licenciaturas l ON l.id=u.licenciatura_id
       WHERE u.id=? AND u.rol='ADMINISTRADOR' AND u.activo=1`,
      [req.usuario!.id]
    );
    if (!usuarios.length) throw new Error('La cuenta de Administrador ya no está activa.');
    await conexion.commit();

    const usuario = usuarios[0];
    const payload: PayloadUsuario = {
      id: usuario.id,
      nombre: usuario.nombre,
      email: usuario.email,
      rol: usuario.rol,
      tipoCuenta: usuario.tipoCuenta,
      licenciaturaId: usuario.licenciaturaId,
      licenciaturaNombre: usuario.licenciaturaNombre,
      activo: Boolean(usuario.activo),
      bloqueado: Boolean(usuario.bloqueado),
    };
    res.json({ token: firmarToken(payload), usuario: payload, mensaje: 'Correo del Administrador actualizado.' });
  } catch (error) {
    await conexion.rollback();
    const detalle = error as { code?: string };
    if (detalle.code === 'ER_DUP_ENTRY') {
      res.status(409).json({ mensaje: 'Ese correo ya está asociado a otra cuenta.' });
      return;
    }
    console.error('Error al verificar el nuevo correo del Administrador:', error);
    res.status(500).json({ mensaje: 'No se pudo actualizar el correo del Administrador.' });
  } finally {
    conexion.release();
  }
});

router.post('/admin/correo/prueba', requerirRoles('ADMINISTRADOR'), async (req: AuthRequest, res: Response) => {
  try {
    const enviado = await enviarCorreo(
      req.usuario!.email,
      'Prueba de correo - Seguimiento a la Mejora Continua',
      'El envío autorizado con Google del Sistema de Seguimiento a la Mejora Continua funciona.'
    );
    if (!enviado) {
      res.status(503).json({ mensaje: 'No hay una cuenta Google activa; no se envió el correo de prueba.' });
      return;
    }
    res.json({ mensaje: `Correo de prueba enviado a ${req.usuario!.email}.` });
  } catch (error) {
    console.error('Error al enviar correo de prueba:', error instanceof Error ? error.message : 'error');
    res.status(502).json({ mensaje: error instanceof Error ? error.message : 'Google no pudo enviar el correo de prueba.' });
  }
});

function esRolAlta(rol: unknown): rol is RolAlta {
  return rol === 'PLANEADOR' || rol === 'JEFATURA';
}

function esRolGestionable(rol: unknown): rol is RolGestionable {
  return rol === 'ADMINISTRADOR' || esRolAlta(rol);
}

function esTipoCuentaJefatura(tipo: unknown): tipo is TipoCuentaJefatura {
  return tipo === 'TITULAR' || tipo === 'AUXILIAR';
}

function nombreDesdeCorreo(email: string): string {
  return email.split('@')[0]
    .split(/[._-]+/)
    .filter(Boolean)
    .map((parte) => parte.charAt(0).toUpperCase() + parte.slice(1))
    .join(' ')
    .slice(0, 150);
}

async function validarLicenciaturaActiva(id: number): Promise<boolean> {
  if (!Number.isSafeInteger(id) || id < 1) return false;
  const [rows] = await pool.query<RowDataPacket[]>('SELECT id FROM licenciaturas WHERE id=? AND activa=1', [id]);
  return rows.length > 0;
}

function responderErrorAlta(res: Response, error: unknown): void {
  const detalle = error as { code?: string; sqlMessage?: string; message?: string };
  if (detalle.code === 'ER_DUP_ENTRY') {
    res.status(409).json({ mensaje: 'Ya existe una cuenta con ese correo institucional.' });
    return;
  }
  if (detalle.code === 'ER_SIGNAL_EXCEPTION') {
    res.status(409).json({ mensaje: detalle.sqlMessage || 'Se alcanzó el límite de cuentas activas para esa licenciatura.' });
    return;
  }
  console.error('Error al registrar cuentas institucionales:', error);
  res.status(500).json({ mensaje: 'No se pudieron registrar las cuentas. Inténtelo nuevamente.' });
}

router.get('/usuarios', requerirRoles('ADMINISTRADOR'), async (_req: AuthRequest, res: Response) => {
  const [rows] = await pool.query<RowDataPacket[]>('SELECT u.id,u.nombre,u.email,u.rol,u.tipo_cuenta AS tipoCuenta,u.licenciatura_id AS licenciaturaId,l.nombre AS licenciaturaNombre,u.activo,u.bloqueado FROM usuarios u LEFT JOIN licenciaturas l ON u.licenciatura_id=l.id ORDER BY u.id');
  res.json(rows.map((r) => ({ ...r, activo: Boolean(r.activo), bloqueado: Boolean(r.bloqueado) })));
});
router.post('/usuarios', requerirRoles('ADMINISTRADOR'), async (req: AuthRequest, res: Response) => {
  try {
    const nombre = typeof req.body.nombre === 'string' ? req.body.nombre.trim() : '';
    const email = normalizarCorreoInstitucional(req.body.email);
    const { rol, tipoCuenta } = req.body;
    if (!nombre || nombre.length > 150) { res.status(400).json({ mensaje: 'Indique un nombre de hasta 150 caracteres.' }); return; }
    if (!email) { res.status(400).json({ mensaje: 'Indique un correo válido @pcpuma.acatlan.unam.mx.' }); return; }
    if (!esRolGestionable(rol)) { res.status(400).json({ mensaje: 'Seleccione un rol válido para la cuenta.' }); return; }
    const licId = rol === 'JEFATURA' ? Number(req.body.licenciaturaId) : null;
    const tipo = rol === 'JEFATURA' ? tipoCuenta : 'ADMIN';
    if (rol === 'JEFATURA') {
      if (!esTipoCuentaJefatura(tipo)) { res.status(400).json({ mensaje: 'Seleccione Jefatura titular o auxiliar.' }); return; }
      if (!(await validarLicenciaturaActiva(licId!))) { res.status(400).json({ mensaje: 'Seleccione una licenciatura activa.' }); return; }
      const [cuentas] = await pool.query<RowDataPacket[]>("SELECT COUNT(*) AS total FROM usuarios WHERE rol='JEFATURA' AND licenciatura_id=? AND activo=1", [licId]);
      if (Number(cuentas[0].total) >= 2) { res.status(409).json({ mensaje: 'Máximo 2 cuentas activas por licenciatura.' }); return; }
    }
    const [r] = await pool.query<ResultSetHeader>(
      'INSERT INTO usuarios (nombre,email,rol,tipo_cuenta,licenciatura_id,activo) VALUES (?,?,?,?,?,1)',
      [nombre, email, rol, tipo, licId]
    );
    res.status(201).json({ id: r.insertId });
  } catch (error: unknown) {
    responderErrorAlta(res, error);
  }
});
router.post('/usuarios/lote', requerirRoles('ADMINISTRADOR'), async (req: AuthRequest, res: Response) => {
  try {
    const { rol } = req.body;
    if (!esRolAlta(rol)) { res.status(400).json({ mensaje: 'Solo se pueden dar de alta cuentas de Jefatura o Planeador.' }); return; }

    const emailsSinNormalizar: unknown[] = req.body.emails;
    if (!Array.isArray(emailsSinNormalizar) || !emailsSinNormalizar.length || emailsSinNormalizar.length > 100) {
      res.status(400).json({ mensaje: 'Indique entre 1 y 100 correos institucionales.' }); return;
    }
    const emails = emailsSinNormalizar.map(normalizarCorreoInstitucional);
    if (emails.some((email) => email === null)) {
      res.status(400).json({ mensaje: 'Todos los correos deben pertenecer a @pcpuma.acatlan.unam.mx.' }); return;
    }
    const correos = emails.filter((email): email is string => email !== null);
    if (new Set(correos).size !== correos.length) {
      res.status(400).json({ mensaje: 'La lista contiene correos repetidos.' }); return;
    }

    const [existentes] = await pool.query<RowDataPacket[]>('SELECT email FROM usuarios WHERE email IN (?)', [correos]);
    if (existentes.length) {
      const lista = existentes.map((cuenta) => cuenta.email).join(', ');
      res.status(409).json({ mensaje: `Ya existen cuentas para: ${lista}. No se creó ninguna cuenta.` }); return;
    }

    const licId = rol === 'JEFATURA' ? Number(req.body.licenciaturaId) : null;
    const tipoCuenta = rol === 'JEFATURA' ? req.body.tipoCuenta : 'ADMIN';
    if (rol === 'JEFATURA') {
      if (!esTipoCuentaJefatura(tipoCuenta)) { res.status(400).json({ mensaje: 'Seleccione Jefatura titular o auxiliar.' }); return; }
      if (!(await validarLicenciaturaActiva(licId!))) { res.status(400).json({ mensaje: 'Seleccione una licenciatura activa.' }); return; }
      const [cuentas] = await pool.query<RowDataPacket[]>("SELECT COUNT(*) AS total FROM usuarios WHERE rol='JEFATURA' AND licenciatura_id=? AND activo=1", [licId]);
      if (Number(cuentas[0].total) + correos.length > 2) {
        res.status(409).json({ mensaje: 'El lote supera el máximo de 2 cuentas activas de Jefatura por licenciatura.' }); return;
      }
    }

    let conexion: Awaited<ReturnType<typeof pool.getConnection>> | null = null;
    try {
      conexion = await pool.getConnection();
      await conexion.beginTransaction();
      for (const email of correos) {
        await conexion.query<ResultSetHeader>(
          'INSERT INTO usuarios (nombre,email,rol,tipo_cuenta,licenciatura_id,activo) VALUES (?,?,?,?,?,1)',
          [nombreDesdeCorreo(email), email, rol, tipoCuenta, licId]
        );
      }
      await conexion.commit();
      res.status(201).json({ mensaje: `Se crearon ${correos.length} cuentas.`, creadas: correos.length });
    } catch (error: unknown) {
      if (conexion) {
        try {
          await conexion.rollback();
        } catch (rollbackError: unknown) {
          console.error('Error al revertir el alta por lote:', rollbackError);
        }
      }
      throw error;
    } finally {
      conexion?.release();
    }
  } catch (error: unknown) {
    responderErrorAlta(res, error);
  }
});
router.put('/usuarios/:id', requerirRoles('ADMINISTRADOR'), async (req: AuthRequest, res: Response) => {
  const id = Number(req.params.id);
  const nombre = typeof req.body.nombre === 'string' ? req.body.nombre.trim() : '';
  const email = normalizarCorreoInstitucional(req.body.email);
  const { rol, tipoCuenta, activo } = req.body;
  if (!Number.isSafeInteger(id) || id < 1) { res.status(400).json({ mensaje: 'Identificador de cuenta inválido.' }); return; }
  if (!nombre || nombre.length > 150) { res.status(400).json({ mensaje: 'Indique un nombre de hasta 150 caracteres.' }); return; }
  if (!email) { res.status(400).json({ mensaje: 'Indique un correo válido @pcpuma.acatlan.unam.mx.' }); return; }
  if (!esRolGestionable(rol)) { res.status(400).json({ mensaje: 'Seleccione un rol válido para la cuenta.' }); return; }
  if (typeof activo !== 'boolean') { res.status(400).json({ mensaje: 'Indique si la cuenta está activa.' }); return; }

  const licId = rol === 'JEFATURA' ? Number(req.body.licenciaturaId) : null;
  const tipo = rol === 'JEFATURA' ? tipoCuenta : 'ADMIN';
  if (rol === 'JEFATURA') {
    if (!esTipoCuentaJefatura(tipo)) { res.status(400).json({ mensaje: 'Seleccione Jefatura titular o auxiliar.' }); return; }
    if (!(await validarLicenciaturaActiva(licId!))) { res.status(400).json({ mensaje: 'Seleccione una licenciatura activa.' }); return; }
  }

  let conexion: Awaited<ReturnType<typeof pool.getConnection>> | null = null;
  let transaccion = false;
  try {
    conexion = await pool.getConnection();
    await conexion.beginTransaction();
    transaccion = true;
    const [administradoresActivos] = await conexion.query<RowDataPacket[]>(
      "SELECT id FROM usuarios WHERE rol='ADMINISTRADOR' AND activo=1 FOR UPDATE"
    );
    const [cuentas] = await conexion.query<Array<RowDataPacket & { id: number; rol: RolGestionable; activo: number; email: string }>>(
      'SELECT id,rol,activo,email FROM usuarios WHERE id=? FOR UPDATE',
      [id]
    );
    if (!cuentas.length) {
      await conexion.rollback();
      transaccion = false;
      res.status(404).json({ mensaje: 'Cuenta no encontrada.' });
      return;
    }

    const cuenta = cuentas[0];
    if (id === req.usuario!.id) {
      await conexion.rollback();
      transaccion = false;
      res.status(403).json({ mensaje: 'No puedes modificar tu propia cuenta desde esta pantalla.' });
      return;
    }
    if (
      (cuenta.rol === 'ADMINISTRADOR' || rol === 'ADMINISTRADOR') &&
      cuenta.email.toLowerCase() !== email
    ) {
      await conexion.rollback();
      transaccion = false;
      res.status(409).json({ mensaje: 'El correo de una cuenta Administradora debe cambiarse mediante el proceso de verificación por correo.' });
      return;
    }
    if (
      cuenta.rol === 'ADMINISTRADOR' &&
      Boolean(cuenta.activo) &&
      (rol !== 'ADMINISTRADOR' || !activo) &&
      administradoresActivos.length <= 1
    ) {
      await conexion.rollback();
      transaccion = false;
      res.status(409).json({ mensaje: 'No se puede dar de baja o cambiar el rol del último Administrador activo.' });
      return;
    }
    if (rol === 'JEFATURA' && activo) {
      const [jefaturas] = await conexion.query<RowDataPacket[]>(
        "SELECT COUNT(*) AS total FROM usuarios WHERE rol='JEFATURA' AND licenciatura_id=? AND activo=1 AND id<>?",
        [licId, id]
      );
      if (Number(jefaturas[0].total) >= 2) {
        await conexion.rollback();
        transaccion = false;
        res.status(409).json({ mensaje: 'Máximo 2 cuentas activas por licenciatura.' });
        return;
      }
    }
    await conexion.query<ResultSetHeader>(
      `UPDATE usuarios SET nombre=?,email=?,rol=?,tipo_cuenta=?,licenciatura_id=?,activo=?,
        bloqueado=IF(?,0,bloqueado),intentos_fallidos=IF(?,0,intentos_fallidos)
       WHERE id=?`,
      [nombre, email, rol, tipo, licId, activo ? 1 : 0, activo ? 1 : 0, activo ? 1 : 0, id]
    );
    await conexion.commit();
    transaccion = false;
    res.json({ mensaje: 'Actualizado.' });
  } catch (error: unknown) {
    if (conexion && transaccion) {
      try {
        await conexion.rollback();
      } catch (rollbackError: unknown) {
        console.error('Error al revertir la actualización de cuenta:', rollbackError);
      }
    }
    responderErrorAlta(res, error);
  } finally {
    conexion?.release();
  }
});
router.patch('/usuarios/:id/estado', requerirRoles('ADMINISTRADOR'), async (req: AuthRequest, res: Response) => {
  const id = Number(req.params.id);
  if (typeof req.body.activo !== 'boolean') { res.status(400).json({ mensaje: 'Indique si la cuenta debe estar activa.' }); return; }
  const act = req.body.activo ? 1 : 0;
  if (!Number.isSafeInteger(id) || id < 1) { res.status(400).json({ mensaje: 'Identificador de cuenta inválido.' }); return; }
  if (id === req.usuario!.id) { res.status(403).json({ mensaje: 'No puedes dar de baja o reactivar tu propia cuenta desde esta pantalla.' }); return; }
  let conexion: Awaited<ReturnType<typeof pool.getConnection>> | null = null;
  let transaccion = false;
  try {
    conexion = await pool.getConnection();
    await conexion.beginTransaction();
    transaccion = true;
    const [administradoresActivos] = await conexion.query<RowDataPacket[]>(
      "SELECT id FROM usuarios WHERE rol='ADMINISTRADOR' AND activo=1 FOR UPDATE"
    );
    const [cuentas] = await conexion.query<Array<RowDataPacket & { rol: RolGestionable; activo: number }>>(
      'SELECT rol,activo FROM usuarios WHERE id=? FOR UPDATE',
      [id]
    );
    if (!cuentas.length) {
      await conexion.rollback();
      transaccion = false;
      res.status(404).json({ mensaje: 'Cuenta no encontrada.' });
      return;
    }
    const cuenta = cuentas[0];
    if (cuenta.rol === 'ADMINISTRADOR' && Boolean(cuenta.activo) && !act && administradoresActivos.length <= 1) {
      await conexion.rollback();
      transaccion = false;
      res.status(409).json({ mensaje: 'No se puede dar de baja al último Administrador activo.' });
      return;
    }
    await conexion.query(
      'UPDATE usuarios SET activo=?,bloqueado=0,intentos_fallidos=0 WHERE id=?',
      [act, id]
    );
    await conexion.commit();
    transaccion = false;
    res.json({ mensaje: 'Estado actualizado.' });
  } catch (error) {
    if (conexion && transaccion) {
      try {
        await conexion.rollback();
      } catch (rollbackError: unknown) {
        console.error('Error al revertir el cambio de estado:', rollbackError);
      }
    }
    console.error('Error al cambiar estado de cuenta:', error);
    res.status(500).json({ mensaje: 'No se pudo actualizar el estado de la cuenta.' });
  } finally {
    conexion?.release();
  }
});
router.get('/licenciaturas', async (req: AuthRequest, res: Response) => {
  const u = req.usuario!;
  const [rows] = await pool.query<RowDataPacket[]>(u.rol === 'JEFATURA' && u.licenciaturaId ? 'SELECT id,nombre,activa FROM licenciaturas WHERE id=?' : 'SELECT id,nombre,activa FROM licenciaturas ORDER BY nombre', u.rol === 'JEFATURA' && u.licenciaturaId ? [u.licenciaturaId] : []);
  res.json(rows.map((r) => ({ ...r, activa: Boolean(r.activa) })));
});
router.post('/licenciaturas', requerirRoles('ADMINISTRADOR'), async (req: AuthRequest, res: Response) => {
  try { const [r] = await pool.query<ResultSetHeader>('INSERT INTO licenciaturas (nombre,activa) VALUES (?,1)', [String(req.body.nombre || '').trim()]); res.status(201).json({ id: r.insertId }); }
  catch { res.status(400).json({ mensaje: 'Licenciatura duplicada.' }); }
});
router.get('/ciclos', async (req: AuthRequest, res: Response) => {
  const usuario = req.usuario!;
  const filtrarLicenciatura = usuario.rol === 'JEFATURA' && usuario.licenciaturaId !== null;
  const condicion = filtrarLicenciatura ? 'WHERE c.licenciatura_id=?' : '';
  const parametros = filtrarLicenciatura ? [usuario.licenciaturaId] : [];
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT c.id,c.licenciatura_id AS licenciaturaId,l.nombre AS licenciaturaNombre,
      c.organismo_id AS organismoId,o.siglas AS organismoSiglas,o.nombre AS organismoNombre,
      DATE_FORMAT(c.fecha_acreditacion,'%Y-%m-%d') AS fechaAcreditacion,
      DATE_FORMAT(c.fecha_fin_acreditacion,'%Y-%m-%d') AS fechaFinAcreditacion,c.activo
     FROM ciclos_acreditacion c
     JOIN licenciaturas l ON c.licenciatura_id=l.id
     JOIN cat_organismos o ON c.organismo_id=o.id
     ${condicion}
     ORDER BY c.fecha_acreditacion DESC`,
    parametros,
  );
  res.json(rows.map((ciclo) => ({ ...ciclo, activo: Boolean(ciclo.activo) })));
});
router.post('/ciclos', requerirRoles('ADMINISTRADOR', 'PLANEADOR'), async (req: AuthRequest, res: Response) => {
  const licenciaturaId = Number(req.body.licenciaturaId);
  const organismoId = Number(req.body.organismoId);
  const fechaAcreditacion = String(req.body.fechaAcreditacion || '');
  const fechaFinAcreditacion = String(req.body.fechaFinAcreditacion || '');
  if (!Number.isSafeInteger(licenciaturaId) || !Number.isSafeInteger(organismoId) ||
    !fechaValida(fechaAcreditacion) || !fechaValida(fechaFinAcreditacion) ||
    fechaFinAcreditacion <= fechaAcreditacion) {
    res.status(400).json({ mensaje: 'Indique una licenciatura, un organismo y un periodo de acreditación válido.' }); return;
  }
  const conexion = await pool.getConnection();
  try {
    await conexion.beginTransaction();
    const [licenciaturas] = await conexion.query<RowDataPacket[]>(
      'SELECT id FROM licenciaturas WHERE id=? FOR UPDATE',
      [licenciaturaId]
    );
    if (!licenciaturas.length) {
      await conexion.rollback();
      res.status(400).json({ mensaje: 'La licenciatura seleccionada no existe.' }); return;
    }
    await conexion.query(
      'UPDATE ciclos_acreditacion SET activo=0 WHERE licenciatura_id=? AND activo=1',
      [licenciaturaId]
    );
    const [r] = await conexion.query<ResultSetHeader>(
      'INSERT INTO ciclos_acreditacion (licenciatura_id,organismo_id,fecha_acreditacion,fecha_fin_acreditacion,activo) VALUES (?,?,?,?,1)',
      [licenciaturaId, organismoId, fechaAcreditacion, fechaFinAcreditacion]
    );
    await conexion.commit();
    res.status(201).json({ id: r.insertId, mensaje: 'Nuevo ciclo registrado; los ciclos anteriores quedaron como históricos.' });
  } catch (error) {
    await conexion.rollback();
    console.error('Error al registrar un ciclo de acreditación:', error);
    res.status(400).json({ mensaje: 'No se pudo crear el ciclo de acreditación.' });
  } finally {
    conexion.release();
  }
});
router.put('/ciclos/:id', requerirRoles('ADMINISTRADOR', 'PLANEADOR'), async (req: AuthRequest, res: Response) => {
  const id = Number(req.params.id);
  const licenciaturaId = Number(req.body.licenciaturaId);
  const organismoId = Number(req.body.organismoId);
  const fechaAcreditacion = String(req.body.fechaAcreditacion || '');
  const fechaFinAcreditacion = String(req.body.fechaFinAcreditacion || '');
  const activo = req.body.activo !== false ? 1 : 0;
  if (!Number.isSafeInteger(id) || id < 1 || !Number.isSafeInteger(licenciaturaId) ||
    !Number.isSafeInteger(organismoId) || !fechaValida(fechaAcreditacion) ||
    !fechaValida(fechaFinAcreditacion) || fechaFinAcreditacion <= fechaAcreditacion) {
    res.status(400).json({ mensaje: 'Indique un ciclo y un periodo de acreditación válido.' }); return;
  }
  const conexion = await pool.getConnection();
  try {
    await conexion.beginTransaction();
    const [ciclos] = await conexion.query<RowDataPacket[]>(
      'SELECT licenciatura_id AS licenciaturaId FROM ciclos_acreditacion WHERE id=? FOR UPDATE',
      [id]
    );
    if (!ciclos.length) {
      await conexion.rollback();
      res.status(404).json({ mensaje: 'Ciclo no encontrado.' }); return;
    }
    const licenciaturasBloqueo = [...new Set([Number(ciclos[0].licenciaturaId), licenciaturaId])].sort((a, b) => a - b);
    for (const licenciaturaBloqueo of licenciaturasBloqueo) {
      await conexion.query('SELECT id FROM licenciaturas WHERE id=? FOR UPDATE', [licenciaturaBloqueo]);
    }
    if (activo) {
      await conexion.query(
        'UPDATE ciclos_acreditacion SET activo=0 WHERE licenciatura_id=? AND id<>? AND activo=1',
        [licenciaturaId,id]
      );
    }
    const [result] = await conexion.query<ResultSetHeader>(
      'UPDATE ciclos_acreditacion SET licenciatura_id=?,organismo_id=?,fecha_acreditacion=?,fecha_fin_acreditacion=?,activo=? WHERE id=?',
      [licenciaturaId,organismoId,fechaAcreditacion,fechaFinAcreditacion,activo,id]
    );
    await conexion.commit();
    res.json({ mensaje: activo ? 'Ciclo actualizado; los demás ciclos de la licenciatura quedaron como históricos.' : 'Ciclo actualizado como histórico.' });
  } catch (e) {
    await conexion.rollback();
    console.error(e);
    res.status(400).json({ mensaje: 'No se pudo actualizar el ciclo.' });
  } finally {
    conexion.release();
  }
});
router.get('/catalogos', async (req: AuthRequest, res: Response) => {
  const w = req.usuario!.rol === 'JEFATURA' ? 'WHERE activo=1' : '';
  const [categorias] = await pool.query<RowDataPacket[]>(`SELECT id,nombre,activo FROM cat_categorias ${w} ORDER BY id`);
  const [indicadores] = await pool.query<RowDataPacket[]>(`SELECT id,categoria_id AS categoriaId,nombre,activo FROM cat_indicadores ${w} ORDER BY id`);
  const [areas] = await pool.query<RowDataPacket[]>(`SELECT id,nombre,activo FROM cat_areas_responsables ${w} ORDER BY id`);
  const [porcentajes] = await pool.query<RowDataPacket[]>(`SELECT id,valor,etiqueta,activo FROM cat_porcentajes_avance ${w} ORDER BY valor`);
  const [organismos] = await pool.query<RowDataPacket[]>(`SELECT id,siglas,nombre,activo FROM cat_organismos ${w} ORDER BY siglas`);
  const b = (r: RowDataPacket[]) => r.map((x) => ({ ...x, activo: Boolean(x.activo) }));
  res.json({ categorias: b(categorias), indicadores: b(indicadores), areas: b(areas), porcentajes: b(porcentajes), organismos: b(organismos) });
});
router.post('/catalogos/:tipo', requerirRoles('ADMINISTRADOR', 'PLANEADOR'), async (req: AuthRequest, res: Response) => {
  try {
    const { tipo } = req.params; const a = req.body.activo !== false ? 1 : 0;
    if (tipo === 'categorias') await pool.query('INSERT INTO cat_categorias (nombre,activo) VALUES (?,?)', [req.body.nombre, a]);
    else if (tipo === 'indicadores') await pool.query('INSERT INTO cat_indicadores (categoria_id,nombre,activo) VALUES (?,?,?)', [Number(req.body.categoriaId), req.body.nombre, a]);
    else if (tipo === 'areas') await pool.query('INSERT INTO cat_areas_responsables (nombre,activo) VALUES (?,?)', [req.body.nombre, a]);
    else if (tipo === 'porcentajes') await pool.query('INSERT INTO cat_porcentajes_avance (valor,etiqueta,activo) VALUES (?,?,?)', [Number(req.body.valor), req.body.etiqueta, a]);
    else if (tipo === 'organismos') await pool.query('INSERT INTO cat_organismos (siglas,nombre,activo) VALUES (?,?,?)', [req.body.siglas, req.body.nombre, a]);
    res.status(201).json({ mensaje: 'Agregado.' });
  } catch { res.status(400).json({ mensaje: 'Error o duplicado.' }); }
});
router.put('/catalogos/:tipo/:id', requerirRoles('ADMINISTRADOR', 'PLANEADOR'), async (req: AuthRequest, res: Response) => {
  try {
    const { tipo, id } = req.params; const a = req.body.activo !== false ? 1 : 0;
    if (tipo === 'categorias') await pool.query('UPDATE cat_categorias SET nombre=?,activo=? WHERE id=?', [req.body.nombre, a, Number(id)]);
    else if (tipo === 'indicadores') await pool.query('UPDATE cat_indicadores SET categoria_id=?,nombre=?,activo=? WHERE id=?', [Number(req.body.categoriaId), req.body.nombre, a, Number(id)]);
    else if (tipo === 'areas') await pool.query('UPDATE cat_areas_responsables SET nombre=?,activo=? WHERE id=?', [req.body.nombre, a, Number(id)]);
    else if (tipo === 'porcentajes') await pool.query('UPDATE cat_porcentajes_avance SET valor=?,etiqueta=?,activo=? WHERE id=?', [Number(req.body.valor), req.body.etiqueta, a, Number(id)]);
    else if (tipo === 'organismos') await pool.query('UPDATE cat_organismos SET siglas=?,nombre=?,activo=? WHERE id=?', [req.body.siglas, req.body.nombre, a, Number(id)]);
    res.json({ mensaje: 'Actualizado.' });
  } catch { res.status(400).json({ mensaje: 'Error al actualizar.' }); }
});
export default router;

function fechaValida(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

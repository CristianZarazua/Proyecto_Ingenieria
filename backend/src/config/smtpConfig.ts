import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto';
import { ResultSetHeader, RowDataPacket } from 'mysql2';
import { pool } from './db.js';

export interface PerfilSmtp {
  id: number;
  host: string;
  puerto: number;
  usuario: string;
  remitente: string;
  seleccionado: boolean;
  activo: boolean;
  claveGuardada: boolean;
  claveIlegible: boolean;
  actualizadoEn: string;
}

export interface SmtpActivo {
  host: string;
  port: number;
  user: string;
  pass: string;
  from: string;
}

export interface ResumenSmtp {
  perfiles: PerfilSmtp[];
  activoId: number | null;
  origen: 'interfaz' | 'entorno' | 'ninguno';
  configurado: boolean;
  claveEnEntorno: boolean;
}

interface FilaSmtp extends RowDataPacket {
  id: number;
  host: string;
  puerto: number;
  usuario: string;
  remitente: string;
  clave: string;
  activo: number;
  actualizadoEn: string;
}

let clavesCifrado: Buffer[] | null = null;
let cache: { expira: number; valor: SmtpActivo | null } | null = null;

function obtenerClavesCifrado(): Buffer[] {
  if (!clavesCifrado) {
    const secretos = [...new Set([process.env.SMTP_ENCRYPTION_KEY, process.env.JWT_SECRET].filter(Boolean))];
    if (!secretos.length) throw new Error('Defina SMTP_ENCRYPTION_KEY para proteger las claves SMTP.');
    clavesCifrado = secretos.map((secreto) => scryptSync(secreto!, 'smc-smtp-v1', 32));
  }
  return clavesCifrado;
}

export function invalidarCacheSmtp(): void {
  cache = null;
}

function cifrar(texto: string): string {
  const iv = randomBytes(12);
  const cifrador = createCipheriv('aes-256-gcm', obtenerClavesCifrado()[0], iv);
  const datos = Buffer.concat([cifrador.update(texto, 'utf8'), cifrador.final()]);
  return Buffer.concat([iv, cifrador.getAuthTag(), datos]).toString('base64');
}

function descifrar(payload: string): string {
  const buffer = Buffer.from(payload, 'base64');
  if (buffer.length < 29) throw new Error('Clave SMTP cifrada inválida.');
  const iv = buffer.subarray(0, 12);
  const etiqueta = buffer.subarray(12, 28);
  const datos = buffer.subarray(28);
  for (const clave of obtenerClavesCifrado()) {
    try {
      const descifrador = createDecipheriv('aes-256-gcm', clave, iv);
      descifrador.setAuthTag(etiqueta);
      return Buffer.concat([descifrador.update(datos), descifrador.final()]).toString('utf8');
    } catch {
      continue;
    }
  }
  throw new Error('No se pudo descifrar la clave SMTP.');
}

function desdeEntorno(): SmtpActivo | null {
  const host = process.env.SMTP_HOST?.trim() || '';
  const user = process.env.SMTP_USER?.trim() || '';
  const pass = process.env.SMTP_PASS || '';
  if (!host || !user || !pass) return null;
  return {
    host,
    port: Number(process.env.SMTP_PORT) || 587,
    user,
    pass,
    from: process.env.SMTP_FROM?.trim() || user,
  };
}

function activoDesdeFila(fila: FilaSmtp): SmtpActivo | null {
  try {
    const pass = descifrar(fila.clave);
    if (!fila.host || !fila.usuario || !pass) return null;
    return {
      host: fila.host,
      port: Number(fila.puerto) || 587,
      user: fila.usuario,
      pass,
      from: fila.remitente || fila.usuario,
    };
  } catch {
    return null;
  }
}

async function leerPerfiles(): Promise<FilaSmtp[]> {
  const [filas] = await pool.query<FilaSmtp[]>(
    `SELECT p.id,p.host,p.puerto,p.usuario,p.remitente,p.clave_cifrada AS clave,
      (a.perfil_id=p.id) AS activo,DATE_FORMAT(p.actualizado_en,'%Y-%m-%d %H:%i:%s') AS actualizadoEn
     FROM configuraciones_smtp p
     LEFT JOIN configuracion_smtp_activa a ON a.id=1
     ORDER BY activo DESC,p.usuario`
  );
  return filas;
}

export async function obtenerSmtpActivo(): Promise<SmtpActivo | null> {
  if (cache && cache.expira > Date.now()) return cache.valor;
  let valor: SmtpActivo | null = null;
  try {
    const [filas] = await pool.query<FilaSmtp[]>(
      `SELECT p.id,p.host,p.puerto,p.usuario,p.remitente,p.clave_cifrada AS clave,
        1 AS activo,DATE_FORMAT(p.actualizado_en,'%Y-%m-%d %H:%i:%s') AS actualizadoEn
       FROM configuraciones_smtp p
       JOIN configuracion_smtp_activa a ON a.perfil_id=p.id
       WHERE a.id=1 LIMIT 1`
    );
    if (filas[0]) valor = activoDesdeFila(filas[0]);
  } catch (error) {
    console.error('No se pudo consultar la configuración SMTP activa.');
    if (process.env.NODE_ENV !== 'production') {
      console.error(error instanceof Error ? error.message : 'Error de base de datos.');
    }
  }
  if (!valor) valor = desdeEntorno();
  cache = { expira: Date.now() + 15_000, valor };
  return valor;
}

export async function obtenerSmtpPorId(id: number): Promise<SmtpActivo | null> {
  if (!Number.isSafeInteger(id) || id < 1) return null;
  const [filas] = await pool.query<FilaSmtp[]>(
    `SELECT id,host,puerto,usuario,remitente,clave_cifrada AS clave,
    0 AS activo,DATE_FORMAT(actualizado_en,'%Y-%m-%d %H:%i:%s') AS actualizadoEn
     FROM configuraciones_smtp WHERE id=?`,
    [id]
  );
  return filas[0] ? activoDesdeFila(filas[0]) : null;
}

export async function smtpConfigurado(): Promise<boolean> {
  return Boolean(await obtenerSmtpActivo());
}

function textoLimpio(valor: unknown, maximo: number): string {
  return String(valor ?? '').trim().slice(0, maximo);
}

function validarEntrada(entrada: {
  host: unknown;
  puerto: unknown;
  usuario: unknown;
  remitente: unknown;
  clave?: unknown;
}): { host: string; puerto: number; usuario: string; remitente: string; clave: string } {
  const host = textoLimpio(entrada.host, 255);
  const usuario = textoLimpio(entrada.usuario, 255);
  const remitente = textoLimpio(entrada.remitente, 255);
  const puerto = Number(entrada.puerto);
  const clave = String(entrada.clave ?? '');

  if (!/^[a-zA-Z0-9.-]+$/.test(host)) {
    throw new Error('Indique un servidor SMTP válido, por ejemplo smtp.gmail.com.');
  }
  if (!Number.isInteger(puerto) || puerto < 1 || puerto > 65535) {
    throw new Error('El puerto SMTP debe ser un número entre 1 y 65535.');
  }
  if (!usuario || /[\r\n]/.test(usuario)) {
    throw new Error('Indique el usuario de la cuenta SMTP.');
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(remitente)) {
    throw new Error('Indique un correo remitente válido.');
  }
  if (/[\r\n]/.test(clave) || clave.length > 200) {
    throw new Error('La clave SMTP no es válida.');
  }
  return { host, puerto, usuario, remitente, clave };
}

export async function resumenSmtp(): Promise<ResumenSmtp> {
  const entorno = desdeEntorno();
  const filas = await leerPerfiles();
  const perfiles = filas.map((fila) => {
    const legible = Boolean(activoDesdeFila(fila));
    return {
      id: Number(fila.id),
      host: fila.host,
      puerto: Number(fila.puerto) || 587,
      usuario: fila.usuario,
      remitente: fila.remitente,
      seleccionado: Boolean(fila.activo),
      activo: Boolean(fila.activo) && legible,
      claveGuardada: Boolean(fila.clave),
      claveIlegible: !legible,
      actualizadoEn: fila.actualizadoEn,
    };
  });
  const perfilActivo = filas.find((fila) => Boolean(fila.activo));
  const smtpActivo = perfilActivo ? activoDesdeFila(perfilActivo) : null;
  const origen = smtpActivo ? 'interfaz' : entorno ? 'entorno' : 'ninguno';

  return {
    perfiles,
    activoId: smtpActivo && perfilActivo ? Number(perfilActivo.id) : null,
    origen,
    configurado: Boolean(smtpActivo || entorno),
    claveEnEntorno: Boolean(process.env.SMTP_PASS),
  };
}

export async function guardarSmtp(
  entrada: {
    host: unknown;
    puerto: unknown;
    usuario: unknown;
    remitente: unknown;
    clave?: unknown;
    activo?: unknown;
  },
  id?: number
): Promise<ResumenSmtp> {
  const datos = validarEntrada(entrada);
  const activar = entrada.activo === true;
  const conexion = await pool.getConnection();
  try {
    await conexion.beginTransaction();
    const [seleccion] = await conexion.query<RowDataPacket[]>(
      'SELECT id FROM configuracion_smtp_activa WHERE id=1 FOR UPDATE'
    );
    if (!seleccion.length) throw new Error('Falta aplicar la migración de configuración SMTP.');
    let claveCifrada = '';
    if (id !== undefined) {
      const [filas] = await conexion.query<FilaSmtp[]>(
        `SELECT id,host,puerto,usuario,remitente,clave_cifrada AS clave,
          0 AS activo,DATE_FORMAT(actualizado_en,'%Y-%m-%d %H:%i:%s') AS actualizadoEn
         FROM configuraciones_smtp WHERE id=? FOR UPDATE`,
        [id]
      );
      if (!filas.length) throw new Error('No se encontró la cuenta SMTP seleccionada.');
      claveCifrada = filas[0].clave;
    }
    if (datos.clave) claveCifrada = cifrar(datos.clave);
    else if (!claveCifrada) {
      throw new Error('Indique la clave SMTP para guardar esta cuenta.');
    }

    if (id === undefined) {
      const [resultado] = await conexion.query<ResultSetHeader>(
        `INSERT INTO configuraciones_smtp (host,puerto,usuario,remitente,clave_cifrada)
         VALUES (?,?,?,?,?)`,
        [datos.host, datos.puerto, datos.usuario, datos.remitente, claveCifrada]
      );
      id = resultado.insertId;
    } else {
      await conexion.query(
        `UPDATE configuraciones_smtp
         SET host=?,puerto=?,usuario=?,remitente=?,clave_cifrada=?
         WHERE id=?`,
        [datos.host, datos.puerto, datos.usuario, datos.remitente, claveCifrada, id]
      );
    }
    if (activar) {
      await conexion.query(
        'UPDATE configuracion_smtp_activa SET perfil_id=? WHERE id=1',
        [id]
      );
    }
    await conexion.commit();
  } catch (error) {
    await conexion.rollback();
    throw error;
  } finally {
    conexion.release();
  }

  invalidarCacheSmtp();
  return resumenSmtp();
}

export async function activarSmtp(id: number): Promise<ResumenSmtp> {
  if (!Number.isSafeInteger(id) || id < 1) throw new Error('Identificador de cuenta SMTP inválido.');
  const conexion = await pool.getConnection();
  try {
    await conexion.beginTransaction();
    const [seleccion] = await conexion.query<RowDataPacket[]>(
      'SELECT id FROM configuracion_smtp_activa WHERE id=1 FOR UPDATE'
    );
    if (!seleccion.length) throw new Error('Falta aplicar la migración de configuración SMTP.');
    const [filas] = await conexion.query<FilaSmtp[]>(
      `SELECT id,host,puerto,usuario,remitente,clave_cifrada AS clave,
        0 AS activo,DATE_FORMAT(actualizado_en,'%Y-%m-%d %H:%i:%s') AS actualizadoEn
       FROM configuraciones_smtp WHERE id=? FOR UPDATE`,
      [id]
    );
    if (!filas.length) throw new Error('No se encontró la cuenta SMTP seleccionada.');
    if (!activoDesdeFila(filas[0])) {
      throw new Error('La clave de esta cuenta no se puede descifrar. Actualícela antes de activarla.');
    }
    await conexion.query('UPDATE configuracion_smtp_activa SET perfil_id=? WHERE id=1', [id]);
    await conexion.commit();
  } catch (error) {
    await conexion.rollback();
    throw error;
  } finally {
    conexion.release();
  }
  invalidarCacheSmtp();
  return resumenSmtp();
}

export async function eliminarSmtp(id: number): Promise<ResumenSmtp> {
  if (!Number.isSafeInteger(id) || id < 1) throw new Error('Identificador de cuenta SMTP inválido.');
  const conexion = await pool.getConnection();
  try {
    await conexion.beginTransaction();
    const [seleccion] = await conexion.query<RowDataPacket[]>(
      'SELECT id FROM configuracion_smtp_activa WHERE id=1 FOR UPDATE'
    );
    if (!seleccion.length) throw new Error('Falta aplicar la migración de configuración SMTP.');
    const [filas] = await conexion.query<RowDataPacket[]>(
      'SELECT id FROM configuraciones_smtp WHERE id=? FOR UPDATE',
      [id]
    );
    if (!filas.length) throw new Error('No se encontró la cuenta SMTP seleccionada.');
    await conexion.query(
      'UPDATE configuracion_smtp_activa SET perfil_id=NULL WHERE id=1 AND perfil_id=?',
      [id]
    );
    await conexion.query('DELETE FROM configuraciones_smtp WHERE id=?', [id]);
    await conexion.commit();
  } catch (error) {
    await conexion.rollback();
    throw error;
  } finally {
    conexion.release();
  }
  invalidarCacheSmtp();
  return resumenSmtp();
}

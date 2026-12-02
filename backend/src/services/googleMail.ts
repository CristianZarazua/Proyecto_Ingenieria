import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto';
import { ResultSetHeader, RowDataPacket } from 'mysql2';
import { pool } from '../config/db.js';

export interface CuentaGoogle {
  id: number;
  correo: string;
  activa: boolean;
  conectadaEn: string;
}

export interface ResumenGoogle {
  cuentas: CuentaGoogle[];
  activaId: number | null;
  oauthDisponible: boolean;
}

interface CuentaGoogleRow extends RowDataPacket {
  id: number;
  sub: string;
  correo: string;
  refreshTokenCifrado: string;
  activa: number;
  conectadaEn: string;
}

interface CuentaGooglePrivada {
  id: number;
  correo: string;
  refreshToken: string;
}

interface CredencialesGoogle {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
}

function obtenerCredencialesGoogle(): CredencialesGoogle {
  const clientId = process.env.GOOGLE_OAUTH_CLIENT_ID?.trim();
  const clientSecret = process.env.GOOGLE_OAUTH_CLIENT_SECRET?.trim();
  const frontendUrl = (process.env.FRONTEND_URL?.trim() || 'http://localhost:3000').replace(/\/+$/, '');
  const redirectUri = process.env.GOOGLE_OAUTH_REDIRECT_URI?.trim() ||
    `${frontendUrl}/api/admin/correo/google/callback`;
  if (!clientId || !clientSecret || !process.env.JWT_SECRET) {
    throw new Error('Configura GOOGLE_OAUTH_CLIENT_ID, GOOGLE_OAUTH_CLIENT_SECRET y JWT_SECRET en backend/.env.');
  }
  return { clientId, clientSecret, redirectUri };
}

export function googleOAuthDisponible(): boolean {
  return Boolean(
    process.env.GOOGLE_OAUTH_CLIENT_ID?.trim() &&
    process.env.GOOGLE_OAUTH_CLIENT_SECRET?.trim() &&
    process.env.JWT_SECRET
  );
}

export function credencialesOAuthGoogle(): CredencialesGoogle {
  return obtenerCredencialesGoogle();
}

function claveCifrado(): Buffer {
  const secreto = process.env.GOOGLE_TOKEN_ENCRYPTION_KEY || process.env.JWT_SECRET;
  if (!secreto) throw new Error('Configura una clave estable para proteger el token de Google.');
  return scryptSync(secreto, 'smc-mail-token-v1', 32);
}

function cifrar(texto: string): string {
  const iv = randomBytes(12);
  const cifrador = createCipheriv('aes-256-gcm', claveCifrado(), iv);
  const datos = Buffer.concat([cifrador.update(texto, 'utf8'), cifrador.final()]);
  return Buffer.concat([iv, cifrador.getAuthTag(), datos]).toString('base64');
}

function descifrar(payload: string): string {
  const datos = Buffer.from(payload, 'base64');
  if (datos.length < 29) throw new Error('El token guardado de Google no es válido.');
  const descifrador = createDecipheriv('aes-256-gcm', claveCifrado(), datos.subarray(0, 12));
  descifrador.setAuthTag(datos.subarray(12, 28));
  return Buffer.concat([descifrador.update(datos.subarray(28)), descifrador.final()]).toString('utf8');
}

export async function listarCuentasGoogle(): Promise<ResumenGoogle> {
  const [filas] = await pool.query<CuentaGoogleRow[]>(
    `SELECT c.id,c.google_sub AS sub,c.correo,c.refresh_token_cifrado AS refreshTokenCifrado,
      (a.cuenta_id=c.id) AS activa,
      DATE_FORMAT(c.conectada_en,'%Y-%m-%d %H:%i:%s') AS conectadaEn
     FROM cuentas_google c
     LEFT JOIN configuracion_google_activa a ON a.id=1
     ORDER BY activa DESC,c.correo`
  );
  const cuentas = filas.map((fila) => ({
    id: Number(fila.id),
    correo: fila.correo,
    activa: Boolean(fila.activa),
    conectadaEn: fila.conectadaEn,
  }));
  const seleccionada = cuentas.find((cuenta) => cuenta.activa);
  return {
    cuentas,
    activaId: seleccionada?.id ?? null,
    oauthDisponible: googleOAuthDisponible(),
  };
}

export async function guardarCuentaGoogle(
  sub: string,
  correo: string,
  refreshToken: string | undefined,
  adminId: number
): Promise<void> {
  const conexion = await pool.getConnection();
  try {
    await conexion.beginTransaction();
    const [admins] = await conexion.query<RowDataPacket[]>(
      "SELECT id FROM usuarios WHERE id=? AND rol='ADMINISTRADOR' AND activo=1 AND bloqueado=0 FOR UPDATE",
      [adminId]
    );
    if (!admins.length) throw new Error('La cuenta Administradora que inició la conexión ya no está activa.');

    const [existentes] = await conexion.query<Array<RowDataPacket & { refreshTokenCifrado: string }>>(
      'SELECT refresh_token_cifrado AS refreshTokenCifrado FROM cuentas_google WHERE google_sub=? FOR UPDATE',
      [sub]
    );
    const tokenCifrado = refreshToken
      ? cifrar(refreshToken)
      : existentes[0]?.refreshTokenCifrado;
    if (!tokenCifrado) {
      throw new Error('Google no entregó permiso de acceso duradero. Revoca el acceso previo de la aplicación e inténtalo otra vez.');
    }

    const [resultado] = await conexion.query<ResultSetHeader>(
      `INSERT INTO cuentas_google (google_sub,correo,refresh_token_cifrado,conectada_por)
       VALUES (?,?,?,?)
       ON DUPLICATE KEY UPDATE id=LAST_INSERT_ID(id),correo=VALUES(correo),
         refresh_token_cifrado=VALUES(refresh_token_cifrado),conectada_por=VALUES(conectada_por),
         conectada_en=CURRENT_TIMESTAMP`,
      [sub, correo, tokenCifrado, adminId]
    );
    await conexion.query(
      'INSERT IGNORE INTO configuracion_google_activa (id,cuenta_id) VALUES (1,NULL)'
    );
    await conexion.query(
      'UPDATE configuracion_google_activa SET cuenta_id=COALESCE(cuenta_id,?) WHERE id=1',
      [resultado.insertId]
    );
    await conexion.commit();
  } catch (error) {
    await conexion.rollback();
    throw error;
  } finally {
    conexion.release();
  }
}

async function cuentaGooglePorId(id: number): Promise<CuentaGooglePrivada | null> {
  if (!Number.isSafeInteger(id) || id < 1) return null;
  const [filas] = await pool.query<CuentaGoogleRow[]>(
    `SELECT id,google_sub AS sub,correo,refresh_token_cifrado AS refreshTokenCifrado,
      0 AS activa,DATE_FORMAT(conectada_en,'%Y-%m-%d %H:%i:%s') AS conectadaEn
     FROM cuentas_google WHERE id=?`,
    [id]
  );
  const fila = filas[0];
  return fila ? {
    id: Number(fila.id),
    correo: fila.correo,
    refreshToken: descifrar(fila.refreshTokenCifrado),
  } : null;
}

export async function cuentaGoogleActiva(): Promise<CuentaGooglePrivada | null> {
  const [filas] = await pool.query<CuentaGoogleRow[]>(
    `SELECT c.id,c.google_sub AS sub,c.correo,c.refresh_token_cifrado AS refreshTokenCifrado,
      1 AS activa,DATE_FORMAT(c.conectada_en,'%Y-%m-%d %H:%i:%s') AS conectadaEn
     FROM cuentas_google c
     JOIN configuracion_google_activa a ON a.cuenta_id=c.id
     WHERE a.id=1 LIMIT 1`
  );
  const fila = filas[0];
  return fila ? {
    id: Number(fila.id),
    correo: fila.correo,
    refreshToken: descifrar(fila.refreshTokenCifrado),
  } : null;
}

export async function cuentaGoogleParaPrueba(id: number): Promise<CuentaGooglePrivada | null> {
  return cuentaGooglePorId(id);
}

export async function activarCuentaGoogle(id: number): Promise<ResumenGoogle> {
  if (!Number.isSafeInteger(id) || id < 1) throw new Error('Identificador de cuenta Google inválido.');
  const conexion = await pool.getConnection();
  try {
    await conexion.beginTransaction();
    const [estado] = await conexion.query<RowDataPacket[]>(
      'SELECT id FROM configuracion_google_activa WHERE id=1 FOR UPDATE'
    );
    if (!estado.length) throw new Error('Falta aplicar la migración de cuentas Google.');
    const [cuentas] = await conexion.query<RowDataPacket[]>(
      'SELECT id FROM cuentas_google WHERE id=? FOR UPDATE',
      [id]
    );
    if (!cuentas.length) throw new Error('No se encontró la cuenta Google seleccionada.');
    await conexion.query('UPDATE configuracion_google_activa SET cuenta_id=? WHERE id=1', [id]);
    await conexion.commit();
  } catch (error) {
    await conexion.rollback();
    throw error;
  } finally {
    conexion.release();
  }
  return listarCuentasGoogle();
}

export async function eliminarCuentaGoogle(id: number): Promise<ResumenGoogle> {
  if (!Number.isSafeInteger(id) || id < 1) throw new Error('Identificador de cuenta Google inválido.');
  const cuenta = await cuentaGooglePorId(id);
  if (!cuenta) throw new Error('No se encontró la cuenta Google seleccionada.');

  const revocacion = await fetch('https://oauth2.googleapis.com/revoke', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ token: cuenta.refreshToken }),
  });
  if (!revocacion.ok && revocacion.status !== 400) {
    throw new Error('Google no confirmó la revocación del acceso. La cuenta sigue conectada.');
  }

  await pool.query('DELETE FROM cuentas_google WHERE id=?', [id]);
  return listarCuentasGoogle();
}

function base64ConSaltos(texto: string): string {
  return Buffer.from(texto, 'utf8').toString('base64').replace(/.{1,76}/g, '$&\r\n').trim();
}

function validarCabecera(valor: string): string {
  if (/[\r\n]/.test(valor)) throw new Error('El mensaje contiene una cabecera de correo inválida.');
  return valor;
}

async function obtenerTokenAcceso(refreshToken: string): Promise<string> {
  const { clientId, clientSecret } = obtenerCredencialesGoogle();
  const respuesta = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    }),
  });
  const datos = await respuesta.json() as { access_token?: string; error?: string };
  if (!respuesta.ok || !datos.access_token) {
    const detalle = datos.error === 'invalid_grant'
      ? 'El permiso de Google expiró o fue revocado. Vuelve a conectar la cuenta.'
      : `No se pudo renovar el permiso de Google (${datos.error || respuesta.status}).`;
    throw new Error(detalle);
  }
  return datos.access_token;
}

export async function enviarComoGoogle(
  cuenta: CuentaGooglePrivada,
  destinatario: string,
  asunto: string,
  texto: string
): Promise<void> {
  const accessToken = await obtenerTokenAcceso(cuenta.refreshToken);
  const mensaje = [
    `From: ${validarCabecera(cuenta.correo)}`,
    `To: ${validarCabecera(destinatario)}`,
    `Subject: =?UTF-8?B?${Buffer.from(validarCabecera(asunto), 'utf8').toString('base64')}?=`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    base64ConSaltos(texto),
  ].join('\r\n');
  const respuesta = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ raw: Buffer.from(mensaje, 'utf8').toString('base64url') }),
  });
  if (!respuesta.ok) {
    const datos = await respuesta.json().catch(() => ({})) as {
      error?: { status?: string; code?: number };
    };
    throw new Error(`Gmail rechazó el envío (${datos.error?.status || respuesta.status}).`);
  }
}

export async function googleMailConfigurado(): Promise<boolean> {
  try {
    return Boolean(await cuentaGoogleActiva());
  } catch (error) {
    console.error('No se pudo consultar la cuenta Google activa:', error instanceof Error ? error.message : 'error');
    return false;
  }
}

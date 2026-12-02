import { randomBytes, timingSafeEqual } from 'node:crypto';
import { Router, Response } from 'express';
import jwt, { JwtPayload } from 'jsonwebtoken';
import { AuthRequest, verificarToken, requerirRoles } from '../middlewares/auth.js';
import {
  activarCuentaGoogle,
  cuentaGoogleParaPrueba,
  credencialesOAuthGoogle,
  eliminarCuentaGoogle,
  enviarComoGoogle,
  guardarCuentaGoogle,
  listarCuentasGoogle,
} from '../services/googleMail.js';

const router = Router();
const COOKIE_ESTADO = 'smc_google_mail_state';
const SCOPE_CORREO = 'https://www.googleapis.com/auth/gmail.send';

interface EstadoOAuth extends JwtPayload {
  tipo: 'google-mail';
  adminId: number;
  nonce: string;
}

interface RespuestaTokenGoogle {
  access_token?: string;
  refresh_token?: string;
  error?: string;
}

interface PerfilGoogle {
  sub?: string;
  email?: string;
  email_verified?: boolean;
}

function leerCookie(req: AuthRequest, nombre: string): string | null {
  const prefijo = `${nombre}=`;
  const entrada = req.headers.cookie?.split(';').map((item) => item.trim()).find((item) => item.startsWith(prefijo));
  return entrada ? entrada.slice(prefijo.length) : null;
}

function cookieEstado(valor: string, limpiar = false): string {
  const opciones = [
    `${COOKIE_ESTADO}=${limpiar ? '' : encodeURIComponent(valor)}`,
    'HttpOnly',
    'SameSite=Lax',
    'Path=/api/admin/correo/google/callback',
    `Max-Age=${limpiar ? 0 : 600}`,
  ];
  if (process.env.NODE_ENV === 'production') opciones.push('Secure');
  return opciones.join('; ');
}

function destinoFrontend(res: Response, estado: string): void {
  const destino = new URL('/tablero/administracion', process.env.FRONTEND_URL || 'http://localhost:3000');
  destino.searchParams.set('correoGoogle', estado);
  res.redirect(destino.toString());
}

function validarEstadoOAuth(state: string, cookie: string): EstadoOAuth {
  const secreto = process.env.JWT_SECRET;
  if (!secreto) throw new Error('Falta configurar JWT_SECRET.');
  const estado = jwt.verify(state, secreto, { algorithms: ['HS256'] }) as EstadoOAuth;
  const nonceState = Buffer.from(estado.nonce || '');
  const nonceCookie = Buffer.from(cookie);
  if (
    estado.tipo !== 'google-mail' ||
    !Number.isSafeInteger(estado.adminId) ||
    nonceState.length !== nonceCookie.length ||
    !timingSafeEqual(nonceState, nonceCookie)
  ) {
    throw new Error('El estado de autorización de Google no coincide.');
  }
  return estado;
}

router.post('/conectar', verificarToken, requerirRoles('ADMINISTRADOR'), (req: AuthRequest, res: Response) => {
  try {
    const config = credencialesOAuthGoogle();
    const nonce = randomBytes(32).toString('base64url');
    const state = jwt.sign(
      { tipo: 'google-mail', adminId: req.usuario!.id, nonce },
      process.env.JWT_SECRET!,
      { expiresIn: '10m', algorithm: 'HS256' }
    );
    const autorizacion = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    autorizacion.search = new URLSearchParams({
      client_id: config.clientId,
      redirect_uri: config.redirectUri,
      response_type: 'code',
      scope: `openid email ${SCOPE_CORREO}`,
      access_type: 'offline',
      prompt: 'select_account consent',
      include_granted_scopes: 'true',
      state,
    }).toString();
    res.setHeader('Set-Cookie', cookieEstado(nonce));
    res.json({ url: autorizacion.toString() });
  } catch (error) {
    res.status(503).json({
      mensaje: error instanceof Error ? error.message : 'No se pudo iniciar la autorización de Google.',
    });
  }
});

router.get('/callback', async (req: AuthRequest, res: Response) => {
  const cookie = leerCookie(req, COOKIE_ESTADO);
  res.setHeader('Set-Cookie', cookieEstado('', true));
  try {
    const state = typeof req.query.state === 'string' ? req.query.state : '';
    if (!cookie || !state) throw new Error('La autorización de Google expiró. Inténtalo nuevamente.');
    const estado = validarEstadoOAuth(state, cookie);
    if (typeof req.query.error === 'string') {
      destinoFrontend(res, req.query.error === 'access_denied' ? 'cancelado' : 'error');
      return;
    }
    const code = typeof req.query.code === 'string' ? req.query.code : '';
    if (!code) throw new Error('Google no devolvió el código de autorización.');
    const config = credencialesOAuthGoogle();
    const tokenResponse = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: config.clientId,
        client_secret: config.clientSecret,
        redirect_uri: config.redirectUri,
        grant_type: 'authorization_code',
      }),
    });
    const tokenData = await tokenResponse.json() as RespuestaTokenGoogle;
    if (!tokenResponse.ok || !tokenData.access_token) {
      throw new Error(`Google no pudo completar la autorización (${tokenData.error || tokenResponse.status}).`);
    }
    const perfilResponse = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
      headers: { Authorization: `Bearer ${tokenData.access_token}` },
    });
    if (!perfilResponse.ok) throw new Error('No se pudo verificar la cuenta autorizada de Google.');
    const perfil = await perfilResponse.json() as PerfilGoogle;
    if (!perfil.sub || !perfil.email || perfil.email_verified !== true) {
      throw new Error('Google no confirmó el correo de la cuenta autorizada.');
    }
    await guardarCuentaGoogle(
      perfil.sub,
      perfil.email.toLowerCase(),
      tokenData.refresh_token,
      estado.adminId
    );
    destinoFrontend(res, 'conectado');
  } catch (error) {
    console.error('No se completó la autorización de Google:', error instanceof Error ? error.message : 'error');
    destinoFrontend(res, 'error');
  }
});

router.get('/cuentas', verificarToken, requerirRoles('ADMINISTRADOR'), async (_req: AuthRequest, res: Response) => {
  try {
    res.json(await listarCuentasGoogle());
  } catch (error) {
    console.error('Error al consultar cuentas Google:', error instanceof Error ? error.message : 'error');
    res.status(500).json({ mensaje: 'No se pudieron consultar las cuentas Google. Verifica la migración de correo.' });
  }
});

router.post('/cuentas/:id/prueba', verificarToken, requerirRoles('ADMINISTRADOR'), async (req: AuthRequest, res: Response) => {
  try {
    const cuenta = await cuentaGoogleParaPrueba(Number(req.params.id));
    if (!cuenta) {
      res.status(404).json({ mensaje: 'No se encontró la cuenta Google conectada.' });
      return;
    }
    await enviarComoGoogle(cuenta, req.usuario!.email, 'Prueba de correo - Seguimiento a la Mejora Continua', 'La autorización de Google y el envío de correo funcionan correctamente.');
    res.json({ mensaje: `Correo de prueba enviado a ${req.usuario!.email}.` });
  } catch (error) {
    console.error('Error al probar la cuenta Google:', error instanceof Error ? error.message : 'error');
    res.status(502).json({ mensaje: error instanceof Error ? error.message : 'Google no pudo enviar el correo de prueba.' });
  }
});

router.patch('/cuentas/:id/activar', verificarToken, requerirRoles('ADMINISTRADOR'), async (req: AuthRequest, res: Response) => {
  try {
    res.json({ ...await activarCuentaGoogle(Number(req.params.id)), mensaje: 'Cuenta Google activa para todos los correos del sistema.' });
  } catch (error) {
    const mensaje = error instanceof Error ? error.message : 'No se pudo activar la cuenta Google.';
    res.status(mensaje.startsWith('Identificador') ? 400 : 404).json({ mensaje });
  }
});

router.delete('/cuentas/:id', verificarToken, requerirRoles('ADMINISTRADOR'), async (req: AuthRequest, res: Response) => {
  try {
    res.json({ ...await eliminarCuentaGoogle(Number(req.params.id)), mensaje: 'Acceso de Google revocado y cuenta desconectada.' });
  } catch (error) {
    const mensaje = error instanceof Error ? error.message : 'No se pudo desconectar la cuenta Google.';
    console.error('Error al desconectar Google:', mensaje);
    res.status(mensaje.startsWith('Identificador') ? 400 : 409).json({ mensaje });
  }
});

export default router;

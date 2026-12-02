import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { RowDataPacket } from 'mysql2';
import { pool } from '../config/db.js';

export interface PayloadUsuario {
  id: number;
  nombre: string;
  email: string;
  rol: 'ADMINISTRADOR' | 'PLANEADOR' | 'JEFATURA';
  tipoCuenta: 'ADMIN' | 'TITULAR' | 'AUXILIAR';
  licenciaturaId: number | null;
  licenciaturaNombre?: string | null;
  activo: boolean;
  bloqueado: boolean;
}

export interface AuthRequest extends Request {
  usuario?: PayloadUsuario;
}

interface UsuarioActualRow extends RowDataPacket {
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

function secretoJwt(): string {
  const secreto = process.env.JWT_SECRET;
  if (!secreto) throw new Error('JWT_SECRET no está configurado.');
  return secreto;
}

export const firmarToken = (payload: PayloadUsuario) =>
  jwt.sign(payload, secretoJwt(), { expiresIn: '12h' });

export async function verificarToken(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  const cabecera = req.headers.authorization;
  if (!cabecera?.startsWith('Bearer ')) {
    res.status(401).json({ mensaje: 'Token requerido.' });
    return;
  }

  let payload: PayloadUsuario;
  try {
    payload = jwt.verify(cabecera.slice(7), secretoJwt()) as PayloadUsuario;
    if (!Number.isSafeInteger(payload.id) || payload.id < 1) {
      res.status(401).json({ mensaje: 'Sesión no válida.' });
      return;
    }
  } catch (error) {
    if (error instanceof Error && error.message === 'JWT_SECRET no está configurado.') {
      console.error(error.message);
      res.status(503).json({ mensaje: 'La autenticación no está configurada en el servidor.' });
      return;
    }
    res.status(401).json({ mensaje: 'Sesión expirada o no válida.' });
    return;
  }

  try {
    const [filas] = await pool.query<UsuarioActualRow[]>(
      `SELECT u.id,u.nombre,u.email,u.rol,u.tipo_cuenta AS tipoCuenta,
        u.licenciatura_id AS licenciaturaId,l.nombre AS licenciaturaNombre,u.activo,u.bloqueado
       FROM usuarios u
       LEFT JOIN licenciaturas l ON l.id=u.licenciatura_id
       WHERE u.id=? LIMIT 1`,
      [payload.id]
    );
    const usuario = filas[0];
    if (!usuario || !usuario.activo || usuario.bloqueado || usuario.rol !== payload.rol) {
      res.status(401).json({ mensaje: 'La cuenta ya no está activa o sus permisos cambiaron. Inicia sesión nuevamente.' });
      return;
    }
    req.usuario = {
      id: Number(usuario.id),
      nombre: usuario.nombre,
      email: usuario.email,
      rol: usuario.rol,
      tipoCuenta: usuario.tipoCuenta,
      licenciaturaId: usuario.licenciaturaId === null ? null : Number(usuario.licenciaturaId),
      licenciaturaNombre: usuario.licenciaturaNombre,
      activo: true,
      bloqueado: false,
    };
    next();
  } catch (error) {
    console.error('No se pudo validar la sesión contra la base de datos:', error instanceof Error ? error.message : 'error');
    res.status(503).json({ mensaje: 'No se pudo validar la sesión. Inténtalo nuevamente.' });
  }
}

export const requerirRoles =
  (...roles: Array<PayloadUsuario['rol']>) =>
  (req: AuthRequest, res: Response, next: NextFunction): void => {
    if (!req.usuario || !roles.includes(req.usuario.rol)) {
      res.status(403).json({ mensaje: 'Sin permisos.' });
      return;
    }
    next();
  };

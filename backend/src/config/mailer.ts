import {
  cuentaGoogleActiva,
  enviarComoGoogle,
  googleMailConfigurado,
} from '../services/googleMail.js';

function codigoError(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null || !('code' in error)) return undefined;
  return typeof error.code === 'string' ? error.code : undefined;
}

export async function correoConfigurado(): Promise<boolean> {
  return googleMailConfigurado();
}

export async function enviarCorreo(destinatario: string, asunto: string, texto: string): Promise<boolean> {
  let cuenta: Awaited<ReturnType<typeof cuentaGoogleActiva>>;
  try {
    cuenta = await cuentaGoogleActiva();
  } catch (error) {
    if (codigoError(error) !== 'ER_NO_SUCH_TABLE') throw error;
    if (process.env.NODE_ENV === 'production') {
      throw new Error('Falta aplicar migracion_cuentas_google.sql para habilitar el correo.');
    }
    console.warn('No existen las tablas OAuth de correo; se entregará el código OTP simulado en este entorno.');
    return false;
  }

  if (!cuenta) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('Conecta una cuenta Google para enviar correos en producción.');
    }
    console.log(`[CORREO LOCAL] No enviado a ${destinatario}: ${asunto}`);
    return false;
  }
  await enviarComoGoogle(cuenta, destinatario, asunto, texto);
  return true;
}

export async function enviarCorreoOtp(destinatario: string, codigo: string): Promise<boolean> {
  return enviarCorreo(
    destinatario,
    'Código de acceso - Seguimiento a la Mejora Continua (FES Acatlán)',
    `Su código de verificación es: ${codigo}. Expira en 10 minutos.`
  );
}

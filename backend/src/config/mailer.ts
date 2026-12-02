import nodemailer from 'nodemailer';
import { obtenerSmtpActivo, smtpConfigurado, SmtpActivo } from './smtpConfig.js';

export { smtpConfigurado };

export async function enviarCorreo(destinatario: string, asunto: string, texto: string): Promise<boolean> {
  const smtp = await obtenerSmtpActivo();
  if (!smtp) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('SMTP debe estar configurado para enviar correos en producción.');
    }
    console.log(`[CORREO LOCAL] No enviado a ${destinatario}: ${asunto}`);
    return false;
  }

  const transporter = nodemailer.createTransport({
    host: smtp.host,
    port: smtp.port,
    secure: smtp.port === 465,
    auth: { user: smtp.user, pass: smtp.pass },
  });

  await transporter.sendMail({
    from: smtp.from,
    to: destinatario,
    subject: asunto,
    text: texto,
  });
  return true;
}

export async function enviarPruebaSmtp(smtp: SmtpActivo, destinatario: string): Promise<void> {
  const transporter = nodemailer.createTransport({
    host: smtp.host,
    port: smtp.port,
    secure: smtp.port === 465,
    auth: { user: smtp.user, pass: smtp.pass },
  });
  await transporter.sendMail({
    from: smtp.from,
    to: destinatario,
    subject: 'Prueba de correo - Seguimiento a la Mejora Continua',
    text: 'El envío de correo de esta cuenta SMTP funciona correctamente.',
  });
}

export async function enviarCorreoOtp(destinatario: string, codigo: string): Promise<boolean> {
  return enviarCorreo(
    destinatario,
    'Código de acceso - Seguimiento a la Mejora Continua (FES Acatlán)',
    `Su código de verificación es: ${codigo}. Expira en 10 minutos.`
  );
}

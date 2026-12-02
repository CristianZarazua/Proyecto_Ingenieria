'use client';

import { useEffect, useState } from 'react';
import { apiSistema, ConfiguracionSmtp } from '@/servicios/apiSistema';
import IconoSistema from '@/componentes/IconoSistema';
import {
  Usuario,
  Licenciatura,
  CatalogosSistema,
  CicloAcreditacion,
  RolUsuario,
  TipoCuenta,
} from '@/tipos/sistema';

type RolCuentaGestionada = Extract<RolUsuario, 'JEFATURA' | 'PLANEADOR'>;

export default function AdministracionPage() {
  const [sesion, setSesion] = useState<Usuario | null>(null);
  const [tab, setTab] = useState<'cuentas' | 'catalogos' | 'ciclos' | 'correo'>('cuentas');
  const [modoAlta, setModoAlta] = useState<'individual' | 'lote'>('individual');

  const [usuarios, setUsuarios] = useState<Usuario[]>([]);
  const [licenciaturas, setLicenciaturas] = useState<Licenciatura[]>([]);
  const [catalogos, setCatalogos] = useState<CatalogosSistema | null>(null);
  const [ciclos, setCiclos] = useState<CicloAcreditacion[]>([]);

  const [mensaje, setMensaje] = useState('');
  const [error, setError] = useState('');
  const [correoNuevoAdmin, setCorreoNuevoAdmin] = useState('');
  const [codigoCambioCorreo, setCodigoCambioCorreo] = useState('');
  const [esperandoCodigoCorreo, setEsperandoCodigoCorreo] = useState(false);
  const [codigoCambioSimulado, setCodigoCambioSimulado] = useState<string | null>(null);
  const [smtp, setSmtp] = useState<ConfiguracionSmtp | null>(null);
  const [smtpHost, setSmtpHost] = useState('');
  const [smtpPuerto, setSmtpPuerto] = useState('587');
  const [smtpUsuario, setSmtpUsuario] = useState('');
  const [smtpRemitente, setSmtpRemitente] = useState('');
  const [smtpClave, setSmtpClave] = useState('');
  const [editSmtpId, setEditSmtpId] = useState<number | null>(null);
  const [activarSmtpAlGuardar, setActivarSmtpAlGuardar] = useState(true);
  const [mostrarFormularioSmtp, setMostrarFormularioSmtp] = useState(false);
  const [guardandoSmtp, setGuardandoSmtp] = useState(false);

  // Formulario de cuentas
  const [editUsuarioId, setEditUsuarioId] = useState<number | null>(null);
  const [nombreUsr, setNombreUsr] = useState('');
  const [emailUsr, setEmailUsr] = useState('');
  const [rolUsr, setRolUsr] = useState<RolCuentaGestionada>('JEFATURA');
  const [tipoCuentaUsr, setTipoCuentaUsr] = useState<TipoCuenta>('TITULAR');
  const [licUsr, setLicUsr] = useState<number>(1);
  const [activoUsr, setActivoUsr] = useState<boolean>(true);
  const [correosLote, setCorreosLote] = useState('');
  const [rolLote, setRolLote] = useState<RolCuentaGestionada>('JEFATURA');
  const [tipoCuentaLote, setTipoCuentaLote] = useState<TipoCuenta>('TITULAR');
  const [licLote, setLicLote] = useState<number>(1);

  // Formulario de licenciaturas y ciclos
  const [nombreLic, setNombreLic] = useState('');
  const [cicloLicId, setCicloLicId] = useState<number>(1);
  const [cicloOrgId, setCicloOrgId] = useState<number>(1);
  const [cicloFecha, setCicloFecha] = useState('');
  const [cicloFechaFin, setCicloFechaFin] = useState('');
  const [editCicloId, setEditCicloId] = useState<number | null>(null);
  const [cicloActivo, setCicloActivo] = useState(true);

  // Formulario de catalogos
  const [tipoCat, setTipoCat] = useState<'categorias' | 'indicadores' | 'areas' | 'porcentajes' | 'organismos'>('categorias');
  const [editCatId, setEditCatId] = useState<number | null>(null);
  const [catNombre, setCatNombre] = useState('');
  const [catExtra, setCatExtra] = useState('');
  const [catPadreId, setCatPadreId] = useState<number>(1);
  const [catActivo, setCatActivo] = useState<boolean>(true);

  const cargarTodo = async (incluirCuentas = true) => {
    const [usrs, lics, cats, cics] = await Promise.all([
      incluirCuentas ? apiSistema.obtenerUsuarios() : Promise.resolve([] as Usuario[]),
      apiSistema.obtenerLicenciaturas(),
      apiSistema.obtenerCatalogos(),
      apiSistema.obtenerCiclos(),
    ]);
    if (incluirCuentas) setUsuarios(usrs);
    setLicenciaturas(lics);
    setCatalogos(cats);
    setCiclos(cics);
    if (lics[0]) { setLicUsr(lics[0].id); setCicloLicId(lics[0].id); }
    if (lics[0]) setLicLote(lics[0].id);
    if (cats.organismos[0]) setCicloOrgId(cats.organismos[0].id);
    if (cats.categorias[0]) setCatPadreId(cats.categorias[0].id);
  };

  useEffect(() => {
    Promise.resolve().then(() => {
      const actual = apiSistema.obtenerSesion();
      if (!actual) return;
      setSesion(actual);
      if (actual.rol === 'ADMINISTRADOR') {
        cargarTodo().catch((err: unknown) => {
          setError(err instanceof Error ? err.message : 'No se pudieron cargar las cuentas y catálogos.');
        });
      } else if (actual.rol === 'PLANEADOR') {
        cargarTodo(false).catch((err: unknown) => {
          setError(err instanceof Error ? err.message : 'No se pudieron cargar los catálogos.');
        });
      }
    });
  }, []);

  if (!sesion) return null;
  if (sesion.rol !== 'ADMINISTRADOR' && sesion.rol !== 'PLANEADOR') {
    return (
      <div className="rounded-lg border border-red-300 bg-red-50 p-4 text-sm font-semibold text-red-800">
        Acceso denegado: se requieren permisos de Planeación.
      </div>
    );
  }

  const pestanaActiva = sesion.rol === 'PLANEADOR' && tab === 'cuentas' ? 'catalogos' : tab;

  const guardarUsuario = async (e: React.FormEvent) => {
    if (sesion.rol !== 'ADMINISTRADOR') return;
    e.preventDefault();
    setError('');
    setMensaje('');
    try {
      const payload = {
        nombre: nombreUsr,
        email: emailUsr,
        rol: rolUsr,
        tipoCuenta: rolUsr === 'JEFATURA' ? tipoCuentaUsr : ('ADMIN' as TipoCuenta),
        licenciaturaId: rolUsr === 'JEFATURA' ? licUsr : null,
        activo: activoUsr,
      };
      if (editUsuarioId) {
        await apiSistema.editarUsuario(editUsuarioId, payload);
        setMensaje('Cuenta actualizada correctamente.');
      } else {
        await apiSistema.crearUsuario(payload);
        setMensaje('Cuenta registrada correctamente.');
      }
      setEditUsuarioId(null);
      setNombreUsr('');
      setEmailUsr('');
      setActivoUsr(true);
      setModoAlta('individual');
      await cargarTodo(sesion?.rol === 'ADMINISTRADOR');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Error al guardar cuenta.');
    }
  };

  const iniciarEdicionUsuario = (u: Usuario) => {
    if (u.rol === 'ADMINISTRADOR') return;
    setEditUsuarioId(u.id);
    setNombreUsr(u.nombre);
    setEmailUsr(u.email);
    setRolUsr(u.rol);
    setTipoCuentaUsr(u.tipoCuenta);
    if (u.licenciaturaId) setLicUsr(u.licenciaturaId);
    setActivoUsr(u.activo);
    setModoAlta('individual');
  };

  const guardarUsuariosLote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (sesion.rol !== 'ADMINISTRADOR') return;
    setError('');
    setMensaje('');
    const emails = correosLote.split(/[\s,;]+/).filter(Boolean);
    try {
      const resultado = await apiSistema.crearUsuariosLote({
        emails,
        rol: rolLote,
        tipoCuenta: rolLote === 'JEFATURA' ? tipoCuentaLote : 'ADMIN',
        licenciaturaId: rolLote === 'JEFATURA' ? licLote : null,
      });
      setMensaje(`${resultado.mensaje} Los nombres se generaron a partir del correo y se pueden editar después.`);
      setCorreosLote('');
      await cargarTodo();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'No se pudieron crear las cuentas del lote.');
    }
  };

  const cargarSmtp = async () => {
    setSmtp(await apiSistema.obtenerConfiguracionSmtp());
  };

  const limpiarFormularioSmtp = () => {
    setEditSmtpId(null);
    setSmtpHost('');
    setSmtpPuerto('587');
    setSmtpUsuario('');
    setSmtpRemitente('');
    setSmtpClave('');
    setActivarSmtpAlGuardar(!smtp?.activoId);
    setMostrarFormularioSmtp(false);
  };

  const editarPerfilSmtp = (perfil: NonNullable<ConfiguracionSmtp['perfiles']>[number]) => {
    setEditSmtpId(perfil.id);
    setSmtpHost(perfil.host);
    setSmtpPuerto(String(perfil.puerto));
    setSmtpUsuario(perfil.usuario);
    setSmtpRemitente(perfil.remitente);
    setSmtpClave('');
    setActivarSmtpAlGuardar(perfil.seleccionado);
    setMostrarFormularioSmtp(true);
    setError('');
    setMensaje('');
  };

  const guardarSmtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setMensaje('');
    setGuardandoSmtp(true);
    try {
      const datos = {
        host: smtpHost,
        puerto: Number(smtpPuerto),
        usuario: smtpUsuario,
        remitente: smtpRemitente,
        clave: smtpClave || undefined,
        activo: activarSmtpAlGuardar,
      };
      const resultado = editSmtpId
        ? await apiSistema.editarConfiguracionSmtp(editSmtpId, datos)
        : await apiSistema.crearConfiguracionSmtp({
          ...datos,
          clave: smtpClave,
        });
      setSmtp(resultado);
      limpiarFormularioSmtp();
      setMensaje(resultado.mensaje);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar la configuración SMTP.');
    } finally {
      setGuardandoSmtp(false);
    }
  };

  const activarPerfilSmtp = async (id: number) => {
    setError('');
    setMensaje('');
    setGuardandoSmtp(true);
    try {
      const resultado = await apiSistema.activarConfiguracionSmtp(id);
      setSmtp(resultado);
      setMensaje(resultado.mensaje);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'No se pudo activar la cuenta SMTP.');
    } finally {
      setGuardandoSmtp(false);
    }
  };

  const eliminarPerfilSmtp = async (id: number) => {
    if (!window.confirm('¿Eliminar esta cuenta SMTP? Si está activa, el sistema usará otra cuenta activa o el respaldo del archivo .env.')) return;
    setError('');
    setMensaje('');
    setGuardandoSmtp(true);
    try {
      const resultado = await apiSistema.eliminarConfiguracionSmtp(id);
      setSmtp(resultado);
      if (editSmtpId === id) limpiarFormularioSmtp();
      setMensaje(resultado.mensaje);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'No se pudo eliminar la cuenta SMTP.');
    } finally {
      setGuardandoSmtp(false);
    }
  };

  const probarPerfilSmtp = async (id: number) => {
    setError('');
    setMensaje('');
    setGuardandoSmtp(true);
    try {
      const resultado = await apiSistema.probarConfiguracionSmtp(id);
      setMensaje(resultado.mensaje);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'No se pudo probar la cuenta SMTP.');
    } finally {
      setGuardandoSmtp(false);
    }
  };

  const solicitarCambioCorreoAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setMensaje('');
    setCodigoCambioSimulado(null);
    try {
      const resultado = await apiSistema.solicitarCambioCorreoAdmin(correoNuevoAdmin);
      setEsperandoCodigoCorreo(true);
      setMensaje(resultado.mensaje);
      setCodigoCambioSimulado(resultado.codigoSimulado || null);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'No se pudo solicitar el cambio de correo.');
    }
  };

  const confirmarCambioCorreoAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setMensaje('');
    try {
      const resultado = await apiSistema.verificarCambioCorreoAdmin(codigoCambioCorreo);
      setSesion(resultado.usuario);
      setCorreoNuevoAdmin('');
      setCodigoCambioCorreo('');
      setEsperandoCodigoCorreo(false);
      setCodigoCambioSimulado(null);
      setMensaje(resultado.mensaje);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'No se pudo verificar el nuevo correo.');
    }
  };

  const probarCorreoAdmin = async () => {
    setError('');
    setMensaje('');
    try {
      const resultado = await apiSistema.probarCorreoAdmin();
      setMensaje(resultado.mensaje);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'No se pudo enviar el correo de prueba.');
    }
  };

  const alternarEstadoUsuario = async (u: Usuario) => {
    setError('');
    setMensaje('');
    try {
      await apiSistema.cambiarEstadoUsuario(u.id, !u.activo);
      setMensaje(!u.activo ? 'Cuenta reactivada.' : 'Cuenta desactivada (baja lógica).');
      await cargarTodo(sesion?.rol === 'ADMINISTRADOR');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'No se pudo cambiar el estado de la cuenta.');
    }
  };

  const guardarLicenciatura = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setMensaje('');
    try {
      await apiSistema.crearLicenciatura(nombreLic);
      setNombreLic('');
      setMensaje('Licenciatura dada de alta.');
      await cargarTodo(sesion?.rol === 'ADMINISTRADOR');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Error al registrar licenciatura.');
    }
  };

  const guardarCiclo = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setMensaje('');
    try {
      const datosCiclo = {
        licenciaturaId: cicloLicId,
        organismoId: cicloOrgId,
        fechaAcreditacion: cicloFecha,
        fechaFinAcreditacion: cicloFechaFin,
      };
      if (editCicloId) {
        await apiSistema.editarCiclo(editCicloId, { ...datosCiclo, activo: cicloActivo });
        setMensaje('Ciclo de acreditación actualizado.');
      } else {
        await apiSistema.crearCiclo(datosCiclo);
        setMensaje('Ciclo de acreditación registrado.');
      }
      setEditCicloId(null);
      setCicloFecha('');
      setCicloFechaFin('');
      setCicloActivo(true);
      await cargarTodo(sesion?.rol === 'ADMINISTRADOR');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Error al registrar ciclo.');
    }
  };

  const iniciarEdicionCiclo = (ciclo: CicloAcreditacion) => {
    setEditCicloId(ciclo.id);
    setCicloLicId(ciclo.licenciaturaId);
    setCicloOrgId(ciclo.organismoId);
    setCicloFecha(ciclo.fechaAcreditacion);
    setCicloFechaFin(ciclo.fechaFinAcreditacion);
    setCicloActivo(ciclo.activo);
  };

  const guardarCatalogo = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setMensaje('');
    try {
      const payload: Record<string, unknown> = { nombre: catNombre, activo: catActivo };
      if (tipoCat === 'indicadores') payload.categoriaId = catPadreId;
      if (tipoCat === 'porcentajes') { payload.valor = Number(catExtra); payload.etiqueta = catNombre; }
      if (tipoCat === 'organismos') { payload.siglas = catExtra; }

      if (editCatId) {
        await apiSistema.editarCatalogo(tipoCat, editCatId, payload);
        setMensaje('Elemento de catálogo actualizado.');
      } else {
        await apiSistema.crearCatalogo(tipoCat, payload);
        setMensaje('Elemento agregado al catálogo.');
      }
      setEditCatId(null);
      setCatNombre('');
      setCatExtra('');
      setCatActivo(true);
      await cargarTodo(sesion?.rol === 'ADMINISTRADOR');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Error al guardar en catálogo.');
    }
  };

  return (
    <div className="space-y-6">
      <header className="page-hero flex items-center gap-4 p-5 sm:p-6">
        <span className="page-hero-icon"><IconoSistema nombre="administracion" className="h-6 w-6" /></span>
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#765A10]">Unidad de Planeación</p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900">
            {sesion.rol === 'ADMINISTRADOR' ? 'Cuentas, catálogos y ciclos' : 'Catálogos y ciclos'}
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-slate-600">
            {sesion.rol === 'ADMINISTRADOR'
              ? 'Alta de cuentas, catálogos, ciclos de acreditación y envío de códigos por correo.'
              : 'Catálogos institucionales y ciclos de acreditación.'}
          </p>
        </div>
      </header>
      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3" role="tablist" aria-label="Secciones de administración">
        {sesion.rol === 'ADMINISTRADOR' && (
          <button onClick={() => setTab('cuentas')} className={`rounded px-4 py-2 text-xs font-semibold ${tab === 'cuentas' ? 'bg-[#0B2545] text-white' : 'bg-white text-slate-700 border'}`}>
            Cuentas institucionales
          </button>
        )}
        <button onClick={() => setTab('catalogos')} className={`rounded px-4 py-2 text-xs font-semibold ${pestanaActiva === 'catalogos' ? 'bg-[#0B2545] text-white' : 'bg-white text-slate-700 border'}`}>
          Catálogos
        </button>
        <button onClick={() => setTab('ciclos')} className={`rounded px-4 py-2 text-xs font-semibold ${pestanaActiva === 'ciclos' ? 'bg-[#0B2545] text-white' : 'bg-white text-slate-700 border'}`}>
          Licenciaturas y ciclos
        </button>
        {sesion.rol === 'ADMINISTRADOR' && (
          <button onClick={() => { setTab('correo'); void cargarSmtp().catch((err: unknown) => setError(err instanceof Error ? err.message : 'No se pudo cargar el correo.')); }} className={`rounded px-4 py-2 text-xs font-semibold ${tab === 'correo' ? 'bg-[#0B2545] text-white' : 'bg-white text-slate-700 border'}`}>
            Correo y notificaciones
          </button>
        )}
      </div>

      {error && <div className="rounded border border-red-300 bg-red-50 p-3 text-xs font-medium text-red-700">{error}</div>}
      {mensaje && <div className="rounded border border-emerald-300 bg-emerald-50 p-3 text-xs font-medium text-emerald-800">{mensaje}</div>}

      {tab === 'cuentas' && sesion.rol === 'ADMINISTRADOR' && (
        <div className="space-y-6">
          <form
            onSubmit={modoAlta === 'lote' && !editUsuarioId ? guardarUsuariosLote : guardarUsuario}
            className="space-y-4 rounded-lg border border-slate-200 bg-white p-5 text-sm shadow-sm"
          >
            <h2 className="font-bold text-slate-800">
              {editUsuarioId ? 'Editar Cuenta' : 'Administrar cuentas institucionales'}
            </h2>
            {!editUsuarioId && (
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  aria-pressed={modoAlta === 'individual'}
                  onClick={() => setModoAlta('individual')}
                  className={`rounded px-3 py-2 text-xs font-semibold ${modoAlta === 'individual' ? 'bg-[#0B2545] text-white' : 'border bg-white text-slate-700'}`}
                >
                  Alta individual
                </button>
                <button
                  type="button"
                  aria-pressed={modoAlta === 'lote'}
                  onClick={() => setModoAlta('lote')}
                  className={`rounded px-3 py-2 text-xs font-semibold ${modoAlta === 'lote' ? 'bg-[#0B2545] text-white' : 'border bg-white text-slate-700'}`}
                >
                  Alta por lote
                </button>
              </div>
            )}

            {(modoAlta === 'individual' || editUsuarioId !== null) && (
              <>
                <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                  <input type="text" maxLength={150} placeholder="Nombre completo" required value={nombreUsr} onChange={(e) => setNombreUsr(e.target.value)} className="rounded border border-slate-300 px-3 py-2" />
                  <input type="email" maxLength={150} placeholder="correo@pcpuma.acatlan.unam.mx" required value={emailUsr} onChange={(e) => setEmailUsr(e.target.value)} className="rounded border border-slate-300 px-3 py-2" />
                  <select value={rolUsr} onChange={(e) => {
                    const rol = e.target.value;
                    if (rol !== 'JEFATURA' && rol !== 'PLANEADOR') return;
                    setRolUsr(rol);
                    if (rol === 'PLANEADOR') setTipoCuentaUsr('ADMIN');
                    else if (tipoCuentaUsr === 'ADMIN') setTipoCuentaUsr('TITULAR');
                  }} className="rounded border border-slate-300 px-3 py-2">
                    <option value="JEFATURA">Rol: Jefatura</option>
                    <option value="PLANEADOR">Rol: Planeador</option>
                  </select>

                  {rolUsr === 'JEFATURA' && (
                    <>
                      <select value={tipoCuentaUsr} onChange={(e) => setTipoCuentaUsr(e.target.value as TipoCuenta)} className="rounded border border-slate-300 px-3 py-2">
                        <option value="TITULAR">Tipo: Jefatura (Titular)</option>
                        <option value="AUXILIAR">Tipo: Auxiliar</option>
                      </select>
                      <select value={licUsr} onChange={(e) => setLicUsr(Number(e.target.value))} className="rounded border border-slate-300 px-3 py-2">
                        {licenciaturas.map((l) => <option key={l.id} value={l.id}>{l.nombre}</option>)}
                      </select>
                    </>
                  )}
                </div>
                {rolUsr === 'JEFATURA' && (
                  <p className="text-xs text-slate-600">Máximo 2 cuentas activas de Jefatura por licenciatura.</p>
                )}
                <div className="flex justify-end gap-2">
                  {editUsuarioId && (
                    <button type="button" onClick={() => { setEditUsuarioId(null); setNombreUsr(''); setEmailUsr(''); }} className="rounded border px-3 py-2 text-xs">
                      Cancelar
                    </button>
                  )}
                  <button type="submit" className="rounded bg-[#0B2545] px-4 py-2 text-xs font-semibold text-white">
                    {editUsuarioId ? 'Actualizar Cuenta' : 'Crear Cuenta'}
                  </button>
                </div>
              </>
            )}

            {modoAlta === 'lote' && !editUsuarioId && (
              <>
                <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                  <select value={rolLote} onChange={(e) => {
                    const rol = e.target.value;
                    if (rol !== 'JEFATURA' && rol !== 'PLANEADOR') return;
                    setRolLote(rol);
                    if (rol === 'JEFATURA' && tipoCuentaLote === 'ADMIN') setTipoCuentaLote('TITULAR');
                  }} className="rounded border border-slate-300 px-3 py-2">
                    <option value="JEFATURA">Rol: Jefatura</option>
                    <option value="PLANEADOR">Rol: Planeador</option>
                  </select>
                  {rolLote === 'JEFATURA' && (
                    <>
                      <select value={tipoCuentaLote} onChange={(e) => setTipoCuentaLote(e.target.value as TipoCuenta)} className="rounded border border-slate-300 px-3 py-2">
                        <option value="TITULAR">Tipo: Jefatura (Titular)</option>
                        <option value="AUXILIAR">Tipo: Auxiliar</option>
                      </select>
                      <select value={licLote} onChange={(e) => setLicLote(Number(e.target.value))} className="rounded border border-slate-300 px-3 py-2">
                        {licenciaturas.map((l) => <option key={l.id} value={l.id}>{l.nombre}</option>)}
                      </select>
                    </>
                  )}
                </div>
                {rolLote === 'JEFATURA' && (
                  <p className="text-xs text-slate-600">Máximo 2 cuentas activas de Jefatura por licenciatura; el lote se rechaza completo si excede el límite.</p>
                )}
                <label className="block text-xs font-semibold text-slate-700">
                  Correos institucionales (máximo 100)
                  <textarea
                    rows={5}
                    value={correosLote}
                    onChange={(e) => setCorreosLote(e.target.value)}
                    placeholder={'persona1@pcpuma.acatlan.unam.mx\npersona2@pcpuma.acatlan.unam.mx'}
                    className="mt-1 w-full rounded border border-slate-300 px-3 py-2 font-normal"
                    required
                  />
                </label>
                <p className="text-xs text-slate-600">
                  Separa los correos con saltos de línea, comas o punto y coma. Las altas se realizan en conjunto: si un correo ya existe o no es válido, no se crea ninguna cuenta. El nombre inicial se genera a partir del correo y podrás editarlo después.
                </p>
                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={!correosLote.trim()}
                    className="rounded bg-[#0B2545] px-4 py-2 text-xs font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    Crear {correosLote.split(/[\s,;]+/).filter(Boolean).length} cuentas
                  </button>
                </div>
              </>
            )}
          </form>

          <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white shadow-sm">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-100 text-slate-700">
                <tr>
                  <th className="p-3">Nombre</th>
                  <th className="p-3">Correo</th>
                  <th className="p-3">Rol / Tipo</th>
                  <th className="p-3">Licenciatura</th>
                  <th className="p-3">Estado</th>
                  <th className="p-3">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {usuarios.map((u) => (
                  <tr key={u.id}>
                    <td className="p-3 font-medium">{u.nombre}</td>
                    <td className="p-3">{u.email}</td>
                    <td className="p-3">{u.rol}{u.rol === 'JEFATURA' ? ` (${u.tipoCuenta})` : ''}</td>
                    <td className="p-3">{u.licenciaturaNombre || 'Global'}</td>
                    <td className="p-3">
                      <span className={`rounded px-2 py-0.5 font-semibold ${u.activo ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-700'}`}>
                        {u.activo ? 'Activa' : 'Desactivada'}
                      </span>
                    </td>
                    <td className="p-3 space-x-2">
                      {u.rol === 'ADMINISTRADOR' ? (
                        <span className="text-slate-500">Cuenta protegida</span>
                      ) : (
                        <>
                          <button onClick={() => iniciarEdicionUsuario(u)} className="text-[#134074] font-semibold hover:underline">Editar</button>
                          <button onClick={() => alternarEstadoUsuario(u)} className="text-amber-700 font-semibold hover:underline">
                            {u.activo ? 'Dar de baja' : 'Reactivar'}
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'correo' && sesion.rol === 'ADMINISTRADOR' && (
        <div className="space-y-5">
          <section className="space-y-4 rounded-lg border border-slate-200 bg-white p-5 text-sm shadow-sm">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="font-bold text-slate-800">Cuentas remitentes (SMTP)</h2>
                <p className="mt-1 max-w-2xl text-xs leading-relaxed text-slate-600">
                  Administra varias cuentas y elige cuál enviará los códigos OTP y todas las notificaciones. Las claves se guardan cifradas y nunca se vuelven a mostrar.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  limpiarFormularioSmtp();
                  setMostrarFormularioSmtp(true);
                  setActivarSmtpAlGuardar(!smtp?.activoId);
                }}
                disabled={guardandoSmtp}
                className="rounded bg-[#0B2545] px-4 py-2 text-xs font-semibold text-white hover:bg-[#134074] disabled:opacity-50"
              >
                Añadir remitente
              </button>
            </div>
            {smtp && (
              <p className={`rounded border px-3 py-2 text-xs ${smtp.configurado ? 'border-emerald-200 bg-emerald-50 text-emerald-900' : 'border-amber-200 bg-amber-50 text-amber-950'}`} role="status">
                {smtp.origen === 'interfaz' && 'El remitente activo se administra desde esta página.'}
                {smtp.origen === 'entorno' && 'No hay un remitente activo en la lista. Se utilizará el respaldo configurado en backend/.env.'}
                {smtp.origen === 'ninguno' && 'No hay SMTP activo. En desarrollo el código OTP se simula; no se enviarán correos reales.'}
                {smtp.claveEnEntorno && ' Hay credenciales SMTP de respaldo en el entorno.'}
              </p>
            )}

            {smtp?.perfiles.length ? (
              <ul className="grid gap-3 lg:grid-cols-2">
                {smtp.perfiles.map((perfil) => (
                  <li key={perfil.id} className={`rounded-lg border p-4 ${perfil.activo ? 'border-emerald-300 bg-emerald-50/60' : 'border-slate-200 bg-slate-50'}`}>
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="break-all font-semibold text-slate-900">{perfil.remitente}</h3>
                          {perfil.activo && <span className="rounded-full bg-emerald-100 px-2.5 py-1 text-[11px] font-bold text-emerald-800">Activo para todo el sistema</span>}
                          {perfil.seleccionado && perfil.claveIlegible && <span className="rounded-full bg-amber-100 px-2.5 py-1 text-[11px] font-bold text-amber-900">Seleccionado · actualiza la clave</span>}
                          {!perfil.seleccionado && perfil.claveIlegible && <span className="rounded-full bg-amber-100 px-2.5 py-1 text-[11px] font-bold text-amber-900">Actualizar clave</span>}
                        </div>
                        <p className="mt-1 break-all text-xs text-slate-600">Servidor: {perfil.host}:{perfil.puerto} · Usuario: {perfil.usuario}</p>
                        <p className="mt-1 text-xs text-slate-500">Clave: {perfil.claveGuardada && !perfil.claveIlegible ? 'guardada de forma cifrada' : 'no disponible'}</p>
                      </div>
                    </div>
                    <div className="mt-4 flex flex-wrap gap-2">
                      {!perfil.seleccionado && (
                        <button type="button" disabled={guardandoSmtp || perfil.claveIlegible} onClick={() => void activarPerfilSmtp(perfil.id)} className="rounded bg-emerald-700 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">
                          Activar remitente
                        </button>
                      )}
                      <button type="button" disabled={guardandoSmtp || perfil.claveIlegible} onClick={() => void probarPerfilSmtp(perfil.id)} className="rounded border border-[#134074] px-3 py-2 text-xs font-semibold text-[#134074] disabled:opacity-50">
                        Enviar prueba
                      </button>
                      <button type="button" disabled={guardandoSmtp} onClick={() => editarPerfilSmtp(perfil)} className="rounded border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 disabled:opacity-50">
                        Editar
                      </button>
                      <button type="button" disabled={guardandoSmtp} onClick={() => void eliminarPerfilSmtp(perfil.id)} className="rounded border border-rose-200 bg-white px-3 py-2 text-xs font-semibold text-rose-700 disabled:opacity-50">
                        Eliminar
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="rounded-lg border border-dashed border-slate-300 bg-slate-50 p-5 text-center text-sm text-slate-600">
                Aún no hay cuentas SMTP guardadas. Añade una para enviar códigos y notificaciones desde la aplicación.
              </p>
            )}

            {mostrarFormularioSmtp && (
              <form onSubmit={guardarSmtp} className="grid grid-cols-1 gap-3 rounded-lg border border-[#cbd5e1] bg-white p-4 md:grid-cols-2">
                <div className="md:col-span-2">
                  <h3 className="font-bold text-slate-800">{editSmtpId ? 'Editar cuenta remitente' : 'Nueva cuenta remitente'}</h3>
                  <p className="mt-1 text-xs text-slate-600">Para Gmail o Google Workspace suele utilizarse `smtp.gmail.com`, puerto 587 y una contraseña de aplicación autorizada.</p>
                </div>
                <label className="text-xs font-semibold text-slate-700">
                  Servidor SMTP
                  <input value={smtpHost} onChange={(e) => setSmtpHost(e.target.value)} required maxLength={255} placeholder="smtp.gmail.com" autoComplete="off" className="mt-1 w-full rounded border border-slate-300 px-3 py-2 font-normal" />
                </label>
                <label className="text-xs font-semibold text-slate-700">
                  Puerto
                  <input type="number" min={1} max={65535} value={smtpPuerto} onChange={(e) => setSmtpPuerto(e.target.value)} required inputMode="numeric" placeholder="587" className="mt-1 w-full rounded border border-slate-300 px-3 py-2 font-normal" />
                </label>
                <label className="text-xs font-semibold text-slate-700">
                  Usuario SMTP
                  <input value={smtpUsuario} onChange={(e) => setSmtpUsuario(e.target.value)} required maxLength={255} autoComplete="off" placeholder="cuenta@pcpuma.acatlan.unam.mx" className="mt-1 w-full rounded border border-slate-300 px-3 py-2 font-normal" />
                </label>
                <label className="text-xs font-semibold text-slate-700">
                  Dirección remitente
                  <input type="email" value={smtpRemitente} onChange={(e) => setSmtpRemitente(e.target.value)} required maxLength={255} placeholder="cuenta@pcpuma.acatlan.unam.mx" className="mt-1 w-full rounded border border-slate-300 px-3 py-2 font-normal" />
                </label>
                <label className="text-xs font-semibold text-slate-700 md:col-span-2">
                  Contraseña de aplicación
                  <input type="password" value={smtpClave} onChange={(e) => setSmtpClave(e.target.value)} required={!editSmtpId || Boolean(smtp?.perfiles.find((perfil) => perfil.id === editSmtpId)?.claveIlegible)} maxLength={200} autoComplete="new-password" placeholder={editSmtpId ? 'Vacío para conservar la clave actual' : 'No uses la contraseña normal de tu cuenta'} className="mt-1 w-full rounded border border-slate-300 px-3 py-2 font-normal" />
                </label>
                <label className="flex items-start gap-2 text-xs text-slate-700 md:col-span-2">
                  <input
                    type="checkbox"
                    checked={activarSmtpAlGuardar}
                    disabled={Boolean(editSmtpId && smtp?.activoId === editSmtpId)}
                    onChange={(e) => setActivarSmtpAlGuardar(e.target.checked)}
                    className="mt-0.5"
                  />
                  <span>
                    {editSmtpId && smtp?.activoId === editSmtpId
                      ? 'Este remitente seguirá activo; activa otra cuenta desde su tarjeta para sustituirlo.'
                      : 'Activar esta cuenta para enviar OTP, alertas y recordatorios.'}
                  </span>
                </label>
                <div className="flex flex-wrap gap-2 md:col-span-2">
                  <button type="submit" disabled={guardandoSmtp} className="rounded bg-[#0B2545] px-4 py-2 text-xs font-semibold text-white disabled:opacity-50">
                    {guardandoSmtp ? 'Guardando…' : editSmtpId ? 'Guardar cambios' : 'Añadir cuenta'}
                  </button>
                  <button type="button" onClick={limpiarFormularioSmtp} disabled={guardandoSmtp} className="rounded border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 disabled:opacity-50">
                    Cancelar
                  </button>
                </div>
              </form>
            )}
          </section>

          <section className="space-y-4 rounded-lg border border-slate-200 bg-white p-5 text-sm shadow-sm">
            <div>
              <h2 className="font-bold text-slate-800">Correo de acceso del Administrador</h2>
              <p className="mt-1 text-xs text-slate-600">
                Correo actual: <span className="font-semibold">{sesion.email}</span>. Para cambiarlo, enviaremos un código al nuevo correo institucional y solo se actualizará después de verificarlo.
              </p>
            </div>
            {!esperandoCodigoCorreo ? (
              <form onSubmit={solicitarCambioCorreoAdmin} className="flex flex-col gap-3 sm:flex-row">
                <input
                  type="email"
                  maxLength={150}
                  required
                  value={correoNuevoAdmin}
                  onChange={(e) => setCorreoNuevoAdmin(e.target.value)}
                  placeholder="nuevo@pcpuma.acatlan.unam.mx"
                  className="min-w-0 flex-1 rounded border border-slate-300 px-3 py-2"
                />
                <button type="submit" className="rounded bg-[#0B2545] px-4 py-2 text-xs font-semibold text-white">
                  Enviar código
                </button>
              </form>
            ) : (
              <form onSubmit={confirmarCambioCorreoAdmin} className="space-y-3">
                <p className="text-xs text-slate-600">Ingresa el código de 6 dígitos enviado a {correoNuevoAdmin}.</p>
                {codigoCambioSimulado && (
                  <p className="rounded border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900">
                    Modo local sin SMTP: código de prueba <strong className="font-mono">{codigoCambioSimulado}</strong>
                  </p>
                )}
                <div className="flex flex-col gap-3 sm:flex-row">
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    required
                    value={codigoCambioCorreo}
                    onChange={(e) => setCodigoCambioCorreo(e.target.value.replace(/\D/g, ''))}
                    placeholder="000000"
                    className="min-w-0 flex-1 rounded border border-slate-300 px-3 py-2 font-mono"
                  />
                  <button type="submit" className="rounded bg-emerald-700 px-4 py-2 text-xs font-semibold text-white">
                    Verificar y cambiar
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEsperandoCodigoCorreo(false);
                      setCodigoCambioCorreo('');
                      setCodigoCambioSimulado(null);
                    }}
                    className="rounded border px-4 py-2 text-xs font-semibold text-slate-700"
                  >
                    Cancelar
                  </button>
                </div>
              </form>
            )}
          </section>

          <section className="space-y-3 rounded-lg border border-slate-200 bg-white p-5 text-sm shadow-sm">
            <div>
              <h2 className="font-bold text-slate-800">Prueba de envío SMTP</h2>
              <p className="mt-1 text-xs text-slate-600">
                Envía un mensaje de prueba a {sesion.email} con la configuración activa. La clave no se muestra en pantalla.
              </p>
            </div>
            <button type="button" onClick={probarCorreoAdmin} className="rounded bg-[#134074] px-4 py-2 text-xs font-semibold text-white">
              Enviar correo de prueba
            </button>
          </section>
        </div>
      )}

      {pestanaActiva === 'catalogos' && catalogos && (
        <div className="space-y-6">
          <div className="flex flex-wrap gap-2">
            {(['categorias', 'indicadores', 'areas', 'porcentajes', 'organismos'] as const).map((t) => (
              <button key={t} onClick={() => { setTipoCat(t); setEditCatId(null); setCatNombre(''); setCatExtra(''); }}
                className={`rounded px-3 py-1.5 text-xs font-semibold capitalize ${tipoCat === t ? 'bg-[#134074] text-white' : 'bg-white border'}`}>
                {t}
              </button>
            ))}
          </div>

          <form onSubmit={guardarCatalogo} className="grid grid-cols-1 gap-3 rounded-lg border border-slate-200 bg-white p-5 text-sm shadow-sm md:grid-cols-4">
            {tipoCat === 'indicadores' && (
              <select value={catPadreId} onChange={(e) => setCatPadreId(Number(e.target.value))} className="rounded border px-3 py-2">
                {catalogos.categorias.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
              </select>
            )}
            {tipoCat === 'organismos' && (
              <input type="text" placeholder="Siglas (ej. CONAIC)" required value={catExtra} onChange={(e) => setCatExtra(e.target.value)} className="rounded border px-3 py-2" />
            )}
            {tipoCat === 'porcentajes' && (
              <input type="number" min={0} max={100} placeholder="Valor numérico (0-100)" required value={catExtra} onChange={(e) => setCatExtra(e.target.value)} className="rounded border px-3 py-2" />
            )}
            <input type="text" placeholder="Nombre / Etiqueta" required value={catNombre} onChange={(e) => setCatNombre(e.target.value)} className="rounded border px-3 py-2 md:col-span-2" />
            <label className="flex items-center gap-2 text-xs">
              <input type="checkbox" checked={catActivo} onChange={(e) => setCatActivo(e.target.checked)} /> Activo
            </label>
            <button type="submit" className="rounded bg-[#0B2545] px-4 py-2 text-xs font-semibold text-white">
              {editCatId ? 'Guardar cambios' : 'Agregar'}
            </button>
          </form>

          <div className="rounded-lg border border-slate-200 bg-white p-4 text-xs shadow-sm">
            {tipoCat === 'categorias' && catalogos.categorias.map((c) => (
              <div key={c.id} className="flex items-center justify-between border-b py-2">
                <span>{c.nombre} ({c.activo ? 'Activo' : 'Inactivo'})</span>
                <button onClick={() => { setEditCatId(c.id); setCatNombre(c.nombre); setCatActivo(c.activo); }} className="text-[#134074] font-semibold">Editar</button>
              </div>
            ))}
            {tipoCat === 'indicadores' && catalogos.indicadores.map((i) => (
              <div key={i.id} className="flex items-center justify-between border-b py-2">
                <span>{i.nombre} ({i.activo ? 'Activo' : 'Inactivo'})</span>
                <button onClick={() => { setEditCatId(i.id); setCatPadreId(i.categoriaId); setCatNombre(i.nombre); setCatActivo(i.activo); }} className="text-[#134074] font-semibold">Editar</button>
              </div>
            ))}
            {tipoCat === 'areas' && catalogos.areas.map((a) => (
              <div key={a.id} className="flex items-center justify-between border-b py-2">
                <span>{a.nombre} ({a.activo ? 'Activo' : 'Inactivo'})</span>
                <button onClick={() => { setEditCatId(a.id); setCatNombre(a.nombre); setCatActivo(a.activo); }} className="text-[#134074] font-semibold">Editar</button>
              </div>
            ))}
            {tipoCat === 'porcentajes' && catalogos.porcentajes.map((p) => (
              <div key={p.id} className="flex items-center justify-between border-b py-2">
                <span>{p.valor}% — {p.etiqueta} ({p.activo ? 'Activo' : 'Inactivo'})</span>
                <button onClick={() => { setEditCatId(p.id); setCatExtra(String(p.valor)); setCatNombre(p.etiqueta); setCatActivo(p.activo); }} className="text-[#134074] font-semibold">Editar</button>
              </div>
            ))}
            {tipoCat === 'organismos' && catalogos.organismos.map((o) => (
              <div key={o.id} className="flex items-center justify-between border-b py-2">
                <span><strong>{o.siglas}</strong> — {o.nombre} ({o.activo ? 'Activo' : 'Inactivo'})</span>
                <button onClick={() => { setEditCatId(o.id); setCatExtra(o.siglas); setCatNombre(o.nombre); setCatActivo(o.activo); }} className="text-[#134074] font-semibold">Editar</button>
              </div>
            ))}
          </div>
        </div>
      )}

      {pestanaActiva === 'ciclos' && (
        <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
          <div className="space-y-3 rounded-lg border border-slate-200 bg-white p-5 text-sm shadow-sm">
            {sesion.rol === 'ADMINISTRADOR' && (
              <form onSubmit={guardarLicenciatura} className="space-y-3">
                <h2 className="font-bold text-slate-800">Alta de Licenciatura</h2>
                <input type="text" placeholder="Nombre de la licenciatura" required value={nombreLic} onChange={(e) => setNombreLic(e.target.value)} className="w-full rounded border px-3 py-2" />
                <button type="submit" className="rounded bg-[#0B2545] px-4 py-2 text-xs font-semibold text-white">Registrar Licenciatura</button>
              </form>
            )}
            <h2 className="font-bold text-slate-800">Licenciaturas</h2>
            <ul className="divide-y pt-2 text-xs">
              {licenciaturas.map((l) => <li key={l.id} className="py-1.5">{l.nombre}</li>)}
            </ul>
          </div>

          <form onSubmit={guardarCiclo} className="space-y-3 rounded-lg border border-slate-200 bg-white p-5 text-sm shadow-sm">
            <h2 className="font-bold text-slate-800">{editCicloId ? 'Editar Ciclo de Acreditación' : 'Alta de Ciclo de Acreditación'}</h2>
            <select value={cicloLicId} onChange={(e) => setCicloLicId(Number(e.target.value))} className="w-full rounded border px-3 py-2">
              {licenciaturas.map((l) => <option key={l.id} value={l.id}>{l.nombre}</option>)}
            </select>
            <select value={cicloOrgId} onChange={(e) => setCicloOrgId(Number(e.target.value))} className="w-full rounded border px-3 py-2">
              {(catalogos?.organismos || []).map((o) => <option key={o.id} value={o.id}>{o.siglas} - {o.nombre}</option>)}
            </select>
            <label className="block text-xs font-medium text-slate-700">
              Fecha de acreditación
              <input type="date" required value={cicloFecha} onChange={(e) => setCicloFecha(e.target.value)} className="mt-1 w-full rounded border px-3 py-2" />
            </label>
            <label className="block text-xs font-medium text-slate-700">
              Fin de vigencia
              <input type="date" required min={cicloFecha} value={cicloFechaFin} onChange={(e) => setCicloFechaFin(e.target.value)} className="mt-1 w-full rounded border px-3 py-2" />
            </label>
            {editCicloId && (
              <label className="flex items-center gap-2 text-xs">
                <input type="checkbox" checked={cicloActivo} onChange={(e) => setCicloActivo(e.target.checked)} />
                Ciclo activo
              </label>
            )}
            <div className="flex gap-2">
              {editCicloId && (
                <button type="button" onClick={() => { setEditCicloId(null); setCicloFecha(''); setCicloFechaFin(''); setCicloActivo(true); }} className="rounded border px-4 py-2 text-xs font-semibold">
                  Cancelar
                </button>
              )}
              <button type="submit" className="rounded bg-[#0B2545] px-4 py-2 text-xs font-semibold text-white">
                {editCicloId ? 'Guardar cambios' : 'Registrar Ciclo'}
              </button>
            </div>
            <ul className="divide-y pt-2 text-xs">
              {ciclos.map((c) => (
                <li key={c.id} className="flex items-center justify-between gap-3 py-2">
                  <span>
                    <strong>{c.licenciaturaNombre}</strong> • {c.organismoSiglas} ({c.fechaAcreditacion} al {c.fechaFinAcreditacion}) · {c.activo ? 'Activo' : 'Inactivo'}
                  </span>
                  <button type="button" onClick={() => iniciarEdicionCiclo(c)} className="shrink-0 font-semibold text-[#134074] hover:underline">
                    Editar
                  </button>
                </li>
              ))}
            </ul>
          </form>
        </div>
      )}
    </div>
  );
}

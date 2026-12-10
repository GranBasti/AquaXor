package cl.aquaxor.app.data.network

import cl.aquaxor.app.model.EstadoRevision
import cl.aquaxor.app.model.Muestra
import cl.aquaxor.app.model.MuestraResumen
import kotlinx.coroutines.CancellationException
import retrofit2.Response

/** Operaciones que el sincronizador necesita de la base local (las implementa AquaRepository con Room). */
interface SyncStore : PendientesStore {
    /** Muestras por enviar: las modificadas y también las que nunca llegaron al servidor. */
    suspend fun pendientesParaServidor(): List<MuestraResumen>

    /** Guarda el id que el servidor asignó a cada muestra local (idLocal -> idServidor). */
    suspend fun asignarRemoteIds(pares: Map<Long, Long>)

    /** Olvida el id del servidor (la muestra ya no existe allá y se enviará como nueva). */
    suspend fun olvidarRemoteIds(ids: List<Long>)

    /** Inserta o actualiza muestras recibidas. Devuelve cuántas cambiaron. */
    suspend fun incorporarDelServidor(remotas: List<MuestraDto>): Int

    /** Inserta los centros, trenes y líneas del servidor que falten. */
    suspend fun incorporarCatalogo(catalogo: CatalogoDto)
}

/** Guarda hasta qué instante (del reloj del servidor) ya se recibió información. */
interface MarcaSincronizacion {
    fun leer(): Long
    fun guardar(valor: Long)
}

/** Pasa la muestra local al formato del microservicio. */
fun MuestraResumen.aDto() = MuestraDto(
    idLocal = muestra.id,
    fechaHora = muestra.fechaHora,
    centro = centroNombre,
    tren = trenNombre,
    linea = lineaNombre,
    tramo = muestra.tramo,
    profundidadM = muestra.profundidadM,
    tallaMm = muestra.tallaMm,
    cantidadIndividuos = muestra.cantidadIndividuos,
    estado = muestra.estado.name,
    observaciones = muestra.observaciones
)

fun String.aEstadoRevision(): EstadoRevision =
    EstadoRevision.entries.firstOrNull { it.name == this } ?: EstadoRevision.PENDIENTE

/** Reglas de combinación: qué hacer con la copia local cuando llega la versión del servidor. */
object FusionMuestras {
    /**
     * El servidor gana salvo que la copia local tenga cambios sin enviar.
     * Devuelve la muestra resultante o null si no hay que tocar nada.
     */
    fun combinar(local: Muestra, remota: MuestraDto): Muestra? {
        if (!local.sincronizada) return null
        val nueva = local.copy(
            fechaHora = remota.fechaHora,
            tramo = remota.tramo,
            profundidadM = remota.profundidadM,
            tallaMm = remota.tallaMm,
            cantidadIndividuos = remota.cantidadIndividuos,
            observaciones = remota.observaciones,
            estado = remota.estado.aEstadoRevision()
        )
        return if (nueva == local) null else nueva
    }
}

private fun mensajeHttp(codigo: Int): String = when (codigo) {
    401 -> "Tu sesión no es válida en el servidor (¿entraste sin que el backend estuviera encendido?). Cierra sesión y vuelve a ingresar"
    403 -> "No tienes permisos para esta operación"
    in 500..599 -> "El servidor tuvo un problema ($codigo). Intenta más tarde"
    else -> "El servidor respondió $codigo"
}

/**
 * Sincronización bidireccional con los microservicios:
 * 1) ACTUALIZA con PUT las que ya existían en el servidor y se modificaron en el celular
 *    (si el servidor ya no las tiene, las reenvía como nuevas).
 * 2) ENVÍA las muestras nuevas (POST /muestras/sync) y guarda el id asignado.
 * 3) RECIBE el catálogo y las muestras modificadas en el servidor desde la última vez.
 * `api` es null cuando falta la URL en gradle.properties.
 */
class SincronizadorServidor(
    private val api: AquaApi?,
    private val store: SyncStore,
    private val marca: MarcaSincronizacion
) : Sincronizador {

    override suspend fun sincronizar(): ResultadoSync {
        val servicio = api ?: return ResultadoSync.NoConfigurado
        return try {
            var enviadas = 0
            var fallidas = 0
            var codigoError: Int? = null
            val pendientes = store.pendientesParaServidor()

            // 1) Actualizaciones (PUT) de muestras que ya existen en el servidor.
            //    Si el servidor ya no la tiene (404), se reenvía como nueva.
            val reenviar = mutableListOf<MuestraResumen>()
            for (p in pendientes.filter { it.muestra.remoteId != null }) {
                val resp: Response<MuestraDto> = servicio.actualizar(p.muestra.remoteId!!, p.aDto())
                when {
                    resp.isSuccessful -> {
                        store.marcarSincronizadas(listOf(p.muestra.id))
                        enviadas++
                    }
                    resp.code() == 401 -> return ResultadoSync.Error(mensajeHttp(401))
                    resp.code() == 404 -> reenviar += p
                    else -> {
                        fallidas++
                        codigoError = resp.code()
                    }
                }
            }
            if (reenviar.isNotEmpty()) store.olvidarRemoteIds(reenviar.map { it.muestra.id })

            // 2) Nuevas (y las reenviadas): lote idempotente
            val lote = pendientes.filter { it.muestra.remoteId == null } + reenviar
            if (lote.isNotEmpty()) {
                val resp = servicio.sincronizar(lote.map { it.aDto() })
                if (!resp.isSuccessful) return ResultadoSync.Error(mensajeHttp(resp.code()))
                val acks = resp.body().orEmpty()
                store.asignarRemoteIds(acks.associate { it.idLocal to it.id })
                store.marcarSincronizadas(acks.map { it.idLocal })
                enviadas += acks.size
            }

            // 3) Recepción: catálogo (si falla no es grave) y muestras nuevas o cambiadas
            servicio.catalogo().takeIf { it.isSuccessful }?.body()?.let { store.incorporarCatalogo(it) }

            val resp = servicio.listar(modificadasDesde = marca.leer())
            if (!resp.isSuccessful) return ResultadoSync.Error(mensajeHttp(resp.code()))
            val remotas = resp.body().orEmpty()
            val recibidas = store.incorporarDelServidor(remotas)
            remotas.maxOfOrNull { it.actualizadoEn }?.let { marca.guardar(it) }

            if (enviadas == 0 && recibidas == 0 && fallidas == 0) ResultadoSync.SinPendientes
            else ResultadoSync.Completo(enviadas, recibidas, fallidas, codigoError)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            ResultadoSync.Error("Sin conexión con el servidor: ${e.message ?: "sin detalle"}")
        }
    }
}

/** Resultado de intentar iniciar sesión contra el servicio de autenticación. */
sealed interface ResultadoLoginRemoto {
    data class Exito(val token: String, val usuario: UsuarioDto) : ResultadoLoginRemoto
    data object Rechazado : ResultadoLoginRemoto
    data class SinServicio(val mensaje: String) : ResultadoLoginRemoto
    data object NoConfigurado : ResultadoLoginRemoto
}

/** Login contra el microservicio de autenticación (JWT). */
class AuthRemoto(private val api: AquaApi?) {
    suspend fun login(rut: String, password: String): ResultadoLoginRemoto {
        val servicio = api ?: return ResultadoLoginRemoto.NoConfigurado
        return try {
            val resp = servicio.login(LoginRequest(rut, password))
            val cuerpo = resp.body()
            when {
                resp.isSuccessful && cuerpo != null -> ResultadoLoginRemoto.Exito(cuerpo.token, cuerpo.usuario)
                resp.code() == 400 || resp.code() == 401 -> ResultadoLoginRemoto.Rechazado
                else -> ResultadoLoginRemoto.SinServicio("El servidor respondió ${resp.code()}")
            }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            ResultadoLoginRemoto.SinServicio(e.message ?: "sin detalle")
        }
    }
}

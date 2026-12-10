package cl.aquaxor.app.data.network

import retrofit2.Response
import retrofit2.http.Body
import retrofit2.http.GET
import retrofit2.http.POST
import retrofit2.http.PUT
import retrofit2.http.Path
import retrofit2.http.Query

/**
 * Cliente Retrofit del API Gateway de AquaXor (carpeta `backend/`).
 * Todas las rutas, salvo el login, exigen `Authorization: Bearer <token>`,
 * que agrega un interceptor de OkHttp con el token de la sesión.
 */
interface AquaApi {
    @POST("api/auth/login")
    suspend fun login(@Body body: LoginRequest): Response<LoginResponse>

    /** Árbol centro → tren → línea. */
    @GET("api/catalogo")
    suspend fun catalogo(): Response<CatalogoDto>

    /** Recepción: muestras modificadas en el servidor después de `modificadasDesde` (epoch ms). */
    @GET("api/muestras")
    suspend fun listar(
        @Query("modificadasDesde") modificadasDesde: Long = 0,
        @Query("limit") limite: Int = 500
    ): Response<List<MuestraDto>>

    /** Envío: crea o actualiza un lote (idempotente por operador + idLocal). */
    @POST("api/muestras/sync")
    suspend fun sincronizar(@Body lote: List<MuestraDto>): Response<List<AckSync>>

    /** Actualización de una muestra que ya existe en el servidor. */
    @PUT("api/muestras/{id}")
    suspend fun actualizar(@Path("id") id: Long, @Body muestra: MuestraDto): Response<MuestraDto>
}

data class LoginRequest(val rut: String, val password: String)

data class UsuarioDto(val id: Long, val rut: String, val nombre: String, val rol: String, val activo: Boolean = true)

data class LoginResponse(val token: String, val usuario: UsuarioDto)

/** Muestra tal como la intercambian la app y el microservicio de muestras. */
data class MuestraDto(
    val id: Long? = null,
    val idLocal: Long? = null,
    val operadorRut: String? = null,
    val operador: String? = null,
    val fechaHora: Long,
    val centro: String,
    val tren: String,
    val linea: String,
    val tramo: String,
    val profundidadM: Double? = null,
    val tallaMm: Double? = null,
    val cantidadIndividuos: Int,
    val estado: String,
    val observaciones: String = "",
    val actualizadoEn: Long = 0
)

/** Respuesta de /muestras/sync: qué id le asignó el servidor a cada idLocal. */
data class AckSync(val idLocal: Long, val id: Long, val accion: String)

data class CatalogoDto(val centros: List<CentroDto> = emptyList())
data class CentroDto(val id: Long, val nombre: String, val trenes: List<TrenDto> = emptyList())
data class TrenDto(val id: Long, val nombre: String, val lineas: List<LineaDto> = emptyList())
data class LineaDto(val id: Long, val nombre: String)

package cl.aquaxor.app.data.network

import cl.aquaxor.app.model.Muestra
import cl.aquaxor.app.model.MuestraResumen
import com.google.gson.JsonParser
import kotlinx.coroutines.test.runTest
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test

private class StoreServidorFalso(var pendientes: List<MuestraResumen>) : SyncStore {
    val remoteIds = mutableMapOf<Long, Long>()
    val marcadas = mutableListOf<Long>()
    var recibidas: List<MuestraDto> = emptyList()
    var catalogo: CatalogoDto? = null
    var cambiosAlIncorporar = 0
    override suspend fun pendientesDeSincronizar() = pendientes
    override suspend fun pendientesParaServidor() = pendientes
    override suspend fun marcarSincronizadas(ids: List<Long>): Int { marcadas += ids; return ids.size }
    override suspend fun asignarRemoteIds(pares: Map<Long, Long>) { remoteIds += pares }
    var olvidadas: List<Long> = emptyList()
    override suspend fun olvidarRemoteIds(ids: List<Long>) { olvidadas = ids }
    override suspend fun incorporarDelServidor(remotas: List<MuestraDto>): Int { recibidas = remotas; return cambiosAlIncorporar }
    override suspend fun incorporarCatalogo(catalogo: CatalogoDto) { this.catalogo = catalogo }
}

private class MarcaFalsa(var valor: Long = 0) : MarcaSincronizacion {
    override fun leer() = valor
    override fun guardar(valor: Long) { this.valor = valor }
}

/** Pruebas funcionales del cliente Retrofit contra un servidor simulado (MockWebServer). */
class SincronizadorServidorTest {
    private lateinit var server: MockWebServer
    private var token: String? = "jwt-de-prueba"

    @BeforeEach fun preparar() { server = MockWebServer().also { it.start() } }
    @AfterEach fun cerrar() = server.shutdown()

    private fun api() = RetrofitProvider.aqua(server.url("/").toString()) { token }

    private fun resumen(id: Long, remoteId: Long? = null) = MuestraResumen(
        Muestra(id = id, centroId = 1, trenId = 1, lineaId = 1, usuarioId = 1, fechaHora = 1_700_000_000_000,
            tramo = "T1", profundidadM = 3.0, tallaMm = 42.5, cantidadIndividuos = 120, remoteId = remoteId),
        "Centro Norte", "Tren A", "Línea 1", "Ana", 0, 0
    )

    private fun json(cuerpo: String, codigo: Int = 200) =
        MockResponse().setResponseCode(codigo).setBody(cuerpo).addHeader("Content-Type", "application/json")

    private val catalogoVacio get() = json("""{"centros":[]}""")
    private val listaVacia get() = json("[]")

    @Test fun `sin configuracion no llama a la red`() = runTest {
        val r = SincronizadorServidor(null, StoreServidorFalso(listOf(resumen(1))), MarcaFalsa()).sincronizar()
        assertEquals(ResultadoSync.NoConfigurado, r)
        assertEquals(0, server.requestCount)
    }

    @Test fun `envia las muestras nuevas con Bearer y guarda los ids del servidor`() = runTest {
        server.enqueue(json("""[{"idLocal":1,"id":501,"accion":"creada"},{"idLocal":2,"id":502,"accion":"creada"}]"""))
        server.enqueue(catalogoVacio)
        server.enqueue(listaVacia)
        val store = StoreServidorFalso(listOf(resumen(1), resumen(2)))

        val r = SincronizadorServidor(api(), store, MarcaFalsa()).sincronizar()

        assertEquals(ResultadoSync.Completo(enviadas = 2, recibidas = 0, fallidas = 0), r)
        assertEquals(mapOf(1L to 501L, 2L to 502L), store.remoteIds)
        assertEquals(listOf(1L, 2L), store.marcadas)

        val envio = server.takeRequest()
        assertEquals("POST", envio.method)
        assertEquals("/api/muestras/sync", envio.path)
        assertEquals("Bearer jwt-de-prueba", envio.getHeader("Authorization"))
        val arreglo = JsonParser.parseString(envio.body.readUtf8()).asJsonArray
        assertEquals(2, arreglo.size())
        val primera = arreglo[0].asJsonObject
        assertEquals(1, primera["idLocal"].asInt)
        assertEquals("Centro Norte", primera["centro"].asString)
        assertEquals(120, primera["cantidadIndividuos"].asInt)
        assertEquals("PENDIENTE", primera["estado"].asString)
    }

    @Test fun `actualiza con PUT las muestras que ya existen en el servidor`() = runTest {
        server.enqueue(json("""{"id":900,"fechaHora":1,"centro":"C","tren":"T","linea":"L","tramo":"","cantidadIndividuos":120,"estado":"PENDIENTE"}"""))
        server.enqueue(catalogoVacio)
        server.enqueue(listaVacia)
        val store = StoreServidorFalso(listOf(resumen(7, remoteId = 900)))

        val r = SincronizadorServidor(api(), store, MarcaFalsa()).sincronizar()

        assertEquals(ResultadoSync.Completo(1, 0, 0), r)
        assertEquals(listOf(7L), store.marcadas)
        val req = server.takeRequest()
        assertEquals("PUT", req.method)
        assertEquals("/api/muestras/900", req.path)
    }

    @Test fun `un PUT rechazado con 403 cuenta como fallido y la muestra sigue pendiente`() = runTest {
        server.enqueue(json("""{"error":"No tienes permisos"}""", 403))
        server.enqueue(catalogoVacio)
        server.enqueue(listaVacia)
        val store = StoreServidorFalso(listOf(resumen(7, remoteId = 900)))

        val r = SincronizadorServidor(api(), store, MarcaFalsa()).sincronizar()

        assertEquals(ResultadoSync.Completo(0, 0, 1, 403), r)
        assertTrue(store.marcadas.isEmpty())
    }

    @Test fun `si el servidor ya no tiene la muestra (404) la reenvia como nueva`() = runTest {
        server.enqueue(json("""{"error":"Muestra no encontrada"}""", 404))
        server.enqueue(json("""[{"idLocal":7,"id":777,"accion":"creada"}]"""))
        server.enqueue(catalogoVacio)
        server.enqueue(listaVacia)
        val store = StoreServidorFalso(listOf(resumen(7, remoteId = 900)))

        val r = SincronizadorServidor(api(), store, MarcaFalsa()).sincronizar()

        assertEquals(ResultadoSync.Completo(1, 0, 0), r)
        assertEquals(listOf(7L), store.olvidadas)
        assertEquals(mapOf(7L to 777L), store.remoteIds)
        assertEquals("PUT", server.takeRequest().method)
        val reenvio = server.takeRequest()
        assertEquals("POST", reenvio.method)
        assertEquals("/api/muestras/sync", reenvio.path)
    }

    @Test fun `recibe el catalogo y las muestras nuevas y guarda la marca incremental`() = runTest {
        server.enqueue(json("""{"centros":[{"id":1,"nombre":"Centro Norte","trenes":[{"id":1,"nombre":"Tren A","lineas":[{"id":1,"nombre":"Línea 1"}]}]}]}"""))
        server.enqueue(json("""[{"id":10,"idLocal":3,"operadorRut":"222222222","operador":"Operario","fechaHora":1700000000000,
            "centro":"Centro Norte","tren":"Tren A","linea":"Línea 1","tramo":"T1","profundidadM":null,"tallaMm":40.0,
            "cantidadIndividuos":250,"estado":"APROBADA","observaciones":"","actualizadoEn":7000}]"""))
        val store = StoreServidorFalso(emptyList()).apply { cambiosAlIncorporar = 1 }
        val marca = MarcaFalsa(valor = 1234)

        val r = SincronizadorServidor(api(), store, marca).sincronizar()

        assertEquals(ResultadoSync.Completo(0, 1, 0), r)
        assertEquals("Centro Norte", store.catalogo!!.centros.single().nombre)
        assertEquals(1, store.catalogo!!.centros[0].trenes[0].lineas.size)
        assertEquals(250, store.recibidas.single().cantidadIndividuos)
        assertNull(store.recibidas.single().profundidadM)
        assertEquals(7000L, marca.valor)

        server.takeRequest() // catálogo
        val listado = server.takeRequest()
        assertEquals("/api/muestras?modificadasDesde=1234&limit=500", listado.path)
    }

    @Test fun `si no hay nada que enviar ni recibir devuelve SinPendientes`() = runTest {
        server.enqueue(catalogoVacio)
        server.enqueue(listaVacia)
        val r = SincronizadorServidor(api(), StoreServidorFalso(emptyList()), MarcaFalsa()).sincronizar()
        assertEquals(ResultadoSync.SinPendientes, r)
    }

    @Test fun `un error 500 al enviar no marca nada como sincronizado`() = runTest {
        server.enqueue(json("""{"error":"Error interno del servidor"}""", 500))
        val store = StoreServidorFalso(listOf(resumen(1)))
        val r = SincronizadorServidor(api(), store, MarcaFalsa()).sincronizar()
        assertTrue(r is ResultadoSync.Error && r.mensaje.contains("500"))
        assertTrue(store.marcadas.isEmpty())
        assertTrue(store.remoteIds.isEmpty())
    }

    @Test fun `un 401 pide iniciar sesion de nuevo`() = runTest {
        server.enqueue(json("""{"error":"Token ausente, inválido o expirado"}""", 401))
        val r = SincronizadorServidor(api(), StoreServidorFalso(listOf(resumen(1))), MarcaFalsa()).sincronizar()
        assertTrue(r is ResultadoSync.Error && r.mensaje.contains("sesión"))
    }

    @Test fun `si el servidor esta caido informa falta de conexion y conserva los pendientes`() = runTest {
        val api = api()
        server.shutdown()
        val store = StoreServidorFalso(listOf(resumen(1)))
        val r = SincronizadorServidor(api, store, MarcaFalsa()).sincronizar()
        assertTrue(r is ResultadoSync.Error && r.mensaje.startsWith("Sin conexión"))
        assertTrue(store.marcadas.isEmpty())
    }

    @Test fun `sin token no se agrega la cabecera Authorization`() = runTest {
        token = null
        server.enqueue(catalogoVacio)
        server.enqueue(listaVacia)
        SincronizadorServidor(api(), StoreServidorFalso(emptyList()), MarcaFalsa()).sincronizar()
        assertNull(server.takeRequest().getHeader("Authorization"))
    }
}

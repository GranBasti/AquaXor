package cl.aquaxor.app.data.network

import com.google.gson.JsonParser
import kotlinx.coroutines.test.runTest
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test

class AuthRemotoTest {
    private lateinit var server: MockWebServer

    @BeforeEach fun preparar() { server = MockWebServer().also { it.start() } }
    @AfterEach fun cerrar() = server.shutdown()

    private fun auth() = AuthRemoto(RetrofitProvider.aqua(server.url("/").toString()) { null })
    private fun json(cuerpo: String, codigo: Int) =
        MockResponse().setResponseCode(codigo).setBody(cuerpo).addHeader("Content-Type", "application/json")

    @Test fun `sin URL configurada no usa la red`() = runTest {
        assertEquals(ResultadoLoginRemoto.NoConfigurado, AuthRemoto(null).login("111111111", "admin123"))
        assertEquals(0, server.requestCount)
    }

    @Test fun `login correcto devuelve token y usuario, y envia rut y password por POST`() = runTest {
        server.enqueue(json("""{"token":"abc.def.ghi","usuario":{"id":2,"rut":"222222222","nombre":"Operario Demo","rol":"OPERADOR","activo":true}}""", 200))
        val r = auth().login("222222222", "oper123")

        assertTrue(r is ResultadoLoginRemoto.Exito)
        r as ResultadoLoginRemoto.Exito
        assertEquals("abc.def.ghi", r.token)
        assertEquals("OPERADOR", r.usuario.rol)

        val req = server.takeRequest()
        assertEquals("POST", req.method)
        assertEquals("/api/auth/login", req.path)
        val cuerpo = JsonParser.parseString(req.body.readUtf8()).asJsonObject
        assertEquals("222222222", cuerpo["rut"].asString)
        assertEquals("oper123", cuerpo["password"].asString)
    }

    @Test fun `credenciales invalidas devuelven Rechazado`() = runTest {
        server.enqueue(json("""{"error":"Credenciales inválidas"}""", 401))
        assertEquals(ResultadoLoginRemoto.Rechazado, auth().login("111111111", "mala"))
    }

    @Test fun `un error 500 se trata como servicio no disponible`() = runTest {
        server.enqueue(json("""{"error":"Error interno del servidor"}""", 500))
        assertTrue(auth().login("111111111", "admin123") is ResultadoLoginRemoto.SinServicio)
    }

    @Test fun `servidor caido devuelve SinServicio para poder entrar sin conexion`() = runTest {
        val a = auth()
        server.shutdown()
        assertTrue(a.login("111111111", "admin123") is ResultadoLoginRemoto.SinServicio)
    }
}

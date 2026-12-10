package cl.aquaxor.app.viewmodel

import cl.aquaxor.app.data.MessageBus
import cl.aquaxor.app.data.SessionManager
import cl.aquaxor.app.data.network.AquaApi
import cl.aquaxor.app.data.network.AuthRemoto
import cl.aquaxor.app.data.network.CatalogoDto
import cl.aquaxor.app.data.network.ConnectivityObserver
import cl.aquaxor.app.data.network.AckSync
import cl.aquaxor.app.data.network.LoginRequest
import cl.aquaxor.app.data.network.LoginResponse
import cl.aquaxor.app.data.network.MuestraDto
import cl.aquaxor.app.data.network.UsuarioDto
import cl.aquaxor.app.data.repository.AquaRepository
import cl.aquaxor.app.model.Rol
import cl.aquaxor.app.model.Usuario
import io.mockk.coEvery
import io.mockk.coVerify
import io.mockk.every
import io.mockk.mockk
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.setMain
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import okhttp3.ResponseBody.Companion.toResponseBody
import retrofit2.Response

@OptIn(ExperimentalCoroutinesApi::class)
class SessionViewModelTest {
    @BeforeEach fun antes() = Dispatchers.setMain(UnconfinedTestDispatcher())
    @AfterEach fun despues() = Dispatchers.resetMain()

    /** API de autenticación falsa: devuelve lo que se le indique en `respuesta`. */
    private class ApiFalsa(val respuesta: () -> Response<LoginResponse>) : AquaApi {
        override suspend fun login(body: LoginRequest) = respuesta()
        override suspend fun catalogo(): Response<CatalogoDto> = error("no se usa")
        override suspend fun listar(modificadasDesde: Long, limite: Int): Response<List<MuestraDto>> = error("no se usa")
        override suspend fun sincronizar(lote: List<MuestraDto>): Response<List<AckSync>> = error("no se usa")
        override suspend fun actualizar(id: Long, muestra: MuestraDto): Response<MuestraDto> = error("no se usa")
    }

    private val usuarioLocal = Usuario(id = 9, rut = "111111111", nombre = "Admin Local", passwordHash = "x", rol = Rol.ADMINISTRADOR)
    private val repo = mockk<AquaRepository>()
    private val session = SessionManager()
    private val mensajes = MessageBus()

    private fun vm(auth: AuthRemoto): SessionViewModel {
        val conexion = mockk<ConnectivityObserver>()
        every { conexion.isOnline } returns MutableStateFlow(true)
        return SessionViewModel(repo, session, conexion, mensajes, auth).also {
            it.onRutChange("111111111")
            it.onPasswordChange("admin123")
        }
    }

    @Test fun `login en el servidor guarda el token y registra al usuario en Room`() = runTest {
        val dto = UsuarioDto(1, "111111111", "Admin AquaXor", "ADMINISTRADOR")
        coEvery { repo.registrarUsuarioRemoto(dto, "admin123") } returns usuarioLocal
        val auth = AuthRemoto(ApiFalsa { Response.success(LoginResponse("jwt-123", dto)) })
        var entro = false

        vm(auth).login { entro = true }

        assertTrue(entro)
        assertEquals("jwt-123", session.token)
        assertEquals(usuarioLocal, session.usuario.value)
        coVerify(exactly = 0) { repo.login(any(), any()) }
    }

    @Test fun `credenciales rechazadas por el servidor no abren sesion ni usan el acceso local`() = runTest {
        val auth = AuthRemoto(ApiFalsa { Response.error(401, "".toResponseBody(null)) })
        val modelo = vm(auth)
        var entro = false

        modelo.login { entro = true }

        assertFalse(entro)
        assertEquals("Credenciales inválidas", modelo.ui.value.error)
        assertNull(session.usuario.value)
        coVerify(exactly = 0) { repo.login(any(), any()) }
    }

    @Test fun `si el servidor no responde se usa el acceso local sin conexion`() = runTest {
        coEvery { repo.login("111111111", "admin123") } returns usuarioLocal
        val auth = AuthRemoto(ApiFalsa { throw java.io.IOException("sin red") })
        var entro = false

        vm(auth).login { entro = true }

        assertTrue(entro)
        assertNull(session.token)
        assertEquals(usuarioLocal, session.usuario.value)
    }

    @Test fun `sin URL configurada solo existe el acceso local`() = runTest {
        coEvery { repo.login("111111111", "admin123") } returns usuarioLocal
        var entro = false
        vm(AuthRemoto(null)).login { entro = true }
        assertTrue(entro)
    }

    @Test fun `un RUT invalido se rechaza antes de llamar a cualquier servicio`() = runTest {
        val modelo = vm(AuthRemoto(null))
        modelo.onRutChange("123")
        modelo.login { }
        assertTrue(modelo.ui.value.error!!.contains("RUT"))
        coVerify(exactly = 0) { repo.login(any(), any()) }
    }

    @Test fun `cerrar sesion borra el token`() = runTest {
        session.iniciar(usuarioLocal, "jwt")
        session.cerrar()
        assertNull(session.token)
        assertNull(session.usuario.value)
    }
}

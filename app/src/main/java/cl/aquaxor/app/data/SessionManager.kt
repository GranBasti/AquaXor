package cl.aquaxor.app.data

import cl.aquaxor.app.model.Usuario
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/** Usuario con sesión iniciada (compartido por todos los ViewModels). */
class SessionManager {
    private val _usuario = MutableStateFlow<Usuario?>(null)
    val usuario: StateFlow<Usuario?> = _usuario.asStateFlow()

    /** Token JWT del servidor (null si se entró sin conexión). Lo usa el interceptor de Retrofit. */
    @Volatile
    var token: String? = null

    fun iniciar(usuario: Usuario, token: String? = null) {
        _usuario.value = usuario
        this.token = token
    }

    fun cerrar() {
        _usuario.value = null
        token = null
    }
}

package cl.aquaxor.app

import android.content.Context
import cl.aquaxor.app.data.MessageBus
import cl.aquaxor.app.data.SessionManager
import cl.aquaxor.app.data.local.AquaDatabase
import cl.aquaxor.app.data.network.AuthRemoto
import cl.aquaxor.app.data.network.ConnectivityObserver
import cl.aquaxor.app.data.network.MarcaSincronizacion
import cl.aquaxor.app.data.network.Sincronizador
import cl.aquaxor.app.data.network.SincronizadorServidor
import cl.aquaxor.app.data.network.RetrofitProvider
import cl.aquaxor.app.data.network.SincronizadorInsForge
import cl.aquaxor.app.data.network.WeatherRepository
import cl.aquaxor.app.data.repository.AquaRepository
import cl.aquaxor.app.data.storage.FileStorage
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob

/** Inyección de dependencias manual (suficiente para este MVP). */
class AppContainer(context: Context) {
    val appScope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    private val database = AquaDatabase.crear(context)

    val repository = AquaRepository(database)
    val storage = FileStorage(context)
    val connectivity = ConnectivityObserver(context, appScope)
    val session = SessionManager()
    val messages = MessageBus()

    /** Clima: Retrofit + Open-Meteo. */
    val weather = WeatherRepository(RetrofitProvider.weather())

    /** Microservicios propios (API Gateway). Si AQUAXOR_API_URL está vacío, la app trabaja solo en local. */
    private val aquaApi = BuildConfig.AQUAXOR_API_URL.takeIf { it.isNotBlank() }
        ?.let { RetrofitProvider.aqua(it) { session.token } }
    val authRemoto = AuthRemoto(aquaApi)

    private val prefs = context.applicationContext.getSharedPreferences("aquaxor_sync", Context.MODE_PRIVATE)
    private val marcaSync = object : MarcaSincronizacion {
        override fun leer() = prefs.getLong("ultima_marca", 0L)
        override fun guardar(valor: Long) { prefs.edit().putLong("ultima_marca", valor).apply() }
    }

    /** Backend InsForge (opcional, alternativo): si no hay URL/clave en gradle.properties, queda en null. */
    private val sincronizadorInsForge = SincronizadorInsForge(
        api = if (BuildConfig.INSFORGE_URL.isNotBlank() && BuildConfig.INSFORGE_KEY.isNotBlank())
            RetrofitProvider.insForge(BuildConfig.INSFORGE_URL, BuildConfig.INSFORGE_KEY) else null,
        store = repository
    )

    /** Prioridad: microservicios propios; si no están configurados, InsForge. */
    val sincronizador: Sincronizador =
        if (aquaApi != null) SincronizadorServidor(aquaApi, repository, marcaSync) else sincronizadorInsForge
}

package cl.aquaxor.app.data.network

import cl.aquaxor.app.model.EstadoRevision
import cl.aquaxor.app.model.Muestra
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Test

class FusionMuestrasTest {
    private val local = Muestra(
        id = 4, centroId = 1, trenId = 1, lineaId = 1, usuarioId = 1, fechaHora = 1000, tramo = "T1",
        profundidadM = 3.0, tallaMm = 40.0, cantidadIndividuos = 100, sincronizada = true, remoteId = 55
    )
    private val remota = MuestraDto(
        id = 55, fechaHora = 1000, centro = "C", tren = "T", linea = "L", tramo = "T1",
        profundidadM = 3.0, tallaMm = 40.0, cantidadIndividuos = 100, estado = "PENDIENTE"
    )

    @Test fun `si no hay diferencias no se toca la muestra`() = assertNull(FusionMuestras.combinar(local, remota))

    @Test fun `el servidor gana cuando la copia local esta sincronizada`() {
        val r = FusionMuestras.combinar(local, remota.copy(estado = "APROBADA", cantidadIndividuos = 130, observaciones = "revisada"))!!
        assertEquals(EstadoRevision.APROBADA, r.estado)
        assertEquals(130, r.cantidadIndividuos)
        assertEquals("revisada", r.observaciones)
        assertEquals(4L, r.id)
        assertEquals(55L, r.remoteId)
        assertEquals(true, r.sincronizada)
    }

    @Test fun `los cambios locales pendientes no se pisan`() {
        assertNull(FusionMuestras.combinar(local.copy(sincronizada = false), remota.copy(cantidadIndividuos = 999)))
    }

    @Test fun `un estado desconocido del servidor se interpreta como PENDIENTE`() {
        assertEquals(EstadoRevision.PENDIENTE, "RARO".aEstadoRevision())
        assertEquals(EstadoRevision.OBSERVADA, "OBSERVADA".aEstadoRevision())
    }
}

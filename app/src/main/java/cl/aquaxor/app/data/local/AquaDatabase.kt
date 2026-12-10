package cl.aquaxor.app.data.local

import android.content.Context
import androidx.room.Database
import androidx.room.Room
import androidx.room.RoomDatabase
import androidx.room.migration.Migration
import androidx.sqlite.db.SupportSQLiteDatabase
import cl.aquaxor.app.model.Adjunto
import cl.aquaxor.app.model.Centro
import cl.aquaxor.app.model.Linea
import cl.aquaxor.app.model.Muestra
import cl.aquaxor.app.model.Tren
import cl.aquaxor.app.model.Usuario

@Database(
    entities = [Usuario::class, Centro::class, Tren::class, Linea::class, Muestra::class, Adjunto::class],
    version = 2,
    exportSchema = false
)
abstract class AquaDatabase : RoomDatabase() {
    abstract fun usuarioDao(): UsuarioDao
    abstract fun catalogoDao(): CatalogoDao
    abstract fun muestraDao(): MuestraDao
    abstract fun adjuntoDao(): AdjuntoDao

    companion object {
        /** v1 -> v2: la muestra recuerda el id que le asignó el microservicio. */
        val MIGRACION_1_2 = object : Migration(1, 2) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL("ALTER TABLE muestras ADD COLUMN remoteId INTEGER")
            }
        }

        fun crear(context: Context): AquaDatabase =
            Room.databaseBuilder(context.applicationContext, AquaDatabase::class.java, "aquaxor.db")
                .addMigrations(MIGRACION_1_2)
                .build()
    }
}

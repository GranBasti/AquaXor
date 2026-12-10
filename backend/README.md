# AquaXor · Microservicios (backend)

Backend de la app móvil AquaXor. Node.js 22 + Express + SQLite (módulo `node:sqlite`, sin compilar nada).

```
 App Android ──Retrofit──▶  API Gateway :4000
                              ├─ /api/auth, /api/usuarios ─▶ auth-service      :4001  (auth.db)
                              ├─ /api/catalogo ───────────▶ catalogo-service  :4002  (catalogo.db)
                              └─ /api/muestras ───────────▶ muestras-service  :4003  (muestras.db)
```

Cada microservicio tiene **su propia base de datos** SQLite (se crea sola en `backend/data/` con datos de demostración).
La autenticación usa **JWT (HS256)**: el login lo entrega `auth-service` y los otros servicios lo validan con el mismo secreto.

## Cómo ejecutarlo

Requisitos: **Node.js 22.5 o superior** (`node -v`).

```bash
cd backend
npm install
npm start          # levanta los 4 procesos; gateway en http://localhost:4000
npm test           # 37 pruebas automáticas (node:test)
```

Con Docker: `docker compose up --build`.

Variables opcionales: `JWT_SECRET` (cámbialo en producción), `DB_DIR` (carpeta de las bases), `AUTH_PORT`, `CATALOGO_PORT`, `MUESTRAS_PORT`, `PORT` (gateway).

Verifica que funciona: abre http://localhost:4000/health → `{"servicio":"gateway","estado":"ok",...}`.
Para probar los endpoints a mano usa `aquaxor.http` (extensión REST Client de VS Code).

## Endpoints (todos por el gateway, prefijo `/api`)

| Método | Ruta | Rol | Descripción |
|---|---|---|---|
| POST | `/auth/login` | público | `{rut, password}` → `{token, usuario}` |
| GET | `/auth/me` | autenticado | Datos del usuario del token |
| GET/POST | `/usuarios` | ADMINISTRADOR | Listar / crear usuarios |
| PUT/DELETE | `/usuarios/:id` | ADMINISTRADOR | Editar (rol, activo, clave) / eliminar |
| GET | `/catalogo` | autenticado | Árbol centro → tren → línea |
| GET/POST | `/catalogo/{centros,trenes,lineas}` | GET: todos · POST: ADMIN | Listar / crear |
| PUT/DELETE | `/catalogo/{centros,trenes,lineas}/:id` | ADMINISTRADOR | Renombrar / eliminar (409 si tiene hijos) |
| GET | `/muestras` | autenticado | Filtros `estado`, `centro`, `desde`, `modificadasDesde`, `limit` |
| GET | `/muestras/resumen` | autenticado | Total, por estado, individuos hoy, promedio |
| GET | `/muestras/:id` | autenticado | Detalle |
| POST | `/muestras` | ADMIN, OPERADOR | Crear una muestra |
| **POST** | **`/muestras/sync`** | ADMIN, OPERADOR | **Lote idempotente** (crea o actualiza por operador + `idLocal`) |
| PUT | `/muestras/:id` | ADMIN, OPERADOR* | Actualizar (*el operador solo las suyas) |
| PATCH | `/muestras/:id/estado` | autenticado | Cambiar estado de revisión |
| DELETE | `/muestras/:id` | ADMINISTRADOR | Eliminar |

Errores: JSON `{"error": "mensaje"}` con 400 (validación), 401 (sin/mal token), 403 (sin permiso), 404, 409 (duplicado), 502 (servicio caído, desde el gateway).

Usuarios de demostración: `111111111 / admin123` (Administrador), `222222222 / oper123` (Operador), `333333333 / analista123` (Analista).

## Estructura

```
backend/
├─ shared/            jwt.js, db.js, http.js (app base, auth, errores), rut.js
├─ auth-service/      app.js (rutas) · server.js (arranque)
├─ catalogo-service/
├─ muestras-service/
├─ gateway/           proxy hacia los servicios + /health agregado
├─ test/              pruebas de integración y unitarias (node:test)
├─ Dockerfile · docker-compose.yml · aquaxor.http · start-all.js
```

## Copia a InsForge (opcional)

El microservicio de muestras puede copiar a InsForge cada muestra **nueva** que reciba (las ediciones posteriores no se duplican; quedan en el microservicio).
1. Crea la tabla con `docs/insforge_schema.sql` (en el SQL editor de InsForge) y permite insertar con la clave anónima.
2. Lo más simple: copia `.env.example` como `.env` en la carpeta `backend`, escribe tu URL y clave, y ejecuta `npm start` (se lee solo). Alternativa con variables de entorno:
   - Windows (PowerShell): `$env:INSFORGE_URL="https://tu-app.insforge.app"; $env:INSFORGE_KEY="tu-clave"; npm start`
   - Docker: define `INSFORGE_URL` e `INSFORGE_KEY` en un archivo `.env` junto a `docker-compose.yml`.
3. Al iniciar, la consola muestra `copia a InsForge: activada`. Si InsForge falla, el error se registra en consola y la muestra igual queda guardada.
La columna `id_local` de InsForge contiene el id de la muestra en el servidor (único entre operadores).

**Muestras que ya existían:** si el microservicio ya tenía muestras antes de activar la copia, ejecuta una sola vez `npm run copiar-insforge` para enviarlas todas a InsForge (ejecutarlo dos veces las duplica).
Las muestras que estaban solo en el celular se envían al sincronizar: la app ahora reenvía también las que nunca llegaron al servidor.

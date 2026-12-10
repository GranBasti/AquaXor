'use strict';
const { abrirDb, rutaDb } = require('../shared/db');
const { arrancar } = require('../shared/http');
const { crearCatalogoApp } = require('./app');

arrancar(crearCatalogoApp(abrirDb(rutaDb('catalogo'))), Number(process.env.CATALOGO_PORT || 4002), 'catalogo');

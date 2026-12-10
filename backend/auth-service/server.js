'use strict';
const { abrirDb, rutaDb } = require('../shared/db');
const { arrancar } = require('../shared/http');
const { crearAuthApp } = require('./app');

arrancar(crearAuthApp(abrirDb(rutaDb('auth'))), Number(process.env.AUTH_PORT || 4001), 'auth');

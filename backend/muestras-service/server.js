'use strict';
const fs = require('node:fs');
const path = require('node:path');
const envFile = path.join(__dirname, '..', '.env');
if (fs.existsSync(envFile)) process.loadEnvFile(envFile);
const { abrirDb, rutaDb } = require('../shared/db');
const { arrancar } = require('../shared/http');
const { crearMuestrasApp } = require('./app');
const { crearEspejoInsForge } = require('./insforge');

const espejo = crearEspejoInsForge({ url: process.env.INSFORGE_URL, key: process.env.INSFORGE_KEY });
console.log(`[muestras] copia a InsForge: ${espejo ? 'activada' : 'desactivada (sin INSFORGE_URL/INSFORGE_KEY)'}`);
arrancar(crearMuestrasApp(abrirDb(rutaDb('muestras')), {}, espejo), Number(process.env.MUESTRAS_PORT || 4003), 'muestras');

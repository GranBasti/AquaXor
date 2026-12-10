'use strict';
// Levanta los 4 procesos con un solo comando: npm start
const { spawn } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');

// Lee backend/.env (INSFORGE_URL, INSFORGE_KEY, JWT_SECRET...) y lo hereda a los servicios.
const archivoEnv = path.join(__dirname, '.env');
if (fs.existsSync(archivoEnv)) process.loadEnvFile(archivoEnv);

const servicios = ['auth-service', 'catalogo-service', 'muestras-service', 'gateway'];
const hijos = servicios.map((s) => spawn(process.execPath, ['--no-warnings', path.join(__dirname, s, 'server.js')], { stdio: 'inherit' }));
const cerrar = () => hijos.forEach((h) => h.kill());
process.on('SIGINT', cerrar);
process.on('SIGTERM', cerrar);
hijos.forEach((h) => h.on('exit', (c) => { if (c) { console.error('Un servicio terminó con error; cerrando.'); cerrar(); process.exit(c); } }));
console.log('AquaXor backend: gateway en http://localhost:4000 (health: /health)');

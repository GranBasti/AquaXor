'use strict';
const { arrancar } = require('../shared/http');
const { crearGateway } = require('./app');

arrancar(crearGateway({
  auth: process.env.AUTH_URL || 'http://localhost:4001',
  catalogo: process.env.CATALOGO_URL || 'http://localhost:4002',
  muestras: process.env.MUESTRAS_URL || 'http://localhost:4003'
}), Number(process.env.PORT || 4000), 'gateway');

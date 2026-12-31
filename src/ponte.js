'use strict';
// Única ligação entre a página e o programa. A página não enxerga Node, arquivos nem rede.
const { contextBridge, ipcRenderer } = require('electron');

const chamar = nome => (...argumentos) => ipcRenderer.invoke('painel:' + nome, ...argumentos);

contextBridge.exposeInMainWorld('painel', {
  inicio: chamar('inicio'),
  entrar: chamar('entrar'),
  exemplo: chamar('exemplo'),
  sair: chamar('sair'),
  pedir: chamar('pedir'),
  abrir: chamar('abrir'),
});

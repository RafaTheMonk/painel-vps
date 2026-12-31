'use strict';
const { app, BrowserWindow, Menu, ipcMain, net, safeStorage, session, shell } = require('electron');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { criarApi } = require('./api');
const { criarAcoes } = require('./acoes');
const { criarCofre } = require('./cofre');
const servicos = require('./servicos');
const exemplo = require('./exemplo');

const PAGINA = path.join(__dirname, '..', 'web', 'index.html');
const ENDERECO = pathToFileURL(PAGINA).href;

let janela = null;

function atender(acoes) {
  for (const [nome, funcao] of Object.entries(acoes)) {
    ipcMain.handle('painel:' + nome, (evento, ...argumentos) => evento.senderFrame?.url === ENDERECO
      ? funcao(...argumentos)
      : { erro: 'pedido', mensagem: 'Origem não aceita.' });
  }
}

function abrirJanela() {
  janela = new BrowserWindow({
    width: 1240, height: 900, minWidth: 380, minHeight: 480,
    title: 'Painel VPS',
    icon: path.join(__dirname, '..', 'icone', 'painel-vps.png'),
    show: false,
    webPreferences: { preload: path.join(__dirname, 'ponte.js'), contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  janela.once('ready-to-show', () => janela.show());
  janela.on('closed', () => { janela = null; });
  janela.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  janela.webContents.on('will-navigate', e => e.preventDefault());
  janela.loadFile(PAGINA);
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!janela) return;
    if (janela.isMinimized()) janela.restore();
    janela.focus();
  });
  app.on('window-all-closed', () => app.quit());
  app.whenReady().then(() => {
    session.defaultSession.setPermissionRequestHandler((_, __, responder) => responder(false));
    // Sem barra de menu, mas com os atalhos de copiar, colar, recarregar e zoom.
    Menu.setApplicationMenu(Menu.buildFromTemplate([{ role: 'editMenu' }, { label: 'Ver', submenu: [
      { role: 'reload' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { role: 'resetZoom' }, { role: 'togglefullscreen' }] }]));
    atender(criarAcoes({
      clientes: servicos.map(servico => ({ servico, real: criarApi({ servico, buscar: net.fetch }), ficticia: exemplo(servico) })),
      versao: app.getVersion(),
      cofre: criarCofre({ safeStorage, pasta: app.getPath('userData') }),
      abrirLink: endereco => shell.openExternal(endereco),
    }));
    abrirJanela();
    janela.setMenuBarVisibility(false);
  });
}

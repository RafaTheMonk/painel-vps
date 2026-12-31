'use strict';
const { app, BrowserWindow, Menu, ipcMain, net, safeStorage, session, shell } = require('electron');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { criarApi, Falha } = require('./api');
const { criarCofre } = require('./cofre');
const exemplo = require('./exemplo');

const PAGINA = path.join(__dirname, '..', 'web', 'index.html');
const ENDERECO = pathToFileURL(PAGINA).href;
// Únicos endereços que o painel abre no navegador.
const LINKS = {
  token: 'https://hpanel.hostinger.com/profile/api',
  projeto: 'https://github.com/RafaTheMonk/painel-vps',
};

let janela = null;
let cofre = null;
let real = null;
let ficticia = null;
let modo = 'fora'; // fora, token ou exemplo

const erro = e => e instanceof Falha
  ? { erro: e.codigo, mensagem: e.message }
  : { erro: 'interno', mensagem: 'O painel teve um problema. Feche e abra de novo.' };

// Toda resposta à página é um objeto simples. O token entra por aqui e nunca volta.
const acoes = {
  async inicio() {
    const podeLembrar = await cofre.disponivel();
    if (modo === 'fora') {
      const token = await cofre.ler();
      if (token) {
        real.definirToken(token);
        modo = 'token';
      }
    }
    return { modo, podeLembrar, versao: app.getVersion() };
  },

  async entrar(texto, lembrar) {
    const token = typeof texto === 'string' ? texto.trim() : '';
    if (!/^[\x21-\x7e]{16,4096}$/.test(token)) {
      throw new Falha('token_invalido', 'Isso não parece um token. Copie de novo, inteiro e sem espaços.');
    }
    real.definirToken(token);
    try {
      await real.pedir('maquinas');
    } catch (e) {
      real.definirToken(null);
      throw e;
    }
    modo = 'token';
    if (lembrar === true) return { guardado: await cofre.guardar(token) };
    await cofre.apagar();
    return { guardado: false };
  },

  async exemplo() {
    modo = 'exemplo';
    return {};
  },

  // Sair do exemplo não mexe no token guardado. Sair do painel de verdade apaga.
  async sair() {
    if (modo === 'token') await cofre.apagar();
    real.definirToken(null);
    modo = 'fora';
    return {};
  },

  async pedir(rota, opcoes) {
    if (modo === 'fora') throw new Falha('sem_token', 'Informe o token da Hostinger.');
    const { id, periodo } = opcoes ?? {};
    return (modo === 'exemplo' ? ficticia : real).pedir(rota, { id, periodo });
  },

  async abrir(nome) {
    if (Object.hasOwn(LINKS, nome)) await shell.openExternal(LINKS[nome]);
    return {};
  },
};

for (const [nome, funcao] of Object.entries(acoes)) {
  ipcMain.handle('painel:' + nome, async (evento, ...argumentos) => {
    if (evento.senderFrame?.url !== ENDERECO) return { erro: 'pedido', mensagem: 'Origem não aceita.' };
    try {
      return await funcao(...argumentos);
    } catch (e) {
      return erro(e);
    }
  });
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
    cofre = criarCofre({ safeStorage, pasta: app.getPath('userData') });
    real = criarApi({ buscar: net.fetch });
    ficticia = criarApi({ buscar: exemplo });
    ficticia.definirToken('exemplo');
    abrirJanela();
    janela.setMenuBarVisibility(false);
  });
}

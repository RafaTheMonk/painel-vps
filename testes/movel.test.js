'use strict';
// Roda o celular.js de verdade, com cascas de mentira do Android e do iPhone.
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');

const TOKEN = 'token-de-teste-1234567890';
const VPS = JSON.stringify([{ id: 7, hostname: 'quitanda-da-ladeira', ipv4: [] }]);

async function abrir(sistema, { guardado = {}, resposta = { status: 200, corpo: VPS } } = {}) {
  const { juntar } = await import('../movel/montar.mjs');
  const e = { tokens: {}, guardado: { ...guardado }, chamadas: [] };
  const atender = (nome, valor) => {
    e.chamadas.push([nome, valor]);
    if (nome === 'token') { const [servico, token] = valor.split(' '); e.tokens[servico] = token; return true; }
    if (nome === 'ler') { e.tokens[valor] = e.guardado[valor] ?? ''; return !!e.guardado[valor]; }
    if (nome === 'guardar') { e.guardado[valor] = e.tokens[valor]; return true; }
    if (nome === 'apagar') { delete e.guardado[valor]; return true; }
    if (nome === 'buscar') return resposta;
    return true;
  };
  const window = {};
  if (sistema === 'iphone') window.webkit = { messageHandlers: { painel: { postMessage: async m => atender(m.nome, m.valor) } } };
  else window.PainelAndroid = { chamar: (id, nome, valor) => { const r = atender(nome, valor); setImmediate(() => window.painelResposta(id, r)); } };
  vm.runInNewContext(await juntar(), { window, Headers, URL, AbortSignal, Date, Math, console });
  return { painel: window.painel, e };
}
const igual = (a, b) => assert.deepEqual(JSON.parse(JSON.stringify(a)), b);

for (const sistema of ['android', 'iphone']) {
  test(sistema + ': entra e pede só o endereço, sem o token na página', async () => {
    const { painel, e } = await abrir(sistema);
    const inicio = await painel.inicio();
    igual([inicio.modo, inicio.podeLembrar, inicio.versao], ['fora', true, require('../package.json').version]);
    assert.equal((await painel.entrar('hostinger', TOKEN, true)).guardado, true);
    assert.deepEqual(e.guardado, { hostinger: TOKEN });
    const r = await painel.pedir('maquinas');
    assert.equal(r.dados[0].nome, 'quitanda-da-ladeira');
    igual(e.chamadas.filter(c => c[0] === 'buscar'), [['buscar', 'https://developers.hostinger.com/api/vps/v1/virtual-machines']]);
    assert.equal(e.chamadas.filter(c => c[1].includes(TOKEN)).length, 1, 'o token passa uma vez só, na entrada');
  });

  test(sistema + ': token guardado abre o painel sem passar pela página', async () => {
    const { painel, e } = await abrir(sistema, { guardado: { hostinger: TOKEN } });
    assert.equal((await painel.inicio()).modo, 'token');
    assert.equal((await painel.pedir('maquinas')).dados.length, 1);
    assert.equal(e.tokens.hostinger, TOKEN);
    assert.ok(!e.chamadas.some(c => c[1].includes(TOKEN)));
    await painel.sair('hostinger');
    assert.deepEqual(e.guardado, {});
    assert.equal(e.tokens.hostinger, '');
  });

  test(sistema + ': recusa, bloqueio, desvio e falta de rede viram mensagens próprias', async () => {
    for (const [resposta, erro] of [
      [{ status: 401, corpo: '{}' }, 'token_recusado'],
      [{ status: 429, corpo: '{"message":"Too many failed authentication attempts"}', espera: '2500' }, 'bloqueado'],
      [{ status: 302, corpo: '' }, 'rede'],
      [{ status: 0 }, 'rede'],
    ]) {
      const { painel, e } = await abrir(sistema, { resposta });
      const r = await painel.entrar('hostinger', TOKEN, true);
      assert.equal(r.erro, erro);
      if (erro === 'bloqueado') assert.match(r.mensagem, /42 minutos/);
      assert.deepEqual(e.guardado, {});
      assert.equal(e.tokens.hostinger, '');
    }
  });
}

test('modo de exemplo não chama a casca', async () => {
  const { painel, e } = await abrir('android');
  await painel.exemplo();
  assert.equal((await painel.pedir('maquinas')).dados[0].nome, 'loja.exemplo');
  assert.equal((await painel.pedir('metricas', { servico: 'hostinger', id: 1, periodo: 'weekly' })).dados.length, 167);
  igual(e.chamadas, []);
});

// A casca só aceita os endereços que conhece. Se o painel pedir um caminho novo, estas formas têm que mudar junto.
test('todo endereço que o painel pede cabe na lista da casca do Android e do iPhone', async () => {
  const fs = require('node:fs'), path = require('node:path');
  const { criarApi } = require('../src/api');
  const exemplo = require('../src/exemplo');
  const pedidos = [];
  for (const servico of require('../src/servicos')) {
    const respostas = exemplo.responder(servico);
    const api = criarApi({ servico, buscar: async endereco => { pedidos.push(endereco); return respostas(endereco); } });
    api.definirToken('exemplo');
    await api.pedir('maquinas');
    for (const rota of servico.listas) await api.pedir(rota, { id: 1 });
    for (const periodo of servico.periodos) await api.pedir('metricas', { id: 1, periodo });
  }
  const ler = arquivo => fs.readFileSync(path.join(__dirname, '..', arquivo), 'utf8').replaceAll('\\\\', '\\');
  const formas = {
    android: [...ler('android/app/src/main/java/com/britossoftware/painelvps/Ponte.java').matchAll(/new Servico\("(.+?)", "(.+?)"\)/g)],
    iphone: [...ler('ios/PainelVPS/Ponte.swift').matchAll(/Servico\(servidor: "(.+?)",\s+caminho: "\\A(.+?)\\z"\)/g)],
  };
  assert.ok(pedidos.length > 20);
  for (const [sistema, lista] of Object.entries(formas)) {
    const aceita = endereco => lista.some(([, servidor, caminho]) =>
      endereco.startsWith(servidor) && !endereco.includes('..') && new RegExp(`^(?:${caminho})$`).test(endereco.slice(servidor.length)));
    assert.equal(lista.length, 2, sistema);
    for (const p of pedidos) assert.ok(aceita(p), `${sistema} barra ${p}`);
    for (const ruim of ['https://api.digitalocean.com/v2/account', 'https://api.digitalocean.com/v2/droplets/../account', 'https://api.digitalocean.com/v2/monitoring/alerts',
      'https://api.digitalocean.com.exemplo.invalid/v2/droplets', 'https://api.digitalocean.com@exemplo.invalid/v2/droplets', 'https://developers.hostinger.com/v2/droplets',
      'https://developers.hostinger.com/api/domains/v1/portfolio', 'http://api.digitalocean.com/v2/droplets']) assert.ok(!aceita(ruim), `${sistema} aceita ${ruim}`);
  }
});

'use strict';
// Roda o celular.js de verdade, com cascas de mentira do Android e do iPhone.
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');

const TOKEN = 'token-de-teste-1234567890';
const VPS = JSON.stringify([{ id: 7, hostname: 'quitanda-da-ladeira', ipv4: [] }]);

async function abrir(sistema, { guardado = null, resposta = { status: 200, corpo: VPS } } = {}) {
  const { juntar } = await import('../movel/montar.mjs');
  const e = { token: '', guardado, chamadas: [] };
  const atender = (nome, valor) => {
    e.chamadas.push([nome, valor]);
    if (nome === 'token') { e.token = valor; return true; }
    if (nome === 'ler') { e.token = e.guardado ?? ''; return !!e.guardado; }
    if (nome === 'guardar') { e.guardado = e.token; return true; }
    if (nome === 'apagar') { e.guardado = null; return true; }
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
  test(sistema + ': entra e pede só o caminho, sem o token na página', async () => {
    const { painel, e } = await abrir(sistema);
    igual(await painel.inicio(), { modo: 'fora', podeLembrar: true, versao: require('../package.json').version });
    igual(await painel.entrar(TOKEN, true), { guardado: true });
    assert.equal(e.guardado, TOKEN);
    const r = await painel.pedir('maquinas');
    assert.equal(r.dados[0].nome, 'quitanda-da-ladeira');
    igual(e.chamadas.filter(c => c[0] === 'buscar'), [['buscar', '/api/vps/v1/virtual-machines']]);
    assert.equal(e.chamadas.filter(c => c[1].includes(TOKEN)).length, 1, 'o token passa uma vez só, na entrada');
  });

  test(sistema + ': token guardado abre o painel sem passar pela página', async () => {
    const { painel, e } = await abrir(sistema, { guardado: TOKEN });
    assert.equal((await painel.inicio()).modo, 'token');
    assert.equal((await painel.pedir('maquinas')).dados.length, 1);
    assert.equal(e.token, TOKEN);
    assert.ok(!e.chamadas.some(c => c[1].includes(TOKEN)));
    await painel.sair();
    assert.equal(e.guardado, null);
    assert.equal(e.token, '');
  });

  test(sistema + ': recusa, bloqueio, desvio e falta de rede viram mensagens próprias', async () => {
    for (const [resposta, erro] of [
      [{ status: 401, corpo: '{}' }, 'token_recusado'],
      [{ status: 429, corpo: '{"message":"Too many failed authentication attempts"}', espera: '2500' }, 'bloqueado'],
      [{ status: 302, corpo: '' }, 'rede'],
      [{ status: 0 }, 'rede'],
    ]) {
      const { painel, e } = await abrir(sistema, { resposta });
      const r = await painel.entrar(TOKEN, true);
      assert.equal(r.erro, erro);
      if (erro === 'bloqueado') assert.match(r.mensagem, /42 minutos/);
      assert.equal(e.guardado, null);
      assert.equal(e.token, '');
    }
  });
}

test('modo de exemplo não chama a casca', async () => {
  const { painel, e } = await abrir('android');
  await painel.exemplo();
  assert.equal((await painel.pedir('maquinas')).dados[0].nome, 'loja.exemplo');
  assert.equal((await painel.pedir('metricas', { id: 1, periodo: 'weekly' })).dados.length, 167);
  igual(e.chamadas, []);
});

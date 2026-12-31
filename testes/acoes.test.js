'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { criarAcoes } = require('../src/acoes');
const { Falha } = require('../src/api');
const servicos = require('../src/servicos');

const TOKEN = 'token-de-teste-1234567890';
const OUTRO = 'outro-token-de-teste-123';
const H = 'hostinger', D = 'digitalocean';

// recusa: serviço para a falha que ele devolve. guardado: serviço para token.
function montar({ guardado = {}, recusa = {} } = {}) {
  const e = { tokens: {}, guardado: { ...guardado }, recusa: { ...recusa }, abertos: [], pedidos: [] };
  const cliente = (tipo, id) => ({
    definirToken: t => { e.tokens[id] = t; },
    pedir: async (rota, opcoes) => {
      e.pedidos.push([tipo, id, rota, opcoes]);
      if (tipo === 'real' && e.recusa[id]) throw e.recusa[id];
      return rota === 'maquinas' ? { dados: [{ id: 1, nome: `${tipo}-${id}` }], em: id === H ? 200 : 100 } : { dados: `${tipo}-${id}` };
    },
  });
  const acoes = criarAcoes({
    clientes: servicos.map(servico => ({ servico, real: cliente('real', servico.id), ficticia: cliente('ficticia', servico.id) })),
    versao: '9.9.9',
    cofre: {
      disponivel: async () => true, ler: async id => e.guardado[id] ?? null,
      guardar: async (id, t) => { e.guardado[id] = t; return true; }, apagar: async id => { delete e.guardado[id]; },
    },
    abrirLink: async endereco => { e.abertos.push(endereco); },
  });
  return { acoes, e };
}
const ligados = r => r.servicos.filter(s => s.ligado).map(s => s.id);
const recusou = () => new Falha('token_recusado', 'O serviço recusou o token.');

test('entra, guarda e nunca devolve o token', async () => {
  const { acoes, e } = montar();
  const respostas = [await acoes.inicio(), await acoes.entrar(H, `  ${TOKEN}\n`, true), await acoes.inicio(), await acoes.pedir('maquinas')];
  assert.equal(respostas[0].modo, 'fora');
  assert.equal(e.tokens[H], TOKEN);
  assert.deepEqual(e.guardado, { [H]: TOKEN });
  assert.equal(respostas[2].modo, 'token');
  assert.deepEqual(ligados(respostas[2]), [H]);
  assert.ok(!JSON.stringify(respostas).includes(TOKEN));
});

test('com tokens guardados abre direto, com os dois serviços', async () => {
  const { acoes, e } = montar({ guardado: { [H]: TOKEN, [D]: OUTRO } });
  const r = await acoes.inicio();
  assert.deepEqual([r.modo, r.podeLembrar, r.versao, ligados(r)], ['token', true, '9.9.9', [H, D]]);
  assert.deepEqual(e.tokens, { [H]: TOKEN, [D]: OUTRO });
});

test('junta as VPS de todos os serviços e pede a métrica ao serviço certo', async () => {
  const { acoes, e } = montar({ guardado: { [H]: TOKEN, [D]: OUTRO } });
  await acoes.inicio();
  const { dados, em, falhas } = await acoes.pedir('maquinas');
  assert.deepEqual(dados, [{ id: 1, nome: 'real-hostinger', servico: H }, { id: 1, nome: 'real-digitalocean', servico: D }]);
  assert.equal(em, 100);
  assert.deepEqual(falhas, []);
  assert.deepEqual(await acoes.pedir('metricas', { servico: D, id: 1, periodo: 'daily' }), { dados: 'real-digitalocean' });
  assert.deepEqual(e.pedidos.at(-1), ['real', D, 'metricas', { id: 1, periodo: 'daily' }]);
  assert.equal((await acoes.pedir('metricas', { servico: 'constructor', id: 1 })).erro, 'pedido');
});

test('um serviço com problema não esconde o outro, e token recusado não é tentado de novo', async () => {
  const { acoes, e } = montar({ guardado: { [H]: TOKEN, [D]: OUTRO }, recusa: { [D]: recusou() } });
  await acoes.inicio();
  for (let i = 0; i < 3; i++) {
    const r = await acoes.pedir('maquinas');
    assert.deepEqual(r.dados.map(m => m.servico), [H]);
    assert.deepEqual(r.falhas, [{ servico: D, erro: 'token_recusado', mensagem: 'O serviço recusou o token.' }]);
  }
  assert.equal(e.pedidos.filter(p => p[1] === D).length, 1);
  const depois = await acoes.inicio();
  assert.deepEqual([ligados(depois), depois.servicos.find(s => s.id === D).recusado], [[H], true]);

  e.recusa = {};
  await acoes.entrar(D, OUTRO, true);
  assert.deepEqual((await acoes.pedir('maquinas')).falhas, []);
});

test('queda de rede num serviço é tentada de novo', async () => {
  const { acoes, e } = montar({ guardado: { [H]: TOKEN }, recusa: { [H]: new Falha('rede', 'Sem rede.') } });
  await acoes.inicio();
  assert.deepEqual(await acoes.pedir('maquinas'), { erro: 'rede', mensagem: 'Sem rede.' });
  e.recusa = {};
  assert.equal((await acoes.pedir('maquinas')).dados.length, 1);
});

test('sem marcar para lembrar, apaga o que estava guardado', async () => {
  const { acoes, e } = montar({ guardado: { [H]: 'token-antigo-1234567890' }, recusa: { [H]: recusou() } });
  await acoes.inicio();
  await acoes.pedir('maquinas');
  e.recusa = {};
  assert.equal((await acoes.entrar(H, TOKEN, false)).guardado, false);
  assert.deepEqual(e.guardado, {});
});

test('token recusado não fica na memória nem no cofre', async () => {
  const { acoes, e } = montar({ recusa: { [H]: recusou() } });
  assert.deepEqual(await acoes.entrar(H, TOKEN, true), { erro: 'token_recusado', mensagem: 'O serviço recusou o token.' });
  assert.equal(e.tokens[H], null);
  assert.deepEqual(e.guardado, {});
  assert.equal((await acoes.pedir('maquinas')).erro, 'sem_token');
});

test('serviço conectado só troca de token depois de desconectar', async () => {
  const { acoes, e } = montar({ guardado: { [H]: TOKEN } });
  await acoes.inicio();
  assert.equal((await acoes.entrar(H, OUTRO, true)).erro, 'pedido');
  assert.equal(e.tokens[H], TOKEN);
  assert.equal(e.guardado[H], TOKEN);
});

test('texto que não é token nem chega ao serviço', async () => {
  const { acoes, e } = montar();
  for (const ruim of ['curto', 'com espaço no meio do texto', 'quebra\nde-linha-no-meio', '', null, { length: 20 }]) {
    assert.equal((await acoes.entrar(H, ruim, true)).erro, 'token_invalido');
  }
  for (const servico of ['constructor', '__proto__', '', undefined]) assert.equal((await acoes.entrar(servico, TOKEN, true)).erro, 'pedido');
  assert.equal(e.pedidos.length, 0);
});

test('desconectar um serviço deixa o outro como estava', async () => {
  const { acoes, e } = montar({ guardado: { [H]: TOKEN, [D]: OUTRO } });
  await acoes.inicio();
  assert.deepEqual(ligados(await acoes.sair(H)), [D]);
  assert.deepEqual(e.guardado, { [D]: OUTRO });
  assert.equal(e.tokens[H], null);
  assert.equal((await acoes.pedir('metricas', { servico: H, id: 1 })).erro, 'sem_token');
  assert.equal((await acoes.sair(D)).modo, 'fora');
});

test('exemplo usa só dados inventados, dos dois serviços, e não mexe no token guardado', async () => {
  const { acoes, e } = montar({ guardado: { [H]: TOKEN } });
  assert.deepEqual(ligados(await acoes.exemplo()), [H, D]);
  assert.deepEqual((await acoes.pedir('maquinas')).dados.map(m => m.nome), ['ficticia-hostinger', 'ficticia-digitalocean']);
  assert.equal((await acoes.sair()).modo, 'fora');
  assert.equal(e.guardado[H], TOKEN);
});

test('abre só os endereços conhecidos', async () => {
  const { acoes, e } = montar();
  for (const nome of ['token-hostinger', 'token-digitalocean', 'projeto', 'constructor', 'https://exemplo.invalid']) assert.deepEqual(await acoes.abrir(nome), {});
  assert.deepEqual(e.abertos, ['https://hpanel.hostinger.com/profile/api', 'https://cloud.digitalocean.com/account/api/tokens', 'https://github.com/RafaTheMonk/painel-vps']);
});

test('erro inesperado vira mensagem comum, sem detalhe interno', async () => {
  const { acoes } = montar({ recusa: { [H]: new Error('detalhe interno') } });
  const r = await acoes.entrar(H, TOKEN, true);
  assert.equal(r.erro, 'interno');
  assert.ok(!r.mensagem.includes('detalhe'));
});

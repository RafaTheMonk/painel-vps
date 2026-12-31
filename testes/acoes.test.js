'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { criarAcoes } = require('../src/acoes');
const { Falha } = require('../src/api');

const TOKEN = 'token-de-teste-1234567890';

function montar({ guardado = null, recusa = null } = {}) {
  const e = { token: null, guardado, abertos: [], pedidos: [] };
  const cliente = nome => ({
    definirToken: t => { e.token = t; },
    pedir: async (rota, opcoes) => {
      e.pedidos.push([nome, rota, opcoes]);
      if (nome === 'real' && recusa) throw recusa;
      return { dados: nome };
    },
  });
  const acoes = criarAcoes({
    real: cliente('real'), ficticia: cliente('ficticia'), versao: '9.9.9',
    cofre: {
      disponivel: async () => true, ler: async () => e.guardado,
      guardar: async t => { e.guardado = t; return true; }, apagar: async () => { e.guardado = null; },
    },
    abrirLink: async endereco => { e.abertos.push(endereco); },
  });
  return { acoes, e };
}

test('entra, guarda e nunca devolve o token', async () => {
  const { acoes, e } = montar();
  const respostas = [await acoes.inicio(), await acoes.entrar(`  ${TOKEN}\n`, true), await acoes.inicio(), await acoes.pedir('maquinas')];
  assert.equal(e.token, TOKEN);
  assert.equal(e.guardado, TOKEN);
  assert.equal(respostas[2].modo, 'token');
  assert.ok(!JSON.stringify(respostas).includes(TOKEN));
});

test('com token guardado abre direto no painel', async () => {
  const { acoes, e } = montar({ guardado: TOKEN });
  assert.deepEqual(await acoes.inicio(), { modo: 'token', podeLembrar: true, versao: '9.9.9' });
  assert.equal(e.token, TOKEN);
});

test('sem marcar para lembrar, apaga o que estava guardado', async () => {
  const { acoes, e } = montar({ guardado: 'token-antigo-1234567890' });
  assert.deepEqual(await acoes.entrar(TOKEN, false), { guardado: false });
  assert.equal(e.guardado, null);
});

test('token recusado não fica na memória nem no cofre', async () => {
  const { acoes, e } = montar({ recusa: new Falha('token_recusado', 'A Hostinger recusou o token.') });
  assert.deepEqual(await acoes.entrar(TOKEN, true), { erro: 'token_recusado', mensagem: 'A Hostinger recusou o token.' });
  assert.equal(e.token, null);
  assert.equal(e.guardado, null);
  assert.equal((await acoes.pedir('maquinas')).erro, 'sem_token');
});

test('texto que não é token nem chega à Hostinger', async () => {
  const { acoes, e } = montar();
  for (const ruim of ['curto', 'com espaço no meio do texto', 'quebra\nde-linha-no-meio', '', null, { length: 20 }]) {
    assert.equal((await acoes.entrar(ruim, true)).erro, 'token_invalido');
  }
  assert.equal(e.pedidos.length, 0);
});

test('exemplo usa só dados inventados e não mexe no token guardado', async () => {
  const { acoes, e } = montar({ guardado: TOKEN });
  await acoes.exemplo();
  assert.deepEqual(await acoes.pedir('maquinas'), { dados: 'ficticia' });
  await acoes.sair();
  assert.equal(e.guardado, TOKEN);
  await acoes.inicio();
  await acoes.sair();
  assert.equal(e.guardado, null);
});

test('abre só os endereços conhecidos', async () => {
  const { acoes, e } = montar();
  for (const nome of ['token', 'projeto', 'constructor', 'https://exemplo.invalid']) assert.deepEqual(await acoes.abrir(nome), {});
  assert.deepEqual(e.abertos, ['https://hpanel.hostinger.com/profile/api', 'https://github.com/RafaTheMonk/painel-vps']);
});

test('erro inesperado vira mensagem comum, sem detalhe interno', async () => {
  const { acoes } = montar({ recusa: new Error('detalhe interno') });
  const r = await acoes.entrar(TOKEN, true);
  assert.equal(r.erro, 'interno');
  assert.ok(!r.mensagem.includes('detalhe'));
});

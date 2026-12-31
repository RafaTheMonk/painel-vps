'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { criarApi } = require('../src/api');
const hostinger = require('../src/servicos/hostinger');

const resposta = (corpo, status = 200, cabecalhos = {}) => ({ status, ok: status < 400, headers: new Headers(cabecalhos), json: async () => corpo });
const VPS = [{ id: 7, hostname: 'quitanda-da-ladeira', plan: 'KVM 1', state: 'running', cpus: 1, memory: 4096, disk: 51200, bandwidth: 4096000, ipv4: null, template: null }];

// API falsa: um mapa de "fim do endereço" para resposta, com registro do que foi pedido.
function montar(mapa) {
  const pedidos = [];
  const relogio = { agora: 1e12 };
  const api = criarApi({
    servico: hostinger,
    agora: () => relogio.agora,
    buscar: async (url, opcoes) => {
      pedidos.push({ url, opcoes });
      const fim = Object.keys(mapa).find(f => url.endsWith(f));
      const r = mapa[fim];
      return typeof r === 'function' ? r() : r;
    },
  });
  api.definirToken('token-de-teste-1234567890');
  return { api, pedidos, relogio };
}
const codigo = c => e => e.codigo === c;

test('pede só com GET, ao endereço oficial, com token no cabeçalho e sem seguir desvio', async () => {
  const { api, pedidos } = montar({ '/virtual-machines': resposta(VPS) });
  const { dados } = await api.pedir('maquinas');
  assert.equal(dados[0].nome, 'quitanda-da-ladeira');
  assert.deepEqual(dados[0].ip, []);
  const { url, opcoes } = pedidos[0];
  assert.equal(new URL(url).origin, 'https://developers.hostinger.com');
  assert.equal(opcoes.headers.Authorization, 'Bearer token-de-teste-1234567890');
  assert.equal(opcoes.redirect, 'error');
  assert.equal(opcoes.method, undefined);
  assert.ok(!url.includes('token'));
});

test('recusa rota, período e VPS que não conhece, sem chamar a API', async () => {
  const { api, pedidos } = montar({ '/virtual-machines': resposta(VPS) });
  await assert.rejects(api.pedir('backups', { id: 7 }), codigo('pedido'));
  await api.pedir('maquinas');
  await assert.rejects(api.pedir('constructor', { id: 7 }), codigo('pedido'));
  await assert.rejects(api.pedir('backups', { id: '7/../8' }), codigo('pedido'));
  await assert.rejects(api.pedir('metricas', { id: 7, periodo: 'daily&x=1' }), codigo('pedido'));
  assert.equal(pedidos.length, 1);
});

test('guarda no cache, junta pedidos simultâneos e busca de novo quando vence', async () => {
  const { api, pedidos, relogio } = montar({ '/virtual-machines': resposta(VPS) });
  await Promise.all([api.pedir('maquinas'), api.pedir('maquinas')]);
  await api.pedir('maquinas');
  assert.equal(pedidos.length, 1);
  relogio.agora += 61 * 1000;
  await api.pedir('maquinas');
  assert.equal(pedidos.length, 2);
});

test('sem internet, mostra a última leitura com aviso', async () => {
  let cair = false;
  const { api, relogio } = montar({ '/virtual-machines': () => { if (cair) throw new TypeError('rede'); return resposta(VPS); } });
  const antes = await api.pedir('maquinas');
  cair = true;
  relogio.agora += 61 * 1000;
  const depois = await api.pedir('maquinas');
  assert.equal(depois.em, antes.em);
  assert.match(depois.aviso, /internet/);
});

test('token recusado não cai na leitura antiga', async () => {
  let status = 200;
  const { api, relogio } = montar({ '/virtual-machines': () => resposta(VPS, status) });
  await api.pedir('maquinas');
  status = 401;
  relogio.agora += 61 * 1000;
  await assert.rejects(api.pedir('maquinas'), codigo('token_recusado'));
});

test('trocar o token joga fora o que era da outra conta', async () => {
  const { api, pedidos } = montar({ '/virtual-machines': resposta(VPS), '/backups': resposta({ data: [] }) });
  await api.pedir('maquinas');
  api.definirToken('outro-token-de-teste-123');
  await assert.rejects(api.pedir('backups', { id: 7 }), codigo('pedido'));
  await api.pedir('maquinas');
  assert.equal(pedidos.length, 2);
  api.definirToken(null);
  await assert.rejects(api.pedir('maquinas'), codigo('sem_token'));
});

test('limite de pedidos, erro da API e resposta que não é JSON viram mensagens', async () => {
  const casos = [[resposta({}, 429), 'limite'], [resposta({ message: 'x' }, 500), 'api'],
    [{ status: 502, ok: false, json: async () => { throw new SyntaxError(); } }, 'api'], [resposta({ inesperado: 1 }), 'api']];
  for (const [r, esperado] of casos) {
    await assert.rejects(montar({ '/virtual-machines': r }).api.pedir('maquinas'), codigo(esperado));
  }
});

test('bloqueio por token errado explica o motivo, respeita a espera e deixa tentar outro token', async () => {
  let r = resposta({ message: 'Too many failed authentication attempts.' }, 429, { 'retry-after': '2539' });
  const { api, pedidos, relogio } = montar({ '/virtual-machines': () => r });
  await assert.rejects(api.pedir('maquinas'), e => e.codigo === 'bloqueado' && /43 minutos/.test(e.message));
  relogio.agora += 60 * 1000;
  await assert.rejects(api.pedir('maquinas'), codigo('bloqueado'));
  assert.equal(pedidos.length, 1);
  r = resposta(VPS);
  relogio.agora += 2539 * 1000;
  await api.pedir('maquinas');
  assert.equal(pedidos.length, 2);

  r = resposta({ message: 'Too many failed authentication attempts.' }, 429);
  relogio.agora += 61 * 1000;
  assert.match((await api.pedir('maquinas')).aviso, /1 minuto/);
  r = resposta(VPS);
  api.definirToken('outro-token-de-teste-123');
  await api.pedir('maquinas');
  assert.equal(pedidos.length, 4);
});

test('métricas saem em ordem e sem ponto sem horário', async () => {
  const { api } = montar({ '/virtual-machines': resposta(VPS), 'period=daily': resposta({ points: [{ timestamp: 20 }, { timestamp: null }, { timestamp: 10 }] }) });
  await api.pedir('maquinas');
  assert.deepEqual((await api.pedir('metricas', { id: 7, periodo: 'daily' })).dados.map(p => p.timestamp), [10, 20]);
});

test('Docker: sistema sem suporte tem mensagem própria e falta de consumo não esconde a lista', async () => {
  const sem = montar({ '/virtual-machines': resposta(VPS), '/docker': resposta({ message: '[VPS:2044] not supported' }, 400) });
  await sem.api.pedir('maquinas');
  await assert.rejects(sem.api.pedir('docker', { id: 7 }), codigo('sem_docker'));

  const com = montar({ '/virtual-machines': resposta(VPS), '/docker': resposta([{ name: 'a/b', containers: [{ name: 'web', state: 'running' }] }]), '/a%2Fb/containers': resposta({}, 500) });
  await com.api.pedir('maquinas');
  const { dados } = await com.api.pedir('docker', { id: 7 });
  assert.equal(dados[0].nome, 'web');
  assert.equal(dados[0].cpu, null);
});

test('picos, backups e ações saem no formato comum', async () => {
  const { api } = montar({
    '/virtual-machines': resposta(VPS),
    '/cpu-usage-processes': resposta([{ command: 'node a.js', percentage: 71.5, created_at: '2026-12-01T10:00:00Z' }]),
    '/backups': resposta({ data: [{ id: 1, size: 2048, created_at: '2026-12-02T10:00:00Z' }] }),
    '/actions': resposta({ data: ['success', 'error', 'sent'].map((state, id) => ({ id, name: id ? 'vps_restart' : 'backup_create', state, created_at: '2026-12-03T10:00:00Z' })) }),
  });
  await api.pedir('maquinas');
  const ler = async rota => (await api.pedir(rota, { id: 7 })).dados;
  assert.deepEqual(await ler('picos'), [{ quando: '2026-12-01T10:00:00Z', cpu: 71.5, processo: 'node a.js' }]);
  assert.deepEqual(await ler('backups'), [{ quando: '2026-12-02T10:00:00Z', bytes: 2048 * 1024 }]);
  assert.deepEqual((await ler('acoes')).map(a => [a.nome, a.situacao]), [['Backup criado', 'certo'], ['vps_restart', 'erro'], ['vps_restart', 'andamento']]);
});

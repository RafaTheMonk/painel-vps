'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { criarApi } = require('../src/api');
const digitalocean = require('../src/servicos/digitalocean');

const AGORA = 1.8e9; // em segundos, múltiplo de 900 e de 7200
const DROPLET = {
  id: 7, name: 'quitanda-da-ladeira', size_slug: 's-1vcpu-1gb', status: 'active', vcpus: 1, memory: 1024, disk: 25,
  image: { distribution: 'Debian', name: '13 x64' },
  networks: { v4: [{ ip_address: '10.0.0.2', type: 'private' }, { ip_address: '198.51.100.7', type: 'public' }] },
};
const resposta = (corpo, status = 200, cabecalhos = {}) => ({ status, ok: status < 400, headers: new Headers(cabecalhos), json: async () => corpo });
const serie = (values, metric = {}) => ({ metric, values: values.map(([t, v]) => [t, String(v)]) });
const matriz = (...result) => resposta({ status: 'success', data: { resultType: 'matrix', result } });
const codigo = c => e => e.codigo === c;

// metricas: nome da métrica (e direção, na rede) para resposta. O que faltar volta vazio, como numa VPS sem o agente.
async function montar(metricas = {}, outros = {}) {
  const pedidos = [];
  const api = criarApi({
    servico: digitalocean, agora: () => AGORA * 1000,
    buscar: async (endereco, opcoes) => {
      const url = new URL(endereco);
      pedidos.push({ url, opcoes });
      if (url.pathname.startsWith('/v2/monitoring/')) {
        return metricas[url.pathname.split('/').at(-1) + (url.searchParams.get('direction') ?? '')] ?? matriz();
      }
      const r = outros[url.pathname] ?? (url.pathname === '/v2/droplets' ? resposta({ droplets: [DROPLET], links: {} }) : resposta({}, 404));
      return typeof r === 'function' ? r(url) : r;
    },
  });
  api.definirToken('token-de-teste-1234567890');
  return { api, pedidos, metricas: async periodo => { await api.pedir('maquinas'); return (await api.pedir('metricas', { id: 7, periodo })).dados; } };
}

test('VPS sai no formato comum, só com o IP público', async () => {
  const { api, pedidos } = await montar();
  assert.deepEqual((await api.pedir('maquinas')).dados, [{
    id: 7, nome: 'quitanda-da-ladeira', plano: 's-1vcpu-1gb', estado: 'running', cpus: 1, memoriaMb: 1024, discoMb: 25600,
    trafegoMb: null, sistema: 'Debian 13 x64', ip: ['198.51.100.7'],
  }]);
  assert.equal(pedidos[0].url.origin, 'https://api.digitalocean.com');
  assert.equal(pedidos[0].opcoes.method, undefined);
  assert.equal(pedidos[0].opcoes.redirect, 'error');
});

test('conta com mais de uma página de VPS traz todas', async () => {
  const { api } = await montar({}, { '/v2/droplets': url => {
    const n = Number(url.searchParams.get('page'));
    return resposta({ droplets: [{ ...DROPLET, id: n }], links: n < 3 ? { pages: { next: 'x' } } : {} });
  } });
  assert.deepEqual((await api.pedir('maquinas')).dados.map(m => m.id), [1, 2, 3]);
});

test('CPU: calcula o uso pela diferença entre as medições', async () => {
  // De 900 em 900 s: 25% de uso, medição repetida, 50% de uso no dobro do tempo, e reinício da VPS.
  const t = n => AGORA - (5 - n) * 900;
  const parada = [[t(0), 1000], [t(1), 1675], [t(2), 1675], [t(3), 2575], [t(4), 100], [t(5), 1000]];
  const ocupada = [[t(0), 100], [t(1), 325], [t(2), 325], [t(3), 1225], [t(4), 5], [t(5), 5]];
  const { metricas } = await montar({ cpu: matriz(serie(parada, { mode: 'idle' }), serie(ocupada, { mode: 'user' })) });
  const pontos = await metricas('daily');
  assert.deepEqual(pontos.map(p => [p.timestamp, p.cpu_usage?.avg]), [[t(1), 25], [t(3), 50], [t(5), 0]]);
});

test('CPU: espera de disco não conta como uso', async () => {
  const { metricas } = await montar({ cpu: matriz(
    serie([[AGORA - 900, 0], [AGORA, 800]], { mode: 'idle' }), serie([[AGORA - 900, 0], [AGORA, 100]], { mode: 'iowait' }),
    serie([[AGORA - 900, 0], [AGORA, 100]], { mode: 'system' })) });
  assert.deepEqual((await metricas('daily')).map(p => Math.round(p.cpu_usage.avg)), [10]);
});

test('memória e disco: usado é o total menos o livre, no disco principal', async () => {
  const GB = 1024 ** 3, um = v => [[AGORA - 900, v], [AGORA, v]];
  const { metricas } = await montar({
    memory_total: matriz(serie(um(2 * GB))), memory_available: matriz(serie(um(1.5 * GB))),
    filesystem_size: matriz(serie(um(GB), { mountpoint: '/boot' }), serie(um(50 * GB), { mountpoint: '/' })),
    filesystem_free: matriz(serie(um(0.5 * GB), { mountpoint: '/boot' }), serie(um(20 * GB), { mountpoint: '/' })),
  });
  const p = (await metricas('daily')).at(-1);
  assert.deepEqual(p.memory, { used_avg: 0.5 * GB, used_max: 0.5 * GB, total: 2 * GB });
  assert.deepEqual(p.disk, { used_avg: 30 * GB, used_max: 30 * GB, total: 50 * GB });
  assert.equal(p.cpu_usage, undefined);
});

test('rede: transforma megabits por segundo em volume', async () => {
  // 8 Mbps é 1 MB por segundo. Quinze medições de 120 s dão dois pontos de 900 s, com 1800 MB no total.
  const valores = Array.from({ length: 15 }, (_, i) => [AGORA + i * 120, 8]);
  const { metricas } = await montar({ bandwidthinbound: matriz(serie(valores)) });
  const pontos = await metricas('daily');
  assert.equal(pontos.length, 2);
  assert.equal(pontos.reduce((s, p) => s + p.bandwidth.in, 0), 1800e6);
  assert.equal(pontos[0].bandwidth.out, null);
});

test('trecho sem medição vira ponto vazio, e medição espaçada não vira buraco', async () => {
  const memoria = tempos => ({ memory_total: matriz(serie(tempos.map(t => [t, 100]))), memory_available: matriz(serie(tempos.map(t => [t, 40]))) });
  const falha = await (await montar(memoria([0, 900, 1800, 4500, 5400].map(t => AGORA + t)))).metricas('daily');
  assert.deepEqual(falha.map(p => p.memory?.used_avg ?? null), [60, 60, 60, null, null, 60, 60]);
  const espacada = await (await montar(memoria([0, 1, 2, 3].map(n => AGORA + n * 14400)))).metricas('biweekly');
  assert.deepEqual(espacada.map(p => p.memory?.used_avg), [60, 60, 60, 60]);
});

test('sem o agente, devolve vazio; com tudo fora do ar, avisa', async () => {
  assert.deepEqual(await (await montar()).metricas('daily'), []);
  const nomes = ['cpu', 'memory_total', 'memory_available', 'filesystem_size', 'filesystem_free', 'bandwidthinbound', 'bandwidthoutbound'];
  const fora = Object.fromEntries(nomes.map(n => [n, resposta({ message: 'x' }, 500)]));
  await assert.rejects((await montar(fora)).metricas('daily'), codigo('api'));
  const { memory_total, ...quase } = fora;
  assert.deepEqual(await (await montar(quase)).metricas('daily'), []);
});

test('token sem permissão e excesso de pedidos têm mensagem própria', async () => {
  const lista = r => montar({}, { '/v2/droplets': r });
  await assert.rejects((await lista(resposta({ message: 'x' }, 403))).api.pedir('maquinas'), e => e.codigo === 'sem_permissao' && /Read Only/.test(e.message));
  await assert.rejects((await lista(resposta({ message: 'API rate limit exceeded.' }, 429, { 'retry-after': '45' }))).api.pedir('maquinas'), e => e.codigo === 'limite' && /1 minuto/.test(e.message));
  await assert.rejects((await lista(resposta({ message: 'Unable to authenticate you.' }, 401))).api.pedir('maquinas'), codigo('token_recusado'));
});

test('backups do mais novo para o mais velho, e ações traduzidas', async () => {
  const { api } = await montar({}, {
    '/v2/droplets/7/backups': resposta({ backups: [{ created_at: '2026-12-01T00:00:00Z', size_gigabytes: 1 }, { created_at: '2026-12-08T00:00:00Z', size_gigabytes: 2 }] }),
    '/v2/droplets/7/actions': resposta({ actions: [['reboot', 'completed'], ['resize', 'errored'], ['algo_novo', 'in-progress']].map(([type, status]) => ({ type, status, started_at: '2026-12-01T00:00:00Z' })) }),
  });
  await api.pedir('maquinas');
  assert.deepEqual((await api.pedir('backups', { id: 7 })).dados.map(b => b.bytes / 1024 ** 3), [2, 1]);
  assert.deepEqual((await api.pedir('acoes', { id: 7 })).dados.map(a => [a.nome, a.situacao]), [['Reiniciada', 'certo'], ['Tamanho trocado', 'erro'], ['algo_novo', 'andamento']]);
});

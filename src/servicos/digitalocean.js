'use strict';
// Referência: https://docs.digitalocean.com/reference/api
const MINUTO = 60 * 1000;
// Duração e distância entre os pontos, em segundos. Os gráficos deles vão até 14 dias.
const PERIODOS = { daily: [86400, 900], weekly: [7 * 86400, 3600], biweekly: [14 * 86400, 7200] };
const ESTADOS = { active: 'running', off: 'stopped', new: 'starting', archive: 'suspended' };
const SITUACOES = { completed: 'certo', errored: 'erro' };
const ACOES = {
  create: 'VPS criada', power_on: 'Ligada', power_off: 'Desligada à força', shutdown: 'Desligada', reboot: 'Reiniciada',
  power_cycle: 'Reiniciada à força', snapshot: 'Snapshot criado', resize: 'Tamanho trocado', rename: 'Nome trocado', rebuild: 'Reinstalada',
  restore: 'Backup restaurado', enable_backups: 'Backups ligados', disable_backups: 'Backups desligados', password_reset: 'Senha trocada',
};

// As métricas vêm como séries de [instante, "valor"].
const numeros = serie => (serie?.values ?? []).map(([t, v]) => [Number(t), Number(v)]).filter(([, v]) => Number.isFinite(v));

// A API manda quantos segundos a CPU passou em cada modo desde que a VPS ligou.
// O uso é a parte do tempo entre duas medições que não foi de espera.
function usoDeCpu(series) {
  const somas = new Map(); // instante: [parada, total]
  for (const s of series) {
    const parada = ['idle', 'iowait'].includes(s.metric?.mode);
    for (const [t, v] of numeros(s)) {
      const soma = somas.get(t) ?? [0, 0];
      somas.set(t, [soma[0] + (parada ? v : 0), soma[1] + v]);
    }
  }
  const saida = [];
  let antes = null;
  for (const [t, soma] of [...somas].sort((a, b) => a[0] - b[0])) {
    const total = antes ? soma[1] - antes[1] : -1;
    if (total === 0) continue; // medição repetida: a diferença entra na próxima
    if (total > 0) saida.push([t, Math.min(100, Math.max(0, 100 * (1 - (soma[0] - antes[0]) / total)))]);
    antes = soma; // total negativo é VPS reiniciada, com a contagem de volta ao zero
  }
  return saida;
}

function subtrair(a, b) {
  const outro = new Map(b);
  return a.filter(([t]) => outro.has(t)).map(([t, v]) => [t, v - outro.get(t)]);
}

const distancia = serie => {
  const d = serie.slice(1).map(([t], i) => t - serie[i][0]).sort((a, b) => a - b);
  return d[d.length >> 1] ?? 0;
};

// Junta as séries em pontos de distância fixa, contados a partir da medição mais nova, para o último ponto não sair
// pela metade. Trecho sem medição vira ponto vazio, para o gráfico cortar a linha.
function juntar(series, alvo) {
  const cheias = Object.values(series).filter(s => s.length);
  if (!cheias.length) return [];
  const passo = Math.max(alvo, ...cheias.map(distancia)); // a API pode espaçar mais do que o painel pede
  const fim = Math.max(...cheias.map(s => s.at(-1)[0]));
  const grupos = new Map(); // quantos passos antes do fim: as medições daquele trecho
  for (const [nome, serie] of Object.entries(series)) {
    for (const [t, v] of serie) {
      const g = Math.floor((fim - t) / passo);
      if (!grupos.has(g)) grupos.set(g, {});
      const c = grupos.get(g)[nome] ??= { soma: 0, n: 0, max: -Infinity };
      c.soma += v;
      c.n++;
      c.max = Math.max(c.max, v);
    }
  }
  const media = c => c && c.soma / c.n;
  const volume = c => c ? media(c) * passo * 1e6 / 8 : null; // de Mbps para bytes
  const pontos = [];
  for (let g = Math.max(...grupos.keys()); g >= 0; g--) {
    const p = grupos.get(g) ?? {};
    const ponto = { timestamp: fim - g * passo };
    if (p.cpu) ponto.cpu_usage = { avg: media(p.cpu), max: p.cpu.max };
    if (p.memoria) ponto.memory = { used_avg: media(p.memoria), used_max: p.memoria.max, total: media(p.memoriaTotal) };
    if (p.disco) ponto.disk = { used_avg: media(p.disco), used_max: p.disco.max, total: media(p.discoTotal) };
    if (p.entrada || p.saida) ponto.bandwidth = { in: volume(p.entrada), out: volume(p.saida) };
    pontos.push(ponto);
  }
  return pontos;
}

module.exports = {
  id: 'digitalocean',
  nome: 'DigitalOcean',
  base: 'https://api.digitalocean.com',
  link: 'https://cloud.digitalocean.com/account/api/tokens',
  periodos: Object.keys(PERIODOS),
  listas: ['backups', 'acoes'],
  permissao: 'O token da DigitalOcean não tem permissão de leitura. Crie outro com a opção "Read Only".',
  semMetricas: 'A DigitalOcean não mandou CPU nem memória desta VPS. Esses números dependem do agente de métricas dela, que dá para instalar pelo site da DigitalOcean.',
  cuidados: [
    'Na hora de criar, escolha "Read Only" e um prazo de validade. Assim o token só consulta e não serve para mexer na sua VPS.',
    'Ele aparece uma vez só. CPU e memória dependem do agente de métricas da DigitalOcean, que já vem marcado quando se cria a VPS.',
  ],

  rotas(ler, agora) {
    return {
      maquinas: [async () => {
        const lista = [];
        for (let pagina = 1; ; pagina++) {
          const r = await ler(`/v2/droplets?per_page=200&page=${pagina}`);
          lista.push(...r.droplets);
          if (!r.links?.pages?.next) break;
        }
        return lista.map(d => ({
          id: d.id, nome: d.name, plano: d.size_slug, estado: ESTADOS[d.status] ?? d.status, cpus: d.vcpus, memoriaMb: d.memory,
          discoMb: d.disk * 1024, trafegoMb: null, sistema: [d.image?.distribution, d.image?.name].filter(Boolean).join(' '),
          ip: (d.networks?.v4 ?? []).filter(r => r.type === 'public').map(r => r.ip_address),
        }));
      }, MINUTO],

      metricas: [async (id, periodo) => {
        const [duracao, passo] = PERIODOS[periodo];
        const fim = Math.floor(agora() / 1000), inicio = fim - duracao;
        const erros = [];
        const pedir = async (nome, extra = '') => {
          try {
            const r = await ler(`/v2/monitoring/metrics/droplet/${nome}?host_id=${id}&start=${inicio}&end=${fim}${extra}`);
            return r.data?.result ?? [];
          } catch (e) {
            if (e.codigo !== 'api') throw e;
            erros.push(e); // uma métrica a menos não derruba as outras
            return [];
          }
        };
        const rede = direcao => pedir('bandwidth', `&interface=public&direction=${direcao}`);
        const [cpu, memoriaTotal, memoriaLivre, discoTotal, discoLivre, entrada, saida] = await Promise.all([
          pedir('cpu'), pedir('memory_total'), pedir('memory_available'), pedir('filesystem_size'), pedir('filesystem_free'),
          rede('inbound'), rede('outbound')]);
        if (erros.length === 7) throw erros[0];
        const raiz = series => numeros(series.find(s => s.metric?.mountpoint === '/') ?? series[0]);
        const total = numeros(memoriaTotal[0]), tamanho = raiz(discoTotal);
        return juntar({
          cpu: usoDeCpu(cpu),
          memoria: subtrair(total, numeros(memoriaLivre[0])), memoriaTotal: total,
          disco: subtrair(tamanho, raiz(discoLivre)), discoTotal: tamanho,
          entrada: numeros(entrada[0]), saida: numeros(saida[0]),
        }, passo);
      }, 5 * MINUTO],

      backups: [async id => ((await ler(`/v2/droplets/${id}/backups?per_page=50`)).backups ?? [])
        .map(b => ({ quando: b.created_at, bytes: b.size_gigabytes * 1024 ** 3 }))
        .sort((a, b) => new Date(b.quando) - new Date(a.quando)), 10 * MINUTO],

      acoes: [async id => ((await ler(`/v2/droplets/${id}/actions?per_page=10`)).actions ?? [])
        .map(a => ({ quando: a.started_at, nome: ACOES[a.type] ?? a.type, situacao: SITUACOES[a.status] ?? 'andamento' })), 5 * MINUTO],
    };
  },
};

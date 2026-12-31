'use strict';
// Dados inventados, para conhecer o painel sem ter VPS nem token.
// Imita a API de cada serviço: entra o endereço, sai uma resposta igual à do fetch.
const { criarApi } = require('./api');

const GB = 1024 ** 3;

// Sorteio com semente fixa, para o gráfico não mudar de forma a cada atualização.
function sorteador(semente) {
  let s = semente;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

function metricas(id, periodo) {
  const [passo, n] = { daily: [1800, 47], weekly: [3600, 167], monthly: [3600, 719], '6months': [86400, 180] }[periodo];
  const pequena = id === 2;
  const sorteio = sorteador(n + id);
  const fim = Math.floor(Date.now() / 1000 / passo) * passo;
  const points = [];
  for (let i = 0; i < n; i++) {
    const t = fim - (n - 1 - i) * passo;
    const dia = Math.sin((t % 86400) / 86400 * 2 * Math.PI - 2);
    const pico = sorteio() < 0.015 ? 40 : 0;
    const cpu = Math.max(1, (pequena ? 6 : 22) + 9 * dia + 5 * sorteio() + pico);
    const folga = periodo === 'daily' ? 1 : 1.5;
    const ram = ((pequena ? 0.9 : 4.6) + 0.5 * dia + 0.2 * sorteio()) * GB;
    const disco = ((pequena ? 14 : 71) + 8 * i / n) * GB;
    const entra = Math.round(passo * (6000 + 900 * cpu * (0.6 + sorteio())));
    const sai = Math.round(passo * (9000 + 2100 * cpu * (0.6 + sorteio())));
    points.push({
      timestamp: t,
      cpu_usage: { avg: cpu, min: cpu / folga, max: Math.min(100, cpu * folga) },
      cpu_usage_throttled: { avg: 0, min: 0, max: 0 },
      memory: { used_avg: ram, used_max: ram * 1.05, total: (pequena ? 4 : 8) * GB },
      disk: { used_avg: disco, used_max: disco },
      bandwidth: { in: entra, out: sai, total: entra + sai },
      uptime: 3700000 + i * passo,
      cpu_limit: 0,
    });
  }
  return { points };
}

const haDias = d => new Date(Date.now() - d * 86400000).toISOString();
const conteiner = (name, image, cpu, mb, extra) => ({
  name, image, state: 'running', health: '', status: 'Up 12 days',
  stats: { cpu_percentage: cpu, memory_used: mb * 1024 ** 2 }, ...extra,
});

function hostinger(url) {
  const p = url.pathname;
  const id = Number(p.match(/virtual-machines\/(\d+)/)?.[1]);
  if (p.endsWith('/metrics')) return metricas(id, url.searchParams.get('period'));
  if (p.endsWith('/containers')) {
    return [
      conteiner('loja-web', 'nginx:1.29', 1.2, 48, { health: 'healthy' }),
      conteiner('loja-api', 'node:24-alpine', 6.8, 312, { health: 'healthy' }),
      conteiner('loja-banco', 'postgres:18', 3.4, 604),
      conteiner('loja-backup', 'alpine:3', 0, 0, { state: 'exited', status: 'Exited (0) 6 hours ago', stats: null }),
    ];
  }
  if (p.endsWith('/docker')) return id === 2 ? [] : [{ name: 'loja', containers: [] }];
  if (p.endsWith('/cpu-usage-processes')) {
    return id === 2 ? [] : [{ command: '/usr/bin/node importar-pedidos.js --lote PVP-RBV-3112', percentage: 71.5, created_at: haDias(9) }];
  }
  if (p.endsWith('/backups')) return { data: [3, 10].map(d => ({ id: d, size: 41943040, created_at: haDias(d) })) };
  if (p.endsWith('/actions')) return { data: [3, 10, 17].map(d => ({ id: d, name: 'backup_create', state: 'success', created_at: haDias(d) })) };
  const vps = (n, hostname, plan, cpus, memory, disk, bandwidth, ip) => ({
    id: n, hostname, plan, state: 'running', cpus, memory, disk, bandwidth, template: { name: 'Ubuntu 24.04 LTS' }, ipv4: [{ address: ip }],
  });
  return [
    vps(1, 'loja.exemplo', 'KVM 2', 2, 8192, 102400, 8192000, '192.0.2.10'),
    vps(2, 'testes.exemplo', 'KVM 1', 1, 4096, 51200, 4096000, '192.0.2.20'),
  ];
}

// A DigitalOcean manda uma série por métrica, com os valores em texto e a CPU em segundos acumulados por modo.
function serieDigitalOcean(url) {
  const nome = url.pathname.split('/').at(-1);
  const inicio = Number(url.searchParams.get('start')), fim = Number(url.searchParams.get('end'));
  const passo = Math.max(120, Math.round((fim - inicio) / 700 / 60) * 60);
  const sorteio = sorteador(nome.length + passo);
  const modos = { idle: 90000, iowait: 12, system: 900, user: 2400 };
  const cpu = Object.fromEntries(Object.keys(modos).map(m => [m, []]));
  const valores = [];
  for (let t = Math.ceil(inicio / passo) * passo; t <= fim; t += passo) {
    const dia = Math.sin((t % 86400) / 86400 * 2 * Math.PI - 2);
    if (nome === 'cpu') {
      const uso = 0.14 + 0.06 * dia + 0.05 * sorteio() + (sorteio() < 0.01 ? 0.45 : 0);
      const gasto = { idle: 1 - uso, iowait: 0, system: uso * 0.3, user: uso * 0.7 };
      for (const m of Object.keys(modos)) cpu[m].push([t, String((modos[m] += gasto[m] * passo).toFixed(2))]);
    } else {
      valores.push([t, String({
        memory_total: 2 * GB, memory_available: (0.9 - 0.15 * dia - 0.05 * sorteio()) * GB,
        filesystem_size: 48 * GB, filesystem_free: (29 - 2 * (t - inicio) / (fim - inicio)) * GB,
        bandwidth: (url.searchParams.get('direction') === 'inbound' ? 0.12 : 0.34) * (1.2 + dia + sorteio()),
      }[nome])]);
    }
  }
  const metric = nome.startsWith('filesystem') ? { device: '/dev/vda1', fstype: 'ext4', mountpoint: '/' } : {};
  const result = nome === 'cpu' ? Object.entries(cpu).map(([mode, values]) => ({ metric: { mode }, values })) : [{ metric, values: valores }];
  return { status: 'success', data: { resultType: 'matrix', result } };
}

function digitalocean(url) {
  const p = url.pathname;
  if (p.startsWith('/v2/monitoring/')) return serieDigitalOcean(url);
  if (p.endsWith('/backups')) return { backups: [2, 9].map(d => ({ id: d, created_at: haDias(d), size_gigabytes: 3.4 })) };
  if (p.endsWith('/actions')) return { actions: [[6, 'reboot'], [21, 'snapshot'], [40, 'create']].map(([d, type]) => ({ id: d, type, status: 'completed', started_at: haDias(d) })) };
  return { links: {}, droplets: [{
    id: 1, name: 'blog.exemplo', size_slug: 's-1vcpu-2gb', status: 'active', vcpus: 1, memory: 2048, disk: 50,
    image: { distribution: 'Debian', name: '13 x64' }, networks: { v4: [{ ip_address: '198.51.100.7', type: 'public' }] },
  }] };
}

const RESPOSTAS = { hostinger, digitalocean };

const responder = servico => async endereco => ({ status: 200, ok: true, json: async () => RESPOSTAS[servico.id](new URL(endereco)) });

// Um cliente de src/api.js que só conhece os dados inventados do serviço.
module.exports = servico => {
  const api = criarApi({ servico, buscar: responder(servico) });
  api.definirToken('exemplo');
  return api;
};
module.exports.responder = responder;

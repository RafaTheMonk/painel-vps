'use strict';
// Dados inventados, para conhecer o painel sem ter VPS nem token.
// Imita a API da Hostinger: entra o endereço, sai uma resposta igual à do fetch.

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

function responder(caminho) {
  const url = new URL(caminho);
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

module.exports = async caminho => ({ status: 200, ok: true, json: async () => responder(caminho) });

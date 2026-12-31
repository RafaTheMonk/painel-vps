'use strict';
// Serviços de VPS que o painel conhece, na ordem em que aparecem na tela.
//
// Cada arquivo de src/servicos/ traduz a resposta do serviço para o mesmo formato:
//   maquinas  { id, nome, plano, estado, cpus, memoriaMb, discoMb, trafegoMb, sistema, ip }
//   metricas  { timestamp, cpu_usage: { avg, max }, memory: { used_avg, used_max, total }, disk: { used_avg, total },
//               bandwidth: { in, out }, uptime }, em ordem, com o que faltar de fora
//   backups   { quando, bytes }
//   acoes     { quando, nome, situacao: certo, erro ou andamento }
// Lista que o serviço não tem fica fora de "listas", e a tela não mostra o quadro dela.
module.exports = [require('./servicos/hostinger'), require('./servicos/digitalocean')];

'use strict';
// Referência: https://developers.hostinger.com
const { Falha } = require('../api');

const MINUTO = 60 * 1000;
const ACOES = { backup_create: 'Backup criado', backup_delete: 'Backup apagado' };
const SITUACOES = { success: 'certo', error: 'erro' };
const maquina = id => `/api/vps/v1/virtual-machines/${id}`;

module.exports = {
  id: 'hostinger',
  nome: 'Hostinger',
  base: 'https://developers.hostinger.com',
  link: 'https://hpanel.hostinger.com/profile/api',
  periodos: ['daily', 'weekly', 'monthly', '6months'],
  listas: ['docker', 'picos', 'backups', 'acoes'],
  cuidados: [
    'A Hostinger mostra o token uma vez só, na hora de criar. Escolha um prazo de validade.',
    'O token tem as mesmas permissões da sua conta: quem tiver ele pode mexer na sua VPS.',
  ],

  // rota: [função, validade no cache]
  rotas: ler => ({
    maquinas: [async () => (await ler('/api/vps/v1/virtual-machines')).map(v => ({
      id: v.id, nome: v.hostname, plano: v.plan, estado: v.state, cpus: v.cpus, memoriaMb: v.memory,
      discoMb: v.disk, trafegoMb: v.bandwidth, sistema: v.template?.name, ip: (v.ipv4 ?? []).map(i => i.address),
    })), MINUTO],

    // O campo resolution diz 5m no período de 24 horas, mas os pontos vêm de 30 em 30 minutos.
    // Quem precisa do intervalo mede pela distância entre os pontos.
    metricas: [async (id, periodo) => {
      const r = await ler(`/api/vps/v2/virtual-machines/${id}/metrics?period=${periodo}`);
      return (r.points ?? []).filter(p => p.timestamp).sort((a, b) => a.timestamp - b.timestamp);
    }, 5 * MINUTO],

    docker: [async id => {
      let projetos;
      try {
        projetos = await ler(maquina(id) + '/docker');
      } catch (e) {
        if (e.message.includes('VPS:2044')) {
          throw new Falha('sem_docker', 'O Gerenciador Docker da Hostinger não aceita o sistema instalado nesta VPS, por isso a API não informa os contêineres.');
        }
        throw e;
      }
      const saida = [];
      for (const p of projetos) {
        let lista = p.containers ?? [];
        try {
          lista = await ler(`${maquina(id)}/docker/${encodeURIComponent(p.name)}/containers`);
        } catch (e) {
          if (e.codigo !== 'api') throw e; // sem o consumo, ainda dá para mostrar a lista
        }
        for (const c of lista) {
          saida.push({ projeto: p.name, nome: c.name, imagem: c.image, estado: c.state, saude: c.health, situacao: c.status,
            cpu: c.stats?.cpu_percentage ?? null, memoria: c.stats?.memory_used ?? null });
        }
      }
      return saida;
    }, MINUTO],

    picos: [async id => (await ler(maquina(id) + '/cpu-usage-processes'))
      .map(p => ({ quando: p.created_at, cpu: p.percentage, processo: p.command })), 10 * MINUTO],

    // O tamanho vem em KB.
    backups: [async id => ((await ler(maquina(id) + '/backups')).data ?? [])
      .map(b => ({ quando: b.created_at, bytes: b.size * 1024 })), 10 * MINUTO],

    acoes: [async id => ((await ler(maquina(id) + '/actions')).data ?? []).slice(0, 10)
      .map(a => ({ quando: a.created_at, nome: ACOES[a.name] ?? a.name, situacao: SITUACOES[a.state] ?? 'andamento' })), 5 * MINUTO],
  }),
};

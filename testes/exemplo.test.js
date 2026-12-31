'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const servicos = require('../src/servicos');
const exemplo = require('../src/exemplo');

for (const servico of servicos) {
  test(`dados de exemplo da ${servico.nome} atendem todas as telas`, async () => {
    const api = exemplo(servico);
    const { dados } = await api.pedir('maquinas');
    assert.ok(dados.length);
    for (const { id } of dados) {
      for (const rota of servico.listas) assert.ok(Array.isArray((await api.pedir(rota, { id })).dados));
      for (const periodo of servico.periodos) {
        const pontos = (await api.pedir('metricas', { id, periodo })).dados;
        assert.ok(pontos.length > 40 && pontos.every((p, i) => !i || p.timestamp > pontos[i - 1].timestamp));
        for (const p of pontos.filter(p => p.cpu_usage)) {
          assert.ok(p.cpu_usage.avg > 0 && p.cpu_usage.max <= 100 && p.memory.used_max < p.memory.total && p.bandwidth.in > 0);
        }
      }
    }
  });
}

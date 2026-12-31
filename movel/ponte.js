'use strict';
// Liga a página à casca do celular. A casca guarda os tokens, escolhe o do serviço pelo endereço, põe no cabeçalho
// e faz o pedido: daqui sai só o endereço, e o token guardado nunca volta para a página.
const { criarApi } = require('../src/api');
const { criarAcoes } = require('../src/acoes');
const servicos = require('../src/servicos');
const exemplo = require('../src/exemplo');
const { version } = require('../package.json');

const GUARDADO = 'guardado-na-casca'; // fica no lugar do token do lado da página

// iPhone: a mensagem já devolve uma promessa. Android: a casca responde chamando painelResposta.
const iphone = window.webkit?.messageHandlers?.painel;
const esperando = new Map();
let n = 0;
window.painelResposta = (id, resposta) => {
  esperando.get(id)?.(resposta);
  esperando.delete(id);
};
const casca = (nome, valor = '') => iphone
  ? iphone.postMessage({ nome, valor })
  : new Promise(ok => {
    esperando.set(++n, ok);
    window.PainelAndroid.chamar(n, nome, valor);
  });

// Mesmo formato do fetch, só com o que src/api.js usa. Desvio conta como falha, igual no computador.
async function buscar(endereco) {
  const { status, corpo, espera } = await casca('buscar', endereco);
  if (!status || (status >= 300 && status < 400)) throw new Error('sem resposta');
  return {
    status, ok: status < 300,
    headers: new Headers(espera ? { 'retry-after': espera } : {}),
    json: async () => JSON.parse(corpo),
  };
}

const clientes = servicos.map(servico => {
  const api = criarApi({ servico, buscar });
  return {
    servico,
    ficticia: exemplo(servico),
    real: {
      pedir: api.pedir,
      definirToken(token) {
        if (token !== GUARDADO) casca('token', servico.id + ' ' + (token ?? ''));
        api.definirToken(token && GUARDADO);
      },
    },
  };
});

window.painel = criarAcoes({
  clientes, versao: version,
  cofre: {
    disponivel: () => casca('cofre'),
    ler: async servico => await casca('ler', servico) ? GUARDADO : null,
    guardar: servico => casca('guardar', servico),
    apagar: servico => casca('apagar', servico),
  },
  abrirLink: endereco => casca('abrir', endereco),
});

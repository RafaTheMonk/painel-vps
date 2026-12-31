// Monta a página que vai dentro do aplicativo de celular: a mesma do computador, mais celular.js,
// que junta src/ e movel/ponte.js num arquivo só, porque no celular não existe Node.
// Uso: node movel/montar.mjs <pasta de saída>
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

const RAIZ = path.join(import.meta.dirname, '..');
const MODULOS = ['src/api.js', 'src/acoes.js', 'src/servicos/hostinger.js', 'src/servicos/digitalocean.js', 'src/servicos.js', 'src/exemplo.js', 'movel/ponte.js'];

export async function juntar() {
  const { version } = JSON.parse(await readFile(path.join(RAIZ, 'package.json'), 'utf8'));
  const partes = [`'package.json'(module) { module.exports = ${JSON.stringify({ version })}; },`];
  for (const m of MODULOS) partes.push(`'${m}'(module, require) {\n${await readFile(path.join(RAIZ, m), 'utf8')}},`);
  return `(() => {
const modulos = {
${partes.join('\n')}
};
const prontos = {};
const carregar = nome => {
  if (!prontos[nome]) {
    const module = prontos[nome] = { exports: {} };
    // Os nomes são únicos, então basta achar quem termina com o pedido.
    modulos[nome](module, pedido => carregar(Object.keys(modulos).find(m => m.replace(/\\.js$/, '').endsWith(pedido.replace(/^[./]+/, '').replace(/\\.js$/, '')))));
  }
  return prontos[nome].exports;
};
carregar('movel/ponte.js');
})();
`;
}

if (import.meta.main ?? process.argv[1] === import.meta.filename) {
  const saida = process.argv[2];
  if (!saida) throw new Error('informe a pasta de saída');
  for (const p of ['web', 'icone']) await rm(path.join(saida, p), { recursive: true, force: true });
  await mkdir(path.join(saida, 'icone'), { recursive: true });
  await cp(path.join(RAIZ, 'web'), path.join(saida, 'web'), { recursive: true });
  for (const i of ['painel-vps.svg', 'britos-software.png']) await cp(path.join(RAIZ, 'icone', i), path.join(saida, 'icone', i));
  const pagina = path.join(saida, 'web', 'index.html'), html = await readFile(pagina, 'utf8');
  const antes = '<script src="graficos.js"></script>';
  if (!html.includes(antes)) throw new Error('index.html mudou: não achei onde pôr celular.js');
  await writeFile(pagina, html.replace(antes, '<script src="celular.js"></script>\n' + antes));
  await writeFile(path.join(saida, 'web', 'celular.js'), await juntar());
}

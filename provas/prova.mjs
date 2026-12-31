// Abre o programa pronto no computador, com perfil vazio, e confere as telas como uma pessoa faria.
// Uso: node provas/prova.mjs <executável> [argumentos do programa] [--fotos pasta]
import { spawn } from 'node:child_process';
import { mkdtemp, rm, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { dormir, ligar, provarEntrada, provarPainel } from './pagina.mjs';

const argumentos = process.argv.slice(2);
const f = argumentos.indexOf('--fotos');
const fotos = f < 0 ? null : argumentos.splice(f, 2)[1];
const [programa, ...resto] = argumentos;
const porta = 9400 + Math.floor(Math.random() * 400);
const perfil = await mkdtemp(path.join(tmpdir(), 'prova-painel-'));
const filho = spawn(programa, [...resto, `--remote-debugging-port=${porta}`, `--user-data-dir=${perfil}`], { stdio: ['ignore', 'inherit', 'inherit'] });
let encerrado = false;
filho.on('exit', () => { encerrado = true; });

try {
  const pagina = await ligar(porta, { fotos, vivo: () => !encerrado });
  await provarEntrada(pagina);
  assert.ok(!(await readdir(perfil)).some(a => a.startsWith('token')), 'token recusado não pode ser guardado');
  await provarPainel(pagina);
  assert.deepEqual(pagina.erros.filter(e => !e.includes('github.com')), []); // a tentativa barrada da prova aparece aqui
  pagina.cdp('Browser.close'); // sem esperar resposta, porque a ligação cai junto com o programa
  for (let i = 0; i < 50 && !encerrado; i++) await dormir(100);
  assert.ok(encerrado, 'o programa não fechou');
  console.log('ok  fecha sozinho, sem erro na página');
} finally {
  if (!encerrado) filho.kill();
  await dormir(500);
  await rm(perfil, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }).catch(() => {});
}
process.exit(0);

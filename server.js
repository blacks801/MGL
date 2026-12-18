// MGL: caixa de mensagens com nome. Sem dependências.
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const PORT = process.env.PORT || 3000;
const DB = process.env.ARQUIVO || path.join(__dirname, 'mensagens.json');
// contas[usuario] = {sal, hash, msgs}
const contas = Object.assign(Object.create(null), fs.existsSync(DB) ? JSON.parse(fs.readFileSync(DB, 'utf8')) : {});
const salvar = () => fs.writeFileSync(DB, JSON.stringify(contas));
const gerar = (senha, sal) => crypto.scryptSync(String(senha), sal, 32);
const NOME_OK = /^[a-z0-9_]{3,20}$/;
const usos = new Map();
setInterval(() => usos.clear(), 60000).unref();
const dono = (req, u) => {
  const c = contas[u];
  return c && crypto.timingSafeEqual(gerar(decodeURIComponent(req.headers['x-senha'] || ''), c.sal), Buffer.from(c.hash, 'hex'));
};
const json = (res, code, obj) => { res.writeHead(code, {'Content-Type':'application/json'}); res.end(JSON.stringify(obj)); };

http.createServer((req, res) => {
  const url = req.url.split('?')[0];
  const pagina = arq => { res.writeHead(200, {'Content-Type':'text/html; charset=utf-8'}); res.end(fs.readFileSync(path.join(__dirname, arq))); };
  if (req.method === 'GET') {
    if (url === '/') return pagina('criar.html');
    if (url === '/caixa') return pagina('caixa.html');
    if (contas[url.slice(1)]) return pagina('enviar.html');
  }
  const ip = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',').pop().trim();
  const n = (usos.get(ip) || 0) + 1; usos.set(ip, n);
  if (n > 30) return json(res, 429, {erro:'Muitas tentativas. Espere um minuto.'});

  const [, api, u, id] = url.split('/').slice(0);
  const receber = fn => {
    let corpo = '';
    req.on('data', d => { corpo += d; if (corpo.length > 5000) req.destroy(); });
    req.on('end', () => { let p; try { p = JSON.parse(corpo) || {}; } catch { return json(res, 400, {erro:'Pedido inválido.'}); } fn(p); });
  };
  if (req.method === 'POST' && url === '/api/contas') return receber(p => {
    const nome = String(p.usuario || '').trim().toLowerCase(), senha = String(p.senha || '');
    if (!NOME_OK.test(nome) || ['api','caixa'].includes(nome)) return json(res, 400, {erro:'Usuário: 3 a 20 letras sem acento, números ou _.'});
    if (senha.length < 6) return json(res, 400, {erro:'A senha precisa de pelo menos 6 caracteres.'});
    if (contas[nome]) return json(res, 409, {erro:'Esse usuário já existe.'});
    if (Object.keys(contas).length >= 500) return json(res, 507, {erro:'Limite de contas atingido.'});
    const sal = crypto.randomBytes(16).toString('hex');
    contas[nome] = {sal, hash: gerar(senha, sal).toString('hex'), msgs: []}; salvar();
    json(res, 201, {usuario: nome});
  });
  const c = api === 'api' && contas[u];
  if (req.method === 'POST' && c) return receber(p => {
    const texto = String(p.texto || '').trim(), nome = String(p.nome || '').trim();
    if (!nome || nome.length > 40) return json(res, 400, {erro:'Escreva seu nome (até 40 caracteres).'});
    if (!texto || texto.length > 300) return json(res, 400, {erro:'Escreva de 1 a 300 caracteres.'});
    if (c.msgs.length >= 500) return json(res, 507, {erro:'A caixa está cheia.'});
    c.msgs.push({id: crypto.randomUUID(), nome, texto, quando: Date.now()}); salvar();
    json(res, 201, {ok:true});
  });
  if (api === 'api') {
    if (!dono(req, u)) return json(res, 401, {erro:'Usuário ou senha errados.'});
    if (req.method === 'GET') return json(res, 200, c.msgs.slice().reverse());
    if (req.method === 'DELETE') { c.msgs = c.msgs.filter(m => m.id !== id); salvar(); return json(res, 200, {ok:true}); }
  }
  json(res, 404, {erro:'Não encontrado.'});
}).listen(PORT, () => console.log('MGL em http://localhost:' + PORT));

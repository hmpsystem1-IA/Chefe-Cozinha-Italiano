/* Servidor do painel de gestão (/admin) no Cloudflare.
   O site estático sai direto dos arquivos; só /api/* passa por aqui (run_worker_first no wrangler.jsonc).
   Dados, fotos e reservas ficam no KV "DADOS". A senha fica no KV, na chave config:senha,
   só como resumo PBKDF2 (nunca a senha em si). Sem essa chave, vale o segredo ADMIN_PASSWORD, se existir. */

const HORAS_SESSAO = 12;
const TIPOS_FOTO = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
const LIMITE_FOTO = 4 * 1024 * 1024;
const LIMITE_CONTEUDO = 1024 * 1024;
const STATUS = ['nova', 'confirmada', 'cancelada'];

const enc = new TextEncoder();
const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const deB64url = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

const json = (dados, status = 200) =>
  new Response(JSON.stringify(dados), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
const negado = () => json({ erro: 'Entre no painel de novo.' }, 401);

/* comparação em tempo constante */
const igual = (a, b) => {
  const x = enc.encode(String(a)), y = enc.encode(String(b));
  let d = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) d |= (x[i] || 0) ^ (y[i] || 0);
  return d === 0;
};

async function hmac(chave, texto) {
  const k = await crypto.subtle.importKey('raw', enc.encode(chave), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64url(await crypto.subtle.sign('HMAC', k, enc.encode(texto)));
}

async function pbkdf2(senha, sal, iter = 100000) {
  const k = await crypto.subtle.importKey('raw', enc.encode(senha), 'PBKDF2', false, ['deriveBits']);
  return b64url(await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: sal, iterations: iter, hash: 'SHA-256' }, k, 256));
}

/* ---------- senha e sessão ---------- */
const senhaGuardada = (env) => env.DADOS.get('config:senha', { type: 'json' });

async function senhaConfere(env, senha) {
  if (typeof senha !== 'string' || !senha) return false;
  const g = await senhaGuardada(env);
  if (g) return igual(await pbkdf2(senha, deB64url(g.sal), g.iter), g.hash);
  return Boolean(env.ADMIN_PASSWORD) && igual(senha, env.ADMIN_PASSWORD);
}

/* A chave que assina as sessões fica junto da senha guardada e é sorteada de novo a cada troca:
   trocar a senha encerra as sessões abertas em outros aparelhos. */
async function chaveSessao(env) {
  const g = await senhaGuardada(env);
  if (g) {
    if (!g.chave) { g.chave = b64url(crypto.getRandomValues(new Uint8Array(32))); await env.DADOS.put('config:senha', JSON.stringify(g)); }
    return g.chave;
  }
  return env.SESSION_SECRET || env.ADMIN_PASSWORD || '';
}

async function novoToken(env) {
  const exp = Date.now() + HORAS_SESSAO * 3600e3;
  return { token: exp + '.' + (await hmac(await chaveSessao(env), 'painel.' + exp)), exp };
}

async function autorizado(req, env) {
  const chave = await chaveSessao(env);
  if (!chave) return false;
  const [, token = ''] = (req.headers.get('authorization') || '').split(' ');
  const [exp, sig] = token.split('.');
  if (!exp || !sig || +exp < Date.now()) return false;
  return igual(sig, await hmac(chave, 'painel.' + exp));
}

const espera = (ms) => new Promise((r) => setTimeout(r, ms));
const texto = (v, max = 120) => String(v ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max);

/* ---------- rotas ---------- */
async function api(req, env) {
  const url = new URL(req.url), p = url.pathname, m = req.method;

  if (!env.DADOS) return json({ erro: 'O armazenamento do painel (KV "DADOS") ainda não foi ligado no Cloudflare.' }, 503);

  /* login */
  if (p === '/api/login' && m === 'POST') {
    if (!env.ADMIN_PASSWORD && !(await senhaGuardada(env))) return json({ erro: 'A senha do painel ainda não foi configurada.' }, 503);
    let c = {};
    try { c = await req.json(); } catch {}
    if (!(await senhaConfere(env, c.senha))) { await espera(600); return json({ erro: 'Senha incorreta.' }, 401); }
    return json(await novoToken(env));
  }

  /* trocar a senha */
  if (p === '/api/senha' && m === 'POST') {
    if (!(await autorizado(req, env))) return negado();
    let c = {};
    try { c = await req.json(); } catch {}
    if (!(await senhaConfere(env, c.atual))) { await espera(600); return json({ erro: 'A senha atual não confere.' }, 400); }
    if (typeof c.nova !== 'string' || c.nova.length < 10) return json({ erro: 'A senha nova precisa ter pelo menos 10 caracteres.' }, 400);
    const sal = crypto.getRandomValues(new Uint8Array(16)), iter = 100000;
    await env.DADOS.put('config:senha', JSON.stringify({ sal: b64url(sal), iter, hash: await pbkdf2(c.nova, sal, iter), chave: b64url(crypto.getRandomValues(new Uint8Array(32))), trocadaEm: new Date().toISOString() }));
    return json({ ok: true, ...(await novoToken(env)) });
  }

  /* conteúdo do site */
  if (p === '/api/conteudo') {
    if (m === 'GET') return json(await env.DADOS.get('conteudo:site', { type: 'json' }));
    if (m !== 'PUT') return json({ erro: 'Método não aceito.' }, 405);
    if (!(await autorizado(req, env))) return negado();
    const t = await req.text();
    if (t.length > LIMITE_CONTEUDO) return json({ erro: 'Conteúdo grande demais.' }, 413);
    let d;
    try { d = JSON.parse(t); } catch { return json({ erro: 'Conteúdo inválido.' }, 400); }
    if (!d || typeof d !== 'object' || !Array.isArray(d.cursos)) return json({ erro: 'Conteúdo inválido.' }, 400);
    d.salvoEm = new Date().toISOString();
    const anterior = await env.DADOS.get('conteudo:site');
    if (anterior) await env.DADOS.put('conteudo:anterior', anterior); /* a versão de antes, para desfazer */
    await env.DADOS.put('conteudo:site', JSON.stringify(d));
    return json({ ok: true, salvoEm: d.salvoEm });
  }

  /* fotos */
  const foto = p.match(/^\/api\/fotos\/([\w-]+\.(?:jpg|png|webp))$/);
  if (foto && m === 'GET') {
    const { value, metadata } = await env.DADOS.getWithMetadata('foto:' + foto[1], { type: 'arrayBuffer', cacheTtl: 86400 });
    if (!value) return new Response('Foto não encontrada', { status: 404 });
    return new Response(value, { headers: { 'content-type': metadata?.tipo || 'image/jpeg', 'cache-control': 'public, max-age=31536000, immutable' } });
  }
  if (p === '/api/fotos' || foto) {
    if (!(await autorizado(req, env))) return negado();
    if (foto && m === 'DELETE') { await env.DADOS.delete('foto:' + foto[1]); return json({ ok: true }); }
    if (p !== '/api/fotos' || m !== 'POST') return json({ erro: 'Método não aceito.' }, 405);
    const tipo = (req.headers.get('content-type') || '').split(';')[0];
    if (!TIPOS_FOTO[tipo]) return json({ erro: 'Envie uma foto JPG, PNG ou WebP.' }, 415);
    const dados = await req.arrayBuffer();
    if (!dados.byteLength) return json({ erro: 'Foto vazia.' }, 400);
    if (dados.byteLength > LIMITE_FOTO) return json({ erro: 'Foto grande demais (máximo 4 MB).' }, 413);
    const nome = crypto.randomUUID() + '.' + TIPOS_FOTO[tipo];
    await env.DADOS.put('foto:' + nome, dados, { metadata: { tipo, enviadaEm: new Date().toISOString() } });
    return json({ src: '/api/fotos/' + nome });
  }

  /* reservas */
  const res = p.match(/^\/api\/reservas(?:\/([\w-]+))?$/);
  if (res) {
    const id = res[1];
    if (m === 'POST' && !id) {
      let f;
      try { f = await req.formData(); } catch { return json({ erro: 'Pedido inválido.' }, 400); }
      if (texto(f.get('site'))) return json({ ok: true }); /* campo-isca: robôs preenchem, pessoas não veem */
      const r = {
        nome: texto(f.get('nome')), whatsapp: texto(f.get('whatsapp'), 40), aula: texto(f.get('aula'), 60),
        turma: texto(f.get('turma'), 40), lugares: Math.min(8, Math.max(1, parseInt(f.get('lugares'), 10) || 1)),
        status: 'nova', criadaEm: new Date().toISOString(),
      };
      if (!r.nome || r.whatsapp.replace(/\D/g, '').length < 8) return json({ erro: 'Preencha o nome e o WhatsApp.' }, 400);
      const chave = r.criadaEm.replace(/[:.]/g, '-') + '_' + crypto.randomUUID().slice(0, 8);
      await env.DADOS.put('reserva:' + chave, JSON.stringify(r));
      return json({ ok: true });
    }
    if (!(await autorizado(req, env))) return negado();
    if (m === 'GET' && !id) {
      const chaves = [];
      let cursor;
      do { const l = await env.DADOS.list({ prefix: 'reserva:', cursor }); chaves.push(...l.keys.map((k) => k.name)); cursor = l.list_complete ? null : l.cursor; } while (cursor);
      const lista = (await Promise.all(chaves.map(async (k) => { const v = await env.DADOS.get(k, { type: 'json' }); return v && { id: k.slice(8), ...v }; }))).filter(Boolean);
      lista.sort((a, b) => (b.criadaEm || '').localeCompare(a.criadaEm || ''));
      return json(lista);
    }
    if (!id) return json({ erro: 'Reserva não informada.' }, 400);
    if (m === 'DELETE') { await env.DADOS.delete('reserva:' + id); return json({ ok: true }); }
    if (m === 'PATCH') {
      const atual = await env.DADOS.get('reserva:' + id, { type: 'json' });
      if (!atual) return json({ erro: 'Reserva não encontrada.' }, 404);
      let c = {};
      try { c = await req.json(); } catch {}
      if (!STATUS.includes(c.status)) return json({ erro: 'Situação inválida.' }, 400);
      await env.DADOS.put('reserva:' + id, JSON.stringify({ ...atual, status: c.status }));
      return json({ ok: true });
    }
    return json({ erro: 'Método não aceito.' }, 405);
  }

  return json({ erro: 'Endereço não encontrado.' }, 404);
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (url.pathname.startsWith('/api/')) {
      try { return await api(req, env); }
      catch (e) { console.error(e); return json({ erro: 'Erro no servidor. Tente de novo em um minuto.' }, 500); }
    }
    return env.ASSETS.fetch(req);
  },
};

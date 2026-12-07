/* Painel de gestão do site do chef Arthur Bottoni.
   Lê e salva o conteúdo em /api/conteudo, envia fotos para /api/fotos e lista as reservas de /api/reservas. */
(() => {
  const $ = (s, el = document) => el.querySelector(s);
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const CHAVE = 'painel-arthur-token';

  let token = sessionStorage.getItem(CHAVE) || '';
  let dados = null, salvo = '', aba = 'turmas', reservas = [];

  /* ---------- servidor ---------- */
  const api = async (url, op = {}) => {
    const r = await fetch(url, { ...op, headers: { ...(op.headers || {}), ...(token ? { authorization: 'Bearer ' + token } : {}) } });
    let corpo = null;
    try { corpo = await r.json(); } catch {}
    if (r.status === 401 && url !== '/api/login') { sair('A sessão terminou. Entre de novo.'); throw new Error('sessão'); }
    if (!r.ok) throw new Error((corpo && corpo.erro) || (r.status === 404 ? 'O servidor do painel não respondeu. O site já está publicado na hospedagem?' : 'Algo deu errado (' + r.status + ').'));
    return corpo;
  };

  /* ---------- entrar e sair ---------- */
  const telaEntrar = (msg = '') => { $('#painel').hidden = true; $('#entrar').hidden = false; $('#entrar-aviso').textContent = msg; $('#senha').focus(); };
  function sair(msg) { token = ''; sessionStorage.removeItem(CHAVE); telaEntrar(msg); }

  $('#entrar-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const b = e.target.querySelector('button'); b.disabled = true; $('#entrar-aviso').textContent = '';
    try {
      const r = await api('/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ senha: $('#senha').value }) });
      token = r.token; sessionStorage.setItem(CHAVE, token); $('#senha').value = '';
      await abrir();
    } catch (err) { $('#entrar-aviso').textContent = err.message; }
    finally { b.disabled = false; }
  });
  $('#sair').addEventListener('click', () => { if (!sujo() || confirm('Sair sem salvar as alterações?')) sair(''); });

  async function abrir() {
    let c = await api('/api/conteudo');
    if (!c) c = await fetch('../conteudo-inicial.json').then((r) => r.json());
    dados = normaliza(c);
    salvo = JSON.stringify(dados);
    $('#entrar').hidden = true; $('#painel').hidden = false;
    desenhar(); estado();
    carregarReservas();
  }

  const normaliza = (c) => ({
    versao: 1, aviso: '', grupo: '', fotos: {}, cursos: [], turmas: [], produtos: [], receitas: [], ...c,
  });

  /* ---------- salvar ---------- */
  const sujo = () => dados && JSON.stringify(dados) !== salvo;
  function estado(msg) {
    const s = sujo();
    $('#salvar').disabled = !s; $('#desfazer').hidden = !s;
    $('#barra').classList.toggle('is-sujo', s);
    $('#estado').textContent = msg || (s ? 'Há alterações que ainda não estão no site.' : 'Tudo salvo. O site mostra o que está aqui.');
  }
  $('#salvar').addEventListener('click', async () => {
    const erro = validar();
    if (erro) { estado(erro); return; }
    const b = $('#salvar'); b.disabled = true; b.setAttribute('aria-busy', 'true');
    try {
      const r = await api('/api/conteudo', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(dados) });
      dados.salvoEm = r.salvoEm; salvo = JSON.stringify(dados);
      estado('Salvo e publicado às ' + new Date(r.salvoEm).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) + '.');
    } catch (err) { estado('Não salvou: ' + err.message); b.disabled = false; }
    finally { b.removeAttribute('aria-busy'); }
  });
  $('#desfazer').addEventListener('click', () => { if (confirm('Descartar o que mudou desde o último salvamento?')) { dados = JSON.parse(salvo); desenhar(); estado(); } });
  addEventListener('beforeunload', (e) => { if (sujo()) { e.preventDefault(); e.returnValue = ''; } });

  function validar() {
    if (!dados.cursos.length) return 'O site precisa de pelo menos um curso.';
    const nomes = dados.cursos.map((c) => c.nome.trim());
    if (nomes.some((n) => !n)) return 'Há um curso sem nome.';
    if (new Set(nomes).size !== nomes.length) return 'Dois cursos têm o mesmo nome.';
    if (dados.grupo && !/^https:\/\//.test(dados.grupo)) return 'O link do grupo precisa começar com https://';
    return '';
  }

  /* ---------- abas ---------- */
  document.querySelectorAll('[data-aba]').forEach((b) => b.addEventListener('click', () => {
    aba = b.dataset.aba;
    document.querySelectorAll('[data-aba]').forEach((x) => x.setAttribute('aria-selected', x === b));
    desenhar();
    if (aba === 'reservas') carregarReservas();
  }));

  /* ---------- campos ---------- */
  const caminho = (p) => p.split('.').map((k) => (/^\d+$/.test(k) ? +k : k));
  const ler = (p) => caminho(p).reduce((o, k) => (o == null ? o : o[k]), dados);
  const gravar = (p, v) => { const ks = caminho(p), u = ks.pop(); let o = dados; ks.forEach((k, i) => { if (o[k] == null) o[k] = typeof (ks[i + 1] ?? u) === 'number' ? [] : {}; o = o[k]; }); o[u] = v; };

  const campo = (rotulo, p, { tipo = 'text', dica = '', linhas = 0, ph = '' } = {}) => {
    const id = 'c-' + p.replace(/\./g, '-');
    let v = ler(p); if (Array.isArray(v)) v = v.join('\n');
    const ctl = linhas
      ? `<textarea id="${id}" data-p="${p}" rows="${linhas}"${tipo === 'lista' ? ' data-lista' : ''} placeholder="${esc(ph)}">${esc(v)}</textarea>`
      : tipo === 'check'
        ? `<input id="${id}" data-p="${p}" type="checkbox"${v ? ' checked' : ''}>`
        : `<input id="${id}" data-p="${p}" type="${tipo}" value="${esc(v)}" placeholder="${esc(ph)}">`;
    return tipo === 'check'
      ? `<label class="campo campo--check" for="${id}">${ctl}<span>${rotulo}</span></label>`
      : `<div class="campo"><label for="${id}">${rotulo}</label>${ctl}${dica ? `<small>${dica}</small>` : ''}</div>`;
  };

  const opcoesCursos = (atual) => dados.cursos.map((c) => `<option${c.nome === atual ? ' selected' : ''}>${esc(c.nome)}</option>`).join('')
    + (atual && !dados.cursos.some((c) => c.nome === atual) ? `<option selected>${esc(atual)}</option>` : '');

  const fotoCampo = (rotulo, p) => {
    const f = ler(p) || {}, src = f.src ? (/^(https?:|\/)/.test(f.src) ? f.src : '../' + f.src) : '';
    const emprestada = /wikimedia/.test(f.src || '');
    return `<div class="foto">
      <div class="foto__ver">${src ? `<img src="${esc(src)}" alt="">` : '<span>Sem foto</span>'}</div>
      <div class="foto__dados">
        <p class="foto__rotulo">${rotulo}${emprestada ? ' <em class="selo">foto substituta</em>' : ''}</p>
        <label class="botao botao--leve">Trocar foto<input type="file" accept="image/*" data-foto="${p}" hidden></label>
        ${campo('Descrição da foto (para quem não enxerga)', p + '.alt')}
      </div>
    </div>`;
  };

  const ferramentas = (lista, i, nome) => `<div class="ferr">
    <button type="button" class="ico" data-mover="${lista}" data-i="${i}" data-d="-1" aria-label="Subir ${esc(nome)}"${i === 0 ? ' disabled' : ''}>↑</button>
    <button type="button" class="ico" data-mover="${lista}" data-i="${i}" data-d="1" aria-label="Descer ${esc(nome)}"${i === ler(lista).length - 1 ? ' disabled' : ''}>↓</button>
    <button type="button" class="ico ico--apagar" data-apagar="${lista}" data-i="${i}" aria-label="Apagar ${esc(nome)}">Apagar</button>
  </div>`;

  /* ---------- telas ---------- */
  const TELAS = {
    turmas() {
      const agora = Date.now();
      const linhas = dados.turmas.map((t, i) => {
        const passou = t.data && new Date(t.data).getTime() < agora;
        return `<li class="turma${passou ? ' is-passada' : ''}">
          <div class="campo"><label for="tc-${i}">Curso</label><select id="tc-${i}" data-p="turmas.${i}.curso">${opcoesCursos(t.curso)}</select></div>
          ${campo('Dia e hora', `turmas.${i}.data`, { tipo: 'datetime-local' })}
          ${campo('O que aparece na agenda', `turmas.${i}.texto`, { ph: 'Ex.: Risotto alla milanese e mais dois pratos.' })}
          ${campo('Turma lotada', `turmas.${i}.lotada`, { tipo: 'check' })}
          ${passou ? '<p class="selo">Já passou: não aparece mais no site.</p>' : ''}
          <button type="button" class="ico ico--apagar" data-apagar="turmas" data-i="${i}">Apagar</button>
        </li>`;
      }).join('');
      return `<section class="tela">
        <div class="tela__cab"><h1>Turmas</h1><button class="botao" type="button" data-novo="turmas">Lançar turma</button></div>
        <p class="ajuda">Cada turma lançada aparece na agenda do site, da mais próxima para a mais distante. Turmas que já passaram somem sozinhas. Sem nenhuma turma, a agenda mostra os cursos com “datas a anunciar”.</p>
        ${linhas ? `<ol class="turmas">${linhas}</ol>` : '<p class="vazio">Nenhuma turma lançada ainda.</p>'}
      </section>`;
    },

    cursos() {
      return `<section class="tela">
        <div class="tela__cab"><h1>Cursos</h1><button class="botao" type="button" data-novo="cursos">Novo curso</button></div>
        <p class="ajuda">Os cursos aparecem como abas em “I corsi” e como opções no formulário de reserva. O valor por pessoa aparece no formulário e é multiplicado pelos lugares.</p>
        ${dados.cursos.map((c, i) => `<article class="cartao">
          <div class="cartao__cab"><h2>${esc(c.nome || 'Curso sem nome')}</h2>${ferramentas('cursos', i, c.nome)}</div>
          <div class="grade">
            ${campo('Nome do curso', `cursos.${i}.nome`, { ph: 'Ex.: Risotti' })}
            ${campo('Valor por pessoa', `cursos.${i}.preco`, { ph: 'Ex.: 280', dica: 'Só o número, ou um texto como “a combinar”. Vazio mostra “valor a definir”.' })}
            ${campo('Como se chama no botão', `cursos.${i}.chamada`, { ph: 'risotto', dica: 'Fica “Reservar o curso de …”.' })}
            ${campo('Texto da agenda', `cursos.${i}.agenda`, { ph: 'Risotto alla milanese e mais dois pratos.' })}
          </div>
          <fieldset class="pratos"><legend>Pratos da aula</legend>
            ${(c.pratos || []).map((p, j) => `<div class="prato">
              ${campo('Prato', `cursos.${i}.pratos.${j}.nome`)}
              ${campo('Descrição curta', `cursos.${i}.pratos.${j}.desc`)}
              <button type="button" class="ico ico--apagar" data-apagar="cursos.${i}.pratos" data-i="${j}" aria-label="Apagar prato">Apagar</button>
            </div>`).join('')}
            <button type="button" class="botao botao--leve" data-novo="cursos.${i}.pratos">Adicionar prato</button>
          </fieldset>
          <div class="grade">
            ${campo('Na aula', `cursos.${i}.naAula`, { linhas: 2 })}
            ${campo('Para quem', `cursos.${i}.paraQuem`, { linhas: 2 })}
            ${campo('Datas', `cursos.${i}.datasValor`, { linhas: 2, dica: 'Ex.: “Saem primeiro no grupo das turmas.”' })}
          </div>
          ${fotoCampo('Foto do curso', `cursos.${i}.foto`)}
        </article>`).join('')}
      </section>`;
    },

    produtos() {
      return `<section class="tela">
        <div class="tela__cab"><h1>Despensa</h1><button class="botao" type="button" data-novo="produtos">Novo produto</button></div>
        <p class="ajuda">Os produtos aparecem em “La dispensa”, na ordem desta lista.</p>
        ${dados.produtos.length ? dados.produtos.map((p, i) => `<article class="cartao">
          <div class="cartao__cab"><h2>${esc(p.nome || 'Produto sem nome')}</h2>${ferramentas('produtos', i, p.nome)}</div>
          <div class="grade">
            ${campo('Nome', `produtos.${i}.nome`)}
            ${campo('Preço', `produtos.${i}.preco`, { ph: 'Opcional. Ex.: 45', dica: 'Vazio não mostra preço.' })}
            ${campo('Descrição curta', `produtos.${i}.desc`)}
          </div>
          ${fotoCampo('Foto do produto', `produtos.${i}.foto`)}
        </article>`).join('') : '<p class="vazio">Nenhum produto. A seção fica vazia no site.</p>'}
      </section>`;
    },

    receitas() {
      return `<section class="tela">
        <div class="tela__cab"><h1>Receitas</h1><button class="botao" type="button" data-novo="receitas">Nova receita</button></div>
        <p class="ajuda">Uma linha por ingrediente e uma linha por passo do preparo.</p>
        ${dados.receitas.map((r, i) => `<article class="cartao">
          <div class="cartao__cab"><h2>${esc(r.nome || 'Receita sem nome')}</h2>${ferramentas('receitas', i, r.nome)}</div>
          <div class="grade">
            ${campo('Nome', `receitas.${i}.nome`)}
            ${campo('Descrição curta', `receitas.${i}.desc`)}
            ${campo('Ingredientes', `receitas.${i}.ingredientes`, { linhas: 5, tipo: 'lista' })}
            ${campo('Modo de preparo', `receitas.${i}.preparo`, { linhas: 5, tipo: 'lista' })}
          </div>
        </article>`).join('')}
      </section>`;
    },

    geral() {
      return `<section class="tela">
        <div class="tela__cab"><h1>Avisos e fotos</h1></div>
        <article class="cartao"><div class="grade">
          ${campo('Aviso no topo do site', 'aviso', { ph: 'Benvenuti. As datas das turmas saem primeiro no grupo.' })}
          ${campo('Link do grupo de WhatsApp', 'grupo', { tipo: 'url', ph: 'https://chat.whatsapp.com/…', dica: 'Vira o QR code da agenda. Vazio, o QR abre a própria agenda.' })}
        </div></article>
        <article class="cartao"><h2>Fotos fixas</h2>
          ${fotoCampo('Abertura do site', 'fotos.hero')}
          ${fotoCampo('Retrato do chef', 'fotos.chef')}
          ${fotoCampo('Com a mãe', 'fotos.madre')}
          ${fotoCampo('Agenda (antes de escolher o curso)', 'fotos.tavola')}
        </article>
        <article class="cartao" id="senha-cartao"><h2>Senha do painel</h2>
          <p class="ajuda">Troque a senha inicial por uma sua. A troca vale na hora e encerra o painel aberto em outros aparelhos.</p>
          <div class="grade">
            <div class="campo"><label for="senha-atual">Senha atual</label><input id="senha-atual" type="password" autocomplete="current-password"></div>
            <div class="campo"><label for="senha-nova">Senha nova</label><input id="senha-nova" type="password" autocomplete="new-password" minlength="10"><small>Pelo menos 10 caracteres.</small></div>
            <div class="campo"><label for="senha-repete">Repita a senha nova</label><input id="senha-repete" type="password" autocomplete="new-password"></div>
          </div>
          <div><button class="botao botao--leve" type="button" id="trocar-senha">Trocar senha</button> <span class="aviso-senha" id="senha-aviso" role="status"></span></div>
        </article>
      </section>`;
    },

    reservas() {
      const fmt = (d) => (d ? new Date(d).toLocaleString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '');
      const zap = (n) => { let d = String(n).replace(/\D/g, ''); if (d.length <= 11) d = '55' + d; return 'https://wa.me/' + d; };
      return `<section class="tela">
        <div class="tela__cab"><h1>Reservas</h1><div class="acoes"><button class="botao botao--leve" type="button" id="atualizar">Atualizar</button><button class="botao botao--leve" type="button" id="planilha"${reservas.length ? '' : ' disabled'}>Baixar planilha</button></div></div>
        <p class="ajuda">Pedidos feitos pelo formulário do site. Confirme pelo WhatsApp e marque aqui.</p>
        ${reservas.length ? `<div class="tabela"><table>
          <thead><tr><th>Pedido em</th><th>Nome</th><th>WhatsApp</th><th>Curso</th><th>Turma</th><th class="num">Lugares</th><th>Situação</th><th></th></tr></thead>
          <tbody>${reservas.map((r) => `<tr class="r-${esc(r.status)}">
            <td>${esc(fmt(r.criadaEm))}</td><td>${esc(r.nome)}</td>
            <td><a href="${esc(zap(r.whatsapp))}" target="_blank" rel="noopener">${esc(r.whatsapp)}</a></td>
            <td>${esc(r.aula)}</td><td>${esc(fmt(r.turma)) || '—'}</td><td class="num">${esc(r.lugares)}</td>
            <td><select data-reserva="${esc(r.id)}" aria-label="Situação de ${esc(r.nome)}">${['nova', 'confirmada', 'cancelada'].map((s) => `<option value="${s}"${s === r.status ? ' selected' : ''}>${s}</option>`).join('')}</select></td>
            <td><button type="button" class="ico ico--apagar" data-apagar-reserva="${esc(r.id)}" aria-label="Apagar reserva de ${esc(r.nome)}">Apagar</button></td>
          </tr>`).join('')}</tbody></table></div>` : '<p class="vazio">Nenhum pedido de reserva ainda.</p>'}
      </section>`;
    },
  };

  function desenhar() {
    const y = scrollY;
    $('#conteudo').innerHTML = TELAS[aba]();
    $('#barra').hidden = aba === 'reservas';
    scrollTo(0, y);
  }

  /* ---------- edição ---------- */
  const conteudo = $('#conteudo');
  conteudo.addEventListener('input', (e) => {
    const p = e.target.dataset.p; if (!p) return;
    let v = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
    if (e.target.hasAttribute('data-lista')) v = v.split('\n');
    const antes = ler(p);
    gravar(p, v);
    const m = p.match(/^cursos\.(\d+)\.nome$/); /* renomear um curso leva as turmas junto */
    if (m) dados.turmas.forEach((t) => { if (t.curso === antes) t.curso = v; });
    if (/^(cursos|produtos|receitas)\.\d+\.nome$/.test(p)) { const h = e.target.closest('.cartao')?.querySelector('h2'); if (h) h.textContent = v || 'Sem nome'; }
    estado();
  });
  conteudo.addEventListener('change', (e) => {
    if (e.target.dataset.foto) enviarFoto(e.target);
    if (e.target.dataset.reserva) mudarReserva(e.target.dataset.reserva, e.target.value);
  });

  const NOVOS = {
    turmas: () => ({ curso: (dados.cursos[0] || {}).nome || '', data: '', texto: '', lotada: false }),
    cursos: () => ({ id: 'curso-' + Date.now().toString(36), nome: '', chamada: '', preco: '', agenda: '', pratos: [{ nome: '', desc: '' }], naAula: '', paraQuem: 'Quem cozinha em casa, com ou sem prática.', datasValor: 'Saem primeiro no grupo das turmas.', foto: {} }),
    produtos: () => ({ nome: '', desc: '', preco: '', foto: {} }),
    receitas: () => ({ nome: '', desc: '', ingredientes: [], preparo: [] }),
    pratos: () => ({ nome: '', desc: '' }),
  };

  conteudo.addEventListener('click', async (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.novo) {
      const lista = b.dataset.novo, tipo = lista.split('.').pop();
      const arr = ler(lista) || (gravar(lista, []), ler(lista));
      if (lista === 'turmas') arr.unshift(NOVOS.turmas()); else arr.push(NOVOS[tipo]());
      desenhar(); estado();
      const alvo = lista === 'turmas' ? conteudo.querySelector('.turma select') : [...conteudo.querySelectorAll('.cartao')].pop();
      if (alvo) { alvo.scrollIntoView({ block: 'center' }); (alvo.querySelector?.('input') || alvo).focus?.(); }
    }
    if (b.dataset.apagar) {
      const arr = ler(b.dataset.apagar), i = +b.dataset.i, item = arr[i];
      if (b.dataset.apagar === 'cursos' && dados.turmas.some((t) => t.curso === item.nome) && !confirm('Há turmas lançadas deste curso. Apagar o curso e as turmas dele?')) return;
      if (b.dataset.apagar !== 'turmas' && !b.dataset.apagar.includes('pratos') && !confirm('Apagar “' + (item.nome || 'sem nome') + '”?')) return;
      arr.splice(i, 1);
      if (b.dataset.apagar === 'cursos') dados.turmas = dados.turmas.filter((t) => t.curso !== item.nome);
      desenhar(); estado();
    }
    if (b.dataset.mover) {
      const arr = ler(b.dataset.mover), i = +b.dataset.i, j = i + +b.dataset.d;
      [arr[i], arr[j]] = [arr[j], arr[i]];
      desenhar(); estado();
    }
    if (b.id === 'trocar-senha') trocarSenha(b);
    if (b.id === 'atualizar') carregarReservas();
    if (b.id === 'planilha') baixarPlanilha();
    if (b.dataset.apagarReserva && confirm('Apagar este pedido de reserva?')) {
      try { await api('/api/reservas/' + encodeURIComponent(b.dataset.apagarReserva), { method: 'DELETE' }); reservas = reservas.filter((r) => r.id !== b.dataset.apagarReserva); desenhar(); contarNovas(); }
      catch (err) { alert(err.message); }
    }
  });

  /* ---------- senha ---------- */
  async function trocarSenha(b) {
    const atual = $('#senha-atual').value, nova = $('#senha-nova').value, aviso = $('#senha-aviso');
    if (nova.length < 10) { aviso.textContent = 'A senha nova precisa ter pelo menos 10 caracteres.'; return; }
    if (nova !== $('#senha-repete').value) { aviso.textContent = 'As duas senhas novas não são iguais.'; return; }
    b.disabled = true; aviso.textContent = 'Trocando…';
    try {
      const r = await api('/api/senha', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ atual, nova }) });
      token = r.token; sessionStorage.setItem(CHAVE, token);
      ['#senha-atual', '#senha-nova', '#senha-repete'].forEach((s) => { $(s).value = ''; });
      aviso.textContent = 'Senha trocada. Use a nova da próxima vez que entrar.';
    } catch (err) { aviso.textContent = err.message; }
    finally { b.disabled = false; }
  }

  /* ---------- fotos: reduz no navegador e envia ---------- */
  const reduzir = (arquivo, max = 1600) => new Promise((ok, falha) => {
    const img = new Image(), url = URL.createObjectURL(arquivo);
    img.onload = () => {
      const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas'); c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      c.toBlob((b) => (b ? ok(b) : falha(new Error('Não deu para ler a foto.'))), 'image/jpeg', 0.85);
    };
    img.onerror = () => { URL.revokeObjectURL(url); falha(new Error('Esse arquivo não parece uma foto.')); };
    img.src = url;
  });

  async function enviarFoto(input) {
    const arq = input.files[0], p = input.dataset.foto; if (!arq) return;
    const caixa = input.closest('.foto'); caixa.classList.add('is-enviando'); estado('Enviando a foto…');
    try {
      const blob = await reduzir(arq);
      const r = await api('/api/fotos', { method: 'POST', headers: { 'content-type': 'image/jpeg' }, body: blob });
      const antes = ler(p) || {};
      gravar(p, { src: r.src, alt: antes.alt && !/wikimedia/.test(antes.src || '') ? antes.alt : '' });
      desenhar();
      estado('Foto enviada. Escreva a descrição e salve para publicar.');
      const alt = document.getElementById('c-' + (p + '.alt').replace(/\./g, '-')); if (alt) alt.focus();
    } catch (err) { estado('A foto não foi enviada: ' + err.message); caixa.classList.remove('is-enviando'); }
  }

  /* ---------- reservas ---------- */
  async function carregarReservas() {
    try { reservas = await api('/api/reservas'); } catch (err) { if (aba === 'reservas') { $('#conteudo').innerHTML = `<section class="tela"><h1>Reservas</h1><p class="aviso">${esc(err.message)}</p></section>`; } return; }
    contarNovas();
    if (aba === 'reservas') desenhar();
  }
  const contarNovas = () => { const n = reservas.filter((r) => r.status === 'nova').length, s = $('#novas'); s.textContent = n; s.hidden = !n; };
  async function mudarReserva(id, status) {
    try { await api('/api/reservas/' + encodeURIComponent(id), { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ status }) }); const r = reservas.find((x) => x.id === id); if (r) r.status = status; contarNovas(); desenhar(); }
    catch (err) { alert(err.message); }
  }
  function baixarPlanilha() {
    const col = ['criadaEm', 'nome', 'whatsapp', 'aula', 'turma', 'lugares', 'status'];
    const csv = [col.join(';')].concat(reservas.map((r) => col.map((k) => '"' + String(r[k] ?? '').replace(/"/g, '""') + '"').join(';'))).join('\r\n');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv' })); a.download = 'reservas.csv'; a.click();
  }

  /* ---------- início ---------- */
  if (token) abrir().catch((err) => { if (err.message !== 'sessão') sair(err.message); }); else telaEntrar();
})();

/* Conteúdo do painel (/admin): o site pede /api/conteudo e, se houver lançamentos salvos,
   redesenha turmas, cursos, despensa, receitas, fotos e avisos com eles.
   Sem servidor (arquivo aberto no computador) ou sem nada salvo, fica o texto do próprio index.html. */
window.SITE = window.SITE || { grupo: '', precos: {} };

window.carregarConteudo = () => {
  if (location.protocol === 'file:') return Promise.resolve(null);
  const espera = new Promise((ok) => setTimeout(() => ok(null), 3000));
  const pedido = fetch('/api/conteudo', { headers: { accept: 'application/json' } })
    .then((r) => (r.ok && (r.headers.get('content-type') || '').includes('json') ? r.json() : null))
    .catch(() => null);
  return Promise.race([pedido, espera]).then((c) => {
    if (c && Array.isArray(c.cursos)) { try { aplicarConteudo(c); } catch (e) { console.error('Conteúdo do painel não aplicado', e); } }
    filtrarCreditos();
    return c;
  });
};

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const seguro = (src) => { const s = String(src || '').trim(); return /^(https?:\/\/|\/|fotos\/|[\w-]+\.(webp|jpe?g|png)$)/i.test(s) && !/^javascript:/i.test(s) ? s : ''; };

const imgHTML = (f, { sizes = '', lazy = true, alt = '' } = {}) => {
  const src = seguro(f && f.src);
  if (!src) return '';
  const set = f.srcset && /^https:\/\//.test(f.srcset) ? ` srcset="${esc(f.srcset)}" sizes="${esc(sizes || '100vw')}"` : '';
  const pos = f.pos && /^[\d.]+% [\d.]+%$/.test(f.pos) ? ` style="object-position: ${f.pos}"` : '';
  return `<img src="${esc(src)}"${set} alt="${esc(f.alt || alt)}"${lazy ? ' loading="lazy"' : ''}${pos}>`;
};

const trocaFoto = (slot, f) => {
  const s = document.querySelector(`[data-slot="${slot}"]`), html = imgHTML(f, { lazy: slot !== 'hero', alt: s && s.dataset.alt });
  if (!s || !html) return;
  s.querySelectorAll(':scope > img').forEach((o) => o.remove());
  s.insertAdjacentHTML('afterbegin', html);
};

const NUMEROS = ['Nenhum curso', 'Um curso', 'Dois cursos', 'Três cursos', 'Quatro cursos', 'Cinco cursos', 'Seis cursos', 'Sete cursos', 'Oito cursos'];

function aplicarConteudo(c) {
  const cursos = c.cursos.filter((x) => x && x.nome);
  window.SITE.grupo = String(c.grupo || '').trim();
  window.SITE.precos = Object.fromEntries(cursos.map((x) => [x.nome, String(x.preco || '').trim()]));

  if (c.aviso) document.querySelector('.banner span').textContent = c.aviso;
  Object.entries(c.fotos || {}).forEach(([slot, f]) => trocaFoto(slot, f));

  /* i corsi */
  if (cursos.length) {
    const tabs = document.querySelector('.carta__tabs'), sec = tabs.parentNode;
    sec.querySelectorAll('.carta__panel').forEach((p) => p.remove());
    tabs.innerHTML = cursos.map((x, i) => `<button type="button" role="tab" id="t${i}" aria-controls="p${i}" aria-selected="${i === 0}"${i ? ' tabindex="-1"' : ''}>${esc(x.nome)}</button>`).join('');
    sec.insertAdjacentHTML('beforeend', cursos.map((x, i) => {
      const id = esc(x.id || 'curso-' + i), cham = esc(x.chamada || x.nome.toLowerCase());
      const preco = x.preco ? `<div><dt>Valor</dt><dd>${esc(formataPreco(x.preco))} por pessoa</dd></div>` : '';
      return `<div class="carta__panel" role="tabpanel" id="p${i}" aria-labelledby="t${i}"${i ? ' hidden' : ''}>
        <div class="carta__list">
          <ul class="rows">${(x.pratos || []).filter((p) => p.nome).map((p) => `<li><h3 lang="it">${esc(p.nome)}</h3><p>${esc(p.desc)}</p></li>`).join('')}</ul>
          <details class="curso" id="curso-${id}">
            <summary>Mais sobre o curso</summary>
            <div class="curso__body" hidden>
              <dl>
                ${x.naAula ? `<div><dt>Na aula</dt><dd>${esc(x.naAula)}</dd></div>` : ''}
                ${x.paraQuem ? `<div><dt>Para quem</dt><dd>${esc(x.paraQuem)}</dd></div>` : ''}
                ${preco}
                ${x.datasValor ? `<div><dt>Datas${x.preco ? '' : ' e valor'}</dt><dd>${esc(x.datasValor)}</dd></div>` : ''}
              </dl>
              <figure class="curso__qr" data-qr="curso-${id}" hidden><figcaption>Aponte a câmera e abra o curso de ${cham} no celular.</figcaption></figure>
            </div>
          </details>
          <a class="btn btn--plain" href="#reserva" data-pick="${esc(x.nome)}">Reservar o curso de ${cham}</a>
        </div>
        <figure class="photo carta__photo" data-slot="aula-${id}" data-alt="${esc(x.nome)}">${imgHTML(x.foto, { sizes: '(min-width: 60rem) 45vw, 100vw' })}</figure>
      </div>`;
    }).join(''));
    const lead = document.querySelector('#corsi .head .lead');
    if (lead && NUMEROS[cursos.length]) lead.textContent = NUMEROS[cursos.length] + ' de cucina italiana, com a mão na massa.';
  }

  /* agenda: as turmas lançadas (as que já passaram somem); sem turmas, uma linha por curso */
  const agora = Date.now();
  const turmas = (c.turmas || []).filter((t) => t && t.curso && cursos.some((x) => x.nome === t.curso) && (!t.data || new Date(t.data).getTime() > agora - 6 * 3600e3));
  const linhas = turmas.length ? turmas : cursos.map((x) => ({ curso: x.nome, data: '', texto: x.agenda }));
  document.querySelector('.agenda__list').innerHTML = linhas.map((t) => {
    const lot = t.lotada ? ' <strong class="agenda__lotada">Turma lotada</strong>' : '';
    return `<li data-date="${esc(t.data || '')}"${t.lotada ? ' class="is-full"' : ''}><h3 lang="it">${esc(t.curso)}</h3><p>${esc(t.texto || (cursos.find((x) => x.nome === t.curso) || {}).agenda || '')}${lot}</p><time hidden></time><button class="btn btn--plain" type="button" data-pick="${esc(t.curso)}" data-turma="${esc(t.data || '')}"${t.lotada ? ' disabled' : ''}>Escolher</button></li>`;
  }).join('');

  /* la comanda: um botão por curso */
  const aula = document.querySelector('.comanda__aula');
  aula.innerHTML = '<legend>Curso</legend>' + cursos.map((x, i) => `<input type="radio" name="aula" id="a${i}" value="${esc(x.nome)}"${i ? '' : ' checked'}><label for="a${i}">${esc(x.nome)}</label>`).join('');

  /* la dispensa */
  if (Array.isArray(c.produtos)) {
    document.querySelector('.rail').innerHTML = c.produtos.filter((p) => p && p.nome).map((p, i) =>
      `<li><figure><div class="photo" data-slot="produto-${i}" data-alt="${esc(p.nome)}">${imgHTML(p.foto, { sizes: '(min-width: 60rem) 22vw, 70vw' })}</div><figcaption><h3 lang="it">${esc(p.nome)}</h3><span>${esc(p.desc)}${p.preco ? ` <b class="rail__preco">${esc(formataPreco(p.preco))}</b>` : ''}</span></figcaption></figure></li>`).join('');
  }

  /* le ricette */
  if (Array.isArray(c.receitas)) {
    const lista = (v) => (Array.isArray(v) ? v : String(v || '').split('\n')).map((s) => String(s).trim()).filter(Boolean);
    document.querySelector('.ricette__list').innerHTML = c.receitas.filter((r) => r && r.nome).map((r) => `<details>
      <summary><h3 lang="it">${esc(r.nome)}</h3><span>${esc(r.desc)}</span></summary>
      <div class="ricetta" hidden>
        <ul aria-label="Ingredientes">${lista(r.ingredientes).map((s) => `<li>${esc(s)}</li>`).join('')}</ul>
        <ol aria-label="Modo de preparo">${lista(r.preparo).map((s) => `<li>${esc(s)}</li>`).join('')}</ol>
      </div>
    </details>`).join('');
  }
}

/* Preço: "280" vira "R$ 280,00"; um texto livre ("a combinar") fica como está. */
function formataPreco(v) {
  const s = String(v || '').trim(), n = Number(s.replace(/[^\d,.-]/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.'));
  return /^[R$\s\d.,]+$/.test(s) && isFinite(n) && n > 0 ? n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }) : s;
}
window.formataPreco = formataPreco;
window.valorPreco = (v) => { const s = String(v || '').trim(); if (!/^[R$\s\d.,]+$/.test(s)) return 0; const n = Number(s.replace(/[^\d,.-]/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.')); return isFinite(n) ? n : 0; };

/* Créditos do rodapé: mostra só os das fotos da Wikimedia que ainda aparecem no site. */
function filtrarCreditos() {
  const p = document.querySelector('[data-credits]');
  if (!p) return;
  const usadas = [...document.querySelectorAll('img')].map((i) => decodeURIComponent(i.getAttribute('src') || ''));
  const itens = [...p.querySelectorAll('[data-credito]')];
  const ficam = itens.filter((c) => usadas.some((u) => u.includes(c.dataset.credito)));
  if (ficam.length === itens.length) return;
  p.innerHTML = ficam.length ? 'Fotografias: ' + ficam.map((c) => c.outerHTML).join(', ') + ', via Wikimedia Commons. Pratos: Arthur Bottoni.' : 'Fotografias: Arthur Bottoni.';
}

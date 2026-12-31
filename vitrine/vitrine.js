/* Vitrine: mapa por projeto e botão de instalar, só onde o navegador oferece. Não lê banco nem guarda nada no aparelho. */
(() => {
  const pontos = [...document.querySelectorAll('.mun')], botoes = [...document.querySelectorAll('[data-ver]')], lista = document.getElementById('lista');
  const nome = p => p.querySelector('title').textContent;
  const ver = b => {
    const id = b.dataset.ver, dele = pontos.filter(p => !id || p.dataset.p.split(' ').includes(id));
    botoes.forEach(x => x.setAttribute('aria-pressed', x === b));
    pontos.forEach(p => p.classList.toggle('fora', !dele.includes(p)));
    const nomes = dele.map(nome); if (id && id !== 'quintais') nomes.unshift('Apodi (RN)');
    lista.textContent = id ? nomes.join(', ') + '.' : `Apodi e mais ${dele.length} municípios, em sete estados do Nordeste.`;
  };
  botoes.forEach(b => b.addEventListener('click', () => ver(b))); ver(botoes[0]);
  document.querySelectorAll('[data-mapa]').forEach(a => a.addEventListener('click', () => ver(botoes.find(b => b.dataset.ver === a.dataset.mapa))));

  /* compartilhar: a folha do próprio aparelho quando existe; senão, copia o endereço */
  if (navigator.share || navigator.clipboard) document.querySelectorAll('[data-enviar]').forEach(b => {
    b.hidden = false;
    b.addEventListener('click', async () => {
      const id = b.dataset.enviar, url = new URL('#' + id, location.href).href, title = document.querySelector('#' + id + ' h2').textContent;
      try { if (navigator.share) return await navigator.share({ title, url }); await navigator.clipboard.writeText(url); b.textContent = 'Link copiado'; }
      catch (e) { if (e.name === 'AbortError') return; b.textContent = 'Não copiou'; }
      setTimeout(() => { b.textContent = 'Compartilhar'; }, 2500);
    });
  });

  const botao = document.getElementById('instalar'), como = document.getElementById('como'); let convite = null;
  window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); convite = e; botao.hidden = false; como.textContent = 'Deixe esta página como ícone no seu aparelho.'; });
  botao.addEventListener('click', async () => { if (!convite) return; const c = convite; convite = null; botao.hidden = true; await c.prompt(); });
  window.addEventListener('appinstalled', () => { botao.hidden = true; como.textContent = 'A página está instalada neste aparelho.'; });
})();

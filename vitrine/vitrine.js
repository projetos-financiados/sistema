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

  const botao = document.getElementById('instalar'), como = document.getElementById('como'); let convite = null;
  window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); convite = e; botao.hidden = false; como.textContent = 'Deixe esta página como ícone no seu aparelho.'; });
  botao.addEventListener('click', async () => { if (!convite) return; const c = convite; convite = null; botao.hidden = true; await c.prompt(); });
  window.addEventListener('appinstalled', () => { botao.hidden = true; como.textContent = 'A vitrine está instalada neste aparelho.'; });
})();

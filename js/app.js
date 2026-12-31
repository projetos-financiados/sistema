/* Projetos Financiados — painel da Direção-Geral. Com a entrada única (PF.CENTRAL), pede tudo à central, que lê os projetos por trás.
   Sem ela, ou onde a central ainda não alcança, pede a cada sistema o seu resumo (rpc painel_resumo) com a entrada do próprio sistema. Busca de novo ao voltar para a aba e a cada 5 minutos. */
(function () {
  'use strict';
  const S = { sis: {}, hoje: new Date(), aba: 'agora', proj: 'quintais', busca: '' };
  const $ = s => document.querySelector(s);
  const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const brl = v => 'R$\u00a0' + Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const mi = v => { const n = Number(v || 0); return n >= 1e6 ? 'R$\u00a0' + (n / 1e6).toLocaleString('pt-BR', { maximumFractionDigits: 2 }) + '\u00a0mi'
    : n >= 1e3 ? 'R$\u00a0' + (n / 1e3).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + '\u00a0mil' : brl(n); };
  const pct = (a, b) => b > 0 ? Math.max(0, Math.min(100, a / b * 100)) : 0;
  const pctTxt = (a, b) => pct(a, b).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + '%';
  const dt = s => { if (!s) return '—'; const d = String(s).slice(0, 10).split('-'); return d.length === 3 ? `${d[2]}/${d[1]}/${d[0]}` : esc(s); };
  const hora = s => { if (!s) return ''; const d = new Date(s); return d.toLocaleDateString('pt-BR') + ', ' + d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }).replace(':', 'h'); };
  const dias = (a, b) => Math.round((new Date(b + 'T12:00:00') - new Date(a.getFullYear(), a.getMonth(), a.getDate(), 12)) / 864e5);
  const plural = (n, um, varios) => n + ' ' + (n === 1 ? um : varios);
  const projeto = id => PF.PROJETOS.find(p => p.id === id);

  /* ---------------- dados do painel: ficam fora do site ----------------
     O site é público, então planos, valores e nomes vêm de um arquivo que a pessoa carrega neste aparelho.
     Só aparecem com a entrada feita em um sistema, e saem do aparelho na última saída. */
  const IDS = PF.SISTEMAS.flatMap(s => s.projetos);
  function usarPlano(j) {
    const num = v => typeof v === 'number' && Number.isFinite(v), dia = v => /^\d{4}-\d{2}-\d{2}$/.test(v);
    const serve = j && j.versao === 1 && dia(j.retratoEm) && Array.isArray(j.projetos) && j.projetos.length === IDS.length && new Set(j.projetos.map(p => p.id)).size === IDS.length
      && j.projetos.every(p => IDS.includes(p.id) && PF.SISTEMAS.some(s => s.id === p.sistema && s.projetos.includes(p.id)) && num(p.total) && dia(p.inicio) && dia(p.fim)
        && p.em2012 && num(p.em2012.recebido) && num(p.em2012.pagoFuncern) && num(p.em2012.executado) && Array.isArray(p.em2012.porRubrica));
    if (!serve) return false;
    PF.PROJETOS = j.projetos; PF.ITENS = j.itens || {}; PF.BOLSAS_2012 = j.bolsas || {}; PF.RETRATO_EM = j.retratoEm; return true;
  }
  function tirarPlano() { PF.PROJETOS = []; PF.ITENS = {}; PF.BOLSAS_2012 = {}; PF.RETRATO_EM = null; }
  function lerPlano() { try { return usarPlano(JSON.parse(localStorage.getItem('pf-dados') || 'null')); } catch (e) { return false; } }
  function esquecer(id) { try { localStorage.removeItem('pf-ultimo-' + id); } catch (e) { /* sem acesso */ } }
  const entrou = () => C.estado === 'ok' || PF.SISTEMAS.some(s => S.sis[s.id].sessao && S.sis[s.id].estado !== 'sem_permissao');
  const pronto = () => entrou() && PF.PROJETOS.length > 0;

  /* Cada entrada ou saída muda a vez: resposta pedida antes dela chega atrasada e é descartada, senão os números voltariam à tela depois do Sair. */
  let vez = 0;
  /* sem internet, o signOut do Supabase falha e deixa a sessão guardada: aqui ela sai do aparelho de qualquer jeito */
  async function sairDe(cli, chave) {
    vez++;
    const { error } = await cli.auth.signOut({ scope: 'local' }).catch(e => ({ error: e }));
    if (error) try { ['', '-user', '-code-verifier'].forEach(x => localStorage.removeItem(chave + x)); } catch (e) { /* sem acesso */ }
  }

  /* ---------------- entrada única ----------------
     Quem decide é o banco: sem conta liberada ou sem o código do autenticador, ele não responde. A tela só segue o que ele diz.
     Nada fica gravado no aparelho além da sessão. */
  const C = { estado: 'off' };
  const temCentral = () => !!(PF.CENTRAL && PF.CENTRAL.url && window.supabase);
  function central() {
    if (!C.cli) C.cli = window.supabase.createClient(PF.CENTRAL.url, PF.CENTRAL.chave, { auth: { storageKey: 'pf-central', persistSession: true, autoRefreshToken: true } });
    return C.cli;
  }
  async function duasEtapas() {
    const mfa = central().auth.mfa, { data, error } = await mfa.listFactors(); if (error) throw error;
    if (data.totp.length) { C.fator = data.totp[0].id; C.qr = null; C.estado = 'codigo'; return; }
    if (!C.qr) {
      for (const f of data.all.filter(x => x.factor_type === 'totp')) await mfa.unenroll({ factorId: f.id });   /* cadastro começado e não terminado */
      const n = await mfa.enroll({ factorType: 'totp', issuer: 'Projetos Financiados', friendlyName: 'Painel' }); if (n.error) throw n.error;
      C.fator = n.data.id; C.qr = n.data.totp;
    }
    C.estado = 'cadastrar';
  }
  /* a entrada única acabou: o arquivo que veio dela não pode servir a quem entrar depois por um projeto */
  function tirarPlanoDaCentral() { if (C.temDados) { C.temDados = false; tirarPlano(); lerPlano(); } }
  async function buscarCentral() {
    if (!temCentral()) return;
    const v = vez;
    const { data: ses, error: semRede } = await central().auth.getSession(); if (v !== vez) return;
    if (!semRede && !(ses && ses.session)) tirarPlanoDaCentral();
    if (!ses || !ses.session) { C.estado = semRede ? 'erro' : 'sem_entrada'; C.erro = semRede && 'Confira a internet.'; return; }
    C.email = ses.session.user.email;
    const { data, error } = await central().rpc('painel_central_dados');
    if (v !== vez) return;
    if (error && error.code === '42501') tirarPlanoDaCentral();
    if (error && error.hint === 'duas_etapas') return duasEtapas();
    if (error) { if (error.code === '42501') C.estado = 'sem_permissao'; else if (C.estado !== 'ok') { C.estado = 'erro'; C.erro = error.message; } return; }
    C.estado = 'ok'; C.podeGravar = data.pode_gravar; C.gravadoEm = data.gravado_em;
    if (data.conteudo) C.temDados = usarPlano(data.conteudo);
    /* com a entrada única, nada além da sessão fica no aparelho: apaga o que a versão anterior guardou */
    if (C.temDados) { try { localStorage.removeItem('pf-dados'); } catch (e) { /* sem acesso */ } PF.SISTEMAS.forEach(s => esquecer(s.id)); }
  }
  /* devolve true quando a central resolveu este sistema */
  async function lerPelaCentral(s, st) {
    st.central = false; st.ultimo = null;
    if (C.estado !== 'ok') return false;
    const v = vez;
    const { data, error } = await central().rpc('painel_central_ler', { p_sistema: s.id }); if (v !== vez) return true;
    const r = error ? { estado: 'erro', erro: error.message } : data;
    if (r.estado === 'nao_ligado') return false;
    if (r.estado !== 'ok') { st.falhaCentral = r.erro; st.ultimo = r.resumo ? { r: r.resumo, em: r.lido_em } : null; return false; }
    st.central = true; st.falhaCentral = null; st.estado = 'ok'; st.resumo = r.resumo; st.lidoEm = r.lido_em; return true;
  }

  /* ---------------- ligação com os sistemas ---------------- */
  function cliente(s) {
    if (!s.url || !window.supabase) return null;
    if (!S.sis[s.id].cli) S.sis[s.id].cli = window.supabase.createClient(s.url, s.chave, { auth: { storageKey: 'pf-' + s.id, persistSession: true, autoRefreshToken: true } });
    return S.sis[s.id].cli;
  }
  function guardado(id) { try { return JSON.parse(localStorage.getItem('pf-ultimo-' + id) || 'null'); } catch (e) { return null; } }
  function guardar(id, r) { try { localStorage.setItem('pf-ultimo-' + id, JSON.stringify({ r, em: new Date().toISOString() })); } catch (e) { /* sem espaço */ } }

  async function buscarUm(s) {
    const st = S.sis[s.id], v = vez;
    if (await lerPelaCentral(s, st)) return;
    if (!s.url) { st.estado = 'sem_resumo'; return; }
    const c = cliente(s); if (!c) { st.estado = 'erro'; st.erro = 'Sem a biblioteca do Supabase.'; return; }
    const { data: ses, error: semRede } = await c.auth.getSession(); if (v !== vez) return;
    if (!ses || !ses.session) { st.estado = st.falhaCentral && C.estado === 'ok' ? 'erro' : 'sem_entrada'; st.erro = st.falhaCentral; st.sessao = false; st.resumo = null; if (!semRede) esquecer(s.id); return; }
    st.sessao = true;
    st.email = ses.session.user.email;
    const { data, error } = await c.rpc('painel_resumo'); if (v !== vez) return;
    if (error) { st.estado = error.code === '42501' ? 'sem_permissao' : 'erro'; st.erro = error.message; if (st.estado === 'sem_permissao') { st.resumo = null; esquecer(s.id); } return; }
    st.estado = 'ok'; st.resumo = data; st.lidoEm = new Date().toISOString(); guardar(s.id, data);
  }
  /* a busca automática não pode apagar o e-mail e a senha que a pessoa está digitando */
  const digitando = () => [...document.querySelectorAll('form.entrar input')].some(i => i.value);
  /* uma busca por vez: quem chama no meio espera a mesma. Passados 20 s sem resposta, começa outra. */
  let andamento = null, desde = 0;
  function buscar() {
    if (andamento && Date.now() - desde > 20000) { vez++; andamento = null; }
    if (!andamento) { desde = Date.now(); const a = andamento = buscarTudo().finally(() => { if (andamento === a) andamento = null; }); }
    return andamento;
  }
  function recomecar() { vez++; andamento = null; return buscar(); }
  async function buscarTudo() {
    const v = vez;
    $('#buscar').disabled = true;
    await buscarCentral().catch(e => { if (v === vez && C.estado !== 'ok') { C.estado = 'erro'; C.erro = String(e.message || e); } });
    await Promise.all(PF.SISTEMAS.map(s => buscarUm(s).catch(e => { if (v !== vez) return; S.sis[s.id].estado = 'erro'; S.sis[s.id].erro = String(e.message || e); })));
    if (v !== vez) return;
    $('#buscar').disabled = false; S.hoje = new Date();
    if (!digitando()) desenhar();
  }

  /* ---------------- números de cada projeto ---------------- */
  function dados(p) {
    const s = PF.SISTEMAS.find(x => x.id === p.sistema); const st = S.sis[s.id];
    let r = st.estado === 'ok' ? st.resumo : null, fonte = 'vivo', lido = st.lidoEm;
    if (!r && (st.ultimo || st.sessao)) { const g = st.ultimo || guardado(s.id); if (g) { r = g.r; fonte = 'guardado'; lido = g.em; } }
    const base = { p, s, st, fonte: r ? fonte : 'retrato', lido, total: p.total, recebido: p.em2012.recebido, pagoFuncern: p.em2012.pagoFuncern,
      executado: p.em2012.executado, comprometido: 0, itens: p.em2012.porRubrica.map(x => ({ nome: x.nome, previsto: x.previsto, pago: x.pago, comprometido: 0 })),
      bolsasPagas: (PF.BOLSAS_2012[p.id] || []), bolsistas: [], atualizado: null };
    if (r && Array.isArray(r.projetos)) r = r.projetos.find(x => x.projeto === p.id) || null;
    if (!r || r.projeto !== p.id) return Object.assign(base, { fonte: 'retrato' });
    /* o sistema respondeu, mas ainda não tem a planilha da FUNCERN: zero aqui seria número errado, então vale o retrato */
    if (!r.planilha) return Object.assign(base, { fonte: 'retrato', semPlanilha: true });
    const plano = Array.isArray(r.itens) && r.itens.length ? r.itens : PF.ITENS[p.id] || [];
    const itens = plano.map(i => { const v = (r.por_item || []).filter(x => x.item === i.id);
      return { nome: i.nome, previsto: i.previsto, pago: v.reduce((a, x) => a + Number(x.pago || 0), 0), comprometido: v.reduce((a, x) => a + Number(x.comprometido || 0), 0) }; });
    const fora = (r.por_item || []).filter(x => !plano.some(i => i.id === x.item));
    if (fora.length) itens.push({ nome: 'Fora do orçamento (sem item na planilha)', previsto: 0, pago: fora.reduce((a, x) => a + Number(x.pago || 0), 0), comprometido: fora.reduce((a, x) => a + Number(x.comprometido || 0), 0) });
    const nomeItem = id => (plano.find(i => i.id === id) || {}).nome || 'Bolsa';
    return Object.assign(base, {
      /* zero = a planilha não tem linha de repasse do financiador, não que nada foi recebido: vale o arquivo de dados */
      recebido: Number(r.planilha.total_recebido) || base.recebido,
      executado: itens.reduce((a, x) => a + x.pago, 0), comprometido: itens.reduce((a, x) => a + x.comprometido, 0), itens,
      bolsasPagas: (r.bolsas_pagas || []).map(b => Object.assign({}, b, { item: nomeItem(b.item) })),
      bolsistas: r.bolsistas || [], atualizado: r.atualizado_em, planilhaEm: r.planilha && r.planilha.posicao_em });
  }
  function prazo(d) {
    const p = d.p, resta = dias(S.hoje, p.fim), passados = Math.max(1, -dias(S.hoje, p.inicio)) / 30.44, mesesResta = Math.max(0, resta) / 30.44;
    const saldo = Math.max(0, d.total - d.executado), ritmo = d.executado / passados, precisa = mesesResta > 0 ? saldo / mesesResta : saldo;
    const tempo = pct(-dias(S.hoje, p.inicio), dias(new Date(p.inicio + 'T12:00:00'), p.fim));
    let nivel = 'ok', motivo = 'No ritmo para usar o recurso no prazo.';
    /* prazo em aberto (campo fimAConfirmar do arquivo de dados): não contar dias nem dizer que terminou */
    const aberto = p.fimAConfirmar === true;
    if (aberto && saldo > 0) { nivel = 'bad'; motivo = `Prazo a confirmar, com ${mi(saldo)} sem usar.`; }
    else if (resta < 0 && saldo > 0) { nivel = 'bad'; motivo = 'A vigência terminou com saldo.'; }
    else if (resta <= 30 && saldo > 0) { nivel = 'bad'; motivo = resta === 0 ? `Termina hoje com ${mi(saldo)} sem usar.` : `${resta === 1 ? 'Falta 1 dia' : `Faltam ${resta} dias`} e sobram ${mi(saldo)}.`; }
    else if (resta <= 120 && saldo > 0.3 * d.total) { nivel = 'warn'; motivo = `Faltam ${plural(resta, 'dia', 'dias')} para usar ${pctTxt(saldo, d.total)} do recurso.`; }
    else if (ritmo > 0 && precisa > 3 * ritmo) { nivel = 'warn'; motivo = `Precisa gastar ${mi(precisa)} por mês; o ritmo até agora é ${mi(ritmo)}.`; }
    else if (ritmo === 0 && saldo > 0 && tempo > 10) { nivel = 'warn'; motivo = 'Nada executado até agora.'; }
    return { aberto, resta, saldo, ritmo, precisa, tempo, nivel, motivo, parado: Math.max(0, d.recebido - d.executado) };
  }

  /* ---------------- pedaços da tela ---------------- */
  const NIVEL = { bad: 0, warn: 1, ok: 2 };
  const PALAVRA = { bad: 'Urgente', warn: 'Atenção', ok: 'Em dia' };
  const selo = (nivel, txt) => `<span class="selo ${nivel}">${esc(txt)}</span>`;
  const barra = (v, cls) => `<div class="trilho" aria-hidden="true"><div class="${cls || ''}" style="width:${v.toFixed(1)}%"></div></div>`;
  const cabeca = (titulo, sob, extra) => `<header class="faixa"><div class="dentro"><h1>${titulo}</h1>${sob ? `<p class="sob">${sob}</p>` : ''}${extra || ''}</div></header>`;
  const tempoTxt = z => z.aberto ? 'prazo a confirmar' : z.resta < 0 ? 'vigência encerrada' : z.resta === 0 ? 'termina hoje' : z.resta <= 120 ? (z.resta === 1 ? 'falta 1 dia' : `faltam ${z.resta} dias`) : `faltam ${Math.round(z.resta / 30.44)} meses`;
  const vigencia = p => p.fimAConfirmar ? `desde ${dt(p.inicio)}, término a confirmar` : `de ${dt(p.inicio)} a ${dt(p.fim)}`;
  const ESTADO = {
    ok: ['ok', 'Conectado'], sem_entrada: ['warn', 'Falta entrar'], sem_permissao: ['bad', 'Sem permissão'],
    erro: ['bad', 'Sem resposta'], sem_resumo: ['idle', 'Ainda não ligado'], buscando: ['idle', 'Buscando…']
  };
  /* por que o painel mostra o retrato: só 'erro' é falha do sistema */
  const PORQUE_RETRATO = {
    sem_entrada: ', falta entrar neste sistema na aba Sistemas', sem_resumo: ', projeto ainda não ligado ao painel',
    sem_permissao: ', esta conta não tem permissão no sistema', erro: ', o sistema não respondeu', buscando: ', buscando os números'
  };
  /* abre em outra aba: a seta avisa */
  const abrirSistema = s => s.endereco ? `<a class="btn sec" href="${esc(s.endereco)}" target="_blank" rel="noopener">Abrir sistema<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M5 11 11 5M6 5h5v5"/></svg></a>` : '';
  function fonteTxt(d) {
    if (d.fonte === 'vivo') return 'Ao vivo' + (d.atualizado ? ', mudou em ' + hora(d.atualizado) : '');
    if (d.fonte === 'guardado') return 'Último dado lido em ' + hora(d.lido);
    /* projeto atualizado pela planilha da FUNCERN traz a data dela no arquivo de dados (planilhaEm) */
    const pl = d.p.em2012.planilhaEm;
    return (pl ? 'Planilha da FUNCERN de ' + dt(pl) : 'Retrato de ' + dt(PF.RETRATO_EM)) + (d.semPlanilha ? ', falta importar a planilha da FUNCERN no sistema' : PORQUE_RETRATO[d.st.estado] || '');
  }
  const porUrgencia = D => D.map(d => [d, prazo(d)]).sort((a, b) => NIVEL[a[1].nivel] - NIVEL[b[1].nivel] || a[1].resta - b[1].resta);

  /* O roçado: cada projeto é um canteiro no calendário. O comprimento é a vigência; a parte plantada é o que já foi gasto. */
  function rocado(D) {
    const t = s => new Date(s + 'T12:00:00').getTime();
    const mes = (s, soma) => { const d = new Date(s + 'T12:00:00'); return new Date(d.getFullYear(), d.getMonth() + soma, 1, 12).getTime(); };
    const ini = mes(D.map(d => d.p.inicio).sort()[0], 0), fim = mes(D.map(d => d.p.fim).sort().pop(), 1);
    const x = v => (v - ini) / (fim - ini) * 100, hj = x(S.hoje.getTime());
    const anos = []; for (let a = new Date(ini).getFullYear() + 1; new Date(a, 0, 1).getTime() < fim; a++) anos.push(a);
    const linhas = porUrgencia(D).map(([d, z]) => {
      const l = x(t(d.p.inicio)), w = x(t(d.p.fim)) - l, g = pct(d.executado, d.total);
      const txt = `${pctTxt(d.executado, d.total)} usado, ${tempoTxt(z)}`;
      return `<a class="canteiro ${z.nivel}" href="#recursos" data-proj="${d.p.id}" aria-label="${esc(d.p.nome)}: ${txt}. Vigência ${vigencia(d.p)}. Ver recursos.">
        <span class="nome">${esc(d.p.nome)}<small>${mi(d.total)}</small></span>
        <span class="pista"><span class="terra" style="--l:${l.toFixed(2)}%;--w:${w.toFixed(2)}%;--h:${z.tempo.toFixed(1)}%"><span class="planta" style="--g:${g.toFixed(2)}%"></span></span>
        <span class="rotulo${l + w > 70 ? ' dentro-terra' : ''}" style="--f:${(l + w).toFixed(2)}%;--l:${l.toFixed(2)}%">${txt}</span></span></a>`; }).join('');
    return `<div class="rocado" style="--hoje:${hj.toFixed(2)}%">
      <div class="regua" aria-hidden="true"><span></span><span class="pista">${anos.map(a => `<i style="left:${x(new Date(a, 0, 1).getTime()).toFixed(2)}%">${a}</i>`).join('')}</span></div>
      <div class="linhas">${linhas}<div class="hoje" aria-hidden="true"><span></span><span class="pista"><i></i></span></div></div>
      <p class="chave"><span><i class="am-planta"></i>já gasto</span><span><i class="am-terra"></i>vigência do projeto</span><span><i class="am-hoje"></i>hoje</span><span class="frase">Se o gasto não alcança a linha de hoje, ele está atrás do prazo.</span></p>
    </div>`;
  }

  function manchete(D) {
    const L = porUrgencia(D).filter(([, z]) => z.nivel === 'bad');
    if (!L.length) return ['Nenhum recurso vence nos próximos 30 dias', ''];
    const quando = z => z.resta < 0 ? 'terminou' : z.resta === 0 ? 'termina hoje' : z.resta === 1 ? 'termina amanhã' : `termina em ${z.resta} dias`;
    const [d, z] = L[0], resto = L.slice(1);
    const quem = (p, y) => y.aberto ? `${esc(p.nome)} está com o prazo a confirmar` : p.prazoDe ? `${esc(p.nome)}: ${esc(p.prazoDe)} ${quando(y)}` : `${esc(p.nome)} ${quando(y)}`;
    return [`${quem(d.p, z)}${z.aberto ? ' e' : ' com'} ${mi(z.saldo)} sem usar`,
      resto.length ? resto.map(([e, y]) => `${quem(e.p, y)}, com ${mi(y.saldo)} sem usar.`).join(' ') : ''];
  }

  function telaAgora(D) {
    const T = k => D.reduce((a, d) => a + d[k], 0), tot = T('total'), rec = T('recebido'), pag = T('pagoFuncern'), exe = T('executado');
    const [h, sub] = manchete(D), vivos = PF.SISTEMAS.filter(s => S.sis[s.id].estado === 'ok').length;
    const etapa = (nome, v, nota, cls) => `<li class="${cls || ''}"><span class="q">${nome}</span><b>${mi(v)}</b>${barra(pct(v, tot))}<span class="m">${nota}</span></li>`;
    return cabeca(h, sub, rocado(D)) + `
      <div class="dentro corpo">
      <section aria-labelledby="h-cam"><h2 id="h-cam">Até onde o dinheiro chegou</h2>
        <ol class="caminho">
          ${etapa('Carteira', tot, plural(D.length, 'projeto', 'projetos'))}
          ${etapa('Recebido dos financiadores', rec, pctTxt(rec, tot) + ' da carteira')}
          ${etapa('Pago à FUNCERN', pag, rec > pag ? mi(rec - pag) + ' recebidos sem repasse registrado' : 'Tudo repassado', rec > pag ? 'nota-warn' : '')}
          ${etapa('Executado', exe, pctTxt(exe, tot) + ' da carteira')}
        </ol></section>
      <section aria-labelledby="h-pj"><div class="cab"><h2 id="h-pj">Projetos, do mais urgente ao mais folgado</h2>
        <a href="#sistemas">${vivos ? `${vivos} de ${PF.SISTEMAS.length} sistemas ao vivo` : 'Nenhum sistema ao vivo'}</a></div>
        <div class="lista">${porUrgencia(D).map(linhaProjeto).join('')}</div></section></div>`;
  }
  function linhaProjeto([d, z]) {
    const motivos = [z.motivo, d.p.avisoPrazo].filter(Boolean), noIfrn = d.recebido - d.pagoFuncern;
    if (z.parado > 100000 && noIfrn > 0) motivos.push(`${mi(noIfrn)} recebidos, sem pagamento à FUNCERN registrado.`);
    if (d.st.estado === 'erro' || d.st.estado === 'sem_permissao') motivos.push(`O sistema não entregou os números: ${String(d.st.erro || 'tente de novo em Sistemas').replace(/\.$/, '')}.`);
    return `<article class="projeto"><div class="quem"><h3>${esc(d.p.nome)}</h3><span class="m">${esc(d.p.financiador)}, ${d.p.fimAConfirmar ? 'término a confirmar' : (d.p.prazoDe ? esc(d.p.prazoDe) + ' ' : '') + 'até ' + dt(d.p.fim)}</span></div>
      <div class="porque">${selo(z.nivel, PALAVRA[z.nivel])}<p>${motivos.map(esc).join('<br>')}</p></div>
      <div class="quanto"><b>${brl(d.executado)}</b><span class="m">de ${brl(d.total)}</span></div>
      <div class="onde"><span class="m fonte ${d.fonte}">${esc(fonteTxt(d))}</span><span class="links"><a class="btn sec" href="#bolsas" data-proj="${d.p.id}">Ver bolsas</a>${abrirSistema(d.s)}</span></div></article>`;
  }

  const escolher = D => `<label class="esc"><span>Projeto</span><select id="proj">${D.map(x => `<option value="${x.p.id}"${x.p.id === S.proj ? ' selected' : ''}>${esc(x.p.nome)}</option>`).join('')}</select></label>`;
  const cel = (rot, v, cls) => `<td class="n ${cls || ''}" data-l="${rot}">${v}</td>`;

  function telaRecursos(D) {
    const T = k => D.reduce((a, d) => a + d[k], 0), d = D.find(x => x.p.id === S.proj) || D[0];
    const colunas = (o, forte) => cel('Total', brl(o.total)) + cel('Recebido', brl(o.recebido)) + cel('Pago à FUNCERN', brl(o.pagoFuncern)) + cel('Executado', forte ? `<b>${brl(o.executado)}</b>` : brl(o.executado)) + cel('Comprometido', brl(o.comprometido)) + cel('Saldo', brl(o.total - o.executado));
    const soma = { total: T('total'), recebido: T('recebido'), pagoFuncern: T('pagoFuncern'), executado: T('executado'), comprometido: T('comprometido') };
    const itens = d.itens.slice().sort((a, b) => b.previsto - a.previsto);
    return cabeca('Recursos', `${mi(soma.total - soma.executado)} ainda por executar na carteira.`) + `
      <div class="dentro corpo">
      <section aria-labelledby="h-orc"><h2 id="h-orc">Orçado e executado</h2>
        <div class="rolar"><table class="ficha"><thead><tr><th>Projeto</th><th class="n">Total</th><th class="n">Recebido</th><th class="n">Pago à FUNCERN</th><th class="n">Executado</th><th class="n">Comprometido</th><th class="n">Saldo</th><th>Fonte</th></tr></thead><tbody>
        ${D.map(x => `<tr><td class="tit">${esc(x.p.nome)}</td>${colunas(x, true)}<td class="m" data-l="Fonte">${x.fonte === 'vivo' ? 'Ao vivo' : x.fonte === 'guardado' ? 'Último lido' : x.p.em2012.planilhaEm ? 'Planilha ' + dt(x.p.em2012.planilhaEm).slice(0, 5) : 'Retrato ' + dt(PF.RETRATO_EM).slice(0, 5)}</td></tr>`).join('')}
        <tr class="soma"><td class="tit">Carteira</td>${colunas(soma)}<td></td></tr></tbody></table></div></section>
      <section aria-labelledby="h-rb"><div class="cab"><h2 id="h-rb">Por rubrica</h2>${escolher(D)}</div>
        <div class="rolar"><table class="ficha"><thead><tr><th>Rubrica</th><th class="n">Previsto</th><th class="n">Pago</th><th class="n">Comprometido</th><th class="n">Saldo</th><th>Uso</th></tr></thead><tbody>
        ${itens.map(i => { const uso = i.pago + i.comprometido, passou = uso > i.previsto;
          return `<tr><td class="tit">${esc(i.nome)}</td>${cel('Previsto', brl(i.previsto))}${cel('Pago', brl(i.pago))}${cel('Comprometido', brl(i.comprometido))}${cel('Saldo', brl(i.previsto - uso), passou ? 'passou' : '')}<td class="uso" data-l="Uso"><span>${passou ? 'Passou do previsto' : pctTxt(uso, i.previsto || 1)}</span>${barra(pct(uso, i.previsto || 1), passou ? 'estouro' : '')}</td></tr>`; }).join('')}
        </tbody></table></div><p class="m">${esc(fonteTxt(d))}${d.planilhaEm ? '. Planilha da FUNCERN com gastos até ' + dt(d.planilhaEm) : ''}.</p></section></div>`;
  }

  function telaVencer(D) {
    const L = porUrgencia(D);
    return cabeca('Recurso a vencer', 'O que falta gastar em cada projeto e o tempo que resta para isso.') + `
      <div class="dentro corpo"><div class="vencer">${L.map(([d, z]) => { const longe = z.resta > 120, vezes = z.ritmo > 0 ? z.precisa / z.ritmo : 0;
        return `<article class="prazo ${z.nivel}">
        <div class="conta"><b>${z.aberto ? '?' : z.resta < 0 ? 'Fim' : longe ? Math.round(z.resta / 30.44) : z.resta === 0 ? 'Hoje' : z.resta}</b><span>${z.aberto ? 'prazo a confirmar' : z.resta < 0 ? 'vigência encerrada' : longe ? 'meses restantes' : z.resta === 0 ? 'é o último dia' : z.resta === 1 ? 'dia restante' : 'dias restantes'}</span></div>
        <div class="corpo-prazo"><div class="lin"><h2>${esc(d.p.nome)}</h2>${selo(z.nivel, PALAVRA[z.nivel])}</div>
          <p class="motivo">${esc(z.motivo)}</p>${d.p.avisoPrazo ? `<p>${esc(d.p.avisoPrazo)}</p>` : ''}
          <div class="dupla"><span>Gasto</span>${barra(pct(d.executado, d.total))}<b>${pctTxt(d.executado, d.total)}</b>${z.aberto ? '' : `<span>Prazo passado</span>${barra(z.tempo, 'tempo')}<b>${pctTxt(z.tempo, 100)}</b>`}</div>
          <dl><div><dt>Saldo a executar</dt><dd>${brl(z.saldo)}</dd></div><div><dt>Recebido e não executado</dt><dd>${brl(z.parado)}</dd></div>
            <div><dt>Gasto por mês até agora</dt><dd>${mi(z.ritmo)}</dd></div><div><dt>Necessário por mês</dt><dd>${z.aberto ? 'A confirmar' : z.resta > 30 ? mi(z.precisa) + (vezes >= 1.5 ? `<small>${Math.round(vezes)} vezes o ritmo atual</small>` : '') : z.resta < 0 ? 'Prazo encerrado' : 'Todo o saldo já'}</dd></div></dl>
          <p class="m">Vigência ${vigencia(d.p)}. ${esc(d.p.contrato)}.</p></div></article>`; }).join('')}</div></div>`;
  }

  function telaBolsas(D) {
    const d = D.find(x => x.p.id === S.proj) || D[0], q = S.busca.toLowerCase();
    const bate = n => !q || String(n || '').toLowerCase().includes(q);
    const pagas = d.bolsasPagas.filter(b => bate(b.favorecido || 'Sem nome na planilha') || bate(b.item));
    const porPessoa = {}; d.bolsasPagas.forEach(b => { const k = b.favorecido || 'Sem nome na planilha'; const v = porPessoa[k] || (porPessoa[k] = { n: 0, pago: 0, comp: 0 });
      v.n += b.vezes || 1; if (b.situacao === 'comprometido') v.comp += Number(b.valor); else v.pago += Number(b.valor); });
    const pessoas = d.bolsistas.filter(b => bate(b.nome));
    const linhas = Object.entries(porPessoa).filter(([k]) => bate(k)).sort((a, b) => b[1].pago - a[1].pago);
    const maior = Math.max(1, ...Object.values(porPessoa).map(v => v.pago + v.comp));
    /* o retrato pode ter o valor da rubrica sem ter a lista de nomes: dizer isso, em vez de "nenhuma bolsa" */
    const semLista = d.itens.filter(i => /^Bolsa/.test(i.nome)).reduce((a, i) => a + i.pago, 0);
    const vazio = q && d.bolsasPagas.length ? 'Nenhum nome ou bolsa com essa busca.' : semLista > 0 ? `As rubricas registram ${brl(semLista)} pagos em bolsas, mas os nomes ainda não chegaram ao painel. Eles aparecem quando o sistema entregar o resumo.` : 'Nenhuma bolsa paga até agora.';
    const filtros = `<div class="filtros">${escolher(D)}<label class="esc"><span>Buscar nome</span><input id="busca" type="search" value="${esc(S.busca)}" autocomplete="off"></label></div>`;
    return cabeca('Bolsas', 'Cada bolsista e cada bolsa paga.', filtros) + `
      <div class="dentro corpo">${!linhas.length && !pagas.length ? `<p class="vazio">${vazio}</p>` : `<div class="duas">
      <section aria-labelledby="h-pp"><h2 id="h-pp">Total por pessoa</h2>
        <ul class="pessoas">${linhas.map(([k, v]) => `<li><span class="lin"><b>${esc(k)}</b><b class="v">${brl(v.pago)}</b></span>${barra(pct(v.pago + v.comp, maior))}<span class="m">${plural(v.n, 'bolsa', 'bolsas')}${v.comp ? ', mais ' + brl(v.comp) + ' comprometidos' : ''}</span></li>`).join('') || '<li class="m">Nenhum nome com essa busca.</li>'}</ul></section>
      <section aria-labelledby="h-bp"><div class="cab"><h2 id="h-bp">Cada bolsa paga</h2><span class="m">${plural(pagas.length, 'lançamento', 'lançamentos')}</span></div>
        <div class="rolar"><table class="ficha estreita"><thead><tr><th>Bolsista</th><th>Data</th><th class="n">Valor</th><th>Situação</th></tr></thead><tbody>
        ${pagas.map(b => `<tr><td class="tit">${esc(b.favorecido || 'Sem nome na planilha')}<small>${esc(b.item)}</small></td><td data-l="Data">${b.data ? dt(b.data) : (b.vezes ? plural(b.vezes, 'mês', 'meses') : 'Sem data')}</td>${cel('Valor', brl(b.valor))}<td data-l="Situação">${b.situacao === 'comprometido' ? selo('warn', 'Comprometida') : selo('ok', 'Paga')}</td></tr>`).join('')}
        </tbody></table></div></section></div>`}
      ${d.fonte === 'retrato' ? '' : `<section aria-labelledby="h-eq"><div class="cab"><h2 id="h-eq">Equipe com bolsa no sistema</h2><span class="m">${plural(pessoas.length, 'pessoa', 'pessoas')}</span></div><div class="rolar"><table class="ficha"><thead><tr><th>Nome</th><th>Função</th><th>Estado</th><th>Desde</th><th>Meses pedidos no sistema</th></tr></thead><tbody>
        ${pessoas.map(b => `<tr><td class="tit">${esc(b.nome)}${b.situacao === 'desligada' ? `<small>Desligada em ${dt(b.fim)}</small>` : ''}</td><td data-l="Função">${esc(PF.FUNCOES[b.funcao] || b.funcao)}</td><td data-l="Estado">${esc(b.uf || '—')}</td><td data-l="Desde">${dt(b.inicio)}</td>
          <td data-l="Meses pedidos"><span class="meses">${(b.meses || []).map(m => `<span class="mes ${esc(m.situacao)}" title="${esc(m.situacao)}">${esc(m.mes.slice(5))}/${esc(m.mes.slice(2, 4))} ${m.situacao === 'lancada' ? '✓' : m.situacao === 'devolvida' ? '✕' : '…'}</span>`).join('') || 'nenhum'}</span></td></tr>`).join('')}
      </tbody></table></div><p class="m">✓ lançada no Arlo, … pedida ou com aval, ✕ devolvida. A bolsa só conta como paga quando aparece na planilha da FUNCERN.</p></section>`}
      <p class="m">${esc(fonteTxt(d))}.</p></div>`;
  }

  const campos = '<label><span>E-mail</span><input name="email" type="email" required autocomplete="username"></label><label><span>Senha</span><span class="senha"><input name="senha" type="password" required autocomplete="current-password"><button type="button" data-olho aria-label="Mostrar a senha">Mostrar</button></span></label><p class="falha" role="alert" hidden></p><button class="btn">Entrar</button></form>';
  const formEntrar = s => `<form class="entrar" data-sis="${s.id}">${campos}`;
  const sairCentral = '<div><button class="btn sec" data-sair-central>Sair</button></div>', outraConta = sairCentral.replace('Sair<', 'Usar outra conta<');
  /* a conta da entrada única é a do sistema onde ela mora: a tela diz qual, e manda para lá quem esqueceu a senha */
  const casa = () => PF.SISTEMAS.find(s => s.url === PF.CENTRAL.url) || { nome: 'do projeto', endereco: '' };
  const formCodigo = botao => `<form class="entrar" data-codigo><label><span>Código de 6 números</span><input name="codigo" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9 ]{6,7}" maxlength="7" required></label><p class="falha" role="alert" hidden></p><button class="btn">${botao}</button></form>`;
  /* cada estado da entrada única: título, frase e corpo */
  const PORTA = {
    sem_entrada: () => ['Entre no painel', `Use a conta do sistema ${esc(casa().nome)}. Ela abre todos os projetos.`,
      '<form class="entrar" data-central>' + campos + (casa().endereco ? `<p class="m"><a href="${esc(casa().endereco)}">Esqueceu a senha? Crie outra no sistema ${esc(casa().nome)}</a></p>` : '')],
    codigo: () => ['Digite o código', 'Abra o aplicativo autenticador no celular e veja o código de Projetos Financiados.', formCodigo('Confirmar') + outraConta],
    cadastrar: () => ['Proteja a sua entrada', 'Só na primeira vez. Depois, basta o código do aplicativo.',
      `<ol class="passos"><li>Tenha um aplicativo autenticador no celular, como o Google Authenticator ou o Senhas do iPhone.</li>
        <li>Leia este código com ele.<img class="qr" src="${esc(C.qr.qr_code)}" alt="Código QR para o aplicativo autenticador" width="200" height="200">
          <span class="m">Está no celular? <a href="${esc(C.qr.uri)}">Abra no autenticador</a> ou digite nele a chave <code>${esc(C.qr.secret)}</code></span></li>
        <li>Digite os 6 números que aparecerem.</li></ol>` + formCodigo('Ativar e entrar') + outraConta],
    sem_permissao: () => ['Esta conta não está liberada', 'Saia e entre com uma conta autorizada pela Direção-Geral.', sairCentral],
    erro: () => ['A entrada não respondeu', esc(C.erro || ''), '<div><button class="btn" data-tentar-central>Tentar de novo</button></div>']
  };
  const escolherArquivo = txt => `<label class="btn arquivo">${txt}<input id="dados" type="file" accept=".json,application/json"></label>`;
  /* a senha já passou e falta o código: a tela espera por ele, mesmo com um sistema aberto pela entrada dele */
  const noMeio = () => ['codigo', 'cadastrar'].includes(C.estado);
  const FOLHETOS = [['quintais', 'Mulheres & Quintais'], ['alimentam', 'Saberes que Alimentam'], ['cultivam', 'Saberes que Cultivam'], ['mineiro', 'Agroecologia Urbana'], ['natalia', 'Quintais Agroecológicos RN'], ['manejo', 'Manejo Sanitário Integrado']];
  const corda = '<svg class="corda" viewBox="0 0 1000 20" preserveAspectRatio="none" aria-hidden="true"><path d="M0 4Q500 12 1000 4" vector-effect="non-scaling-stroke"/></svg>';
  const folhetos = l => l.map(([id, nome]) => `<a class="folheto papel-${id}" href="vitrine/#${id}" aria-label="${esc(nome)}"><b>${esc(nome)}</b><img src="gravuras/${id}.svg" alt="" width="240" height="240"></a>`).join('');
  /* a folha da entrada, no mesmo varal dos folhetos da vitrine */
  const folha = (titulo, sob, corpo) => `<section class="entrada">${corda}<div class="dentro">
    <div class="banca"><div class="varal">${folhetos(FOLHETOS.slice(0, 3))}</div><div class="varal">${corda}${folhetos(FOLHETOS.slice(3))}</div></div>
    <div class="folha"><h1>${titulo}</h1>${sob ? `<p class="sob">${sob}</p>` : ''}${corpo}</div></div></section>`;
  function telaPorta() {
    if (C.estado === 'buscando' || (C.estado === 'off' || C.estado === 'ok') && PF.SISTEMAS.some(s => S.sis[s.id].estado === 'buscando')) return cabeca('Buscando os números…', '');
    const falta = ['Falta o arquivo de dados', 'Ele traz os planos e os valores, que não ficam no site por segurança.'];
    if (C.estado === 'ok') return folha(...falta, C.podeGravar ? `<p>Escolha o arquivo <b>dados-do-painel.json</b>. Só desta vez: ele passa a valer para todos os aparelhos.</p>${escolherArquivo('Escolher arquivo')}` : '<p>Peça à Direção-Geral para carregar o arquivo.</p>');
    if (entrou() && !noMeio()) return folha(...falta, `<p>Escolha o arquivo <b>dados-do-painel.json</b>. Ele fica só neste aparelho e é apagado quando você sair de todos os sistemas.</p>${escolherArquivo('Escolher arquivo')}`);
    const porSistema = PF.SISTEMAS.filter(s => s.url).map(s => { const st = S.sis[s.id];
      return `<details name="sistema"><summary>${esc(s.nome)}</summary>${st.estado === 'sem_entrada' ? formEntrar(s) : `<p>${st.estado === 'sem_permissao' ? 'Esta conta não tem permissão para ver o painel. Saia e entre com a conta da coordenação geral.' : 'O sistema não respondeu. ' + esc(st.erro || '')}</p><div><button class="btn sec" ${st.estado === 'sem_permissao' ? 'data-sair' : 'data-tentar'}="${s.id}">${st.estado === 'sem_permissao' ? 'Sair' : 'Tentar de novo'}</button></div>`}</details>`; }).join('');
    if (PORTA[C.estado]) { const [titulo, sob, corpo] = PORTA[C.estado]();
      return folha(titulo, sob, `${corpo}<details class="reserva"><summary>Entrar pelo sistema de um projeto</summary>${porSistema}</details>`); }
    return folha('Entre no painel', 'Escolha um projeto e use a conta que você já tem no sistema dele.', `<div class="reserva">${porSistema}</div>`);
  }
  function telaSistemas() {
    return cabeca('Sistemas conectados', 'Cada projeto tem o seu sistema. O painel só lê os números de lá.') + `
 
      <div class="dentro corpo">${C.estado === 'ok' ? `<section class="porta"><h2>Entrada única</h2><p>Você entrou como <b>${esc(C.email)}</b>, com senha e código do autenticador.</p>${sairCentral}</section>`
        : PORTA[C.estado] ? `<section class="porta"><h2>Entrada única</h2><p>${C.estado === 'sem_entrada' ? 'Uma entrada só abre todos os projetos.' : PORTA[C.estado]().slice(0, 2).join('. ')}</p>${PORTA[C.estado]()[2]}</section>` : ''}
      <section class="sistemas" aria-label="Sistemas">${PF.SISTEMAS.map(s => { const st = S.sis[s.id], e = ESTADO[st.estado] || ESTADO.erro;
        const nota = [st.central ? 'pela entrada única' : st.email, st.lidoEm && 'lido em ' + hora(st.lidoEm), (st.estado === 'erro' || st.estado === 'sem_permissao') && st.erro, st.estado === 'sem_resumo' && 'Usa o retrato do arquivo de dados até o script do resumo rodar neste sistema.'].filter(Boolean).join(', ');
        return `<div class="sis"><div class="tx"><h2>${esc(s.nome)}</h2><span class="m">${esc(nota)}</span></div>${selo(e[0], e[1])}<div class="acao">
          ${abrirSistema(s)}
          ${st.sessao && !st.central ? `<button class="btn sec" data-sair="${s.id}">Sair</button>` : ''}
          ${st.estado === 'erro' ? `<button class="btn sec" data-tentar="${s.id}">Tentar de novo</button>` : ''}</div>
          ${st.estado === 'sem_entrada' ? formEntrar(s) : ''}</div>`; }).join('')}</section>
      <p class="m">A entrada fica guardada neste aparelho até você clicar em Sair. O painel busca os números ao abrir, ao voltar para esta aba e a cada 5 minutos.</p>${C.estado === 'ok' && C.temDados ? `<section class="porta"><h2>Arquivo de dados</h2><p>Planos e números de ${dt(PF.PROJETOS.map(p => p.em2012.planilhaEm || PF.RETRATO_EM).sort().pop())}, carregados em ${hora(C.gravadoEm)}. Valem para todos os aparelhos.</p>${C.podeGravar ? escolherArquivo('Trocar arquivo') : ''}</section>` : pronto() ? `<section class="porta"><h2>Arquivo de dados</h2><p>Planos e números de ${dt(PF.PROJETOS.map(p => p.em2012.planilhaEm || PF.RETRATO_EM).sort().pop())}, guardados só neste aparelho. São apagados quando você sair de todos os sistemas.</p>${escolherArquivo('Trocar arquivo')}</section>` : ''}</div>`;
  }

  const TELAS = { agora: telaAgora, recursos: telaRecursos, vencer: telaVencer, bolsas: telaBolsas, sistemas: telaSistemas };
  function desenhar() {
    /* sem entrada, o menu não levaria a lugar nenhum: some, e toda aba mostra a porta */
    document.body.classList.toggle('fora', !entrou() || noMeio());
    const fechado = !entrou() || S.aba !== 'sistemas' && !pronto() || noMeio(), D = pronto() ? PF.PROJETOS.map(dados) : [];
    document.querySelectorAll('.menu [data-aba]').forEach(a => a.setAttribute('aria-current', a.dataset.aba === S.aba ? 'page' : 'false'));
    $('#tela').innerHTML = fechado ? telaPorta() : TELAS[S.aba](D);
    const pj = $('#proj'); if (pj) pj.onchange = () => { S.proj = pj.value; desenhar(); };
    const bu = $('#busca'); if (bu) bu.oninput = () => { S.busca = bu.value; const pos = bu.selectionStart; desenhar(); const n = $('#busca'); n.focus(); n.setSelectionRange(pos, pos); };
  }

  document.addEventListener('click', async ev => {
    const a = ev.target.closest('[data-proj]'); if (a) S.proj = a.dataset.proj;
    const sair = ev.target.closest('[data-sair]'); if (sair) { const s = PF.SISTEMAS.find(x => x.id === sair.dataset.sair); await sairDe(cliente(s), 'pf-' + s.id); S.sis[s.id] = { estado: 'sem_entrada' }; esquecer(s.id);
      limparSeSaiu(); desenhar(); await recomecar(); limparSeSaiu(); desenhar(); }
    if (ev.target.closest('[data-sair-central]')) { await sairDe(central(), 'pf-central'); Object.assign(C, { estado: 'sem_entrada', email: null, qr: null, fator: null, temDados: false, podeGravar: false });
      PF.SISTEMAS.forEach(s => { S.sis[s.id] = { estado: 'buscando' }; }); tirarPlano(); limparSeSaiu(); desenhar(); await recomecar(); if (entrou()) lerPlano(); limparSeSaiu(); desenhar(); }
    const olho = ev.target.closest('[data-olho]'); if (olho) { const i = olho.previousElementSibling, ver = i.type === 'password'; i.type = ver ? 'text' : 'password'; olho.textContent = ver ? 'Ocultar' : 'Mostrar'; olho.setAttribute('aria-label', ver ? 'Ocultar a senha' : 'Mostrar a senha'); }
    if (ev.target.closest('[data-tentar-central]')) await buscar();
    const t = ev.target.closest('[data-tentar]'); if (t) { await buscarUm(PF.SISTEMAS.find(x => x.id === t.dataset.tentar)); desenhar(); }
  });
  function limparSeSaiu() { if (entrou() || PF.SISTEMAS.some(s => S.sis[s.id].estado === 'buscando')) return;
    try { localStorage.removeItem('pf-dados'); } catch (e) { /* sem acesso */ } tirarPlano(); S.busca = ''; }
  document.addEventListener('submit', async ev => {
    const g = ev.target.closest('form[data-central], form[data-codigo]');
    if (g) { ev.preventDefault(); $('#alerta').hidden = true; g.querySelector('.falha').hidden = true; const b = g.querySelector('.btn'), antes = b.textContent; b.disabled = true; b.textContent = 'Conferindo…';
      const { error } = g.dataset.central != null ? await central().auth.signInWithPassword({ email: g.email.value.trim(), password: g.senha.value })
        : await central().auth.mfa.challengeAndVerify({ factorId: C.fator, code: g.codigo.value.replace(/\s/g, '') });
      if (error) { b.disabled = false; b.textContent = antes; falhou(g, error.message === 'Invalid login credentials' ? 'e-mail ou senha não conferem.' : /totp|code/i.test(error.message) ? 'o código não confere. Use o que está na tela agora.' : error.message); return; }
      g.reset(); C.qr = null; await recomecar(); desenhar(); window.scrollTo(0, 0); const cod = $('[name=codigo]'); if (cod) cod.focus(); return; }   /* desenha sempre: o navegador pode ter preenchido os outros formulários */
    const f = ev.target.closest('form.entrar[data-sis]'); if (!f) return; ev.preventDefault();
    const s = PF.SISTEMAS.find(x => x.id === f.dataset.sis), b = f.querySelector('.btn'); f.querySelector('.falha').hidden = true; b.disabled = true; b.textContent = 'Entrando…';
    const { error } = await cliente(s).auth.signInWithPassword({ email: f.email.value.trim(), password: f.senha.value });
    if (error) { b.disabled = false; b.textContent = 'Entrar'; falhou(f, error.message === 'Invalid login credentials' ? 'e-mail ou senha não conferem.' : error.message); return; }
    await buscarUm(s); desenhar(); window.scrollTo(0, 0);
  });
  document.addEventListener('change', async ev => {
    if (ev.target.id !== 'dados' || !ev.target.files[0]) return;
    const txt = await ev.target.files[0].text(); let ok = false; try { ok = entrou() && usarPlano(JSON.parse(txt)); } catch (e) { ok = false; }
    if (!ok) { ev.target.value = ''; alerta('Este arquivo não serve. Escolha o dados-do-painel.json.'); return; }
    if (C.estado === 'ok') { const { error } = await central().rpc('painel_central_gravar', { p_conteudo: JSON.parse(txt) });
      if (error) alerta('Não guardou: ' + error.message); await recomecar(); return; }
    try { localStorage.setItem('pf-dados', txt); } catch (e) { alerta('Não deu para guardar neste aparelho: o arquivo será pedido de novo.'); }
    desenhar();
  });
  /* o erro fica junto do formulário até a próxima tentativa */
  function falhou(form, txt) { const p = form.querySelector('.falha'); p.textContent = 'Não entrou: ' + txt; p.hidden = false; }
  function alerta(t) { const a = $('#alerta'); a.textContent = t; a.hidden = false; clearTimeout(alerta.t); alerta.t = setTimeout(() => { a.hidden = true; }, 6000); }

  function rota() { const h = (location.hash || '#agora').slice(1); S.aba = TELAS[h] ? h : 'agora'; desenhar(); window.scrollTo(0, 0); }
  document.body.classList.add('chegando'); setTimeout(() => document.body.classList.remove('chegando'), 1600);
  window.addEventListener('hashchange', rota);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) buscar(); });
  $('#buscar').addEventListener('click', buscar);
  PF.SISTEMAS.forEach(s => { S.sis[s.id] = { estado: s.url ? 'buscando' : 'sem_resumo' }; });
  if (temCentral()) C.estado = 'buscando';
  $('#origens').innerHTML = PF.SISTEMAS.filter(s => s.endereco).map(s => `<li><a href="${esc(s.endereco)}">${esc(s.nome)}</a></li>`).join('');
  tirarPlano(); lerPlano();
  rota(); buscar(); setInterval(buscar, 5 * 60 * 1000);
})();

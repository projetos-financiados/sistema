/* Sistemas que o painel lê. Cada um entrega o resumo pela função painel_resumo() do próprio banco.
   A chave é a "publishable" (pública por desenho): quem protege os dados é a regra do banco, que só
   responde à coordenação geral. Sistema com url vazia ainda não tem o resumo: o painel mostra o retrato do arquivo de dados.
   Este arquivo é PÚBLICO: nunca grave aqui nome de bolsista, valor ou plano de projeto. */
window.PF = window.PF || {};
/* Entrada única: o banco que lê todos os projetos por trás (banco/central.sql), hoje o das Emendas. Vazio = desligada, cada sistema com a sua entrada. */
PF.CENTRAL = { url: 'https://gqamaindgnivmygmsadd.supabase.co', chave: 'sb_publishable_B3ZqzOOyXhTYFnYoRocJSQ_5sW5Y4oC' };
PF.SISTEMAS = [
  { id: 'quintais', nome: 'Mulheres & Quintais', projetos: ['quintais'],
    url: 'https://tgdfhdwdobsrjvvixhem.supabase.co', chave: 'sb_publishable_3_ExEdVQvx2CDeEuW7fauw_-XUYUhIk',
    endereco: 'https://mulheres-e-quintais.github.io/sistema/' },
  { id: 'cultivam', nome: 'Saberes que Cultivam', projetos: ['cultivam'],
    url: 'https://lrkrqglqvocqxixibtmk.supabase.co', chave: 'sb_publishable_94OMIy742fWsnyhS_NWUiQ_OIhN1Z1A',
    endereco: 'https://saberes-que-cultivam.github.io/sistema/' },
  { id: 'emendas', nome: 'Emendas Agroecologia', projetos: ['mineiro', 'natalia'],
    url: 'https://gqamaindgnivmygmsadd.supabase.co', chave: 'sb_publishable_B3ZqzOOyXhTYFnYoRocJSQ_5sW5Y4oC',
    endereco: 'https://emendas-agroecologia.github.io/sistema/' },
  { id: 'manejo', nome: 'Manejo Sanitário', projetos: ['manejo'],
    url: 'https://mfhuowckqcjlbwfpinow.supabase.co', chave: 'sb_publishable_IOK5N__gY_6kgk8C3uKDDw_Ksi0RSG9',
    endereco: 'https://manejo-sanitario.github.io/sistema/' },
  { id: 'alimentam', nome: 'Saberes que Alimentam', projetos: ['alimentam'], url: '', chave: '', endereco: '' }
];

/* Nomes das funções, como os sistemas gravam. */
PF.FUNCOES = {
  coord_geral: 'Coordenação geral', coord_tecnico: 'Coordenação técnica', auxiliar_adm: 'Auxiliar administrativo',
  professor_fic: 'Professor do curso FIC', articulacao: 'Articulação estadual', apoio: 'Apoio estadual', agente: 'Agente de campo'
};

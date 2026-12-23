/* Inscrição pública do Encontro Letras & Filetes e a área da supervisão no Programa Educativo. */
(function () {
  'use strict';
  var API = {};
  var PUB = null;
  var ULTIMO = null;
  var FILTRO = '';
  var BUSCA = '';
  var OCULTAR = true;
  var esperandoCfg = false;
  var REMOVIDAS = null; /* horários automáticos tirados à mão: a sincronização não recria */
  var MESES_FILTRO = null; /* null = todos os meses visíveis na configuração */
  var MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  var SEM = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function avisar(m) {
    if (API.toast) return API.toast(m);
    var t = document.getElementById('toast');
    if (!t) return;
    t.textContent = m;
    t.style.display = 'block';
    clearTimeout(avisar.h);
    avisar.h = setTimeout(function () { t.style.display = 'none'; }, 3400);
  }
  function msgErro(er, fb) {
    var m = String(er && er.message || '');
    if (m && m.length < 220 && !/schema cache|function|permission|row-level|jwt/i.test(m)) return m;
    return fb;
  }
  function digitos(s) { return String(s || '').replace(/\D/g, '').slice(0, 13); }
  function whatsTxt(d) {
    d = digitos(d);
    if (d.length === 13 && d.slice(0, 2) === '55') d = d.slice(2);
    if (d.length === 11) return d.slice(0, 2) + ' ' + d.slice(2, 7) + '-' + d.slice(7);
    if (d.length === 10) return d.slice(0, 2) + ' ' + d.slice(2, 6) + '-' + d.slice(6);
    return d;
  }
  function horaBr(h) {
    var m = String(h || '').match(/^(\d{1,2}):(\d{2})/);
    if (!m) return String(h || '');
    return String(+m[1]) + 'h' + (m[2] === '00' ? '' : m[2]);
  }
  function faixa(a, b) { return horaBr(a) + ' às ' + horaBr(b); }
  function dataObj(iso) { return new Date(String(iso || '') + 'T12:00:00'); }
  function dataLonga(iso) {
    var d = dataObj(iso);
    if (isNaN(+d) || !iso) return '';
    return SEM[d.getDay()] + ', ' + d.getDate() + ' de ' + MESES[d.getMonth()];
  }
  function dataCurta(iso) {
    var p = String(iso || '').split('-');
    if (p.length < 3) return '';
    return p[2] + '/' + p[1] + '/' + p[0];
  }
  function isoAdd(iso, n) {
    var d = dataObj(iso);
    d.setDate(d.getDate() + n);
    var m = String(d.getMonth() + 1).padStart(2, '0');
    var day = String(d.getDate()).padStart(2, '0');
    return d.getFullYear() + '-' + m + '-' + day;
  }
  function diasDoMes(mesISO, querSab, querDom) {
    var p = String(mesISO || '').split('-');
    if (p.length !== 2) return [];
    var ano = +p[0];
    var mes = +p[1] - 1;
    if (!(ano >= 2020 && ano <= 2100) || mes < 0 || mes > 11) return [];
    var out = [];
    for (var dia = 1; dia <= 31; dia++) {
      var d = new Date(ano, mes, dia, 12);
      if (d.getMonth() !== mes) break;
      var w = d.getDay();
      if ((w === 6 && querSab) || (w === 0 && querDom)) {
        out.push(ano + '-' + String(mes + 1).padStart(2, '0') + '-' + String(dia).padStart(2, '0'));
      }
    }
    return out;
  }
  function nid(p) { return p + Math.random().toString(36).slice(2, 8); }
  function cfgBase() {
    var c = API.cfg ? API.cfg() : null;
    return {
      titulo: (c && c.titulo) || 'Inscrição Mediação + Oficina',
      subtitulo: (c && c.subtitulo) || 'exposição Letras&Filetes',
      intro: (c && c.intro) || 'Inscrição para o encontro. Escolha um dia e um horário.',
      aberta: !c || c.aberta !== false,
      email: (c && c.email) || 'sherocha03@gmail.com',
      whats: digitos((c && c.whats) || '19976030128') || '19976030128',
      banner: (c && c.banner) || '',
      sessoes: (c && Array.isArray(c.sessoes)) ? c.sessoes : [],
      mesesPublicos: mesesPublicosCfg(c),
      removidas: (c && Array.isArray(c.removidas)) ? c.removidas : [],
      perguntas: (c && Array.isArray(c.perguntas)) ? c.perguntas : []
    };
  }

  /* inscricao-automatica:inicio */
  function normTema(t) {
    return String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
  }
  /* Tema manual antigo costuma trazer a faixa etária no fim, entre parênteses
     ("Kit de cartões postais (a partir de 14 anos)"). Para casar com o título
     da oficina, compara-se o tema-base, sem esses sufixos. */
  function temaBase(t) {
    return String(t || '').replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
  }
  function faixaDoTema(t) {
    var m = String(t || '').match(/\(([^)]*(?:anos|livre|fam[íi]lia)[^)]*)\)/i);
    if (!m) return '';
    var f = m[1].replace(/\s+/g, ' ').trim();
    return f.charAt(0).toUpperCase() + f.slice(1);
  }
  function temaSemelhante(a, b) {
    var x = normTema(temaBase(a)), y = normTema(temaBase(b));
    if (!x || !y) return false;
    if (x === y) return true;
    return Math.min(x.length, y.length) >= 8 && (x.indexOf(y) >= 0 || y.indexOf(x) >= 0);
  }
  function sessoesDaOficina(i, hoje) {
    if (!i || !i.id || i.status !== 'Aprovada') return [];
    if (i.inscPrevia === false) return [];
    if (i.papel && i.papel !== 'aplicar') return [];
    var titulo = String(i.titulo || '').trim();
    if (!titulo) return [];
    var dias = (Array.isArray(i.dias) && i.dias.length ? i.dias : (i.data ? [i.data] : []))
      .filter(function (d, ix, a) { return /^\d{4}-\d{2}-\d{2}$/.test(d || '') && d >= hoje && a.indexOf(d) === ix; })
      .sort();
    var horarios = [[i.hora, i.fim], [i.hora2, i.fim2]].filter(function (h) {
      return /^\d{2}:\d{2}$/.test(h[0] || '') && /^\d{2}:\d{2}$/.test(h[1] || '') && h[1] > h[0];
    });
    var q = parseInt(i.qtd, 10);
    var vagas = q > 0 ? String(Math.min(500, q)) : '';
    var out = [];
    dias.forEach(function (data) {
      horarios.forEach(function (h) {
        out.push({
          id: 'of-' + i.id + '-' + data + '-' + h[0].replace(':', ''),
          data: data, inicio: h[0], fim: h[1], tema: titulo, vagas: vagas,
          origem: 'oficina', ideiaId: i.id
        });
      });
    });
    return out;
  }

  /* A capa cadastrada por upload é um data URI (miniatura de 640px do
     painel). Foto detalhada passa fácil de 120 mil caracteres em base64 e
     era omitida do mapa — card público sem foto. A sincronização gera uma
     miniatura menor antes de gravar (prepararCapas); este limite é só a
     rede de segurança, igual ao da RPC inscricao_publica. */
  var CAPA_LIMITE = 120000;
  function capaPrecisaMiniatura(capa) {
    capa = String(capa || '').trim();
    return capa.indexOf('data:image/') === 0 && capa.length > CAPA_LIMITE;
  }
  /* Degraus de compressão até caber no limite: largura máxima × qualidade. */
  function planoMiniatura() {
    return [
      { max: 640, qualidade: 0.72 }, { max: 520, qualidade: 0.68 },
      { max: 420, qualidade: 0.62 }, { max: 340, qualidade: 0.58 },
      { max: 260, qualidade: 0.52 }
    ];
  }
  /* Foto que o público pode ver: a miniatura gravada no cadastro
     (capaMini, gerada ao salvar/aprovar) tem prioridade; sem ela, capa
     pequena ou URL externa. Capa grande sem miniatura continua omitida
     até o backfill — nunca quebra o card. */
  function capaPublica(i) {
    var mini = String((i && i.capaMini) || '').trim();
    if (/^data:image\//.test(mini) && mini.length <= CAPA_LIMITE) return mini;
    var capa = String((i && i.capa) || '').trim();
    if (capaPrecisaMiniatura(capa)) return '';
    return /^(https?:\/\/|data:image\/)/.test(capa) ? capa : '';
  }
  function precisaCapaMini(i) {
    return !!(i && capaPrecisaMiniatura(i.capa) && !capaPublica(i));
  }
  function metaOficina(i) {
    var capa = capaPublica(i);
    var faixa = String((i && i.idade) || '').trim();
    if (!faixa && i && i.classif && i.classif !== 'Não informado') faixa = String(i.classif).trim();
    return {
      titulo: String((i && i.titulo) || '').trim(),
      capa: capa,
      /* Nem toda oficina tem o campo Sinopse preenchido: o painel usa
         sinopse || apres || desc (ooResumo). Sem esse fallback, o card
         público fica sem descrição mesmo com a apresentação cadastrada. */
      sinopse: String((i && (i.sinopse || i.apres || i.desc)) || '').replace(/\s+/g, ' ').trim().slice(0, 700),
      faixa: faixa,
      local: String((i && i.espaco) || '').trim()
    };
  }
  function agruparOficinas(sessoes, oficinas) {
    oficinas = oficinas || {};
    var grupos = [], porChave = {}, porTemaBase = {};
    var lista = (sessoes || []).filter(function (s) { return s && s.data && s.id; })
      .slice().sort(function (a, b) { return (a.data + a.inicio).localeCompare(b.data + b.inicio); });
    function novoGrupo(chave, ideiaId, meta, temaManual) {
      var g = porChave[chave] = {
        chave: chave, ideiaId: ideiaId || '',
        titulo: (meta && meta.titulo) || temaBase(temaManual) || 'Mediação + Oficina',
        capa: (meta && meta.capa) || '', sinopse: (meta && meta.sinopse) || '',
        faixa: (meta && meta.faixa) || faixaDoTema(temaManual), local: (meta && meta.local) || '',
        sessoes: [], dias: []
      };
      grupos.push(g);
      var base = normTema(temaBase(g.titulo));
      if (base && !porTemaBase[base]) porTemaBase[base] = g;
      return g;
    }
    function porSessao(g, s) {
      /* Mesmo dia+início duas vezes no card (manual antiga + automática):
         mostra uma opção só, preferindo a vinculada, somando as usadas
         para a contagem de vagas não subestimar. O id escondido continua
         existindo na configuração; a sincronização limpa a duplicada. */
      var igual = g.sessoes.find(function (x) { return x.data === s.data && x.inicio === s.inicio; });
      if (igual) {
        var manter = igual.ideiaId ? igual : s;
        var outra = manter === igual ? s : igual;
        var fundida = Object.assign({}, manter, { usadas: (+manter.usadas || 0) + (+outra.usadas || 0) });
        if (!(+fundida.vagas > 0) && +outra.vagas > 0) fundida.vagas = outra.vagas;
        g.sessoes[g.sessoes.indexOf(igual)] = fundida;
        var diaIgual = g.dias.find(function (d) { return d.data === s.data; });
        if (diaIgual) diaIgual.sessoes[diaIgual.sessoes.indexOf(igual)] = fundida;
        return;
      }
      g.sessoes.push(s);
      var dia = g.dias.find(function (d) { return d.data === s.data; });
      if (!dia) { dia = { data: s.data, sessoes: [] }; g.dias.push(dia); }
      dia.sessoes.push(s);
    }
    /* Primeiro as vinculadas, para a manual de mesmo tema-base cair no card
       da oficina (com foto/sinopse) em vez de abrir um card duplicado. */
    lista.filter(function (s) { return s.ideiaId; }).forEach(function (s) {
      var g = porChave['of:' + s.ideiaId] || novoGrupo('of:' + s.ideiaId, s.ideiaId, oficinas[s.ideiaId] || {}, s.tema);
      porSessao(g, s);
    });
    lista.filter(function (s) { return !s.ideiaId; }).forEach(function (s) {
      var base = normTema(temaBase(s.tema));
      var g = (base && porTemaBase[base]) ||
        porChave['tema:' + (base || 'mediacao-oficina')] ||
        novoGrupo('tema:' + (base || 'mediacao-oficina'), '', null, s.tema);
      if (!g.faixa) g.faixa = faixaDoTema(s.tema);
      porSessao(g, s);
    });
    grupos.forEach(function (g) {
      g.sessoes.sort(function (a, b) { return (a.data + a.inicio).localeCompare(b.data + b.inicio); });
      g.dias.sort(function (a, b) { return a.data.localeCompare(b.data); });
      g.dias.forEach(function (d) { d.sessoes.sort(function (a, b) { return a.inicio.localeCompare(b.inicio); }); });
    });
    grupos.sort(function (a, b) {
      return (a.sessoes[0].data + a.sessoes[0].inicio).localeCompare(b.sessoes[0].data + b.sessoes[0].inicio) ||
        a.titulo.localeCompare(b.titulo, 'pt');
    });
    return grupos;
  }
  function chaveRemovida(s) { return (s.ideiaId || '') + '|' + s.data + '|' + s.inicio; }
  /* Horário que já passou não é opção no formulário público: data anterior a
     hoje some; no dia, some quando o horário de início já passou. A sessão
     continua na configuração e as inscrições não são tocadas. */
  function sessaoPassou(s, hoje, hora) {
    if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s.data || '')) return false;
    if (s.data < hoje) return true;
    return s.data === hoje && /^\d{2}:\d{2}$/.test(s.inicio || '') && s.inicio <= hora;
  }
  function sessoesFuturas(lista, hoje, hora) {
    return (lista || []).filter(function (s) { return !sessaoPassou(s, hoje, hora); });
  }
  /* Filtro de meses da configuração: null/vazio = todos; senão só os marcados.
     Afeta só a exibição — as linhas escondidas continuam sendo salvas. */
  function mesVisivel(mes, selecionados) {
    if (!selecionados || !selecionados.length) return true;
    return selecionados.indexOf(mes) >= 0;
  }
  /* Meses visíveis no formulário público: por enquanto só janeiro/2027.
     A supervisão marca outros meses na configuração (ex.: fevereiro)
     quando quiser abrir, sem novo deploy. Configuração ausente/inválida
     cai no padrão janeiro — nunca mostra tudo por acidente. */
  var MESES_PUBLICOS_PADRAO = ['2027-01'];
  function mesesPublicosCfg(c) {
    var lista = c && Array.isArray(c.mesesPublicos) ? c.mesesPublicos : null;
    if (!lista) return MESES_PUBLICOS_PADRAO.slice();
    var ok = lista.filter(function (m, ix) {
      return /^\d{4}-\d{2}$/.test(m || '') && lista.indexOf(m) === ix;
    }).sort();
    return ok.length ? ok : MESES_PUBLICOS_PADRAO.slice();
  }
  function sessoesDosMesesPublicos(lista, meses) {
    var visiveis = mesesPublicosCfg({ mesesPublicos: meses });
    return (lista || []).filter(function (x) {
      return x && visiveis.indexOf(String(x.data || '').slice(0, 7)) >= 0;
    });
  }
  function sincronizarSessoes(atuais, ideias, hoje, oficinasAtuais, idsComInscricao, removidas) {
    var tiradas = {};
    (removidas || []).forEach(function (r) { if (r && r.ideiaId) tiradas[chaveRemovida(r)] = true; });
    var desejadasTodas = [];
    (ideias || []).forEach(function (i) { desejadasTodas = desejadasTodas.concat(sessoesDaOficina(i, hoje)); });
    var desejadas = desejadasTodas.filter(function (d) { return !tiradas[chaveRemovida(d)]; });
    var chave = function (s) { return (s.ideiaId || '') + '|' + s.data + '|' + s.inicio; };
    var porChave = {};
    desejadas.forEach(function (s) { porChave[chave(s)] = s; });
    var consumidas = {}, resultado = [], entrou = 0, saiu = 0, adotou = 0;
    (atuais || []).forEach(function (s) {
      if (s && s.ideiaId) {
        if (s.data < hoje) { resultado.push(s); return; }
        if (tiradas[chaveRemovida(s)]) { saiu++; return; }
        var d = porChave[chave(s)];
        if (d && !consumidas[chave(d)]) {
          consumidas[chave(d)] = true;
          var nova = Object.assign({}, d, { id: s.id });
          resultado.push(nova);
        } else saiu++;
      } else if (s) resultado.push(s);
    });
    desejadas.forEach(function (d) {
      if (consumidas[chave(d)]) return;
      consumidas[chave(d)] = true;
      var ix = resultado.findIndex(function (s) {
        return !s.ideiaId && s.data === d.data && s.inicio === d.inicio && temaSemelhante(s.tema, d.tema);
      });
      if (ix >= 0) { resultado[ix] = Object.assign({}, d, { id: resultado[ix].id }); adotou++; }
      else { resultado.push(d); entrou++; }
    });
    /* Manual antiga no mesmo dia+início de uma sessão já vinculada (a adoção
       não a pegou porque a desejada já estava consumida): é duplicada da
       mesma oficina e sai da configuração. Se só ela tem inscrição, o id
       dela passa para a sessão vinculada, para não órfão de inscrição. */
    var comInscricao = {};
    (idsComInscricao || []).forEach(function (id) { comInscricao[id] = true; });
    var duplicadas = 0;
    resultado = resultado.filter(function (s) {
      if (s.ideiaId || s.data < hoje) return true;
      var d = desejadasTodas.find(function (x) {
        return x.data === s.data && x.inicio === s.inicio && temaSemelhante(s.tema, x.tema);
      });
      if (!d) return true;
      if (tiradas[chaveRemovida(d)] && !comInscricao[s.id]) { duplicadas++; return false; }
      var vinculada = resultado.find(function (x) {
        return x.ideiaId === d.ideiaId && x.data === d.data && x.inicio === d.inicio;
      });
      if (!vinculada) return true;
      duplicadas++;
      if (comInscricao[s.id] && !comInscricao[vinculada.id]) vinculada.id = s.id;
      return false;
    });
    var oficinas = {};
    (ideias || []).forEach(function (i) {
      if (i && i.id && desejadas.some(function (d) { return d.ideiaId === i.id; })) {
        var meta = metaOficina(i);
        var anterior = (oficinasAtuais || {})[i.id];
        /* Sincronização nunca apaga o que já estava publicado: se esta
           leitura do cadastro veio sem capa/sinopse/faixa/local (cliente
           com dados velhos ou miniatura que não gerou), mantém o valor
           anterior do mapa em vez de gravar vazio por cima. */
        if (anterior) ['capa', 'sinopse', 'faixa', 'local'].forEach(function (k) {
          if (!meta[k] && anterior[k]) meta[k] = anterior[k];
        });
        oficinas[i.id] = meta;
      }
    });
    /* Oficina com sessão mantida mas fora da lista lida (leitura parcial)
       não perde o card: a entrada anterior do mapa continua valendo. */
    resultado.forEach(function (s) {
      if (s && s.ideiaId && !oficinas[s.ideiaId] && (oficinasAtuais || {})[s.ideiaId]) {
        oficinas[s.ideiaId] = oficinasAtuais[s.ideiaId];
      }
    });
    return {
      sessoes: resultado, oficinas: oficinas, entrou: entrou, saiu: saiu, adotou: adotou, duplicadas: duplicadas,
      mudou: JSON.stringify(resultado) !== JSON.stringify(atuais || []) ||
        JSON.stringify(oficinas) !== JSON.stringify(oficinasAtuais || {})
    };
  }
  /* inscricao-automatica:fim */
  function opcoesDe(p) {
    if (Array.isArray(p.opcoes)) return p.opcoes.map(function (x) { return String(x || '').trim(); }).filter(Boolean);
    return String(p.opcoes || '').split(/\n/).map(function (x) { return x.trim(); }).filter(Boolean);
  }
  function acompDe(i) { return Array.isArray(i && i.acompanhantes) ? i.acompanhantes : []; }
  function pessoasDe(i) { return 1 + acompDe(i).length; }
  function lotado(s) { return !!(s && s.vagas > 0 && s.usadas >= s.vagas); }
  function linkPublico() { return location.origin + '/inscricao'; }

  function textoPrivacidade() {
    return '<h3>Política de privacidade — LGPD</h3>' +
      '<p>O Educativo do Sesc Piracicaba, na mediação cultural da exposição Letras &amp; Filetes, é quem trata estes dados. A inscrição é voluntária. A base é o seu consentimento.</p>' +
      '<p>Coletamos o nome completo, o e-mail, a idade, o WhatsApp, o dia e o horário escolhidos e, se você incluir outras pessoas, o nome e a idade de cada uma. Se houver menor de 18 anos, também o nome do responsável legal. Guardamos a data e a hora em que a autorização foi marcada.</p>' +
      '<p>A finalidade é organizar esta atividade (mediação + oficina), montar a lista da recepção e falar com você sobre o encontro: confirmação, mudança de horário ou cancelamento. O uso é interno do Educativo. O formulário público não mostra as outras inscrições. Os dados não são vendidos.</p>' +
      '<p>A lista completa fica com a supervisão, dentro do sistema. A folha impressa da recepção traz só o nome e o horário. O comprovante que você salva no celular traz o seu nome e o horário.</p>' +
      '<p>Os dados ficam guardados enquanto a atividade estiver em cartaz e pelo prazo da prestação de contas do educativo. Depois disso, a supervisão exclui a lista. Você pode pedir acesso, correção, exclusão ou retirar o consentimento por meio dos canais oficiais do Sesc Piracicaba.</p>' +
      '<p>Quando a inscrição inclui criança ou adolescente, a Lei Geral de Proteção de Dados pede autorização destacada de um dos pais ou do responsável legal. Nesse caso o formulário pede o nome dessa pessoa e uma autorização própria.</p>' +
      '<p>O envio só segue depois que você marca que leu este texto e autoriza o uso dos dados para essa finalidade.</p>';
  }
  function abrirPrivacidade() {
    var box = document.getElementById('ins-lgpd');
    if (box) { box.hidden = false; return; }
    var hold = document.createElement('div');
    hold.id = 'ins-lgpd';
    hold.className = 'mb';
    hold.innerHTML = '<div class=mc style="display:block;padding:16px;max-width:640px"><button type=button class=mx data-insact=fechar-privacidade aria-label="Fechar">✕</button>' + textoPrivacidade() + '<p><button type=button class="btn g" data-insact=fechar-privacidade>Fechar</button></p></div>';
    document.body.appendChild(hold);
  }

  function diaChip(iso) {
    var d = dataObj(iso);
    return SEM[d.getDay()].slice(0, 3) + ' ' + d.getDate() + '/' + (d.getMonth() + 1);
  }
  function horaChip(s, multiplas) {
    var cheio = lotado(s);
    var vagas = s.vagas > 0 ? (cheio ? 'lotado' : (s.vagas - s.usadas) + ((s.vagas - s.usadas) === 1 ? ' vaga' : ' vagas')) : '';
    return '<label class="inshora' + (cheio ? ' cheia' : '') + '"><input type=' + (multiplas ? 'checkbox name=sessoes' : 'radio name=sessao') +
      ' value="' + esc(s.id) + '"' + (cheio ? ' disabled' : '') + '><span>' + esc(faixa(s.inicio, s.fim)) +
      (vagas ? '<small>' + esc(vagas) + '</small>' : '') + '</span></label>';
  }
  function cardsHTML(cfg, multiplas) {
    var grupos = agruparOficinas(cfg.sessoes || [], cfg.oficinas || {});
    if (!grupos.length) return '<p class="insblk mut">As datas ainda não foram publicadas.</p>';
    return '<section class="insblk inscards-wrap" aria-labelledby=ins-cards-titulo><h3 id=ins-cards-titulo>Escolha as oficinas</h3>' +
      '<p class=mut>Toque numa oficina para ver os dias e horários. ' + (multiplas ? 'Você pode escolher quantas quiser.' : 'Escolha um dia e um horário.') + '</p>' +
      '<div class=inscards>' + grupos.map(function (g, gi) {
        var livres = g.sessoes.filter(function (x) { return !lotado(x); }).length;
        var selo = livres ? g.dias.length + (g.dias.length === 1 ? ' data' : ' datas') : 'Esgotado';
        var foto = /^(https?:\/\/|data:image\/)/.test(g.capa || '')
          ? '<img class=inscard-foto src="' + esc(g.capa) + '" alt="" loading=lazy data-letra="' + esc((g.titulo || 'O').slice(0, 1).toUpperCase()) + '">'
          : '<span class="inscard-foto inscard-semfoto" aria-hidden=true>' + esc((g.titulo || 'O').slice(0, 1).toUpperCase()) + '</span>';
        var painelId = 'inscard-painel-' + gi;
        return '<article class=inscard data-inscard="' + esc(g.chave) + '">' +
          '<button type=button class=inscard-topo data-insact=abrir-card aria-expanded=false aria-controls="' + painelId + '">' + foto +
          '<span class=inscard-tit>' + esc(g.titulo) + '</span>' +
          (g.faixa ? '<span class=inscard-faixa>' + esc(g.faixa) + '</span>' : '') +
          '<span class="inscard-selo' + (livres ? '' : ' esgotado') + '">' + esc(selo) + '</span>' +
          '<span class=inscard-sel data-ins-sel hidden></span></button>' +
          '<div class=inscard-painel id="' + painelId + '" hidden>' +
          (g.sinopse ? '<p class=inscard-sinopse>' + esc(g.sinopse) + '</p>' : '') +
          (g.local ? '<p class=mut>📍 ' + esc(g.local) + '</p>' : '') +
          '<div class=insdias role=group aria-label="Dias de ' + esc(g.titulo) + '">' + g.dias.map(function (d, di) {
            var temVaga = d.sessoes.some(function (x) { return !lotado(x); });
            return '<button type=button class=insdia data-insact=ver-dia data-dia="' + esc(d.data) + '" aria-pressed=' + (di === 0 ? 'true' : 'false') + (temVaga ? '' : ' disabled') + '>' + esc(diaChip(d.data)) + '</button>';
          }).join('') + '</div>' +
          g.dias.map(function (d, di) {
            return '<div class=inshoras data-horas-dia="' + esc(d.data) + '"' + (di === 0 ? '' : ' hidden') + '>' +
              '<p class=mut>' + esc(dataLonga(d.data)) + '</p><div class=inschiprow>' +
              d.sessoes.map(function (x) { return horaChip(x, multiplas); }).join('') + '</div></div>';
          }).join('') +
          '</div></article>';
      }).join('') + '</div>' +
      '<p id=ins-escolhas role=status>Nenhuma oficina selecionada.</p><p id=ins-erro role=alert hidden></p>' +
      '<div class=insbarra><span data-ins-resumo>Nenhuma oficina selecionada</span>' +
      '<button type=button class=btn data-insact=continuar>Continuar</button></div></section>';
  }
  function selecionadas(f) {
    var ids = Array.from(f.querySelectorAll('input[name=sessoes]:checked'), function (el) { return el.value; });
    return (PUB.sessoes || []).filter(function (s) { return ids.indexOf(s.id) !== -1; });
  }
  function conflito(sessoes) {
    return sessoes.some(function (a, i) {
      return sessoes.slice(i + 1).some(function (b) { return a.data === b.data && a.inicio < b.fim && b.inicio < a.fim; });
    });
  }
  function escolhaErro(f, texto) {
    var e = f.querySelector('#ins-erro');
    if (!e) { if (texto) avisar(texto); return; }
    e.textContent = texto || '';
    e.hidden = !texto;
    if (texto) { e.tabIndex = -1; e.focus(); }
  }
  function atualizarEscolhas(f) {
    var multiplas = !!(PUB && PUB.multiplas);
    var ss = multiplas ? selecionadas(f) : (PUB ? (PUB.sessoes || []).filter(function (x) {
      var el = f.querySelector('input[name=sessao]:checked');
      return el && x.id === el.value;
    }) : []);
    var bt = f.querySelector('[type=submit]');
    if (bt && multiplas) bt.textContent = ss.length ? 'Confirmar ' + ss.length + (ss.length === 1 ? ' oficina' : ' oficinas') : 'Confirmar oficinas';
    var txt = ss.length === 0 ? 'Nenhuma oficina selecionada.' :
      (ss.length === 1 ? '1 horário selecionado.' : ss.length + ' horários selecionados.') +
      (conflito(ss) ? ' Há horários que se sobrepõem. Desmarque um deles para continuar.' : '');
    var escEl = f.querySelector('#ins-escolhas');
    if (escEl) escEl.textContent = txt;
    var resumo = f.querySelector('[data-ins-resumo]');
    if (resumo) resumo.textContent = ss.length === 0 ? 'Nenhuma oficina selecionada' :
      ss.length + (ss.length === 1 ? ' horário selecionado' : ' horários selecionados') + (conflito(ss) ? ' · horários sobrepostos' : '');
    f.querySelectorAll('[data-inscard]').forEach(function (card) {
      var n = card.querySelectorAll('input[name=sessoes]:checked, input[name=sessao]:checked').length;
      var selo = card.querySelector('[data-ins-sel]');
      if (selo) { selo.hidden = !n; selo.textContent = n ? '✓ ' + n + (n === 1 ? ' horário' : ' horários') : ''; }
      card.classList.toggle('tem-sel', !!n);
    });
    escolhaErro(f, '');
  }
  function perguntasHTML(cfg) {
    return (cfg.perguntas || []).map(function (p) {
      if (!p || !p.rotulo || !p.id) return '';
      var req = p.obrig ? ' required' : '';
      var marca = p.obrig ? ' *' : '';
      if (p.tipo === 'textarea') return '<label>' + esc(p.rotulo + marca) + '<textarea data-resp="' + esc(p.id) + '" rows=3' + req + '></textarea></label>';
      if (p.tipo === 'select') {
        var ops = opcoesDe(p).map(function (o) { return '<option>' + esc(o) + '</option>'; }).join('');
        return '<label>' + esc(p.rotulo + marca) + '<select data-resp="' + esc(p.id) + '"' + req + '><option value="">Escolha</option>' + ops + '</select></label>';
      }
      var tipo = p.tipo === 'number' ? 'number' : 'text';
      return '<label>' + esc(p.rotulo + marca) + '<input data-resp="' + esc(p.id) + '" type=' + tipo + req + '></label>';
    }).join('');
  }
  function acompLinha() {
    return '<div class=insduo data-acomp><label>Nome completo<input data-k=nome autocomplete=name></label><label>Idade<input data-k=idade type=number min=1 max=120 inputmode=numeric></label><button type=button class="btn g" data-insact=tirar-acomp>Tirar</button></div>';
  }
  function pintarPublico() {
    var hold = document.getElementById('inscricao-pub');
    if (!hold || !PUB) return;
    var ban = /^https?:\/\//.test(PUB.banner || '') ? '<img class=insban src="' + esc(PUB.banner) + '" alt="">' : '';
    if (PUB.aberta === false) {
      hold.innerHTML = '<section class="card vpub">' + ban + '<h2>' + esc(PUB.titulo || 'Inscrição Mediação + Oficina') + '</h2>' + (PUB.subtitulo ? '<p class=d>' + esc(PUB.subtitulo) + '</p>' : '') + '<p>As inscrições estão encerradas.</p></section>';
      return;
    }
    hold.innerHTML = '<section class="card vpub">' + ban +
      '<h2>' + esc(PUB.titulo || 'Inscrição Mediação + Oficina') + '</h2>' +
      (PUB.subtitulo ? '<p class=d>' + esc(PUB.subtitulo) + '</p>' : '') +
      (PUB.intro ? '<p>' + esc(PUB.multiplas ? PUB.intro.replace(/Escolha um dia e um horário\.?/gi, 'Escolha as oficinas que quiser.') : PUB.intro) + '</p>' : '') +
      '<form id=inspub novalidate>' +
      cardsHTML(PUB, !!PUB.multiplas) +
      '<div class=insblk id=ins-dados><h3>Seus dados</h3></div>' +
      '<label>Nome completo<input name=nome required autocomplete=name></label>' +
      '<label>E-mail<input name=email type=email required autocomplete=email inputmode=email></label>' +
      '<label>Idade<input name=idade type=number min=1 max=120 required inputmode=numeric></label>' +
      '<label>WhatsApp<input name=whats type=tel required autocomplete=tel inputmode=tel placeholder="(19) 99999-9999"></label>' +
      '<div class=insblk><b>' + (PUB.multiplas ? 'Acompanhantes (opcional)' : 'Outras pessoas no mesmo horário') + '</b><p class=mut>' + (PUB.multiplas ? 'As mesmas pessoas entram em todas as sessões escolhidas. ' : '') + 'Cada uma entra com nome completo e idade. Dá para incluir até 5.</p><div id=ins-acomp></div><p><button type=button class="btn g" data-insact=mais-acomp>Incluir outra pessoa</button></p></div>' +
      perguntasHTML(PUB) +
      '<div class=insblk id=ins-menor hidden><b>Menor de 18 anos</b><p class=mut>A lei pede autorização de um responsável quando a inscrição inclui criança ou adolescente.</p><label>Nome do responsável legal<input name=responsavel autocomplete=name></label><label class=chk><input type=checkbox name=respOk> Sou o responsável legal e autorizo o tratamento dos dados de quem tem menos de 18 anos, só para esta atividade.</label></div>' +
      '<div class=insfoot><label class=chk><input type=checkbox name=lgpd required> Li a política de privacidade e autorizo o uso destes dados pelo Educativo do Sesc, só para esta atividade.</label><button type=button class="btn g" data-insact=privacidade>Política de privacidade — LGPD</button><button class=btn type=submit>' + (PUB.multiplas ? 'Confirmar oficinas' : 'Confirmar inscrição') + '</button></div>' +
      '</form></section>';
  }
  function syncMenor(f) {
    if (!f) return;
    var box = document.getElementById('ins-menor');
    if (!box) return;
    var menor = +f.idade.value > 0 && +f.idade.value < 18;
    f.querySelectorAll('[data-acomp] [data-k=idade]').forEach(function (el) {
      if (+el.value > 0 && +el.value < 18) menor = true;
    });
    box.hidden = !menor;
  }
  function confirmou(r) {
    var hold = document.getElementById('inscricao-pub');
    if (!hold) return;
    ULTIMO = r;
    var canvas = comprovante(r);
    var img = canvas.toDataURL('image/png');
    var acomp = (r.acompanhantes || []).map(function (a) { return esc(a.nome); }).join(', ');
    hold.innerHTML = '<section class="card vpub"><h2>Inscrição confirmada</h2><p>A vaga de <b>' + esc(r.nome) + '</b> está garantida em <b>' + esc(dataLonga(r.data)) + '</b>, <b>' + esc(faixa(r.inicio, r.fim)) + '</b>' + (r.tema ? ' — ' + esc(r.tema) : '') + '.</p>' +
      (acomp ? '<p>Também entram: ' + acomp + '.</p>' : '') +
      '<p>Protocolo <b>' + esc(r.protocolo) + '</b>.</p>' +
      '' +
      '<img class=inscomp src="' + img + '" alt="Comprovante de inscrição">' +
      '<p><button type=button class=btn data-insact=salvar-comprovante>Salvar comprovante</button></p>' +
      '<p class=mut>No celular, o botão abre a opção de salvar a imagem na galeria. No computador, o arquivo vai para a pasta de downloads. A imagem acima também pode ser salva com um toque longo.</p>' +
      '<p><button type=button class="btn g" data-insact=outra>Fazer outra inscrição</button></p></section>';
  }
  function confirmouVarias(rs) {
    var hold = document.getElementById('inscricao-pub');
    var r = rs[0];
    var acomp = (r.acompanhantes || []).map(function (a) { return esc(a.nome); }).join(', ');
    hold.innerHTML = '<section class="card vpub"><h2 tabindex=-1>Inscrição confirmada</h2><p><b>' + esc(r.nome) + '</b>, suas sessões foram confirmadas.</p>' + (acomp ? '<p>Em todas as sessões também entram: ' + acomp + '.</p>' : '') + '<ul class=ins-confirmadas>' + rs.map(function (item) {
      return '<li><strong>' + esc(item.tema || 'Mediação + Oficina') + '</strong><br>' + esc(dataLonga(item.data) + ' · ' + faixa(item.inicio, item.fim)) + '<br>Protocolo <b>' + esc(item.protocolo) + '</b></li>';
    }).join('') + '</ul><p><button type=button class=btn data-insact=salvar-comprovante>Salvar comprovante</button></p>' + '<p><button type=button class="btn g" data-insact=outra>Fazer outra inscrição</button></p></section>';
    ULTIMO = Object.assign({}, r, { inscricoes: rs });
    hold.querySelector('h2').focus();
  }
  function linhas(ctx, texto, max) {
    var out = [], cur = '';
    String(texto || '').split(' ').forEach(function (w) {
      var t = cur ? cur + ' ' + w : w;
      if (ctx.measureText(t).width > max && cur) { out.push(cur); cur = w; }
      else cur = t;
    });
    if (cur) out.push(cur);
    return out.length ? out : [''];
  }
  function comprovante(r) {
    var w = 900, pad = 56;
    var c = document.createElement('canvas');
    c.width = w;
    var ctx = c.getContext('2d');
    ctx.font = '700 28px Nunito, sans-serif';
    var blocos = [];
    blocos.push({ t: r.titulo || 'Inscrição Mediação + Oficina', f: '400 46px Bevan, Georgia, serif', c: '#2d2e5f', gap: 18 });
    if (r.subtitulo) blocos.push({ t: r.subtitulo, f: '800 26px Nunito, sans-serif', c: '#c4301b', gap: 28 });
    blocos.push({ t: 'Inscrição confirmada', f: '800 32px Nunito, sans-serif', c: '#2d2e5f', gap: 22 });
    blocos.push({ t: r.nome || '', f: '800 36px Nunito, sans-serif', c: '#23243f', gap: 12 });
    (r.inscricoes || [r]).forEach(function (item) {
      blocos.push({ t: dataLonga(item.data), f: '700 28px Nunito, sans-serif', c: '#23243f', gap: 8 });
      blocos.push({ t: faixa(item.inicio, item.fim) + (item.tema ? ' · ' + item.tema : ''), f: '700 28px Nunito, sans-serif', c: '#23243f', gap: 12 });
      if (r.inscricoes) blocos.push({ t: 'Protocolo ' + item.protocolo, f: '800 24px Nunito, sans-serif', c: '#6b6c85', gap: 20 });
    });
    (r.acompanhantes || []).forEach(function (a, i) {
      blocos.push({ t: (i ? '' : 'Também entram: ') + a.nome, f: '700 26px Nunito, sans-serif', c: '#23243f', gap: 8 });
    });
    if (!r.inscricoes) blocos.push({ t: 'Protocolo ' + (r.protocolo || ''), f: '800 24px Nunito, sans-serif', c: '#6b6c85', gap: 28 });
    blocos.push({ t: 'Sesc Piracicaba · Educativo', f: '700 22px Nunito, sans-serif', c: '#6b6c85', gap: 8 });
    var y = 78;
    blocos.forEach(function (b) {
      ctx.font = b.f;
      y += linhas(ctx, b.t, w - pad * 2).length * 40 + b.gap;
    });
    c.height = y + 36;
    ctx.fillStyle = '#faf6ec';
    ctx.fillRect(0, 0, w, c.height);
    ctx.fillStyle = '#2d2e5f';
    ctx.fillRect(0, 0, w, 18);
    ctx.fillStyle = '#c4301b';
    ctx.fillRect(0, 18, w, 8);
    ctx.fillStyle = '#ebb819';
    ctx.fillRect(0, 26, w, 6);
    y = 78;
    blocos.forEach(function (b) {
      ctx.font = b.f;
      ctx.fillStyle = b.c;
      linhas(ctx, b.t, w - pad * 2).forEach(function (ln) { ctx.fillText(ln, pad, y); y += 40; });
      y += b.gap;
    });
    return c;
  }
  async function salvarComprovante() {
    if (!ULTIMO) return;
    var canvas = comprovante(ULTIMO);
    var blob = await new Promise(function (ok) { canvas.toBlob(ok, 'image/png'); });
    if (!blob) return avisar('Não foi possível gerar o comprovante.');
    var file = new File([blob], 'comprovante-letras-filetes.png', { type: 'image/png' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], title: 'Comprovante de inscrição' }); return; }
      catch (e) { if (e && e.name === 'AbortError') return; }
    }
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = file.name;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 2500);
  }
  async function bootPublico() {
    var hold = document.getElementById('inscricao-pub');
    if (!hold) return;
    if (!window.painelInscricaoPublica) {
      hold.innerHTML = '<section class="card vpub"><h2>Inscrição</h2><p>Atualize a página para abrir o formulário.</p></section>';
      return;
    }
    hold.innerHTML = '<section class="card vpub"><p class=mut>Carregando inscrição…</p></section>';
    try { PUB = await window.painelInscricaoPublica(); }
    catch (e) {
      hold.innerHTML = '<section class="card vpub"><h2>Inscrição Mediação + Oficina</h2><p class=d>exposição Letras&Filetes</p><div class=warn>O formulário ainda não está ativo. A supervisão precisa rodar a atualização do banco.</div></section>';
      return;
    }
    if (PUB && Array.isArray(PUB.sessoes)) {
      var ag = new Date();
      var hj = ag.getFullYear() + '-' + String(ag.getMonth() + 1).padStart(2, '0') + '-' + String(ag.getDate()).padStart(2, '0');
      var hr = String(ag.getHours()).padStart(2, '0') + ':' + String(ag.getMinutes()).padStart(2, '0');
      PUB.sessoes = sessoesDosMesesPublicos(sessoesFuturas(PUB.sessoes, hj, hr), PUB.mesesPublicos);
    }
    pintarPublico();
  }
  async function enviarPublico(f) {
    if (f.dataset.enviando) return;
    syncMenor(f);
    var acomp = [];
    f.querySelectorAll('[data-acomp]').forEach(function (row) {
      var nome = row.querySelector('[data-k=nome]').value.trim();
      var idade = row.querySelector('[data-k=idade]').value.trim();
      if (nome || idade) acomp.push({ nome: nome, idade: idade });
    });
    var respostas = [];
    f.querySelectorAll('[data-resp]').forEach(function (el) {
      respostas.push({ id: el.getAttribute('data-resp'), valor: String(el.value || '').trim() });
    });
    var escolhido = f.querySelector('input[name=sessao]:checked');
    var body = {
      nome: f.nome.value.trim(),
      email: f.email.value.trim(),
      idade: f.idade.value.trim(),
      whats: f.whats.value.trim(),
      sessao: escolhido ? escolhido.value : '',
      acompanhantes: acomp,
      respostas: respostas,
      lgpd: !!(f.lgpd && f.lgpd.checked),
      responsavel: f.responsavel ? f.responsavel.value.trim() : '',
      respOk: !!(f.respOk && f.respOk.checked)
    };
    if (body.nome.length < 5 || body.nome.indexOf(' ') < 0) return avisar('Informe o nome completo.');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(body.email)) return avisar('Informe um e-mail válido.');
    if (!(+body.idade >= 1 && +body.idade <= 120)) return avisar('Informe a idade.');
    if (digitos(body.whats).length < 10) return avisar('Informe o WhatsApp com DDD.');
    if (PUB.multiplas) {
      var ss = selecionadas(f);
      if (!ss.length) return escolhaErro(f, 'Escolha pelo menos uma oficina.');
      if (ss.length > 20) return escolhaErro(f, 'Escolha até 20 sessões por envio.');
      if (conflito(ss)) return escolhaErro(f, 'Desmarque um dos horários que se sobrepõem.');
      body.sessoes = ss.map(function (s) { return s.id; });
      delete body.sessao;
    } else if (!body.sessao) return avisar('Escolha um dia e um horário.');
    if (acomp.length > 5) return avisar('Dá para incluir até 5 acompanhantes.');
    if (acomp.some(function (a) { return a.nome.length < 5 || a.nome.indexOf(' ') < 0 || !(+a.idade >= 1 && +a.idade <= 120); })) return avisar('Cada acompanhante precisa de nome completo e idade.');
    if (!body.lgpd) return avisar('Leia a política de privacidade e marque a autorização.');
    var menor = +body.idade < 18 || acomp.some(function (a) { return +a.idade > 0 && +a.idade < 18; });
    if (menor && (body.responsavel.length < 5 || body.responsavel.indexOf(' ') < 0 || !body.respOk)) return avisar('Informe o responsável legal e autorize o tratamento dos dados de menor de 18 anos.');
    var bt = f.querySelector('[type=submit]');
    f.dataset.enviando = '1';
    var campos = Array.from(f.elements).filter(function (el) { return !el.disabled; });
    if (bt) bt.disabled = true;
    if (PUB.multiplas) { escolhaErro(f, ''); campos.forEach(function (el) { el.disabled = true; }); }
    try {
      var r = await window.painelInscrever(body);
      if (PUB.multiplas) {
        if (!r || !Array.isArray(r.inscricoes) || r.inscricoes.length !== body.sessoes.length) throw new Error();
        confirmouVarias(r.inscricoes);
      } else confirmou(r || {});
    } catch (e) {
      if (!PUB.multiplas || e.code === 'invalid_argument') {
        delete f.dataset.enviando;
        campos.forEach(function (el) { el.disabled = false; });
        if (bt) bt.disabled = false;
      }
      if (PUB.multiplas) escolhaErro(f, e.code === 'invalid_argument' ? msgErro(e, 'Não foi possível concluir a inscrição. Revise as oficinas escolhidas.') : 'Não foi possível verificar o resultado. Antes de tentar de novo, confirme com o Educativo.');
      else avisar(msgErro(e, 'Não foi possível concluir a inscrição.'));
    }
  }

  function nomeMes(ym) {
    var p = String(ym || '').split('-');
    if (p.length !== 2) return 'Sem data';
    var i = +p[1] - 1;
    if (!(i >= 0 && i < 12)) return ym;
    return MESES[i].charAt(0).toUpperCase() + MESES[i].slice(1) + ' de ' + p[0];
  }
  function somarMes(iso, n) {
    var p = String(iso || '').split('-');
    if (p.length < 3) return iso || '';
    var dt = new Date(+p[0], (+p[1] - 1) + n, 1, 12);
    var last = new Date(dt.getFullYear(), dt.getMonth() + 1, 0).getDate();
    var dia = Math.min(+p[2], last);
    return dt.getFullYear() + '-' + String(dt.getMonth() + 1).padStart(2, '0') + '-' + String(dia).padStart(2, '0');
  }
  function mesesEntre(a, b) {
    var pa = String(a).split('-');
    var pb = String(b).split('-');
    return ((+pb[0]) - (+pa[0])) * 12 + ((+pb[1]) - (+pa[1]));
  }
  function chaveMes(data) {
    return /^\d{4}-\d{2}-\d{2}$/.test(data || '') ? data.slice(0, 7) : '';
  }
  function agoraPartes() {
    var ag = new Date();
    return {
      hoje: ag.getFullYear() + '-' + String(ag.getMonth() + 1).padStart(2, '0') + '-' + String(ag.getDate()).padStart(2, '0'),
      hora: String(ag.getHours()).padStart(2, '0') + ':' + String(ag.getMinutes()).padStart(2, '0')
    };
  }
  function sessaoLinha(s) {
    var ap = agoraPartes();
    var passou = sessaoPassou(s, ap.hoje, ap.hora);
    var auto = !!(s.ideiaId || s.origem === 'oficina');
    return '<div class=insess data-sid="' + esc(s.id) + '"' + (s.ideiaId ? ' data-ideia="' + esc(s.ideiaId) + '"' : '') + (passou ? ' data-passou=1' : '') + '><label>Data<input data-k=data type=date value="' + esc(s.data || '') + '"></label><label>Início<input data-k=inicio type=time value="' + esc(s.inicio || '') + '"></label><label>Fim<input data-k=fim type=time value="' + esc(s.fim || '') + '"></label><label>Tema da oficina<input data-k=tema value="' + esc(s.tema || '') + '" placeholder="Em branco, o horário sai sem tema"></label><label>Vagas<input data-k=vagas type=number min=1 max=500 inputmode=numeric placeholder="sem limite" value="' + esc(s.vagas || '') + '"></label><button type=button class="btn g" data-insact=tirar-sessao title="' + (auto ? 'Tira só este dia e horário do formulário. A oficina continua cadastrada e este horário não volta sozinho.' : 'Tira este horário do formulário.') + '">Tirar</button>' + (auto ? '<span class=insauto>⧉ Automática · vem da oficina aprovada; Tirar remove só este horário e ele não volta sozinho</span>' : '') + (passou ? '<span class=insauto inspassou>já passou · não aparece mais no formulário público</span>' : '') + '</div>';
  }
  function removidasHTML() {
    var lista = REMOVIDAS || [];
    if (!lista.length) return '';
    return '<div class=insremovidas><b>Horários automáticos tirados</b><p class=mut>Estes dias e horários foram tirados à mão e não voltam sozinhos na sincronização. A oficina continua cadastrada.</p>' +
      lista.map(function (r, ix) {
        return '<p class=insremovida>' + esc(r.tema || 'Oficina') + ' · ' + esc(dataCurta(r.data)) + ' · ' + esc(faixa(r.inicio, r.fim)) +
          ' <button type=button class="btn g" data-insact=restaurar-sessao data-ix="' + ix + '">Restaurar</button></p>';
      }).join('') + '</div>';
  }
  function pintarSessoes(lista, abrir) {
    var box = document.getElementById('ins-sessoes');
    if (!box) return;
    var abertos = {};
    var jaTinha = false;
    box.querySelectorAll('[data-mes]').forEach(function (el) {
      jaTinha = true;
      abertos[el.getAttribute('data-mes')] = el.hasAttribute('data-open');
    });
    if (abrir != null) abertos[abrir] = true;
    var grupos = [];
    var map = {};
    (lista || []).forEach(function (s) {
      var k = chaveMes(s.data);
      if (!map[k]) {
        map[k] = { k: k, itens: [] };
        grupos.push(map[k]);
      }
      map[k].itens.push(s);
    });
    grupos.sort(function (a, b) {
      if (!a.k) return 1;
      if (!b.k) return -1;
      return a.k.localeCompare(b.k);
    });
    var mesesPresentes = grupos.map(function (g) { return g.k; }).filter(Boolean);
    var filtroHTML = mesesPresentes.length > 1
      ? '<div class=insmesfiltro><b>Mostrar meses:</b>' + mesesPresentes.map(function (k) {
          return '<label class=chk><input type=checkbox data-mes-filtro="' + esc(k) + '"' + (mesVisivel(k, MESES_FILTRO) ? ' checked' : '') + '> ' + esc(nomeMes(k)) + '</label>';
        }).join('') + '<span class=mut>Desmarcar só esconde da tela; nada é apagado.</span></div>'
      : '';
    box.innerHTML = filtroHTML + grupos.map(function (g) {
      g.itens.sort(function (a, b) {
        return ((a.data || '') + (a.inicio || '')).localeCompare((b.data || '') + (b.inicio || ''));
      });
      var ap2 = agoraPartes();
      var tudoPassou = g.itens.length && g.itens.every(function (x) { return sessaoPassou(x, ap2.hoje, ap2.hora); });
      var aberto = abertos[g.k] != null ? abertos[g.k] : (!jaTinha && !tudoPassou);
      var n = g.itens.length;
      var qtd = n + (n === 1 ? ' horário' : ' horários');
      var acts = g.k ? '<span class=insmes-acts><button type=button class="btn g" data-insact=editar-mes>Editar</button><button type=button class="btn g" data-insact=dup-mes>Duplicar</button></span>' : '';
      return '<div class=insmes data-mes="' + esc(g.k) + '"' + (aberto ? ' data-open' : '') + (mesVisivel(g.k, MESES_FILTRO) ? '' : ' hidden') + '><div class=insmes-bar><button type=button class=insmes-seta data-insact=recolher-mes aria-expanded="' + (aberto ? 'true' : 'false') + '" aria-label="Recolher ou abrir o mês"></button><button type=button class=insmes-tog data-insact=recolher-mes><span class=insmes-nome>' + esc(nomeMes(g.k)) + '</span><span class=insmes-qtd>' + qtd + '</span></button>' + acts + '</div><div class=insmes-corpo>' + g.itens.map(sessaoLinha).join('') + '</div></div>';
    }).join('') + removidasHTML();
    if (abrir != null) {
      var alvo = box.querySelector('[data-mes="' + abrir + '"]');
      if (alvo && alvo.scrollIntoView) alvo.scrollIntoView({ block: 'nearest' });
    }
  }
  function moverMes(de, para) {
    if (!/^\d{4}-\d{2}$/.test(de) || !/^\d{4}-\d{2}$/.test(para) || de === para) return false;
    var delta = mesesEntre(de, para);
    var ss = lerSessoes();
    var cortou = false;
    ss.forEach(function (s) {
      if (chaveMes(s.data) !== de) return;
      var dia = s.data.slice(8);
      s.data = somarMes(s.data, delta);
      if (s.data.slice(8) !== dia) cortou = true;
    });
    pintarSessoes(ss, para);
    avisar('Mês alterado para ' + nomeMes(para) + '.' + (cortou ? ' Um dia que não existe nesse mês foi para o último dia.' : '') + ' Salve o formulário para publicar.');
    return true;
  }
  function perguntaLinha(p) {
    var tipo = p.tipo || 'text';
    var ops = Array.isArray(p.opcoes) ? p.opcoes.join('\n') : (p.opcoes || '');
    return '<div class=insperg data-pid="' + esc(p.id) + '"><label>Pergunta<input data-k=rotulo value="' + esc(p.rotulo || '') + '"></label><label>Tipo<select data-k=tipo><option value=text' + (tipo === 'text' ? ' selected' : '') + '>Texto curto</option><option value=textarea' + (tipo === 'textarea' ? ' selected' : '') + '>Texto longo</option><option value=number' + (tipo === 'number' ? ' selected' : '') + '>Número</option><option value=select' + (tipo === 'select' ? ' selected' : '') + '>Lista</option></select></label><label class=chk><input data-k=obrig type=checkbox' + (p.obrig ? ' checked' : '') + '> Obrigatória</label><label data-ops' + (tipo === 'select' ? '' : ' hidden') + '>Opções, uma por linha<textarea data-k=opcoes rows=3>' + esc(ops) + '</textarea></label><button type=button class="btn g" data-insact=tirar-pergunta>Tirar</button></div>';
  }
  function lerSessoes() {
    var out = [];
    document.querySelectorAll('#ins-sessoes [data-sid]').forEach(function (row) {
      var g = function (k) { var el = row.querySelector('[data-k=' + k + ']'); return el ? el.value.trim() : ''; };
      var vagas = g('vagas');
      var item = { id: row.getAttribute('data-sid'), data: g('data'), inicio: g('inicio'), fim: g('fim'), tema: g('tema'), vagas: vagas ? String(Math.max(1, Math.min(500, +vagas || 0))) : '' };
      var ideiaId = row.getAttribute('data-ideia');
      if (ideiaId) { item.origem = 'oficina'; item.ideiaId = ideiaId; }
      out.push(item);
    });
    return out;
  }
  function lerPerguntas() {
    var out = [];
    document.querySelectorAll('#ins-pergs [data-pid]').forEach(function (row) {
      var rot = row.querySelector('[data-k=rotulo]');
      var tipo = row.querySelector('[data-k=tipo]');
      var ops = row.querySelector('[data-k=opcoes]');
      var ob = row.querySelector('[data-k=obrig]');
      var t = tipo ? tipo.value : 'text';
      out.push({
        id: row.getAttribute('data-pid'),
        rotulo: rot ? rot.value.trim() : '',
        tipo: t,
        obrig: !!(ob && ob.checked),
        opcoes: t === 'select' && ops ? ops.value.split(/\n/).map(function (x) { return x.trim(); }).filter(Boolean) : []
      });
    });
    return out;
  }

  var miniaturas = {}; /* cache por tamanho+início do data URI, evita refazer a cada abertura */
  function miniaturaCapa(dataUri) {
    var chave = dataUri.length + ':' + dataUri.slice(0, 64) + ':' + dataUri.slice(-32);
    if (miniaturas[chave]) return miniaturas[chave];
    miniaturas[chave] = new Promise(function (resolve) {
      var img = new Image();
      img.onerror = function () { resolve(''); };
      img.onload = function () {
        try {
          var passos = planoMiniatura(), menor = '';
          for (var k = 0; k < passos.length; k++) {
            var r = Math.min(1, passos[k].max / Math.max(img.naturalWidth, img.naturalHeight, 1));
            var c = document.createElement('canvas');
            c.width = Math.max(1, Math.round(img.naturalWidth * r));
            c.height = Math.max(1, Math.round(img.naturalHeight * r));
            c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
            menor = c.toDataURL('image/jpeg', passos[k].qualidade);
            if (menor.length <= CAPA_LIMITE) break;
          }
          resolve(menor.length <= CAPA_LIMITE ? menor : '');
        } catch (e) { resolve(''); }
      };
      img.src = dataUri;
    });
    return miniaturas[chave];
  }
  /* Troca capa data URI grande pela miniatura só na cópia usada para o mapa
     público; o cadastro da oficina não é alterado. URL externa fica como está. */
  async function prepararCapas(lista) {
    var out = [];
    for (var k = 0; k < (lista || []).length; k++) {
      var i = lista[k];
      if (i && precisaCapaMini(i)) {
        var mini = await miniaturaCapa(String(i.capa).trim());
        out.push(mini ? Object.assign({}, i, { capaMini: mini }) : i);
      } else out.push(i);
    }
    return out;
  }

  /* Gera a miniatura pronta para o público a partir da capa do cadastro.
     URL externa e data URI pequeno não precisam (retorna ''). Quem chama
     grava o resultado em capaMini junto da oficina, sem tocar na capa. */
  async function gerarCapaMini(capa) {
    capa = String(capa || '').trim();
    if (!capaPrecisaMiniatura(capa)) return '';
    return miniaturaCapa(capa);
  }

  var sincronizando = false;
  async function sincronizar(ideias, opts) {
    opts = opts || {};
    if (sincronizando) return null;
    var cfg = API.cfg ? API.cfg() : null;
    if (!cfg) return null;
    if (API.isEd && !API.isEd()) return null;
    var agora = new Date();
    var hoje = agora.getFullYear() + '-' + String(agora.getMonth() + 1).padStart(2, '0') + '-' + String(agora.getDate()).padStart(2, '0');
    var lista = ideias || (API.ideias ? API.ideias() : []);
    /* Leitura parcial não pode apagar o formulário: lista vazia, ou sem
       nenhuma das oficinas já vinculadas, é sinal de cadastro ainda não
       carregado — sincronizar assim removeria sessões e fotos publicadas. */
    var vinculadas = {};
    (cfg.sessoes || []).forEach(function (s) { if (s && s.ideiaId) vinculadas[s.ideiaId] = true; });
    if (Object.keys(vinculadas).length &&
        !(lista || []).some(function (i) { return i && vinculadas[i.id]; })) return null;
    var idsComInscricao = (API.lista ? API.lista() : [])
      .filter(function (i) { return i && i.sessao && i.status !== 'cancelada'; })
      .map(function (i) { return i.sessao; });
    var r = sincronizarSessoes(cfg.sessoes || [], await prepararCapas(lista || []), hoje, cfg.oficinas || {}, idsComInscricao, cfg.removidas || []);
    if (!r.mudou) return r;
    var banco = db();
    if (!banco) return r;
    sincronizando = true;
    try {
      await banco.collection('config').doc('inscricao').set(Object.assign({}, cfg, { sessoes: r.sessoes, oficinas: r.oficinas }));
      var caixaSessoes = document.getElementById('ins-sessoes');
      var editandoCfg = document.activeElement && document.activeElement.closest && document.activeElement.closest('#inscfg');
      if (caixaSessoes && !editandoCfg) pintarSessoes(r.sessoes);
      if (opts.avisar) {
        var partes = [];
        if (r.entrou) partes.push(r.entrou + (r.entrou === 1 ? ' sessão entrou' : ' sessões entraram'));
        if (r.adotou) partes.push(r.adotou + (r.adotou === 1 ? ' sessão manual foi vinculada' : ' sessões manuais foram vinculadas'));
        if (r.saiu) partes.push(r.saiu + (r.saiu === 1 ? ' sessão saiu' : ' sessões saíram'));
        if (r.duplicadas) partes.push(r.duplicadas + (r.duplicadas === 1 ? ' duplicada foi removida' : ' duplicadas foram removidas'));
        if (!partes.length) partes.push('sessões atualizadas');
        avisar('Inscrição automática: ' + partes.join(', ') + ' no formulário.');
      }
    } catch (e) {
      if (opts.avisar) avisar(msgErro(e, 'Não foi possível sincronizar as sessões de inscrição.'));
    } finally { sincronizando = false; }
    return r;
  }
  function pagina() {
    return '<div id=insroot></div>';
  }
  function cfgChegou() {
    if (!esperandoCfg || !API.cfg || !API.cfg()) return;
    if (!document.getElementById('insroot')) return;
    if (document.activeElement && document.activeElement.closest && document.activeElement.closest('#inscfg')) return;
    montar();
  }
  function montar() {
    var el = document.getElementById('insroot');
    if (!el) return;
    esperandoCfg = !(API.cfg && API.cfg());
    var c = cfgBase();
    if (REMOVIDAS == null) REMOVIDAS = c.removidas.slice();
    var url = linkPublico();
    var mesesCfg = [];
    c.sessoes.forEach(function (x) {
      var mk = String((x && x.data) || '').slice(0, 7);
      if (/^\d{4}-\d{2}$/.test(mk) && mesesCfg.indexOf(mk) < 0) mesesCfg.push(mk);
    });
    c.mesesPublicos.forEach(function (mk) { if (mesesCfg.indexOf(mk) < 0) mesesCfg.push(mk); });
    mesesCfg.sort();
    el.innerHTML = '<section class=card><h3>Formulário público</h3><p class=d>O botão abaixo abre o formulário que a pessoa preenche. Nome, e-mail, idade, WhatsApp, acompanhantes e a escolha de um dia e um horário ficam fixos. O tema da oficina aparece na escolha do dia e ao lado do horário, quando este campo está preenchido. As inscrições caem na tabela desta página. O e-mail abaixo fica registrado para a supervisão; a pessoa que se inscreve não recebe e-mail, ela vê a confirmação na tela e salva o comprovante.</p><p><a class="btn" href="' + esc(url) + '" target=_blank rel=noopener style="text-decoration:none;display:inline-block">Ir para o formulário</a></p><p><button type=button class="btn g" data-insact=copiar>Copiar link</button></p>' +
      '<h3 class=inssecao>Configuração das inscrições das oficinas</h3><form id=inscfg><label class=chk style="grid-column:1/-1"><input name=aberta type=checkbox' + (c.aberta ? ' checked' : '') + '> Inscrições abertas</label>' +
      '<label>E-mail que recebe o registro da supervisão<input name=email type=email value="' + esc(c.email) + '"></label>' +
      '<label>WhatsApp do Educativo (oculto no formulário)<input name=whats type=tel value="' + esc(whatsTxt(c.whats)) + '"></label>' +
      '<label>Título<input name=titulo value="' + esc(c.titulo) + '"></label>' +
      '<label>Linha de apoio<input name=subtitulo value="' + esc(c.subtitulo) + '"></label>' +
      '<label>Texto de abertura<textarea name=intro rows=3>' + esc(c.intro) + '</textarea></label>' +
      '<div class=insblk><b>Banner do formulário</b><p class=mut>Foto no topo. Pode enviar um arquivo ou escolher uma imagem da galeria.</p><div class=capacts><input type=file id=ins-file accept="image/*"><div class=insbts><button type=button class="btn g" data-insact=galeria>Escolher da galeria</button>' + (c.banner ? '<button type=button class="btn g" data-insact=tirar-banner>Tirar foto</button>' : '') + '</div></div><input type=hidden name=banner value="' + esc(c.banner) + '"><p class=capprev id=ins-prev' + (c.banner ? '' : ' hidden') + '>' + (c.banner ? '<img src="' + esc(c.banner) + '" alt="">' : '') + '</p></div>' +
      '<div class=insblk><b>Meses visíveis no formulário público</b><p class=mut>Por enquanto só janeiro fica visível para o público. Marque fevereiro (ou outro mês) e salve quando quiser abrir as inscrições dele — as sessões dos meses desmarcados continuam guardadas, só não aparecem no formulário.</p>' + mesesCfg.map(function (mk) { return '<label class=chk><input type=checkbox name=mesPublico value="' + esc(mk) + '"' + (c.mesesPublicos.indexOf(mk) >= 0 ? ' checked' : '') + '> ' + esc(nomeMes(mk)) + '</label>'; }).join('') + '</div>' +
      '<div class=insblk><b>Datas e horários</b><p class=mut>A pessoa escolhe um dia e, em seguida, um horário desse dia. Vagas em branco não limitam o grupo. Para o primeiro fim de semana, indique o sábado: o painel cria os dois dias, cada um com 10h–11h30 e 14h–15h30. Para um mês inteiro, use "Criar no mês": escolha o mês, marque sábados e/ou domingos e os horários. Cada mês vira um bloco: clique no título para recolher, Duplicar copia para o mês seguinte e Editar troca o mês — as datas acompanham.</p><div class=insadd><label>Sábado<input type=date id=ins-sab></label><div class=insbts><button type=button class="btn g" data-insact=fds>Criar sábado e domingo</button><button type=button class="btn g" data-insact=mais-sessao>Incluir horário</button></div></div><div class=insadd><label>Mês<input type=month id=ins-mes></label><label class=chk><input type=checkbox id=ins-rep-sab checked> Sábados</label><label class=chk><input type=checkbox id=ins-rep-dom> Domingos</label><label class=chk><input type=checkbox id=ins-rep-h1 checked> Horário 1</label><input type=time id=ins-rep-h1i value="10:00" aria-label="início do horário 1"><input type=time id=ins-rep-h1f value="11:30" aria-label="fim do horário 1"><label class=chk><input type=checkbox id=ins-rep-h2 checked> Horário 2</label><input type=time id=ins-rep-h2i value="14:00" aria-label="início do horário 2"><input type=time id=ins-rep-h2f value="15:30" aria-label="fim do horário 2"><div class=insbts><button type=button class="btn g" data-insact=mes>Criar no mês</button></div></div><div id=ins-sessoes></div></div>' +
      '<div class=insblk><b>Perguntas extras</b><p class=mut>Estas perguntas entram no formulário e na planilha. Nome, contato, acompanhantes e horário continuam fixos.</p><div id=ins-pergs>' + c.perguntas.map(perguntaLinha).join('') + '</div><p><button type=button class="btn g" data-insact=mais-pergunta>Incluir pergunta</button></p></div>' +
      '<div class=insblk><button class=btn type=submit>Salvar formulário</button></div></form></section>' +
      '<section class=card id=ins-lista><h3>Inscrições</h3><p class=d>A tabela tem todos os dados. O PDF da recepção leva só o nome e o horário. A planilha abre no Excel.</p><div class=calbar><label>Horário<select id=ins-filtro><option value="">Todos</option></select></label><label>Buscar<input id=ins-busca type=search value="' + esc(BUSCA) + '" placeholder="Nome"></label><label class=chk><input id=ins-oculta type=checkbox' + (OCULTAR ? ' checked' : '') + '> Ocultar canceladas</label><button type=button class="btn g" data-insact=pdf>PDF da recepção</button><button type=button class=btn data-insact=excel>Baixar Excel</button></div><div id=ins-corpo></div></section>';
    var fil = document.getElementById('ins-filtro');
    if (fil) {
      var chaves = [];
      (API.lista ? API.lista() : []).concat(c.sessoes.map(function (s) { return { data: s.data, inicio: s.inicio, fim: s.fim, tema: s.tema, sessao: s.id }; })).forEach(function (i) {
        var k = (i.data || '') + '|' + (i.inicio || '');
        if (!i.data || chaves.some(function (x) { return x.k === k; })) return;
        chaves.push({ k: k, data: i.data, inicio: i.inicio, fim: i.fim, tema: i.tema });
      });
      chaves.sort(function (a, b) { return (a.data + a.inicio).localeCompare(b.data + b.inicio); });
      fil.innerHTML = '<option value="">Todos</option>' + chaves.map(function (x) {
        return '<option value="' + esc(x.k) + '"' + (FILTRO === x.k ? ' selected' : '') + '>' + esc(dataCurta(x.data) + ' · ' + faixa(x.inicio, x.fim) + (x.tema ? ' — ' + x.tema : '')) + '</option>';
      }).join('');
    }
    pintarSessoes(c.sessoes);
    desenhaLista();
    if (!esperandoCfg) sincronizar(null, { avisar: true });
    var bt = el.querySelector('#inscfg [type=submit]');
    if (esperandoCfg && bt) {
      bt.disabled = true;
      setTimeout(function () { if (esperandoCfg && bt.isConnected) bt.disabled = false; }, 1600);
    }
  }
  function visiveis() {
    return (API.lista ? API.lista() : []).filter(function (i) {
      if (OCULTAR && i.status === 'cancelada') return false;
      if (FILTRO && ((i.data || '') + '|' + (i.inicio || '')) !== FILTRO) return false;
      if (BUSCA) {
        var blob = [i.nome, i.email, i.protocolo].concat(acompDe(i).map(function (a) { return a.nome; })).join(' ').toLowerCase();
        if (blob.indexOf(BUSCA) < 0) return false;
      }
      return true;
    }).sort(function (a, b) {
      return ((a.data || '') + (a.inicio || '') + (a.nome || '')).localeCompare((b.data || '') + (b.inicio || '') + (b.nome || ''), 'pt');
    });
  }
  function desenhaLista() {
    var box = document.getElementById('ins-corpo');
    if (!box) return;
    var rows = visiveis();
    var gente = rows.reduce(function (s, i) { return s + (i.status === 'cancelada' ? 0 : pessoasDe(i)); }, 0);
    if (!rows.length) { box.innerHTML = '<p class=mut>Nenhuma inscrição neste filtro.</p>'; return; }
    box.innerHTML = '<p class=mut>' + rows.length + (rows.length === 1 ? ' inscrição' : ' inscrições') + ' · ' + gente + (gente === 1 ? ' pessoa' : ' pessoas') + ' nas confirmadas.</p><div class=insw><table class=inst><thead><tr><th>Nome</th><th>Idade</th><th>Contato</th><th>Horário</th><th>Acompanhantes</th><th>Presença</th><th></th></tr></thead><tbody>' +
      rows.map(function (i) {
        var ac = acompDe(i).map(function (a) { return esc(a.nome) + ' (' + esc(a.idade) + ')'; }).join('<br>');
        var extra = (i.respostas || []).map(function (r) { return '<div><b>' + esc(r.rotulo) + ':</b> ' + esc(r.valor) + '</div>'; }).join('');
        var resp = i.responsavel ? '<div><b>Responsável:</b> ' + esc(i.responsavel) + '</div>' : '';
        return '<tr' + (i.status === 'cancelada' ? ' class=off' : '') + '><td><b>' + esc(i.nome) + '</b><div class=mut>' + esc(i.protocolo || '') + (i.status === 'cancelada' ? ' · cancelada' : '') + '</div>' + resp + extra + '</td><td>' + esc(i.idade) + '</td><td>' + esc(i.email) + '<br>' + esc(whatsTxt(i.whats)) + '</td><td>' + esc(dataCurta(i.data) + ' · ' + faixa(i.inicio, i.fim)) + (i.tema ? '<div class=mut>' + esc(i.tema) + '</div>' : '') + '</td><td>' + (ac || '—') + '</td><td><label class=chk><input type=checkbox data-ins-pres="' + esc(i.id) + '"' + (i.compareceu ? ' checked' : '') + (i.status === 'cancelada' ? ' disabled' : '') + '> Veio</label></td><td>' + (i.status === 'cancelada' ? '' : '<button type=button class="btn g" data-insact=cancelar data-id="' + esc(i.id) + '">Cancelar</button> ') + '<button type=button class="btn g" data-insact=excluir data-id="' + esc(i.id) + '">Excluir</button></td></tr>';
      }).join('') + '</tbody></table></div>';
  }
  async function salvarCfg(f) {
    var sessoes = lerSessoes().filter(function (s) { return s.data || s.inicio || s.tema; });
    var i;
    for (i = 0; i < sessoes.length; i++) {
      var s = sessoes[i];
      if (!/^\d{4}-\d{2}-\d{2}$/.test(s.data)) return avisar('Informe a data de cada horário.');
      if (!/^\d{2}:\d{2}$/.test(s.inicio) || !/^\d{2}:\d{2}$/.test(s.fim)) return avisar('Informe início e fim de cada horário.');
      if (s.fim <= s.inicio) return avisar('O fim precisa ser depois do início.');
    }
    var mesesPublicos = Array.from(f.querySelectorAll('input[name=mesPublico]:checked')).map(function (x) { return x.value; });
    if (!mesesPublicos.length) return avisar('Marque pelo menos um mês visível no formulário público.');
    var email = f.email.value.trim();
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return avisar('Informe um e-mail válido para a supervisão.');
    var body = {
      titulo: f.titulo.value.trim() || 'Inscrição Mediação + Oficina',
      subtitulo: f.subtitulo.value.trim(),
      intro: f.intro.value.trim(),
      aberta: !!f.aberta.checked,
      email: email || 'sherocha03@gmail.com',
      whats: digitos(f.whats.value) || '19976030128',
      banner: f.banner.value.trim(),
      sessoes: sessoes,
      mesesPublicos: mesesPublicos,
      removidas: REMOVIDAS || [],
      oficinas: (function () {
        var atuais = (API.cfg && API.cfg() && API.cfg().oficinas) || {}, out = {};
        sessoes.forEach(function (x) { if (x.ideiaId && atuais[x.ideiaId]) out[x.ideiaId] = atuais[x.ideiaId]; });
        return out;
      })(),
      perguntas: lerPerguntas().filter(function (p) { return p.rotulo; })
    };
    var banco = db();
    if (!banco) return avisar('Abra o painel de novo para salvar.');
    var bt = f.querySelector('[type=submit]');
    if (bt) bt.disabled = true;
    try {
      await banco.collection('config').doc('inscricao').set(body);
      avisar('Formulário salvo');
    } catch (e) {
      avisar(msgErro(e, 'Não foi possível salvar o formulário.'));
    }
    if (bt) bt.disabled = false;
  }
  function db() { return API.db ? API.db() : null; }
  function semAcento(s) {
    return String(s || '').replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/[–—]/g, '-');
  }
  async function loadPdf() {
    if (window.jspdf) return window.jspdf.jsPDF;
    await new Promise(function (ok, no) {
      var x = document.createElement('script');
      x.src = 'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js';
      x.onload = ok;
      x.onerror = no;
      document.head.appendChild(x);
    });
    return window.jspdf.jsPDF;
  }
  async function baixarPdf() {
    var rows = visiveis().filter(function (i) { return i.status !== 'cancelada'; });
    if (!rows.length) return avisar('Não há inscrição confirmada neste filtro.');
    var grupos = [];
    rows.forEach(function (i) {
      var k = (i.data || '') + '|' + (i.inicio || '');
      var g = grupos.find(function (x) { return x.k === k; });
      if (!g) { g = { k: k, data: i.data, inicio: i.inicio, fim: i.fim, tema: i.tema, nomes: [] }; grupos.push(g); }
      g.nomes.push(i.nome);
      acompDe(i).forEach(function (a) { if (a.nome) g.nomes.push(a.nome); });
    });
    var Js = await loadPdf();
    var d = new Js({ unit: 'mm', format: 'a4' });
    var y = 18;
    function paginaNova() { d.addPage(); y = 18; }
    d.setFont('helvetica', 'bold');
    d.setFontSize(16);
    d.text(semAcento('Inscrição Mediação + Oficina'), 15, y); y += 7;
    d.setFontSize(11);
    d.text(semAcento('exposição Letras&Filetes · lista da recepção'), 15, y); y += 6;
    d.setFont('helvetica', 'normal');
    d.setFontSize(9);
    d.text('Só nome e horário. ' + new Date().toLocaleDateString('pt-BR'), 15, y); y += 8;
    grupos.forEach(function (g) {
      g.nomes.sort(function (a, b) { return a.localeCompare(b, 'pt'); });
      if (y > 250) paginaNova();
      d.setFont('helvetica', 'bold');
      d.setFontSize(12);
      var tit = dataLonga(g.data) + ' · ' + faixa(g.inicio, g.fim);
      d.text(semAcento(tit), 15, y); y += 5;
      d.setFont('helvetica', 'normal');
      d.setFontSize(9);
      d.text(g.nomes.length + (g.nomes.length === 1 ? ' pessoa' : ' pessoas'), 15, y); y += 6;
      g.nomes.forEach(function (nome, n) {
        if (y > 280) paginaNova();
        d.rect(15, y - 3.2, 3.4, 3.4);
        d.text(String(n + 1).padStart(2, '0'), 21, y);
        d.text(semAcento(nome), 30, y);
        y += 6;
      });
      y += 4;
    });
    d.save('lista-recepcao-letras-filetes.pdf');
  }
  function csvCel(v) {
    return '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
  }
  function baixarExcel() {
    var rows = visiveis();
    if (!rows.length) return avisar('Não há inscrição neste filtro.');
    var cols = [];
    rows.forEach(function (i) {
      (i.respostas || []).forEach(function (r) {
        if (r.rotulo && cols.indexOf(r.rotulo) < 0) cols.push(r.rotulo);
      });
    });
    var head = ['Protocolo', 'Situação', 'Presença', 'Dia', 'Horário', 'Tema', 'Nome', 'Idade', 'E-mail', 'WhatsApp', 'Responsável', 'Acompanhantes'].concat(cols);
    var linhasCsv = [head.map(csvCel).join(';')];
    rows.forEach(function (i) {
      var ac = acompDe(i).map(function (a) { return a.nome + ' (' + a.idade + ')'; }).join('; ');
      var base = [i.protocolo, i.status === 'cancelada' ? 'Cancelada' : 'Confirmada', i.compareceu ? 'Sim' : '', dataCurta(i.data), faixa(i.inicio, i.fim), i.tema || '', i.nome, i.idade, i.email, whatsTxt(i.whats), i.responsavel || '', ac];
      cols.forEach(function (rot) {
        var hit = (i.respostas || []).find(function (r) { return r.rotulo === rot; });
        base.push(hit ? hit.valor : '');
      });
      linhasCsv.push(base.map(csvCel).join(';'));
    });
    var blob = new Blob(['\uFEFF' + linhasCsv.join('\n')], { type: 'text/csv;charset=utf-8' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'inscricoes-letras-filetes.csv';
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 2500);
  }
  function abrirGaleria() {
    var fotos = (API.galeria ? API.galeria() : []).map(function (i) {
      var u = i.url || i.img || '';
      if (!/^https?:\/\//.test(u) || /\.(mp4|webm|mov)(\?|$)/i.test(u)) return null;
      return { url: u, legenda: i.legenda || '' };
    }).filter(Boolean);
    var box = document.createElement('div');
    box.id = 'insgal';
    box.className = 'mb';
    box.innerHTML = '<div class=mc style="display:block;max-width:880px;padding:16px"><button type=button class=mx data-insact=fechar-galeria aria-label="Fechar">✕</button><h3>Escolher da galeria</h3>' +
      (fotos.length ? '<div class=capgrid>' + fotos.map(function (f) {
        return '<button type=button data-insact=usar-foto data-url="' + esc(f.url) + '"><img src="' + esc(f.url) + '" alt=""><small>' + esc(f.legenda) + '</small></button>';
      }).join('') + '</div>' : '<p class=mut>A galeria ainda não tem foto.</p>') + '</div>';
    document.body.appendChild(box);
  }
  function porBanner(url) {
    var f = document.getElementById('inscfg');
    if (!f || !f.banner) return;
    f.banner.value = url || '';
    var prev = document.getElementById('ins-prev');
    if (!prev) return;
    if (!url) { prev.hidden = true; prev.innerHTML = ''; return; }
    prev.hidden = false;
    prev.innerHTML = '<img src="' + esc(url) + '" alt="">';
  }
  async function enviarBanner(file) {
    if (!file) return;
    if (!API.assets || !API.assets()) return avisar('O envio de fotos é da supervisão. Você também pode escolher uma imagem da galeria.');
    try {
      var up = await API.assets().upload(file);
      porBanner(up && up.url || '');
      avisar('Foto pronta. Salve o formulário para publicar.');
    } catch (e) {
      avisar(msgErro(e, 'Não foi possível enviar a foto.'));
    }
  }
  async function onClick(e) {
    if (e.target.closest && e.target.closest('.insmes-acts, .insmes-edit')) e.preventDefault();
    var t = e.target.closest ? e.target.closest('[data-insact]') : null;
    if (!t) return;
    var act = t.getAttribute('data-insact');
    if (act === 'abrir-card') {
      e.preventDefault();
      var card = t.closest('[data-inscard]');
      var painel = card && card.querySelector('.inscard-painel');
      if (!painel) return;
      var abrir = painel.hidden;
      painel.hidden = !abrir;
      card.classList.toggle('aberto', abrir);
      t.setAttribute('aria-expanded', abrir ? 'true' : 'false');
      return;
    }
    if (act === 'ver-dia') {
      e.preventDefault();
      var cardD = t.closest('[data-inscard]');
      if (!cardD) return;
      cardD.querySelectorAll('[data-insact=ver-dia]').forEach(function (b) { b.setAttribute('aria-pressed', b === t ? 'true' : 'false'); });
      cardD.querySelectorAll('[data-horas-dia]').forEach(function (box) {
        box.hidden = box.getAttribute('data-horas-dia') !== t.getAttribute('data-dia');
      });
      return;
    }
    if (act === 'continuar') {
      e.preventDefault();
      var dados = document.getElementById('ins-dados');
      if (dados) dados.scrollIntoView({ behavior: 'smooth', block: 'start' });
      var nome = document.querySelector('#inspub [name=nome]');
      if (nome) setTimeout(function () { nome.focus({ preventScroll: true }); }, 450);
      return;
    }
    if (act === 'privacidade') { e.preventDefault(); abrirPrivacidade(); return; }
    if (act === 'fechar-privacidade') {
      var box = document.getElementById('ins-lgpd');
      if (box) box.hidden = true;
      return;
    }
    if (act === 'salvar-comprovante') { e.preventDefault(); salvarComprovante(); return; }
    if (act === 'outra') { e.preventDefault(); bootPublico(); return; }
    if (act === 'mais-acomp') {
      e.preventDefault();
      var lista = document.getElementById('ins-acomp');
      if (!lista) return;
      if (lista.querySelectorAll('[data-acomp]').length >= 5) return avisar('Dá para incluir até 5 acompanhantes.');
      lista.insertAdjacentHTML('beforeend', acompLinha());
      return;
    }
    if (act === 'tirar-acomp') {
      e.preventDefault();
      var row = t.closest('[data-acomp]');
      if (row) row.remove();
      syncMenor(document.getElementById('inspub'));
      return;
    }
    if (act === 'copiar') {
      e.preventDefault();
      try { await navigator.clipboard.writeText(linkPublico()); avisar('Link copiado'); }
      catch (err) { avisar(linkPublico()); }
      return;
    }
    if (act === 'mais-sessao') {
      e.preventDefault();
      var ss = lerSessoes();
      ss.push({ id: nid('s'), data: '', inicio: '10:00', fim: '11:30', tema: '', vagas: '' });
      pintarSessoes(ss, '');
      return;
    }
    if (act === 'tirar-sessao') {
      e.preventDefault();
      var sr = t.closest('[data-sid]');
      if (!sr) return;
      var sid = sr.getAttribute('data-sid');
      var ideiaId = sr.getAttribute('data-ideia') || '';
      var val = function (k) { var el = sr.querySelector('[data-k=' + k + ']'); return el ? el.value.trim() : ''; };
      var nInsc = (API.lista ? API.lista() : []).filter(function (i) { return i && i.sessao === sid && i.status !== 'cancelada'; }).length;
      var rotulo = (val('tema') || 'este horário') + ' · ' + dataCurta(val('data')) + ' · ' + faixa(val('inicio'), val('fim'));
      var pergunta = ideiaId
        ? 'Tirar ' + rotulo + ' do formulário?\n\nSó este dia e horário saem. A oficina continua cadastrada e aprovada, os outros horários ficam, e este não volta sozinho na sincronização. Dá para restaurar depois em “Horários automáticos tirados”.'
        : 'Tirar ' + rotulo + ' do formulário?\n\nEste horário manual sai da lista ao salvar.';
      if (nInsc) pergunta += '\n\nAtenção: há ' + nInsc + (nInsc === 1 ? ' inscrição confirmada' : ' inscrições confirmadas') + ' neste horário. As inscrições não são apagadas, mas o horário some do formulário.';
      var okTirar = API.ask ? await API.ask(pergunta) : true;
      if (!okTirar) return;
      if (ideiaId) {
        if (REMOVIDAS == null) REMOVIDAS = [];
        var reg = { ideiaId: ideiaId, data: val('data'), inicio: val('inicio'), fim: val('fim'), tema: val('tema'), vagas: val('vagas'), id: sid };
        if (!REMOVIDAS.some(function (r) { return chaveRemovida(r) === chaveRemovida(reg); })) REMOVIDAS.push(reg);
      }
      sr.remove();
      pintarSessoes(lerSessoes());
      avisar('Horário tirado. Salve o formulário para publicar.' + (ideiaId ? ' Ele não volta sozinho.' : ''));
      return;
    }
    if (act === 'restaurar-sessao') {
      e.preventDefault();
      var ixR = +t.getAttribute('data-ix');
      var regR = (REMOVIDAS || [])[ixR];
      if (!regR) return;
      REMOVIDAS.splice(ixR, 1);
      var ssR = lerSessoes();
      if (!ssR.some(function (x) { return x.ideiaId === regR.ideiaId && x.data === regR.data && x.inicio === regR.inicio; })) {
        ssR.push({ id: regR.id || ('of-' + regR.ideiaId + '-' + regR.data + '-' + String(regR.inicio).replace(':', '')), data: regR.data, inicio: regR.inicio, fim: regR.fim, tema: regR.tema, vagas: regR.vagas || '', origem: 'oficina', ideiaId: regR.ideiaId });
      }
      pintarSessoes(ssR, chaveMes(regR.data));
      avisar('Horário restaurado. Salve o formulário para publicar.');
      return;
    }
    if (act === 'recolher-mes') {
      e.preventDefault();
      var detR = t.closest('[data-mes]');
      if (!detR) return;
      var abertoR = detR.hasAttribute('data-open');
      if (abertoR) detR.removeAttribute('data-open');
      else detR.setAttribute('data-open', '');
      var setaR = detR.querySelector('.insmes-seta');
      if (setaR) setaR.setAttribute('aria-expanded', abertoR ? 'false' : 'true');
      return;
    }
    if (act === 'editar-mes') {
      e.preventDefault();
      var detE = t.closest('[data-mes]');
      if (!detE || detE.querySelector('[data-k=mes-novo]')) return;
      detE.setAttribute('data-open', '');
      var togE = detE.querySelector('.insmes-tog');
      if (!togE) return;
      var qtdE = (detE.querySelector('.insmes-qtd') || {}).textContent || '';
      togE.outerHTML = '<div class=insmes-tit><label class=insmes-edit>Mês<input type=month data-k=mes-novo value="' + esc(detE.getAttribute('data-mes')) + '" aria-label="Mês do bloco"></label><span class=insmes-qtd>' + esc(qtdE) + '</span></div>';
      var inpE = detE.querySelector('[data-k=mes-novo]');
      if (inpE) {
        inpE.focus();
        if (inpE.showPicker) { try { inpE.showPicker(); } catch (err) { /* o campo continua editável */ } }
      }
      return;
    }
    if (act === 'dup-mes') {
      e.preventDefault();
      var detD = t.closest('[data-mes]');
      var mesD = detD ? detD.getAttribute('data-mes') : '';
      if (!/^\d{4}-\d{2}$/.test(mesD)) return;
      var alvoD = somarMes(mesD + '-01', 1).slice(0, 7);
      var ssD = lerSessoes();
      var inclD = 0;
      var cortouD = false;
      ssD.filter(function (s) { return chaveMes(s.data) === mesD; }).forEach(function (s) {
        var nd = somarMes(s.data, 1);
        if (nd.slice(8) !== s.data.slice(8)) cortouD = true;
        if (ssD.some(function (x) { return x.data === nd && x.inicio === s.inicio && x.fim === s.fim && x.tema === s.tema; })) return;
        ssD.push({ id: nid('s'), data: nd, inicio: s.inicio, fim: s.fim, tema: s.tema, vagas: s.vagas });
        inclD++;
      });
      pintarSessoes(ssD, alvoD);
      avisar(inclD ? 'Bloco duplicado em ' + nomeMes(alvoD) + '.' + (cortouD ? ' Um dia que não existe nesse mês foi para o último dia.' : '') + ' Salve o formulário para publicar.' : 'Esse mês já tinha os mesmos horários.');
      return;
    }
    if (act === 'fds') {
      e.preventDefault();
      var sab = (document.getElementById('ins-sab') || {}).value || '';
      if (!sab) return avisar('Escolha o sábado.');
      if (dataObj(sab).getDay() !== 6) return avisar('Essa data não é um sábado.');
      var dom = isoAdd(sab, 1);
      var ss2 = lerSessoes();
      [[sab, '10:00', '11:30'], [sab, '14:00', '15:30'], [dom, '10:00', '11:30'], [dom, '14:00', '15:30']].forEach(function (b) {
        if (ss2.some(function (s) { return s.data === b[0] && s.inicio === b[1]; })) return;
        ss2.push({ id: nid('s'), data: b[0], inicio: b[1], fim: b[2], tema: '', vagas: '' });
      });
      pintarSessoes(ss2, sab.slice(0, 7));
      avisar('Sábado e domingo incluídos. Salve o formulário para publicar.');
      return;
    }
    if (act === 'mes') {
      e.preventDefault();
      var mesV = (document.getElementById('ins-mes') || {}).value || '';
      if (!/^\d{4}-\d{2}$/.test(mesV)) return avisar('Escolha o mês.');
      var mSab = document.getElementById('ins-rep-sab');
      var mDom = document.getElementById('ins-rep-dom');
      var querSab = !!(mSab && mSab.checked);
      var querDom = !!(mDom && mDom.checked);
      if (!querSab && !querDom) return avisar('Marque sábados, domingos ou os dois.');
      var slots = [];
      [['ins-rep-h1', 'ins-rep-h1i', 'ins-rep-h1f'], ['ins-rep-h2', 'ins-rep-h2i', 'ins-rep-h2f']].forEach(function (ids) {
        var ck = document.getElementById(ids[0]);
        if (!ck || !ck.checked) return;
        slots.push([ (document.getElementById(ids[1]) || {}).value || '', (document.getElementById(ids[2]) || {}).value || '' ]);
      });
      if (!slots.length) return avisar('Marque ao menos um horário.');
      for (var vi = 0; vi < slots.length; vi++) {
        if (!/^\d{2}:\d{2}$/.test(slots[vi][0]) || !/^\d{2}:\d{2}$/.test(slots[vi][1]) || slots[vi][1] <= slots[vi][0]) return avisar('Revise os horários: o fim precisa ser depois do início.');
      }
      var diasMes = diasDoMes(mesV, querSab, querDom);
      if (!diasMes.length) return avisar('Esse mês não tem os dias marcados.');
      var ss3 = lerSessoes();
      var incl = 0;
      diasMes.forEach(function (dia) {
        slots.forEach(function (sl) {
          if (ss3.some(function (s) { return s.data === dia && s.inicio === sl[0]; })) return;
          ss3.push({ id: nid('s'), data: dia, inicio: sl[0], fim: sl[1], tema: '', vagas: '' });
          incl++;
        });
      });
      pintarSessoes(ss3, mesV);
      avisar(incl ? incl + ' horários incluídos. Salve o formulário para publicar.' : 'Esses dias e horários já estavam na lista.');
      return;
    }
    if (act === 'mais-pergunta') {
      e.preventDefault();
      var ps = lerPerguntas();
      ps.push({ id: nid('q'), rotulo: '', tipo: 'text', obrig: false, opcoes: [] });
      document.getElementById('ins-pergs').innerHTML = ps.map(perguntaLinha).join('');
      return;
    }
    if (act === 'tirar-pergunta') {
      e.preventDefault();
      var pr = t.closest('[data-pid]');
      if (pr) pr.remove();
      return;
    }
    if (act === 'galeria') { e.preventDefault(); abrirGaleria(); return; }
    if (act === 'fechar-galeria') {
      var g = document.getElementById('insgal');
      if (g) g.remove();
      return;
    }
    if (act === 'usar-foto') {
      e.preventDefault();
      porBanner(t.getAttribute('data-url') || '');
      var g2 = document.getElementById('insgal');
      if (g2) g2.remove();
      avisar('Foto escolhida. Salve o formulário para publicar.');
      return;
    }
    if (act === 'tirar-banner') { e.preventDefault(); porBanner(''); return; }
    if (act === 'pdf') { e.preventDefault(); baixarPdf().catch(function () { avisar('Não foi possível gerar o PDF.'); }); return; }
    if (act === 'excel') { e.preventDefault(); baixarExcel(); return; }
    if (act === 'cancelar' || act === 'excluir') {
      e.preventDefault();
      var id = t.getAttribute('data-id');
      var banco = db();
      if (!banco || !id) return;
      var item = (API.lista ? API.lista() : []).find(function (x) { return x.id === id; });
      var ok = await (API.ask ? API.ask(act === 'excluir' ? 'Excluir a inscrição de ' + ((item && item.nome) || 'esta pessoa') + '?' : 'Cancelar a inscrição de ' + ((item && item.nome) || 'esta pessoa') + '? A vaga volta a ficar livre.') : Promise.resolve(false));
      if (!ok) return;
      try {
        if (act === 'excluir') await banco.collection('inscricoes').doc(id).delete();
        else await banco.collection('inscricoes').doc(id).update({ status: 'cancelada' });
        avisar(act === 'excluir' ? 'Inscrição excluída' : 'Inscrição cancelada');
      } catch (err) {
        avisar(msgErro(err, 'Não foi possível atualizar a inscrição.'));
      }
    }
  }
  function onSubmit(e) {
    var f = e.target;
    if (!f || !f.id) return;
    if (f.id === 'inspub') { e.preventDefault(); enviarPublico(f); }
    if (f.id === 'inscfg') { e.preventDefault(); salvarCfg(f); }
  }
  function onChange(e) {
    var t = e.target;
    if (!t) return;
    if (t.id === 'ins-filtro') { FILTRO = t.value; desenhaLista(); return; }
    if (t.getAttribute && t.getAttribute('data-mes-filtro')) {
      var marcados = [];
      document.querySelectorAll('[data-mes-filtro]').forEach(function (el) { if (el.checked) marcados.push(el.getAttribute('data-mes-filtro')); });
      var totalMeses = document.querySelectorAll('[data-mes-filtro]').length;
      MESES_FILTRO = marcados.length === totalMeses ? null : marcados;
      document.querySelectorAll('#ins-sessoes [data-mes]').forEach(function (el) {
        el.hidden = !mesVisivel(el.getAttribute('data-mes'), MESES_FILTRO);
      });
      return;
    }
    if (t.id === 'ins-oculta') { OCULTAR = t.checked; desenhaLista(); return; }
    if ((t.name === 'sessoes' || t.name === 'sessao') && t.form && t.form.id === 'inspub' && PUB) atualizarEscolhas(t.form);
    if (t.getAttribute && t.getAttribute('data-k') === 'mes-novo') {
      var detM = t.closest('[data-mes]');
      if (detM) moverMes(detM.getAttribute('data-mes'), t.value);
      return;
    }
    if (t.getAttribute && t.getAttribute('data-k') === 'data' && t.closest('#ins-sessoes')) {
      pintarSessoes(lerSessoes(), chaveMes(t.value));
      return;
    }
    if (t.getAttribute && t.getAttribute('data-k') === 'tipo') {
      var row = t.closest('[data-pid]');
      var ops = row && row.querySelector('[data-ops]');
      if (ops) ops.hidden = t.value !== 'select';
      return;
    }
    if (t.id === 'ins-file') { enviarBanner(t.files && t.files[0]); t.value = ''; return; }
    var pres = t.getAttribute && t.getAttribute('data-ins-pres');
    if (pres) {
      var banco = db();
      if (!banco) { t.checked = !t.checked; return; }
      var on = t.checked;
      banco.collection('inscricoes').doc(pres).update({ compareceu: on }).catch(function (err) {
        t.checked = !on;
        avisar(msgErro(err, 'Não foi possível marcar a presença.'));
      });
    }
  }
  function onInput(e) {
    var t = e.target;
    if (!t) return;
    if (t.id === 'ins-busca') { BUSCA = t.value.trim().toLowerCase(); desenhaLista(); return; }
    if (t.form && t.form.id === 'inspub' && (t.name === 'idade' || (t.closest && t.closest('[data-acomp]')))) syncMenor(t.form);
  }

  if (!document.getElementById('ins-css')) {
    var s = document.createElement('style');
    s.id = 'ins-css';
    s.textContent = '.insmesfiltro{display:flex;flex-wrap:wrap;gap:8px 16px;align-items:center;margin:0 0 10px}.insmesfiltro .chk{gap:6px}.insremovidas{border:2px dashed #c9b98a;border-radius:12px;padding:10px;margin:0 0 10px}.insremovida{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:6px 0}.insremovida .btn{margin:0;padding:4px 10px;font-size:13px}.inspassou{background:#d8d5c9;color:#55566e}.insess[data-passou]{opacity:.65}.insauto{grid-column:1/-1;justify-self:start;background:#ebb819;color:#2d2e5f;font:800 12px Nunito,sans-serif;border-radius:999px;padding:3px 10px}.inscards{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:10px;margin:10px 0}.inscard{border:2px solid #2d2e5f;border-radius:12px;background:#fff;overflow:hidden;box-shadow:3px 3px 0 #2d2e5f}.inscard.aberto{grid-column:1/-1}.inscard.tem-sel{outline:3px solid #ebb819;outline-offset:-3px}.inscard-topo{display:flex;flex-direction:column;gap:2px;width:100%;padding:0 0 8px;background:none;border:0;cursor:pointer;text-align:left;font:inherit;color:inherit}.inscard-foto{width:100%;aspect-ratio:4/3;object-fit:cover;display:block;background:#f3efe2}.inscard-semfoto{display:flex;align-items:center;justify-content:center;background:#2d2e5f;color:#ebb819;font:400 2.2rem Bevan,Georgia,serif}.inscard-tit{font-weight:800;color:#2d2e5f;line-height:1.2;padding:6px 8px 0}.inscard-faixa{font-size:12.5px;color:#6b6c85;padding:0 8px}.inscard-selo{align-self:flex-start;margin:4px 8px 0;background:#ebb819;color:#2d2e5f;font:800 11.5px Nunito,sans-serif;border-radius:999px;padding:2px 8px}.inscard-selo.esgotado{background:#c4301b;color:#fff}.inscard-sel{align-self:flex-start;margin:4px 8px 0;background:#2e7d32;color:#fff;font:800 11.5px Nunito,sans-serif;border-radius:999px;padding:2px 8px}.inscard-painel{padding:0 12px 12px;border-top:1.5px dashed #ead9a4}.inscard-sinopse{margin:10px 0 4px;line-height:1.45}.insdias{display:flex;flex-wrap:wrap;gap:6px;margin:10px 0}.insdia{border:2px solid #2d2e5f;background:#fff;color:#2d2e5f;border-radius:999px;padding:7px 12px;font:800 13.5px Nunito,sans-serif;cursor:pointer}.insdia[aria-pressed=true]{background:#2d2e5f;color:#ebb819}.insdia:disabled{opacity:.45;cursor:default;text-decoration:line-through}.inschiprow{display:flex;flex-wrap:wrap;gap:8px}.inshora{display:inline-flex;align-items:center;gap:7px;border:2px solid #2d2e5f;border-radius:10px;padding:8px 10px;background:#fffdf8;cursor:pointer;font-weight:800;color:#2d2e5f}.inshora input{width:20px;height:20px;margin:0;accent-color:#c4301b;flex:none}.inshora small{display:block;font-weight:700;color:#6b6c85}.inshora:has(input:checked){background:#ebb819}.inshora.cheia{opacity:.55;cursor:default}.insbarra{position:sticky;bottom:0;display:flex;align-items:center;justify-content:space-between;gap:10px;background:#2d2e5f;color:#fff;border-radius:12px;padding:10px 12px;margin:12px 0 4px;box-shadow:0 -2px 10px rgba(45,46,95,.25)}.insbarra .btn{margin:0;flex:none}@media(max-width:420px){.inscards{grid-template-columns:1fr 1fr}}.insvarias fieldset{min-width:0;margin:8px 0;border:0;padding:4px 0 12px}.insvarias legend{font-weight:800;padding:0 0 4px}.insvarias .chk{min-height:48px;gap:10px}.insvarias input{width:22px;height:22px;flex:none;margin:0;accent-color:#2d2e5f}.insvarias input:disabled+span{opacity:.6}#ins-erro{color:#a62825}.ins-confirmadas li{margin-bottom:12px}.insban{width:100%;max-height:240px;object-fit:cover;border-radius:12px;display:block;margin:0 0 12px}.inscomp{width:100%;max-width:420px;border:2px solid #2d2e5f;border-radius:12px;display:block;margin:8px 0}.insblk{grid-column:1/-1}.insduo{grid-column:1/-1;display:grid;grid-template-columns:1fr 120px auto;gap:8px;align-items:end;margin:0 0 8px}.inshor{grid-column:1/-1;display:flex;flex-direction:column;gap:8px}.inshor .chk{background:#fff;border:2px solid #2d2e5f;border-radius:10px;padding:8px 10px}.insfoot{grid-column:1/-1;display:flex;flex-wrap:wrap;gap:10px;align-items:center;justify-content:space-between;padding-top:12px;border-top:1.5px solid #ead9a4}.insfoot .chk{flex:1 1 240px;align-items:flex-start;gap:10px;font-size:15px;line-height:1.35}.insfoot .chk input[type=checkbox],#ins-menor .chk input[type=checkbox]{width:22px;height:22px;min-width:22px;margin:1px 0 0;padding:0;flex:none;accent-color:#2d2e5f;cursor:pointer}#ins-menor .chk{align-items:flex-start;gap:10px;font-size:15px;line-height:1.35}#ins-menor{grid-column:1/-1;background:#fff8e1;border-radius:10px;padding:10px}#ins-menor[hidden],#ins-lgpd[hidden]{display:none!important}.insess{display:grid;grid-template-columns:150px 120px 120px minmax(140px,1fr) 110px auto;gap:8px;align-items:end;margin:0 0 8px}.insperg{display:grid;grid-template-columns:minmax(160px,1fr) 160px auto;gap:8px;align-items:end;margin:0 0 8px;padding-bottom:8px;border-bottom:1px dashed #ead9a4}.insperg [data-ops]{grid-column:1/-1}.insadd{display:flex;gap:8px;flex-wrap:wrap;align-items:end;margin:0 0 10px}.insw{overflow:auto}.inst{border-collapse:collapse;width:100%;min-width:720px;font-size:13px}.inst th,.inst td{border-bottom:1px solid #e2dcc8;padding:6px 8px;text-align:left;vertical-align:top}.inst th{color:#2d2e5f}.inst tr.off{opacity:.55}.inst .btn{margin:0 0 4px;padding:6px 8px;font-size:12px}html.soins nav,html.soins #authbtn,html.soins .vsel{display:none!important}html.soins [data-hhome]{cursor:default}@media(max-width:700px){.insduo,.insess{grid-template-columns:1fr 1fr}.insperg{grid-template-columns:1fr}.insfoot .btn{width:100%}}#insroot .inssecao{margin:18px 0 8px}#inscfg .insbts{display:flex;flex-wrap:wrap;gap:12px;flex:1 0 100%;align-items:center}#inscfg .insbts .btn{margin:0;align-self:center}#inscfg .insblk>p:last-child .btn{margin:0}.insmes{border:2px solid #2d2e5f;border-radius:12px;background:#fffdf8;margin:0 0 10px}.insmes-bar{display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:8px 10px;background:#f4ead0;border-radius:10px}.insmes[data-open] .insmes-bar{border-radius:10px 10px 0 0}.insmes-seta{width:36px;height:36px;flex:none;border:0;border-radius:8px;background:transparent;color:#2d2e5f;font:800 18px Nunito,sans-serif;cursor:pointer;padding:0}.insmes-seta::before{content:"▸"}.insmes[data-open] .insmes-seta::before{content:"▾"}.insmes-tog,.insmes-tit{flex:1;min-width:160px;display:flex;align-items:center;gap:8px;flex-wrap:wrap;background:none;border:0;padding:4px 2px;margin:0;cursor:pointer;text-align:left;color:#2d2e5f;font:800 16px Nunito,sans-serif}.insmes-tit{cursor:default}.insmes-nome{font:800 16px Nunito,sans-serif;color:#2d2e5f}.insmes-qtd{font:700 13px Nunito,sans-serif;color:#6b6c85}.insmes-acts{margin-left:auto;display:flex;gap:6px;align-items:center}.insmes-acts .btn{margin:0;padding:6px 10px;font-size:13px;align-self:center}.insmes-corpo{padding:10px 10px 2px;overflow-x:auto}.insmes:not([data-open]) .insmes-corpo{display:none}.insmes-edit{margin:0;min-width:180px;flex:1}.insmes-edit input{margin:0}';
    document.head.appendChild(s);
  }
  document.addEventListener('error', function (e) {
    var t = e.target;
    if (!t || t.tagName !== 'IMG' || !t.classList || !t.classList.contains('inscard-foto')) return;
    var span = document.createElement('span');
    span.className = 'inscard-foto inscard-semfoto';
    span.setAttribute('aria-hidden', 'true');
    span.textContent = t.getAttribute('data-letra') || 'O';
    t.replaceWith(span);
  }, true);
  document.addEventListener('click', onClick);
  document.addEventListener('submit', onSubmit);
  document.addEventListener('change', onChange);
  document.addEventListener('input', onInput);

  window.INS = {
    ligar: function (api) { API = api || {}; },
    bootPublico: bootPublico,
    pagina: pagina,
    montar: montar,
    desenhaLista: desenhaLista,
    cfgChegou: cfgChegou,
    sincronizar: sincronizar,
    sessoesDaOficina: sessoesDaOficina,
    sincronizarSessoes: sincronizarSessoes,
    agruparOficinas: agruparOficinas,
    sessoesFuturas: sessoesFuturas,
    mesesPublicosCfg: mesesPublicosCfg,
    sessoesDosMesesPublicos: sessoesDosMesesPublicos,
    sessaoPassou: sessaoPassou,
    mesVisivel: mesVisivel,
    capaPrecisaMiniatura: capaPrecisaMiniatura,
    capaPublica: capaPublica,
    precisaCapaMini: precisaCapaMini,
    gerarCapaMini: gerarCapaMini,
    planoMiniatura: planoMiniatura
  };
})();

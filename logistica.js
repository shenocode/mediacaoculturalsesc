/* Formulário público de visita e horários do ônibus do Sesc. */
(function () {
  'use strict';
  var HORA = /^([01]\d|2[0-3]):[0-5]\d$/;
  // Confirmado e A conferir não são mais oferecidos nas telas; registros ainda não
  // remapeados pela migração 17 continuam visíveis e bloqueando o horário.
  var OCUPA = { Solicitado: 1, Agendado: 1, Confirmado: 1, Realizado: 1, 'A conferir': 1 };
  var TIPOS = ['Particular', 'Escola Estadual', 'Escola Municipal', 'ONG', 'Universidade', 'Empresa', 'Sesc / funcionários', 'Outros'];
  var API = {};
  var timers = new WeakMap();
  var mesCal = new Date();
  var visaoDetalhe = false;
  var soOnibus = false;
  var EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/i;
  var REMETENTE = 'Mediação Cultural Sesc <onboarding@resend.dev>';
  mesCal.setDate(1);

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function horaOk(s) { return HORA.test(String(s || '')); }
  // Bloqueio do formulário público: um horário só fica livre se a visita inteira
  // (duração padrão) couber sem cruzar nenhuma reserva, do início ao fim real dela.
  // Pode encostar (uma termina 14:30, a outra começa 14:30). Vale para ônibus e
  // para transporte próprio. A supervisão consegue agendar mesmo assim, com aviso.
  function hMin(s) {
    var m = String(s || '').match(/^(\d{2}):(\d{2})$/);
    return m ? (+m[1]) * 60 + (+m[2]) : null;
  }
  function bloqueia(v, slot, dur) {
    var ini = hMin(v.hora), s = hMin(slot);
    if (ini == null || s == null) return false;
    var fimV = hMin(v.fim);
    if (fimV == null || fimV <= ini) fimV = ini + dur;
    return s < fimV && ini < s + dur;
  }
  // Recalculado a partir dos agendamentos salvos, não de uma marca histórica.
  function conflitosVisitas(visitas) {
    var porDia = Object.create(null), out = Object.create(null);
    visitas.forEach(function (v) {
      if (!v.id || !v.data || !horaOk(v.hora) || !OCUPA[v.status || 'Agendado'] || (v.categoriaEvento === 'equipe' && v.bloqueiaGrupos === false)) return;
      var ini = hMin(v.hora), fim = horaOk(v.fim) ? hMin(v.fim) : null;
      (porDia[v.data] || (porDia[v.data] = [])).push({v:v, ini:ini, fim:fim > ini ? fim : ini + 90});
    });
    Object.keys(porDia).forEach(function (dia) {
      var list = porDia[dia].sort(function (a,b) { return a.ini-b.ini; });
      list.forEach(function (a,i) {
        for (var j=i+1; j<list.length && list[j].ini<a.fim; j++) {
          var b=list[j];
          if (a.v.id===b.v.id || (a.v.categoriaEvento==='equipe' && b.v.categoriaEvento==='equipe')) continue;
          (out[a.v.id] || (out[a.v.id]=[])).push(b.v);
          (out[b.v.id] || (out[b.v.id]=[])).push(a.v);
        }
      });
    });
    return out;
  }
  function conflitoVisitaHtml(itens) {
    if (!itens || !itens.length) return '';
    var outros = itens.map(function (v) { return v.hora + ' ' + (v.escola || 'Agendamento'); }).join('; ');
    return '<span class=log-choque title="' + esc('Conflito com: ' + outros) + '" aria-label="' + esc('Conflito de horário com: ' + outros) + '"><span aria-hidden=true>⚠</span><span class=log-choque-texto> Conflito de horário</span></span>';
  }
  // Grade padrão: 8:00 às 20:00, de 15 em 15 minutos.
  function gradePadrao() {
    var o = [];
    for (var t = 8 * 60; t <= 20 * 60; t += 15) o.push(('0' + Math.floor(t / 60)).slice(-2) + ':' + ('0' + (t % 60)).slice(-2));
    return o;
  }
  function maisMin(hora, add) {
    var m = String(hora || '').match(/^(\d{2}):(\d{2})$/);
    if (!m) return '';
    var t = (+m[1]) * 60 + (+m[2]) + add;
    if (t < 0 || t >= 24 * 60) return '';
    return ('0' + Math.floor(t / 60)).slice(-2) + ':' + ('0' + (t % 60)).slice(-2);
  }
  function normHora(s) {
    var m = String(s || '').trim().match(/^(\d{1,2})\s*[:h]\s*(\d{2})$/i);
    if (!m) return '';
    var h = ('0' + m[1]).slice(-2), mm = m[2];
    return horaOk(h + ':' + mm) ? h + ':' + mm : '';
  }
  function parseHoras(txt) {
    var out = [], seen = {};
    String(txt || '').split(/[\n,;]+/).forEach(function (p) {
      var h = normHora(p);
      if (h && !seen[h]) { seen[h] = 1; out.push(h); }
    });
    return out.sort();
  }
  function num(v, fb, min, max) {
    var n = Math.round(Number(v));
    if (!isFinite(n)) n = fb;
    if (n < min) n = min;
    if (n > max) n = max;
    return n;
  }
  // Grade especial de um mês (cardápio de janeiro/2027): vale para todos os
  // dias do mês, salvo grade de um dia específico. Editável em Gestão dos
  // agendamentos > Grade de um mês; mês salvo vazio volta à lista geral.
  var MESES_PADRAO = {
    '2027-01': [
      { hora: '09:00', fim: '10:30', rotulo: 'Mediação' },
      { hora: '12:00', fim: '15:00', rotulo: 'Horário estendido — tour e atividade extra no Sesc, lanche e mediação' },
      { hora: '15:00', fim: '16:30', rotulo: 'Mediação' },
      { hora: '18:00', fim: '19:30', rotulo: 'Mediação' }
    ]
  };
  function normSlotsMes(lista) {
    if (!Array.isArray(lista)) return null;
    var out = [], seen = {};
    lista.forEach(function (x) {
      var hora = normHora(x && x.hora), fim = normHora(x && x.fim);
      if (!hora || seen[hora]) return;
      seen[hora] = 1;
      out.push({ hora: hora, fim: fim && fim > hora ? fim : '', rotulo: String((x && x.rotulo) || '').trim().slice(0, 160) });
    });
    return out.sort(function (a, b) { return a.hora.localeCompare(b.hora); });
  }
  function mesesDe(raw) {
    var meses = {}, salvo = raw && raw.meses && typeof raw.meses === 'object' && !Array.isArray(raw.meses) ? raw.meses : {};
    Object.keys(salvo).forEach(function (mes) {
      if (!/^\d{4}-\d{2}$/.test(mes)) return;
      var slots = normSlotsMes(salvo[mes]);
      if (slots) meses[mes] = slots;
    });
    Object.keys(MESES_PADRAO).forEach(function (mes) {
      if (!(mes in meses)) meses[mes] = normSlotsMes(MESES_PADRAO[mes]);
    });
    return meses;
  }

  var TITULO_FORM_PADRAO = 'Pedir uma visita';
  var TEXTO_FORM_PADRAO = '# Solicitação de Agendamento | Mediação Cultural na Exposição do Sesc Piracicaba\n\nOlá! Ficamos felizes com o interesse do seu grupo em participar da Mediação Cultural na exposição Letras & Filetes: Memória Afetiva e Latinidades, no Sesc Piracicaba.\n\nPara que possamos organizar e preparar a visita da melhor maneira, pedimos que preencha o formulário com atenção e informe todos os dados solicitados.\n\n**Atenção:** o envio do formulário corresponde a uma pré-reserva da data e do horário escolhidos. O agendamento só será confirmado após o contato da nossa equipe, por e-mail. Se necessário, entraremos em contato para esclarecer dúvidas e alinhar os detalhes da visita.\n\n## Algumas informações importantes antes de preencher:\n\n- **Transporte:** neste momento, o ônibus do Sesc está disponível exclusivamente para grupos de Piracicaba. Grupos de outras cidades podem consultar a possibilidade do nosso transporte pelo e-mail agendamentoexposicao.piracicaba@sescsp.org.br.\n- **Quantidade de participantes:** para utilizar o ônibus do Sesc, o grupo deverá ter no mínimo 30 e no máximo 44 pessoas.\n- **Observações:** caso exista alguma particularidade sobre o grupo ou interesse em participar de outras atividades no dia da visita, utilize o campo "Observações" ao final do formulário.\n- **Alimentação no transporte:** caso utilize o ônibus do Sesc, pedimos que não sejam consumidos alimentos no interior do veículo.\n- **Hidratação:** recomendamos que cada participante traga sua própria garrafa de água, que poderá ser reabastecida nos bebedouros do Sesc durante a visita.';
  function inlineTexto(t) {
    return esc(t)
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/([\w.+-]+@[\w-]+\.[\w.-]+)/g, '<a href="mailto:$1">$1</a>')
      .replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target=_blank rel=noopener>$1</a>');
  }
  // Texto editável do formulário: # título, ## subtítulo, **negrito**,
  // linhas com "- " viram tópicos, linha em branco separa parágrafos.
  function textoFormHtml(txt) {
    var linhas = String(txt || '').trim() ? String(txt).split(/\n/) : TEXTO_FORM_PADRAO.split(/\n/);
    var out = '', lista = false;
    linhas.forEach(function (linha) {
      var t = linha.trim();
      if (/^-\s+/.test(t)) {
        if (!lista) { out += '<ul>'; lista = true; }
        out += '<li>' + inlineTexto(t.replace(/^-\s+/, '')) + '</li>';
        return;
      }
      if (lista) { out += '</ul>'; lista = false; }
      if (!t) return;
      if (/^##\s+/.test(t)) out += '<h4>' + inlineTexto(t.replace(/^##\s+/, '')) + '</h4>';
      else if (/^#\s+/.test(t)) out += '<h3>' + inlineTexto(t.replace(/^#\s+/, '')) + '</h3>';
      else out += '<p>' + inlineTexto(t) + '</p>';
    });
    if (lista) out += '</ul>';
    return out;
  }
  function cfgAtual() {
    var raw = API.cfg ? API.cfg() : {};
    raw = raw || {};
    var horas = Array.isArray(raw.horarios) ? raw.horarios.map(normHora).filter(Boolean) : [];
    var grades = {};
    if (raw.grades && typeof raw.grades === 'object') {
      Object.keys(raw.grades).forEach(function (dia) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(dia) || !Array.isArray(raw.grades[dia])) return;
        var hs = raw.grades[dia].map(normHora).filter(Boolean);
        if (hs.length) grades[dia] = hs;
      });
    }
    var durPadrao = num(raw.durPadrao, 60, 20, 240);
    var durMin = num(raw.durMin, 40, 15, 240);
    if (durMin > durPadrao) durMin = durPadrao;
    return {
      enderecoSesc: String(raw.enderecoSesc || '').trim(),
      horarios: horas.length ? horas : gradePadrao(),
      durPadrao: durPadrao,
      durMin: durMin,
      margem: num(raw.margem, 10, 0, 60),
      lotacao: num(raw.lotacao, 40, 1, 80),
      grades: grades,
      meses: mesesDe(raw),
      tituloFormulario: String(raw.tituloFormulario || '').trim() || TITULO_FORM_PADRAO,
      textoFormulario: String(raw.textoFormulario || '').trim() ? String(raw.textoFormulario) : TEXTO_FORM_PADRAO,
      salvo: !!(raw.horarios || raw.enderecoSesc || raw.grades)
    };
  }
  function slotsDia(dia) {
    var c = cfgAtual();
    if (dia && c.grades[dia] && c.grades[dia].length) return c.grades[dia].map(function (h) { return { hora: h, fim: '', rotulo: '' }; });
    var mes = dia ? String(dia).slice(0, 7) : '';
    if (mes && c.meses[mes] && c.meses[mes].length) return c.meses[mes].slice();
    return c.horarios.map(function (h) { return { hora: h, fim: '', rotulo: '' }; });
  }
  function listaDia(dia) {
    return slotsDia(dia).map(function (x) { return x.hora; });
  }
  function rotuloSlot(dia, hora, servidor) {
    var x = (servidor || []).find(function (y) { return y && y.hora === hora && (y.fim || y.rotulo); })
      || slotsDia(dia).find(function (y) { return y.hora === hora; });
    if (!x || (!x.fim && !x.rotulo)) return hora;
    return hora + (x.fim ? ' às ' + x.fim : '') + (x.rotulo ? ' — ' + x.rotulo : '');
  }
  function avisar(m) {
    if (API.toast) return API.toast(m);
    var t = document.getElementById('toast');
    if (!t) return;
    t.textContent = m;
    t.style.display = 'block';
    clearTimeout(avisar._t);
    avisar._t = setTimeout(function () { t.style.display = 'none'; }, 4600);
  }
  // Fase de definição das regras de horário: a supervisão pode salvar a visita no horário que escolher,
  // sem o bloqueio do cálculo do ônibus (horário reservado, ônibus não chega a tempo etc.).
  // Para voltar ao bloqueio: AGENDAMENTO_HORARIO_LIVRE: false em config.js.
  function horarioLivre() {
    var c = window.PAINEL_CONFIG || {};
    return c.AGENDAMENTO_HORARIO_LIVRE === true && supervision();
  }
  function semBloqueio(d, motivo) {
    d.logisticaPendente = true;
    d.logisticaMotivo = motivo || '';
    d.logisticaManual = false;
    d.busLivreHora = '';
    d.busLivreEndereco = '';
    d.embOrigem = '';
    d.embSesc = '';
    d.embarques = [];
    return '';
  }
  function supervision() { return !!(window.__logEd && window.__logEd()); }
  function gestorAg() { return !!window.__logGestorAg?.(); }
  function podeAcomp() { return supervision() || gestorAg(); }

  function partesEmbarque(valor) {
    if (typeof valor === 'string') return {endereco: valor.trim(), bairro: '', cep: ''};
    var v = valor || {};
    return {endereco: String(v.endereco || '').trim(), bairro: String(v.bairro || '').trim(), cep: String(v.cep || '').trim()};
  }
  function textoEmbarque(v) {
    return v.endereco ? [v.endereco, v.bairro, v.cep && 'CEP ' + v.cep].filter(Boolean).join(', ') : '';
  }
  function rowEnd(valor) {
    var v = partesEmbarque(valor);
    return '<div class="endrow endrow-manual" data-parada>'
      + '<label>Endereço de embarque<input name=end value="' + esc(v.endereco) + '" placeholder="Rua ou estrada e número, km ou s/n" autocomplete=street-address enterkeyhint=done></label>'
      + '<label>Bairro<input name=endBairro value="' + esc(v.bairro) + '" placeholder="Bairro" autocomplete=address-level3 enterkeyhint=done></label>'
      + '<label>CEP<input name=endCep value="' + esc(v.cep) + '" placeholder="00000-000" inputmode=numeric autocomplete=postal-code enterkeyhint=done></label>'
      + '<button type=button class="btn g" data-logact=tirar-end aria-label="Tirar endereço">✕</button></div>';
  }
  function lerParada(row) {
    var val = function (n) { var e = row.querySelector('[name=' + n + ']'); return e ? e.value : ''; };
    return partesEmbarque({endereco: val('end'), bairro: val('endBairro'), cep: val('endCep')});
  }
  function rascunhoEmbarques(f) {
    return Array.from(f.querySelectorAll('[data-parada]'), lerParada).slice(0, 4);
  }
  function embarquesDaFicha(rec) {
    var completos = Array.isArray(rec.enderecos) ? rec.enderecos : [];
    var detalhados = Array.isArray(rec.enderecosDetalhados) ? rec.enderecosDetalhados : [];
    return completos.map(function (endereco, i) {
      var v = partesEmbarque(detalhados[i]);
      // Um endereço de uma ficha antiga ou editada por uma versão anterior não é adivinhado.
      return v.endereco && textoEmbarque(v) === endereco ? v : partesEmbarque(endereco);
    });
  }
  function campoEmbarqueManual(input) {
    return !!(input && ['end', 'endBairro', 'endCep'].indexOf(input.name) >= 0 && formularioManual(input.form));
  }
  function mapHtml() {
    return '<div class=medw data-mapwrap hidden><p class=mut data-maphint>Confira no mapa se o endereço de embarque está certo.</p><div class=logmap><iframe data-map title="Mapa do endereço de embarque" loading=lazy referrerpolicy=no-referrer-when-downgrade></iframe></div></div>';
  }
  function atualizarMapa(f) {
    if (!f) return;
    var wrap = f.querySelector('[data-mapwrap]');
    var iframe = f.querySelector('[data-map]');
    if (!wrap || !iframe) return;
    var on = f.elements.transporte && f.elements.transporte.value === 'Ônibus do Sesc';
    var ends = endsDe(f);
    if (!on || !ends.length) {
      wrap.hidden = true;
      iframe.removeAttribute('src');
      delete iframe.dataset.q;
      return;
    }
    wrap.hidden = false;
    var alvo = ends[0];
    var linha = f._mapEndRow;
    if (linha && f.contains(linha)) alvo = textoEmbarque(lerParada(linha)) || alvo;
    var dica = wrap.querySelector('[data-maphint]');
    if (dica && f.id !== 'vpub') {
      var i = ends.indexOf(alvo);
      dica.textContent = ends.length > 1 && i >= 0 ? 'Confira no mapa o endereço de embarque ' + (i + 1) + ' de ' + ends.length + '.' : 'Confira no mapa se o endereço de embarque está certo.';
    }
    var q = alvo + (/,?\s*brasil$/i.test(alvo) ? '' : ', Brasil');
    var src = 'https://maps.google.com/maps?q=' + encodeURIComponent(q) + '&hl=pt-BR&z=16&output=embed';
    if (iframe.dataset.q !== q) {
      iframe.dataset.q = q;
      iframe.src = src;
    }
  }
  function fld(k, l, t, v) {
    if (t === 'lotacaoVisita') return campoLotacao(l, v, false);
    if (t === 'contatoVisita') return campoContatoVisita(l, v, false);
    if (t === 'slot') return slotHtml(v);
    if (t === 'ends') return endsHtml(v);
    if (t === 'busbox') return busHtml();
    if (t === 'estbox') return estHtml(v);
    if (t === 'drv') return '<label data-tr hidden>' + esc(l) + '<input name="' + esc(k) + '" type=text value="' + esc(typeof v === 'string' ? v : '') + '"' + (k === 'motoristaContato' ? ' inputmode=tel autocomplete=off' : '') + '></label>';
    return null;
  }
  function slotHtml(v) {
    var atual = typeof v === 'string' ? v : '';
    var id = 'hs-' + Math.random().toString(36).slice(2, 9);
    return '<label>Horário da visita no Sesc<input name=hora type=time step=60 data-slot data-atual="' + esc(atual) + '" value="' + esc(atual) + '" list="' + id + '"><datalist id="' + id + '"></datalist></label><p class=mut data-slothint>Você pode usar as sugestões abaixo ou digitar o horário.</p><p data-conflito hidden style="margin:6px 0 0;padding:8px 10px;border-radius:8px;background:#fff3cd;border:1px solid #e0a800;color:#5c4400;font-size:13px"></p><div class=medw data-manual-dispon><label>Sugestões de horário<select data-manual-hora aria-describedby="' + id + '-dispon" disabled><option>Escolha a data primeiro</option></select></label><p class=mut style="margin-top:5px" id="' + id + '-dispon" data-dispon-msg role=status>Escolha a data para consultar a disponibilidade.</p><p class=mut data-dispon-ocupados hidden></p>' + (horarioLivre() ? '<label class=chk data-manual-excecao hidden><input type=checkbox name=excecaoDispon> Registrar exceção de disponibilidade. Se o ônibus não estiver confirmado, a logística ficará pendente.</label>' : gestorAg() ? '<label class=chk data-manual-excecao hidden><input type=checkbox name=excecaoDispon> Salvar ajuste mesmo com sobreposição. O conflito aparecerá no calendário; se houver ônibus, o embarque ficará a confirmar.</label>' : '') + '</div>';
  }
  function endsHtml(v) {
    var list = Array.isArray(v) ? v.filter(Boolean) : [];
    if (!list.length) list = [''];
    var varios = list.length > 1;
    return '<div class=medw data-tr data-ends hidden><label class=chk><input type=checkbox name=varios' + (varios ? ' checked' : '') + '> Embarque em mais de um endereço, antes de ir ao Sesc</label><p class=mut data-embarque-legado hidden>Endereços antigos continuam inteiros no primeiro campo de cada parada. Você não precisa separá-los para editar a ficha. Se for separar, mova bairro e CEP sem duplicar.</p><div data-endlist>' + list.map(rowEnd).join('') + '</div><p data-maiswrap' + (varios ? '' : ' hidden') + '><button type=button class="btn g" data-logact=mais-end>Incluir outro endereço</button></p><p class=mut data-maiswrap' + (varios ? '' : ' hidden') + '>A conta soma uma margem em cada trecho, para imprevisto.</p>' + mapHtml() + '</div>';
  }
  function busHtml() {
    var ed = supervision();
    return '<div class=medw data-busbox><div data-tr hidden data-logres><b class=mlb>Horários do ônibus</b><div class=mut data-logmsg>O sistema calcula o embarque, a volta e o fim da mediação a partir do trajeto e da próxima visita deste dia.</div></div><label data-tr hidden>🚌 Embarque na origem (ida)<input name=embOrigem type=time readonly></label><label>Fim da mediação<input name=fim type=time></label><label data-tr hidden>🚌 Saída do Sesc para a volta<input name=embSesc type=time readonly></label>' + (ed ? '<label class="chk" data-tr hidden><input type=checkbox name=logmanual> Ajustar embarque e volta à mão</label>' : '') + '</div>';
  }
  // Permanência estendida: o grupo fica no Sesc depois da mediação. O fim da
  // mediação e a saída do Sesc (volta) passam a ser horários separados.
  // Os valores chegam via hidratar(); aqui só o marcado/não marcado importa.
  function estHtml(v) {
    var ed = podeAcomp();
    var det = '<div data-estint hidden>' +
      '<label data-tr hidden>Volta à origem até (limite combinado com o grupo)<input name=voltaLimite type=time></label>' +
      '<p class=mut data-estmsg hidden></p>' +
      (ed ? '<label>Quem acompanha o grupo nas outras atividades (fora da equipe)<input name=acompNome autocomplete=off></label>' +
        '<label>Telefone de contato dessa pessoa<input name=acompFone type=tel inputmode=tel autocomplete=off></label>' +
        '<p class=mut>Somente a supervisão e quem gerencia agendamentos veem este contato. O solicitante não vê.</p>' : '') +
      '</div>';
    return '<div class=medw data-estbox><label class=chk style="border-bottom:0"><input type=checkbox name=estendida' + (v === true || v === 'on' ? ' checked' : '') + '> <b>Permanência estendida no Sesc</b></label><p class=mut style="margin-top:0">O grupo fica para outras atividades depois da mediação; a saída do Sesc para a volta é definida depois, sem bloquear o dia para outros grupos.</p>' + det + (supervision() ? '<p class=mut data-visita-acomp hidden></p>' : '') + '</div>';
  }
  function sugerirFimProprio(f) {
    if (!f || !f.elements || !f.elements.fim || !f.elements.hora || f.elements.categoriaEvento?.value === 'equipe') return;
    var on = f.elements.transporte && f.elements.transporte.value === 'Ônibus do Sesc';
    if (on) return;
    if (f.elements.fim.dataset.user === '1') return;
    if (f.elements.fim.value && f.elements.fim.dataset.auto !== '1') return;
    var fim = maisMin(f.elements.hora.value, cfgAtual().durPadrao);
    if (!fim) return;
    f.elements.fim.value = fim;
    f.elements.fim.dataset.auto = '1';
  }
  function formularioManual(f) {
    return !!(f && f.elements && f.elements.hora && f.elements.hora.dataset.slot != null && !(f.elements.categoriaEvento && f.elements.categoriaEvento.value === 'equipe'));
  }
  function pedidoManual(f, d) {
    var el = f.elements;
    var v = function (k) { return el[k] ? el[k].value : ''; };
    var est = !!(el.estendida && el.estendida.checked);
    return { acao: 'dispon_manual', data: d ? d.data : v('data'), transporte: v('transporte'), enderecos: endsDe(f),
      alunos: v('alunos'), ignoreId: d && d.novaOcorrencia ? '' : f.dataset.vid || '', estendida: est,
      voltaLimite: est ? v('voltaLimite') : '', saidaSesc: est ? v('embSesc') : '' };
  }
  function funcaoManualAntiga(e) {
    return !!(e && e.status === 400 && /ação desconhecida/i.test(e.message || ''));
  }
  function textoEstadoManual(estado) {
    return { visita_reservada: 'Visita reservada', fora_grade: 'Horário fora da grade',
      onibus_indisponivel: 'Ônibus indisponível neste horário', onibus_pendente: 'Ônibus ainda não confirmado' }[estado] || '';
  }
  function mostrarSugestoesManual(f, p, r) {
    var box = f.querySelector('[data-manual-dispon]');
    if (!box) return;
    var sel = box.querySelector('select');
    var note = box.querySelector('[data-dispon-msg]');
    var ocupa = box.querySelector('[data-dispon-ocupados]');
    var excecao = box.querySelector('[data-manual-excecao]');
    if (excecao) {
      excecao.hidden = !(r && p.data && (horarioLivre() || gestorPodeSobrepor(f)));
      if (excecao.hidden) f.elements.excecaoDispon.checked = false;
    }
    var ag = Array.isArray(r && r.horarios) ? r.horarios : [];
    var bus = p.transporte === 'Ônibus do Sesc';
    var livres = ag.filter(function (h) { return h.estado === 'livre'; });
    sel.innerHTML = '<option value="">Escolha um horário disponível…</option>' + livres.map(function (h) {
      return '<option value="' + esc(h.hora) + '">' + esc(h.hora) + '</option>';
    }).join('');
    sel.disabled = !livres.length;
    var slot = f.elements.hora;
    var datalist = slot.list;
    if (datalist && (r || !p.erro)) {
      datalist.innerHTML = livres.map(function (h) { return '<option value="' + esc(h.hora) + '"></option>'; }).join('');
      delete datalist.dataset.sig;
    } else if (datalist && p.antiga) {
      datalist.innerHTML = listaDia(p.data).map(function (h) { return '<option value="' + esc(h) + '"></option>'; }).join('');
      delete datalist.dataset.sig;
    }
    var escolhido = f.elements.hora.value;
    if (livres.some(function (h) { return h.hora === escolhido; })) sel.value = escolhido;
    note.textContent = !p.data ? 'Escolha a data para consultar a disponibilidade.'
      : !r ? (p.erro || 'Consultando a disponibilidade…')
      : bus && !p.enderecos.length ? 'Informe o endereço de embarque para consultar o ônibus. A visita pode ter horários livres.'
      : livres.length ? (bus ? 'Horários que cabem na agenda da visita e do ônibus.' : 'Horários livres na agenda de visitas.')
      : bus && ag.some(function (h) { return h.estado === 'onibus_pendente'; }) ? 'O ônibus ainda não pôde ser confirmado. Não trate estes horários como disponíveis.'
      : 'Nenhum horário disponível nesta data com esses dados.';
    var grupos = ['visita_reservada', 'onibus_indisponivel', 'onibus_pendente'].map(function (estado) {
      var horas = ag.filter(function (h) { return h.estado === estado; }).map(function (h) { return h.hora; });
      return horas.length ? textoEstadoManual(estado) + ': ' + horas.join(', ') + '.' : '';
    }).filter(Boolean);
    ocupa.textContent = grupos.join(' ');
    ocupa.hidden = !grupos.length;
    if (!escolhido) return;
    var h = ag.find(function (x) { return x.hora === escolhido; });
    if (h && h.estado !== 'livre') note.textContent += ' ' + escolhido + ': ' + textoEstadoManual(h.estado) + '.';
  }
  function atualizarDisponManual(f) {
    var box = f && f.querySelector('[data-manual-dispon]');
    if (!box) return;
    box.hidden = !formularioManual(f);
    if (box.hidden) {
      clearTimeout(f._manualTimer);
      f._manualChave = '';
      f._manualConsulta = null;
      return;
    }
    var p = pedidoManual(f);
    var lotacao = erroLotacaoVisita(f, fichaAnterior(f));
    var chave = JSON.stringify(p);
    if (f._manualChave === chave) {
      if (f._manualConsulta) mostrarSugestoesManual(f, p, f._manualConsulta);
      return; // A mesma consulta já está agendada, em andamento ou pronta.
    }
    clearTimeout(f._manualTimer);
    var pedido = f._manualSeq = (f._manualSeq || 0) + 1;
    f._manualChave = chave;
    f._manualConsulta = null;
    if (lotacao) p.erro = lotacao;
    mostrarSugestoesManual(f, p, null);
    if (!p.data || lotacao) return;
    f._manualTimer = setTimeout(async function () {
      try {
        var r = await window.painelLogistica(p);
        if (!f.isConnected || f._manualSeq !== pedido || f._manualChave !== chave) return;
        if (!r || r.manualV1 !== true || !Array.isArray(r.horarios)) throw Error('Resposta de disponibilidade não reconhecida');
        f._manualConsulta = r;
        mostrarSugestoesManual(f, p, r);
      } catch (e) {
        if (!f.isConnected || f._manualSeq !== pedido || f._manualChave !== chave) return;
        p.antiga = funcaoManualAntiga(e);
        p.erro = p.antiga ? 'A consulta antecipada ainda não está ativa. Use a grade e a conferência ao salvar.'
          : 'Não foi possível consultar agora. Mude os dados ou tente novamente.';
        f._manualChave = '';
        mostrarSugestoesManual(f, p, null);
      }
    }, 450);
  }
  async function conferirManual(d, f, soVisita) {
    if (!formularioManual(f)) return null;
    var p = pedidoManual(f, d);
    p.hora = d.hora || '';
    p.fim = d.transporte !== 'Ônibus do Sesc' || soVisita ? (f.elements.fim && f.elements.fim.value || '') : '';
    p.foraGrade = horarioLivre();
    p.soVisita = !!soVisita;
    try {
      var r = await window.painelLogistica(p);
      return r && r.manualV1 === true ? r : { erro: 'Não foi possível conferir a disponibilidade agora.' };
    } catch (e) {
      if (funcaoManualAntiga(e)) return null;
      return { erro: 'Não foi possível conferir a disponibilidade agora. Tente novamente.' };
    }
  }
  function aceitouExcecao(f) {
    return horarioLivre() && !!(f.elements.excecaoDispon && f.elements.excecaoDispon.checked);
  }
  function gestorPodeSobrepor(f, d) {
    if (!gestorAg() || f.id !== 'bkf' || d?.novaOcorrencia || f.elements.estendida?.checked || f.elements.categoriaEvento?.value === 'equipe') return false;
    var antes = fichaAnterior(f);
    var dia = d?.data || f.elements.data?.value, hora = d?.hora || f.elements.hora?.value, fim = f.elements.fim?.value || '';
    return !!(antes && antes.categoriaEvento !== 'equipe' && dia === antes.data && horaOk(hora) && (hora !== antes.hora || fim !== String(antes.fim || '')));
  }
  function aceitouSobrepor(f, d) {
    return aceitouExcecao(f) || (gestorPodeSobrepor(f, d) && !!f.elements.excecaoDispon?.checked);
  }
  function registrarSobreposicao(d, f) {
    var fim = f.elements.fim?.value;
    d.fim = horaOk(fim) && fim > d.hora ? fim : maisMin(d.hora, cfgAtual().durPadrao);
    return semBloqueio(d, 'Sobreposição registrada no calendário. Embarque a confirmar.');
  }
  function avisoVisitaManual(r, f, d) {
    if (!r) return '';
    if (r.erro) return r.erro;
    if (r.estado === 'fora_grade') return 'Este horário está fora da grade do dia.';
    if (r.estado === 'visita_reservada' && !aceitouSobrepor(f, d)) return 'Este horário se sobrepõe a outra visita. Escolha outro horário.';
    return '';
  }
  function sync(f) {
    if (!f || !f.elements) return;
    syncLotacaoVisita(f);
    var sel = f.elements.hora;
    if (sel && sel.dataset && sel.dataset.slot != null) {
      var dia = f.elements.data ? f.elements.data.value : '';
      var atual = sel.value || sel.dataset.atual || '';
      var vid = f.dataset.vid || '';
      var horas = listaDia(dia);
      if (atual && horas.indexOf(atual) < 0) horas.push(atual);
      var visitas = (API.visitas ? API.visitas() : []).filter(function (v) { return v.data === dia && OCUPA[v.status || 'Agendado'] && !(v.categoriaEvento === 'equipe' && v.bloqueiaGrupos === false); });
      var dur = formularioManual(f) ? 90 : cfgAtual().durPadrao;
      var html = horas.map(function (h) {
        var ocup = visitas.some(function (v) {
          if (v.id === vid) return false;
          return bloqueia(v, h, dur);
        });
        return '<option value="' + h + '">' + h + (ocup ? ' (reservado)' : '') + '</option>';
      }).join('');
      var list = sel.list || (sel.getAttribute('list') ? document.getElementById(sel.getAttribute('list')) : null);
      if (list && list.dataset.sig !== html) { list.innerHTML = html; list.dataset.sig = html; }
      if (atual && document.activeElement !== sel && sel.value !== atual) sel.value = atual;
      if (sel.value) sel.dataset.atual = sel.value;
      var hint = f.querySelector('[data-slothint]');
      if (hint) hint.hidden = !horas.length;
      // Aviso em destaque quando o horário escolhido encavala com outra visita
      // (cruzamento real dos intervalos, com a duração padrão). A supervisão pode salvar mesmo assim.
      var aviso = f.querySelector('[data-conflito]');
      if (aviso) {
        var mEsc = hMin(sel.value || '');
        var conf = [];
        if (mEsc != null) {
          visitas.forEach(function (v) {
            if (v.id === vid) return;
            var ini = hMin(v.hora);
            if (ini == null) return;
            var fimV = hMin(v.fim);
            if (fimV == null || fimV <= ini) fimV = ini + dur;
            if (mEsc < fimV && ini < mEsc + dur) conf.push(v);
          });
        }
        if (conf.length) {
          aviso.hidden = false;
          aviso.textContent = 'Atenção: este horário encavala com ' + conf.map(function (v) { return 'a visita das ' + (v.hora || '?') + (v.escola ? ' (' + v.escola + ')' : ''); }).join(' e ') + '. A visita precisa de ' + dur + ' min sem cruzar outra.' + (horarioLivre() ? ' Só registre a sobreposição como exceção da supervisão.' : '');
        } else {
          aviso.hidden = true;
          aviso.textContent = '';
        }
      }
    }
    var on = f.elements.transporte && f.elements.transporte.value === 'Ônibus do Sesc';
    var varios = f.elements.varios && f.elements.varios.checked;
    f.querySelectorAll('[data-maiswrap]').forEach(function (el) { el.hidden = !on || !varios; });
    var est = !!(f.elements.estendida && f.elements.estendida.checked);
    var manual = f.elements.logmanual && f.elements.logmanual.checked && on && !est;
    if (f.elements.logmanual) { f.elements.logmanual.disabled = est; if (est) f.elements.logmanual.checked = false; }
    ['fim', 'embOrigem', 'embSesc'].forEach(function (nome) {
      var el = f.elements[nome];
      if (!el) return;
      // Na permanência estendida a saída do Sesc é escolha da supervisão:
      // o campo da volta fica editável; o fim da mediação continua calculado.
      var travado = !!(on && !manual && !(est && nome === 'embSesc'));
      el.readOnly = travado;
      el.title = travado ? 'Calculado pelo sistema. Marque o ajuste só se precisar mudar.' : (est && nome === 'embSesc' && on ? 'Saída do Sesc para a volta. O sistema confere o limite e o encaixe com as outras visitas ao salvar.' : '');
    });
    f.querySelectorAll('[data-estint]').forEach(function (el) { el.hidden = !est; });
    f.querySelectorAll('[data-estdet]').forEach(function (el) { el.hidden = !est; });
    sugerirFimProprio(f);
    atualizarMapa(f);
    zapEscola(f);
    atualizarDisponManual(f);
  }
  function campoContatoVisita(rotulo, valor, publico) {
    return '<label>' + esc(rotulo) + '<input name=contato type=tel autocomplete=tel inputmode=tel placeholder="(11) 9XXXX-XXXX" value="' + esc(valor == null ? '' : valor) + '"' + (publico ? ' required aria-describedby=vcontato-erro' : '') + '></label>' + (publico ? '<span id=vcontato-erro role=status></span>' : '');
  }
  // O valor informado fica como está na ficha. Só o destino do link vira dígitos.
  function telefoneVisitaBr(valor) {
    var texto = String(valor == null ? '' : valor).trim();
    if (!/^\+?[\d().\s-]+$/.test(texto)) return '';
    var n = texto.replace(/\D/g, '');
    if (texto.charAt(0) === '+' || n.length > 11) {
      if (!/^55[0-9]{10,11}$/.test(n)) return '';
      n = n.slice(2);
    }
    // DDD de dois dígitos seguido do número fixo (8) ou celular (9).
    return /^[1-9][1-9]\d{8,9}$/.test(n) ? '55' + n : '';
  }
  function validarContatoPublico(f) {
    var input = f.elements.contato, aviso = f.querySelector('#vcontato-erro');
    var erro = input.value.trim() && !telefoneVisitaBr(input.value) ? 'Informe o DDD e o número. Ex.: (11) 9XXXX-XXXX.' : '';
    if (erro) input.setAttribute('aria-invalid', 'true');
    else input.removeAttribute('aria-invalid');
    if (aviso.textContent !== erro) aviso.textContent = erro;
    return erro;
  }
  // O atalho da ficha somente abre a conversa, nunca envia uma mensagem.
  function zapEscola(f) {
    if (!f || f.id === 'vpub' || !f.elements || !f.elements.contato) return;
    var cz = f.elements.contato;
    var za = f.querySelector('[data-zapesc]');
    if (!za) {
      za = document.createElement('a');
      za.className = 'btn g';
      za.dataset.zapesc = '1';
      za.target = '_blank';
      za.rel = 'noopener';
      za.style.marginTop = '6px';
      cz.insertAdjacentElement('afterend', za);
    }
    var fixo = f.elements.contatoTipo && /^fixo/i.test(f.elements.contatoTipo.value);
    var destino = fixo ? '' : telefoneVisitaBr(cz.value);
    if (destino) za.href = 'https://wa.me/' + destino;
    else za.removeAttribute('href');
    za.textContent = fixo ? 'Número fixo, sem WhatsApp' : destino ? 'Abrir WhatsApp da escola' : 'Para abrir o WhatsApp, informe o DDD e o número';
    za.style.opacity = destino ? '' : '.55';
    za.style.pointerEvents = destino ? '' : 'none';
  }
  function hidratar(f, rec, rascunho) {
    if (!f) return;
    rec = rec || {};
    if (rec.id) f.dataset.vid = rec.id;
    var list = f.querySelector('[data-endlist]');
    if (list) {
      var daFicha = embarquesDaFicha(rec);
      var linhas = Array.isArray(rascunho) && rascunho.length ? rascunho.slice(0, 4).map(partesEmbarque) : daFicha;
      if (linhas.length) {
        list.innerHTML = linhas.map(rowEnd).join('');
        if (f.elements.varios && linhas.length > 1) f.elements.varios.checked = true;
      }
      var legado = f.querySelector('[data-embarque-legado]');
      if (legado) legado.hidden = !daFicha.some(function (v) { return v.endereco && !v.bairro && !v.cep; });
    }
    if (f.elements.fim && rec.fim) f.elements.fim.value = rec.fim;
    if (f.elements.embOrigem && rec.embOrigem) f.elements.embOrigem.value = rec.embOrigem;
    if (f.elements.embSesc && rec.embSesc) f.elements.embSesc.value = rec.embSesc;
    if (f.elements.logmanual) f.elements.logmanual.checked = !!rec.logisticaManual;
    if (f.elements.hora && rec.hora) f.elements.hora.dataset.atual = rec.hora;
    if (f.elements.estendida) f.elements.estendida.checked = !!rec.estendida;
    if (f.elements.voltaLimite) f.elements.voltaLimite.value = rec.voltaLimite || '';
    var ac = rec.id && API.agendsup ? (API.agendsup() || []).find(function (x) { return x.agendamento === rec.id; }) : null;
    var visitaContato = f.querySelector('[data-visita-acomp]');
    if (visitaContato && supervision()) {
      var partes = ac ? [ac.visitaAcompNome, ac.visitaAcompFone].filter(Boolean) : [];
      visitaContato.hidden = !partes.length;
      visitaContato.textContent = partes.length ? 'Acompanhante informado no formulário: ' + partes.join(' · ') : '';
    }
    if (f.elements.acompNome) f.elements.acompNome.value = ac && ac.acompNome || '';
    if (f.elements.acompFone) f.elements.acompFone.value = ac && ac.acompFone || '';
    if (gestorAg() && rec.id && f.elements.acompNome) carregarAcomp(f, rec.id);
    if (f.elements.contatoTipo && rec.contatoTipo) f.elements.contatoTipo.value = rec.contatoTipo;
    sync(f);
    var em = f.querySelector('[data-estmsg]');
    if (em && rec.estendida) {
      var bits = [];
      if (rec.extensaoMax) bits.push('Pela volta calculada, o ônibus pode sair do Sesc até ' + rec.extensaoMax + '.');
      if (rec.extensaoPendente) bits.push(rec.extensaoMotivo || 'Saída do Sesc a definir pela supervisão.');
      em.textContent = bits.join(' ');
      em.hidden = !bits.length;
    }
    if (rec.transporte === 'Ônibus do Sesc') {
      pintar(f, {
        ok: !rec.logisticaPendente && !!rec.embOrigem,
        pendente: !!rec.logisticaPendente,
        motivo: rec.logisticaMotivo || '',
        embarques: rec.embarques || [],
        embOrigem: rec.embOrigem || '',
        embSesc: rec.embSesc || '',
        fim: rec.fim || '',
        duracao: 0
      }, rec.hora || '');
      if (!(f.elements.logmanual && f.elements.logmanual.checked)) preview(f);
    } else sugerirFimProprio(f);
  }
  function textoRes(r, chegada) {
    if (!r) return '';
    if (r.pendente) return r.motivo || 'A supervisão confirma o horário de embarque.';
    var linhas = [];
    if (!r.ok) {
      var alt = (r.alternativas || []).filter(Boolean);
      linhas.push(r.motivo || 'O ônibus não chega a tempo neste horário.');
      if (alt.length) linhas.push('Nestes horários o trajeto cabe: ' + alt.join(', ') + '.');
      else if (!r.embOrigem && !r.fim) linhas.push('Nenhum outro horário deste dia comporta o trajeto.');
    }
    var emb = r.embarques || [];
    if (emb.length) {
      emb.forEach(function (e, i) {
        linhas.push((i === 0 ? 'Embarque na origem às ' : 'Parada de embarque às ') + e.hora + (e.endereco ? ' · ' + e.endereco : ''));
      });
    } else if (r.embOrigem) {
      linhas.push('Embarque na origem às ' + r.embOrigem + '.');
    }
    if (chegada && (r.ok || r.embOrigem)) linhas.push('Chegada / início da visita no Sesc às ' + chegada + '.');
    if (r.fim) {
      var det = r.duracao ? ' (' + r.duracao + ' min)' : '';
      linhas.push(r.encurtada
        ? 'A mediação vai até ' + r.fim + det + ', para o ônibus levar o grupo e ainda buscar a próxima visita.'
        : 'A mediação vai até ' + r.fim + det + '.');
    }
    if (r.embSesc) linhas.push((r.estendida ? 'Saída do Sesc para a volta às ' : 'Embarque no destino (volta no Sesc) às ') + r.embSesc + '.');
    if (r.estendida) {
      if (r.extensaoMax) linhas.push('Pela volta calculada, o ônibus pode sair do Sesc até ' + r.extensaoMax + ' para chegar no limite combinado.');
      if (r.extensaoMotivo) linhas.push(r.extensaoMotivo);
    }
    if (r.estimativa) linhas.push('O tempo de rua é uma estimativa. Os horários já vêm preenchidos. Ajuste só se o trajeto for diferente.');
    return linhas.join('\n');
  }
  function pintar(f, r, chegada) {
    if (!f) return;
    var box = f.querySelector('[data-logmsg]');
    if (box) box.textContent = textoRes(r, chegada || (f.elements.hora && f.elements.hora.value) || '');
    var manual = f.elements.logmanual && f.elements.logmanual.checked;
    if (r && !manual) {
      if (f.elements.fim && r.fim) { f.elements.fim.value = r.fim; delete f.elements.fim.dataset.user; }
      if (f.elements.embOrigem && r.embOrigem) f.elements.embOrigem.value = r.embOrigem;
      // Na permanência estendida a saída do Sesc é da supervisão: o cálculo
      // não sobrescreve o campo.
      var est2 = !!(f.elements.estendida && f.elements.estendida.checked);
      if (f.elements.embSesc && r.embSesc && !est2) f.elements.embSesc.value = r.embSesc;
    }
    f.dataset.logok = r && r.ok ? '1' : '';
    f.dataset.logpend = r && r.pendente ? '1' : '';
  }
  function endsDe(f) {
    if (f.id !== 'vpub' && f.querySelector?.('[data-endlist]')) return rascunhoEmbarques(f).map(textoEmbarque).filter(Boolean);
    return Array.prototype.map.call(f.querySelectorAll('[name=end]'), function (el) {
      var v = el.value.trim();
      if (v && f.id === 'vpub') {
        var b = f.elements.bairro ? f.elements.bairro.value.trim() : '';
        var c = f.elements.cep ? f.elements.cep.value.trim() : '';
        v = v + (b ? ', ' + b : '') + (c ? ', CEP ' + c : '') + ', Piracicaba';
      }
      return v;
    }).filter(Boolean).slice(0, 4);
  }
  function prever(f) {
    if (!f || f.id === 'logcfg' || f.id === 'logdia' || f.id === 'logkey' || f.id === 'logmail' || f.id === 'logresend') return;
    clearTimeout(timers.get(f));
    f._prevSeq = (f._prevSeq || 0) + 1;
    timers.set(f, setTimeout(function () { preview(f); }, 450));
  }
  async function preview(f) {
    if (!f.elements || !f.elements.transporte || f.elements.transporte.value !== 'Ônibus do Sesc') return;
    if (erroLotacaoVisita(f, fichaAnterior(f))) return;
    var dia = f.elements.data && f.elements.data.value;
    var hora = f.elements.hora && f.elements.hora.value;
    var enderecos = endsDe(f);
    var pend = f._prevSeq = (f._prevSeq || 0) + 1;
    if (!dia || !hora || !enderecos.length || !window.painelLogistica) return;
    var box0 = f.querySelector('[data-logmsg]');
    if (box0 && !(f.elements.embOrigem && f.elements.embOrigem.value)) box0.textContent = 'Calculando o embarque, a volta e o fim da mediação…';
    try {
      var est = !!(f.elements.estendida && f.elements.estendida.checked);
      var conf = await conferirManual({data: dia, hora: hora, transporte: 'Ônibus do Sesc'}, f, false);
      if (!f.isConnected || f._prevSeq !== pend) return;
      var r = conf && (conf.resultado || {ok: false, pendente: !!conf.erro, motivo: conf.erro || textoEstadoManual(conf.estado)});
      if (!r) r = await window.painelLogistica({
        acao: 'calcular', data: dia, hora: hora, enderecos: enderecos,
        alunos: f.elements.alunos ? f.elements.alunos.value : '',
        transporte: 'Ônibus do Sesc', ignoreId: f.dataset.vid || '', horarioLivre: horarioLivre(),
        estendida: est,
        voltaLimite: est && f.elements.voltaLimite ? f.elements.voltaLimite.value || '' : '',
        saidaSesc: est && f.elements.embSesc ? f.elements.embSesc.value || '' : ''
      });
      if (!f.isConnected || f._prevSeq !== pend) return;
      r.estendida = est;
      pintar(f, r, hora);
    } catch (e) {
      if (!f.isConnected || f._prevSeq !== pend) return;
      var box = f.querySelector('[data-logmsg]');
      if (box) box.textContent = 'Não consegui calcular o trajeto agora. A supervisão pode confirmar o embarque.';
    }
  }
  async function preparar(d, f, marcarCampo) {
    if (!f) return '';
    var falta = function (nome, msg, alvo) { return marcarCampo ? marcarCampo(nome, msg, alvo) : msg; };
    var bus = d.transporte === 'Ônibus do Sesc';
    var ends = endsDe(f);
    d.enderecos = bus ? ends : [];
    d.embarques = [];
    d.busLivreHora = '';
    d.busLivreEndereco = '';
    d.logisticaManual = false;
    d.logisticaPendente = false;
    d.logisticaMotivo = '';
    var est = !!(f.elements.estendida && f.elements.estendida.checked);
    d.estendida = est;
    d.voltaLimite = est && bus && f.elements.voltaLimite ? String(f.elements.voltaLimite.value || '') : '';
    // Nome e telefone do acompanhante NÃO vão para a ficha em agendamentos:
    // ficam em doc separado, só da supervisão (ver salvarAcomp).
    d.voltaMin = 0;
    d.extensaoPendente = false;
    d.extensaoMotivo = '';
    d.extensaoMax = '';
    var anterior = fichaAnterior(f);
    var lotacao = erroLotacaoVisita(f, anterior);
    if (lotacao) return falta('alunos', lotacao);
    if (f.querySelector('[data-endlist]')) {
      var detalhados = bus ? rascunhoEmbarques(f).filter(function (v) { return !!v.endereco; }) : [];
      if (detalhados.some(function (v) { return v.bairro || v.cep; }) || (anterior && Array.isArray(anterior.enderecosDetalhados))) d.enderecosDetalhados = detalhados;
    }
    var ocupa = !!OCUPA[d.status || 'Agendado'];
    var visitaIgual = !!(anterior && !d.novaOcorrencia && OCUPA[anterior.status || 'Agendado'] && anterior.data === d.data && anterior.hora === d.hora && anterior.transporte === d.transporte && String(anterior.fim || '') === String(f.elements.fim && f.elements.fim.value || ''));
    if (!d.data) return falta('data', 'Informe a data.');
    if (ocupa && !horaOk(d.hora)) return falta('hora', 'Informe o horário da visita no Sesc.');
    if (!bus) {
      if (ocupa && !visitaIgual) {
        var confProprio = await conferirManual(d, f, true);
        var erroProprio = avisoVisitaManual(confProprio, f, d);
        if (erroProprio) return erroProprio;
      }
      d.embOrigem = '';
      d.embSesc = '';
      var fimProprio = f.elements.fim && f.elements.fim.value;
      if (!fimProprio && d.hora) fimProprio = maisMin(d.hora, cfgAtual().durPadrao);
      if (fimProprio) d.fim = fimProprio;
      return '';
    }
    var parcial = Array.from(f.querySelectorAll('[data-parada]')).find(function (row) { var v = lerParada(row); return !v.endereco && (v.bairro || v.cep); });
    if (parcial) return falta('end', 'Informe o endereço de embarque desta parada.', parcial.querySelector('[name=end]'));
    if (!ends.length) return falta('end', 'Informe o endereço de embarque do ônibus do Sesc.');
    var manual = !est && !!(f.elements.logmanual && f.elements.logmanual.checked);
    if (manual) {
      if (ocupa && !visitaIgual) {
        var confHorariosManuais = await conferirManual(d, f, true);
        var erroHorariosManuais = avisoVisitaManual(confHorariosManuais, f, d);
        if (erroHorariosManuais) return erroHorariosManuais;
        if (confHorariosManuais && confHorariosManuais.estado === 'visita_reservada') return registrarSobreposicao(d, f);
      }
      d.logisticaManual = true;
      d.embOrigem = f.elements.embOrigem ? f.elements.embOrigem.value : '';
      d.embSesc = f.elements.embSesc ? f.elements.embSesc.value : '';
      d.fim = (f.elements.fim && f.elements.fim.value) || d.embSesc;
      d.embarques = [{ endereco: ends[0], hora: d.embOrigem }];
      d.busLivreHora = d.embSesc;
      d.busLivreEndereco = ends[0];
      if (horarioLivre() && (!d.embOrigem || !d.embSesc)) { d.logisticaManual = false; return semBloqueio(d, 'Horário definido pela supervisão, embarque a confirmar.'); }
      if (!d.embOrigem) return falta('embOrigem', 'Informe o horário de embarque na origem ou desmarque o ajuste manual.');
      if (!d.embSesc) return falta('embSesc', 'Informe o horário de saída do Sesc para a volta ou desmarque o ajuste manual.');
      if (d.hora && d.fim && d.fim <= d.hora) return 'O fim da mediação precisa ser depois do início';
      return '';
    }
    // Visita já existente e sem mudança de dia, horário, endereço ou nº de alunos (ex.: só observações):
    // mantém o embarque e o fim já gravados. Recalcular aqui batia em outra visita no mesmo
    // horário e bloqueava o salvamento com "horário já reservado".
    var antes = d.novaOcorrencia ? null : anterior;
    // Edição que mantém dia e horário da visita já existente: o recálculo nunca pode
    // bloquear o salvamento (ex.: visita fora da grade padrão, criada pela supervisão).
    // Nesses casos o embarque já gravado é mantido; a supervisão ajusta à mão se precisar.
    var mesmaVisita = !!(antes && antes.transporte === 'Ônibus do Sesc' && antes.data === d.data && antes.hora === d.hora);
    function manterLogistica() {
      d.embarques = antes.embarques || [];
      d.embOrigem = antes.embOrigem || '';
      d.embSesc = antes.embSesc || '';
      d.fim = antes.fim || '';
      d.busLivreHora = antes.busLivreHora || '';
      d.busLivreEndereco = antes.busLivreEndereco || '';
      d.logisticaManual = !!antes.logisticaManual;
      d.logisticaPendente = !!antes.logisticaPendente;
      d.logisticaMotivo = antes.logisticaMotivo || '';
      d.voltaMin = antes.voltaMin || 0;
      d.extensaoPendente = !!antes.extensaoPendente;
      d.extensaoMotivo = antes.extensaoMotivo || '';
      d.extensaoMax = antes.extensaoMax || '';
      return '';
    }
    if (antes && antes.transporte === 'Ônibus do Sesc' && antes.data === d.data && antes.hora === d.hora &&
        String(antes.alunos || '') === String(d.alunos || '') &&
        JSON.stringify((antes.enderecos || []).map(function (x) { return String(x).trim(); }).filter(Boolean)) === JSON.stringify(ends) &&
        !!antes.estendida === est &&
        !(est && d.status === 'Agendado' && (antes.extensaoPendente || !antes.embSesc)) &&
        (!est || (String(antes.embSesc || '') === String(f.elements.embSesc ? f.elements.embSesc.value : '') &&
          String(antes.voltaLimite || '') === d.voltaLimite)) &&
        (antes.embOrigem || antes.logisticaPendente)) {
      return manterLogistica();
    }
    if (!window.painelLogistica && est) return 'Não foi possível conferir os horários da permanência estendida.';
    if (!window.painelLogistica) return horarioLivre() ? semBloqueio(d, 'Trajeto não calculado.') : 'Não consegui calcular o trajeto agora.';
    var conf = ocupa ? await conferirManual(d, f, false) : null;
    var r;
    if (conf) {
      var erroConf = avisoVisitaManual(conf, f, d);
      if (erroConf) return erroConf;
      if (conf.estado === 'visita_reservada') return registrarSobreposicao(d, f);
      if ((conf.estado === 'onibus_indisponivel' || conf.estado === 'onibus_pendente') && !aceitouExcecao(f)) {
        return textoEstadoManual(conf.estado) + '. ' + (conf.resultado && conf.resultado.motivo || 'Escolha outro horário.');
      }
      if (!conf.resultado) return 'Não foi possível conferir a logística do ônibus.';
      r = conf.resultado;
    }
    try {
      if (!r) r = await window.painelLogistica({
        acao: 'calcular', data: d.data, hora: d.hora, enderecos: ends, alunos: d.alunos || '',
        transporte: 'Ônibus do Sesc', ignoreId: f.dataset.vid || '', horarioLivre: horarioLivre(),
        estendida: est, voltaLimite: d.voltaLimite,
        saidaSesc: est && f.elements.embSesc ? String(f.elements.embSesc.value || '') : ''
      });
    } catch (e) {
      if (est) return 'Não foi possível conferir os horários da permanência estendida.';
      if (mesmaVisita) return manterLogistica();
      return horarioLivre() ? semBloqueio(d, 'Trajeto não calculado.') : 'Não consegui calcular o trajeto. Tente de novo ou ajuste os horários à mão.';
    }
    pintar(f, r, d.hora);
    if (est && (r.voltaMin == null || (f.elements.embSesc.value && (!r.ok || r.pendente)))) return r.motivo || 'Não foi possível confirmar essa saída do Sesc.';
    if (est && !r.ok && !r.pendente) return r.motivo || 'O ônibus não chega a tempo neste horário.';
    if (est && d.status === 'Agendado' && (r.pendente || r.extensaoPendente)) return 'Defina a saída do Sesc antes de agendar a visita estendida.';
    var reserva = OCUPA[d.status || 'Agendado'];
    if (r.pendente) {
      if (!est && !d.fim) d.fim = maisMin(d.hora, cfgAtual().durPadrao);
      if (est) {
        d.fim = maisMin(d.hora, cfgAtual().durPadrao);
        d.extensaoPendente = true;
        d.extensaoMotivo = r.motivo || 'Saída do Sesc a definir pela supervisão.';
      }
      d.logisticaPendente = true;
      d.logisticaMotivo = r.motivo || '';
      d.embOrigem = '';
      d.embSesc = '';
      if (reserva && !horarioLivre()) {
        if (mesmaVisita) return manterLogistica();
        return (r.motivo || 'O tempo de deslocamento ainda não foi calculado.') + ' Reserve só quando o horário estiver calculado, ou ajuste à mão.';
      }
      return '';
    }
    if (!r.ok) {
      if (mesmaVisita) return manterLogistica();
      return horarioLivre() ? semBloqueio(d, r.motivo || 'Horário definido pela supervisão.') : (r.motivo || 'O ônibus não chega a tempo neste horário.');
    }
    d.embarques = r.embarques || [];
    d.embOrigem = r.embOrigem || '';
    d.embSesc = r.embSesc || '';
    d.fim = r.fim || '';
    d.busLivreHora = r.busLivreHora || '';
    d.busLivreEndereco = r.busLivreEndereco || '';
    if (est) {
      d.voltaMin = r.voltaMin || 0;
      d.extensaoPendente = !!r.extensaoPendente;
      d.extensaoMotivo = r.extensaoMotivo || '';
      d.extensaoMax = r.extensaoMax || '';
      // Função publicada antes desta atualização não devolve os campos da
      // extensão: nesse caso a saída do Sesc fica pendente de confirmação.
      if (r.voltaMin == null) {
        d.extensaoPendente = true;
        if (!d.extensaoMotivo) d.extensaoMotivo = 'O cálculo da volta ainda não reconhece a permanência estendida; a supervisão confirma a saída do Sesc.';
      }
    }
    return '';
  }

  // Cada ocorrência precisa caber no seu próprio dia. Não copie horários de ônibus de outra data.
  async function prepararOcorrencia(d, f) {
    if (!formularioManual(f) || d.categoriaEvento === 'equipe' || !OCUPA[d.status || 'Agendado'] || !d.hora) return true;
    var bus = d.transporte === 'Ônibus do Sesc';
    if (bus && !lotacaoPublicaOk(d.alunos)) return false;
    d.novaOcorrencia = true;
    var r = await conferirManual(d, f, !bus || !!d.logisticaManual);
    delete d.novaOcorrencia;
    if (!r) return true; // Função anterior à publicação deste recurso.
    if (r.erro || r.estado !== 'livre') return false;
    if (!bus || d.logisticaManual) return true;
    var x = r.resultado;
    if (!x || !x.ok || x.pendente || (d.estendida && d.status === 'Agendado' && x.extensaoPendente)) return false;
    ['fim', 'embOrigem', 'embSesc', 'embarques', 'busLivreHora', 'busLivreEndereco', 'voltaMin', 'extensaoPendente', 'extensaoMotivo', 'extensaoMax'].forEach(function (k) { if (k in x) d[k] = x[k]; });
    d.logisticaPendente = false;
    d.logisticaMotivo = '';
    return true;
  }

  function linha(i) {
    var t = String(i && i.transporte || '').trim();
    if (!t || t === 'Não informado') return '';
    if (t !== 'Ônibus do Sesc') return t;
    var p = [];
    var emb = Array.isArray(i.embarques) ? i.embarques : [];
    if (emb.length) emb.forEach(function (e) { if (e && e.hora) p.push('embarque ' + e.hora + (e.endereco ? ' · ' + e.endereco : '')); });
    else if (i.embOrigem) p.push('embarque na origem ' + i.embOrigem);
    if (i.embSesc) p.push((i.estendida ? 'saída do Sesc ' : 'embarque no destino ') + i.embSesc);
    if (i.logisticaPendente) p.push('embarque a confirmar');
    if (i.estendida) p.push('permanência estendida' + (i.voltaLimite ? ' (volta à origem até ' + i.voltaLimite + ')' : '') + (i.extensaoPendente ? ' · saída a definir' : ''));
    return [t].concat(p).join(' · ');
  }

  function diaChave(y, m, d) {
    return y + '-' + ('0' + (m + 1)).slice(-2) + '-' + ('0' + d).slice(-2);
  }
  var SEMANA = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];
  function fdBr(iso) {
    var p = String(iso || '').split('-');
    return p.length === 3 ? p[2] + '/' + p[1] + '/' + p[0] : (iso || '');
  }
  function datasSemanais(dia, ate) {
    var out = [];
    var p = String(dia || '').split('-'), d = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
    var l = String(ate || '').split('-'), fim = new Date(Number(l[0]), Number(l[1]) - 1, Number(l[2]));
    while (d <= fim) {
      out.push(diaChave(d.getFullYear(), d.getMonth(), d.getDate()));
      d.setDate(d.getDate() + 7);
    }
    return out;
  }
  function atualizarRepHint(f) {
    var hint = f && f.querySelector('[data-rephint]');
    if (!hint) return;
    var dia = f.elements.data.value, marcado = f.elements.repSem && f.elements.repSem.checked, ate = f.elements.repAte ? f.elements.repAte.value : '';
    var btS = f.querySelector('[data-repsave]'), btC = f.querySelector('[data-repclear]');
    var serie = marcado && dia && ate && ate >= dia;
    if (btS) btS.textContent = serie ? 'Salvar a série' : 'Salvar este dia';
    if (btC) btC.textContent = serie ? 'Usar a lista geral na série' : 'Usar a lista geral neste dia';
    if (!serie) { hint.hidden = true; hint.textContent = ''; return; }
    var datas = datasSemanais(dia, ate);
    if (datas.length > 104) { hint.hidden = false; hint.textContent = 'A repetição passa de 2 anos; escolha um fim mais perto.'; return; }
    var c = cfgAtual();
    var jaTem = datas.filter(function (d) { return c.grades[d]; });
    var lista = datas.map(function (d) { return fdBr(d).slice(0, 5); }).join(', ');
    hint.hidden = false;
    hint.textContent = 'A grade vale em ' + datas.length + ' datas (toda ' + diaSemana(dia) + '): ' + lista + '.' + (jaTem.length ? ' Atenção: ' + (jaTem.length === 1 ? '1 delas já tem grade específica salva e será substituída.' : jaTem.length + ' delas já têm grade específica salva e serão substituídas.') : ' Nenhuma delas tem grade específica salva.');
  }
  function diaSemana(iso) {
    var p = String(iso || '').split('-');
    var dt = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
    return SEMANA[dt.getDay()] || '';
  }
  // Cor de status nos cartões do calendário, na visão detalhada e na busca.
  // Confirmado e A conferir são legados: herdam as cores de Agendado e Solicitado.
  function corStatus(s) {
    switch (s) {
      case 'Solicitado': case 'A conferir': return ['#fff3cd', '#8a5a00', '#e0a800', true];
      case 'Realizado': return ['#e8e8ef', '#4a4b63', '#c9c9d9', false];
      case 'Cancelado': return ['#f6e4e4', '#7a3030', '#e4c4c4', false];
      default: return ['#d7f3ea', '#0c6b5a', '#9ed9c8', false];
    }
  }
  function ehOnibus(v) {
    return String(v && v.transporte || '').trim() === 'Ônibus do Sesc';
  }
  function enderecoDe(v) {
    var e = String(v && v.endereco || '').trim();
    if (e) return e;
    return (Array.isArray(v && v.embarques) ? v.embarques : []).map(function (x) { return x && x.endereco; }).filter(Boolean).join(' · ');
  }
  function pegarDe(v) {
    var horas = (Array.isArray(v && v.embarques) ? v.embarques : []).map(function (x) { return x && x.hora; }).filter(Boolean);
    return horas[0] || '';
  }
  function visitasMes() {
    var y = mesCal.getFullYear(), m = mesCal.getMonth();
    var prefix = diaChave(y, m, 1).slice(0, 7);
    return (API.visitas ? API.visitas() : []).filter(function (v) {
      return String(v.data || '').indexOf(prefix) === 0 && v.status !== 'Cancelado';
    }).sort(function (a, b) {
      return String(a.data || '').localeCompare(String(b.data || '')) || String(a.hora || '').localeCompare(String(b.hora || ''));
    });
  }
  function gradeHtml(visitas, conflitosHorarios) {
    if (soOnibus) visitas = visitas.filter(ehOnibus);
    if (!visitas.length) return '<p class=mut>' + (soOnibus ? 'Não há visitas com ônibus do Sesc neste mês.' : 'Não há visitas neste mês.') + '</p>';
    var conflitos = soOnibus ? conflitosOnibus(visitas) : {};
    var porDia = {};
    visitas.forEach(function (v) { (porDia[v.data] = porDia[v.data] || []).push(v); });
    var mesNome = mesCal.toLocaleDateString('pt-BR', { month: 'long' });
    var rows = '', first = true;
    Object.keys(porDia).sort().forEach(function (dia) {
      var lista = porDia[dia];
      var qtd = lista.filter(ehOnibus).length;
      lista.forEach(function (v, i) {
        var bus = ehOnibus(v);
        rows += '<tr class="logrow' + (bus ? ' bus' : '') + '" data-bk="' + esc(v.id) + '" title="Abrir a ficha deste agendamento">';
        if (first) { rows += '<td class=mes rowspan="' + visitas.length + '">' + esc(mesNome) + '</td>'; first = false; }
        if (i === 0) {
          rows += '<td class=dia rowspan="' + lista.length + '"><b>' + esc(diaSemana(dia)) + '</b><br>' + esc(fdBr(dia)) + '</td>';
          rows += '<td class=qtd rowspan="' + lista.length + '">' + (qtd || '—') + '</td>';
        }
        rows += '<td>' + esc(pegarDe(v) || '—') + '</td>';
        rows += '<td>' + esc(v.alunos != null && v.alunos !== '' ? v.alunos : '—') + '</td>';
        rows += '<td>' + esc((v.hora || '—') + (v.fim ? '–' + v.fim : '')) + '</td>';
        rows += '<td>' + esc(v.embSesc || '—') + '</td>';
        rows += '<td><button type=button class=loglink data-bk="' + esc(v.id) + '">' + esc(v.escola || 'Grupo') + '</button>' + (bus ? '<span class=bustit>Com ônibus do Sesc</span>' : '') + (conflitosHorarios?.[v.id]?.length ? conflitoVisitaHtml(conflitosHorarios[v.id]) : '') + '</td>';
        rows += '<td>' + esc(enderecoDe(v) || '—') + '</td>';
        rows += '<td>' + esc(v.resp || '—') + '</td>';
        rows += '<td>' + esc(v.contato || v.tel || '—') + '</td>';
        rows += '<td>' + esc(v.email || '—') + '</td>';
        var cs = corStatus(v.status || 'Agendado');
        rows += '<td><span class=sttag style="background:' + cs[0] + ';color:' + cs[1] + ';border:1.5px ' + (cs[3] ? 'dashed' : 'solid') + ' ' + cs[2] + '">' + esc(v.status || '') + '</span></td>';
        if (soOnibus) rows += '<td>' + conferenciaHtml(v, conflitos[v.id]) + '</td>';
        rows += '</tr>';
      });
    });
    return '<div class=logscroll><table class=loggrade><thead><tr><th>Mês</th><th>Dia</th><th>Qtd ônibus</th><th>Horário de pegar</th><th>Passageiros</th><th>Visita no Sesc</th><th>Saída do Sesc</th><th>Instituição</th><th>Endereço</th><th>Contato</th><th>Telefone</th><th>E-mail</th><th>Status</th>' + (soOnibus ? '<th>Conferência</th>' : '') + '</tr></thead><tbody>' + rows + '</tbody></table></div><p class=mut>Motorista, bairro, cidade, CEP e a distância ainda não fazem parte da ficha. A tabela mostra o que o agendamento já guarda. Clique na linha, ou no nome da instituição, para abrir a ficha.</p>';
  }
  function conflitosOnibus(visitas) {
    var out = {}, porDia = {};
    visitas.forEach(function (v) { (porDia[v.data] = porDia[v.data] || []).push(v); });
    Object.keys(porDia).forEach(function (dia) {
      var lista = porDia[dia].slice().sort(function (a, b) {
        return String(pegarDe(a) || a.embOrigem || a.hora || '').localeCompare(String(pegarDe(b) || b.embOrigem || b.hora || ''));
      });
      for (var i = 1; i < lista.length; i++) {
        var pegar = pegarDe(lista[i]) || lista[i].embOrigem || '';
        var saidaAnt = lista[i - 1].embSesc || '';
        if (pegar && saidaAnt && pegar < saidaAnt) out[lista[i].id] = 'poss\u00edvel conflito: hor\u00e1rio de pegar antes da sa\u00edda do Sesc da visita anterior (o sistema trata todos como o mesmo \u00f4nibus)';
      }
    });
    return out;
  }
  function conferenciaHtml(v, conflito) {
    var faltas = [];
    if (conflito) faltas.push(conflito);
    if (!pegarDe(v) && !v.embOrigem) faltas.push('sem hor\u00e1rio de pegar');
    if (!enderecoDe(v)) faltas.push('sem endere\u00e7o de embarque');
    if (!v.embSesc) faltas.push('sem sa\u00edda do Sesc');
    if (v.logisticaPendente) faltas.push('embarque a confirmar');
    if (v.extensaoPendente) faltas.push('sa\u00edda da perman\u00eancia estendida a definir');
    if (!faltas.length) return '<span class=confok>OK</span>';
    return '<ul class=conffalta><li>' + faltas.map(esc).join('</li><li>') + '</li></ul>';
  }
  function dataItinerarioValida(iso) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(iso) || iso.slice(0, 4) === '0000') return false;
    var data = new Date(iso + 'T12:00:00Z');
    return !isNaN(+data) && data.toISOString().slice(0, 10) === iso;
  }
  function visitasItinerario(inicio, fim) {
    return (API.visitas ? API.visitas() : []).filter(function (v) {
      return dataItinerarioValida(v.data || '') && v.data >= inicio && v.data <= fim && v.status !== 'Cancelado' && ehOnibus(v);
    }).sort(function (a, b) {
      return a.data.localeCompare(b.data) || String(a.hora || '').localeCompare(String(b.hora || ''));
    });
  }
  function abrirPeriodoItinerario(botao) {
    if (document.getElementById('periodo-itinerario')) return;
    var box = document.createElement('dialog');
    box.id = 'periodo-itinerario';
    box.setAttribute('aria-labelledby', 'periodo-itinerario-titulo');
    box.setAttribute('aria-describedby', 'periodo-itinerario-ajuda');
    box.innerHTML = '<form novalidate><h3 id=periodo-itinerario-titulo>Período do itinerário do ônibus</h3><p class=d id=periodo-itinerario-ajuda>Escolha a primeira e a última data a incluir no PDF. Para um único dia, repita a data.</p><div class=it-periodo-campos><label>Data inicial<input name=inicio type=date lang=pt-BR required autofocus aria-errormessage=periodo-itinerario-erro></label><label>Data final<input name=fim type=date lang=pt-BR required aria-errormessage=periodo-itinerario-erro></label></div><p class="mut it-periodo-resumo" aria-live=polite></p><p class=it-periodo-erro id=periodo-itinerario-erro role=status></p><div class=it-periodo-acoes><button class="btn g" type=button data-it-cancelar>Cancelar</button><button type=submit class=btn>Gerar PDF</button></div></form>';
    var f = box.querySelector('form'), msg = box.querySelector('[role=status]');
    var inicioEl = f.elements.inicio, fimEl = f.elements.fim;
    var resumo = box.querySelector('.it-periodo-resumo');
    function limpar() {
      msg.textContent = '';
      [inicioEl, fimEl].forEach(function (el) { el.removeAttribute('aria-invalid'); });
      var inicio = inicioEl.value, fim = fimEl.value;
      resumo.textContent = dataItinerarioValida(inicio) && dataItinerarioValida(fim) && inicio <= fim ? 'Período: ' + periodoItinerarioTexto(inicio, fim) : '';
    }
    function erro(texto, campo) { msg.textContent = texto; if (campo) { campo.setAttribute('aria-invalid', 'true'); campo.focus(); } }
    f.addEventListener('input', limpar);
    box.querySelector('[data-it-cancelar]').addEventListener('click', function () { box.close(); });
    box.addEventListener('close', function () {
      box.remove();
      var foco = botao.isConnected ? botao : document.querySelector('[data-logact=cal-pdf]');
      if (foco) foco.focus({ preventScroll: true });
    });
    f.addEventListener('submit', function (e) {
      e.preventDefault();
      limpar();
      var inicio = inicioEl.value, fim = fimEl.value;
      if (!dataItinerarioValida(inicio)) return erro('Informe a data inicial.', inicioEl);
      if (!dataItinerarioValida(fim)) return erro('Informe a data final.', fimEl);
      if (inicio > fim) return erro('A data final não pode ser anterior à inicial.', fimEl);
      if (!document.getElementById('logcal')) { box.close(); return; }
      var estado = API.agendaEstado ? API.agendaEstado() : 'pronta';
      if (estado !== 'pronta') return erro(estado === 'carregando' ? 'Aguarde a agenda carregar e tente novamente.' : 'Não foi possível carregar a agenda completa. Feche esta janela e use Tentar novamente no calendário.');
      var visitas = visitasItinerario(inicio, fim);
      if (!visitas.length) return erro('Não há visitas com ônibus do Sesc nesse período.');
      if (gerarPdfItinerario(visitas, inicio, fim)) box.close();
      else erro('O navegador bloqueou a janela do PDF. Libere pop-ups e tente novamente.');
    });
    document.body.appendChild(box);
    box.showModal();
  }
  function periodoItinerarioTexto(inicio, fim) {
    return inicio === fim ? fdBr(inicio) : fdBr(inicio) + ' a ' + fdBr(fim);
  }
  function gerarPdfItinerario(visitas, inicio, fim) {
    var nome = periodoItinerarioTexto(inicio, fim);
    var rows = '';
    visitas.forEach(function (v) {
      var embs = (Array.isArray(v.embarques) ? v.embarques : []).map(function (x) { return esc((x && x.hora ? x.hora + ' \u2014 ' : '') + (x && x.endereco || '')); }).filter(function (x) { return x.trim(); }).join('<br>');
      if (!embs) embs = esc((v.embOrigem || '\u2014') + (enderecoDe(v) ? ' \u2014 ' + enderecoDe(v) : ''));
      rows += '<tr><td><b>' + esc(diaSemana(v.data)) + '</b><br>' + esc(fdBr(v.data)) + '</td>'
        + '<td>' + embs + '</td>'
        + '<td>' + esc((v.hora || '\u2014') + (v.fim ? '\u2013' + v.fim : '')) + '</td>'
        + '<td>' + esc(v.embSesc || '\u2014') + '</td>'
        + '<td>' + esc(v.alunos != null && v.alunos !== '' ? String(v.alunos) : '\u2014') + '</td>'
        + '<td>' + esc(v.escola || 'Grupo') + '</td>'
        + '<td>' + esc(v.resp || '\u2014') + '<br>' + esc(v.contato || v.tel || '') + '</td>'
        + '<td>' + esc(v.status || '') + '</td></tr>';
    });
    var hoje = new Date().toLocaleDateString('pt-BR');
    var marca = document.querySelector('header .hd img.sesc');
    var srcLogo = marca ? marca.getAttribute('src') || '' : '';
    // Use a mesma imagem já incluída no cabeçalho do painel, sem serviço externo.
    if (!/^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(srcLogo)) srcLogo = location.origin + '/cartaz/sesc.png';
    var doc = '<!doctype html><html lang=pt-BR><head><meta charset=utf-8><title>Itiner\u00e1rio do \u00f4nibus \u2014 ' + esc(nome) + '</title>'
      + '<style>'
      + 'body{font-family:Arial,Helvetica,sans-serif;color:#1d1d1d;font-size:12.5pt;margin:0;padding:24px}'
      + '.it-cab{display:flex;align-items:center;gap:14px;margin:0 0 18px;break-inside:avoid}'
      + '.it-logo{width:24mm;height:auto;flex:0 0 auto;display:block}'
      + 'h1{font-size:19pt;margin:0 0 4px}'
      + '.sub{font-size:12pt;color:#444;margin:0}'
      + 'table{border-collapse:collapse;width:100%;margin:0 0 20px}'
      + 'th{background:#eee;text-align:left;font-size:11.5pt}'
      + 'th,td{border:1px solid #999;padding:7px 9px;vertical-align:top;font-size:11.5pt;line-height:1.35}'
      + 'h2{font-size:14pt;margin:0 0 8px}'
      + 'ul{margin:0 0 16px;padding-left:22px}li{margin:0 0 6px;line-height:1.4}'
      + '.foot{font-size:10.5pt;color:#555}'
      + '@page{margin:14mm}'
      + '</style></head><body>'
      + '<header class=it-cab><img class=it-logo alt="Sesc" src="' + esc(srcLogo) + '"><div>'
      + '<h1>Itiner\u00e1rio do \u00f4nibus</h1>'
      + '<p class=sub>Media\u00e7\u00e3o Cultural na exposi\u00e7\u00e3o Letras &amp; Filetes \u2014 Sesc Piracicaba \u00b7 ' + esc(nome) + '</p></div></header>'
      + '<table><thead><tr><th>Dia</th><th>Embarque na origem</th><th>Visita no Sesc</th><th>Sa\u00edda do Sesc</th><th>Passageiros</th><th>Institui\u00e7\u00e3o</th><th>Contato</th><th>Status</th></tr></thead><tbody>' + rows + '</tbody></table>'
      + '<h2>Orienta\u00e7\u00f5es</h2><ul>'
      + '<li>Antes de cada data, a equipe confirma os dados do motorista (nome e telefone) e os endere\u00e7os de embarque.</li>'
      + '<li>Ajustes de trajeto, hor\u00e1rio ou endere\u00e7o devem ser alinhados antes pelo e-mail <b>agendamentoexposicao.piracicaba@sescsp.org.br</b>.</li>'
      + '</ul>'
      + '<p class=foot>Gerado em ' + esc(hoje) + ' pelo painel de agendamentos.</p>'
      + '</body></html>';
    var w = window.open('', '_blank');
    if (!w) return false;
    w.document.write(doc);
    w.document.close();
    w.focus();
    var logo = w.document.querySelector('.it-logo');
    function imprimir() { setTimeout(function () { if (!w.closed) w.print(); }, 300); }
    if (logo && logo.decode) logo.decode().then(imprimir, imprimir);
    else imprimir();
    return true;
  }
  function calendarioHtml() {
    var y = mesCal.getFullYear(), m = mesCal.getMonth();
    var first = (new Date(y, m, 1).getDay() + 6) % 7;
    var n = new Date(y, m + 1, 0).getDate();
    var hoje = diaChave(new Date().getFullYear(), new Date().getMonth(), new Date().getDate());
    var visitas = visitasMes(), conflitos = conflitosVisitas(visitas);
    var sol = visitas.filter(function (v) { return v.status === 'Solicitado'; }).length;
    var marcadas = visitas.length - sol;
    var nome = mesCal.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
    var cells = '';
    var i;
    for (i = 0; i < first; i++) cells += '<div class="cd off"></div>';
    for (var d = 1; d <= n; d++) {
      var k = diaChave(y, m, d);
      var chips = visitas.filter(function (v) { return v.data === k; }).map(function (v) {
        var bus = ehOnibus(v), choque = conflitos[v.id];
        var cs = corStatus(v.status || 'Agendado');
        return '<button type=button class="logchip' + (choque ? ' logchip-choque' : '') + '" style="background:' + cs[0] + ';color:' + cs[1] + ';border:1.5px ' + (cs[3] ? 'dashed' : 'solid') + ' ' + cs[2] + '" data-bk="' + esc(v.id) + '">' + (bus ? '<b>Com ônibus do Sesc</b>' : '') + esc((v.hora ? v.hora + ' ' : '') + (v.escola || 'Grupo')) + (choque ? conflitoVisitaHtml(choque) : '') + '</button>';
      }).join('');
      cells += '<div class="cd' + (k === hoje ? ' today' : '') + '" data-agd="' + k + '" title="Clique para agendar neste dia"><b>' + d + '</b>' + chips + '</div>';
    }
    var carga = API.agendaEstado ? API.agendaEstado() : 'pronta';
    var avisoCarga = carga === 'carregando'
      ? '<p class=mut role=status>Carregando agendamentos…</p>'
      : carga === 'erro'
        ? '<p class=mut role=status>Não foi possível carregar a agenda.' + (visitas.length ? ' Mostrando os agendamentos já carregados.' : '') + '</p><button type=button class="btn g" data-logact=ag-recarregar>Tentar novamente</button>'
        : '';
    var resumo = avisoCarga || '<p class=mut role=status>' + (visitas.length
      ? sol + (sol === 1 ? ' solicitação' : ' solicitações') + ' · ' + marcadas + (marcadas === 1 ? ' já programada.' : ' já programadas.')
      : 'Não há agendamentos neste mês.') + '</p>';
    var corpo = visaoDetalhe
      ? (visitas.length || carga === 'pronta' ? gradeHtml(visitas, conflitos) : '')
      : '<div class=cw><div class=cg>' + ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'].map(function (x) { return '<div class=ch0>' + x + '</div>'; }).join('') + cells + '</div></div>';
    return '<section class="card" id=logcal><h3>Calendário das solicitações</h3><p class=d>Clique num dia para abrir o agendamento já com essa data. Clique numa visita para abrir a ficha dela. A cor mostra o status: âmbar tracejado é pedido em análise (já reserva o horário), verde é agendado, cinza é realizado e vermelho é cancelado. A etiqueta em destaque marca visita com ônibus do Sesc. O aviso ⚠ “Conflito de horário” aparece nas visitas que se sobrepõem. A visão detalhada lista os dados do mês, no formato da planilha de ônibus.</p><div class=calbar><button type=button class="btn mn" data-logact=cal-mes data-dir=-1 aria-label="Mês anterior" title="Mês anterior">←</button><b>' + esc(nome) + '</b><button type=button class="btn mn" data-logact=cal-mes data-dir=1 aria-label="Próximo mês" title="Próximo mês">→</button><button type=button class="btn g" data-logact=cal-visao>' + (visaoDetalhe ? 'Voltar ao calendário' : 'Visão detalhada') + '</button>' + (visaoDetalhe ? '<button type=button class="btn g" data-logact=cal-onibus>' + (soOnibus ? 'Ver todas as visitas' : 'Ver itinerário do ônibus') + '</button><button type=button class="btn g" data-logact=cal-pdf aria-haspopup=dialog>Gerar PDF do itinerário</button>' : '') + '<a class="btn g" href="' + esc(location.origin + '/grupos') + '" target=_blank rel=noopener>Ver formulário de agendamento</a><span class=sharewrap><button type=button class="btn g" data-logact=compartilhar aria-expanded=false>Compartilhar link do formulário</button><span class=sharemenu hidden><button type=button class="btn g" data-logact=copiar>Copiar link</button><a class="btn g" data-sharewa target=_blank rel=noopener href="https://wa.me/?text=' + encodeURIComponent('Agende a visita do seu grupo na exposição Letras & Filetes (Sesc Piracicaba): ' + location.origin + '/grupos') + '">Compartilhar pelo WhatsApp</a></span></span></div>' + resumo + corpo + '</section>';
  }
  function pintarCal() {
    var box = document.getElementById('logcal');
    if (!box) return;
    box.outerHTML = calendarioHtml();
  }
  function textoPrivacidade() {
    return '<h3>Política de privacidade — LGPD</h3><p>A mediação cultural do Sesc Piracicaba usa os dados deste formulário para analisar e agendar a visita do grupo. O envio reserva o horário escolhido enquanto a supervisão analisa o pedido.</p><p>Coletamos o nome da escola ou do grupo, o tipo de instituição, a faixa etária, o número de pessoas, o nome do responsável, o telefone, o e-mail, observações de acessibilidade e, quando o grupo pede o ônibus do Sesc, os endereços de embarque.</p><p>A supervisão, a equipe de mediação e as pessoas autorizadas a gerenciar agendamentos podem consultar esses dados para organizar as visitas. O formulário público não mostra os pedidos das outras instituições. O e-mail serve para avisar que a solicitação chegou.</p><p>O registro fica guardado enquanto a visita fizer parte da agenda. A instituição pode pedir correção ou exclusão à supervisão da mediação cultural.</p><p>O envio só segue depois que o responsável marca que leu esta política e autoriza o uso dos dados para essa finalidade.</p>';
  }
  function abrirPrivacidade() {
    var box = document.getElementById('lgpd-box');
    if (box) { box.hidden = false; return; }
    var hold = document.createElement('div');
    hold.id = 'lgpd-box';
    hold.className = 'mb';
    hold.innerHTML = '<div class=mc style="display:block;padding:16px;max-width:640px"><button type=button class=mx data-logact=fechar-privacidade aria-label="Fechar">✕</button>' + textoPrivacidade() + '<p><button type=button class="btn g" data-logact=fechar-privacidade>Fechar</button></p></div>';
    document.body.appendChild(hold);
  }
  async function carregarAvisoInterno() {
    var box = document.getElementById('logaviso');
    if (!box) return;
    var msg = box.querySelector('[data-avisomsg]'), lista = box.querySelector('[data-avisolista]');
    // Nunca mostra rascunho ou padrão como se fosse a configuração atual.
    if (!window.painelAvisoInternoConsulta) { msg.textContent = 'A consulta da configuração ainda não está disponível aqui.'; return; }
    try {
      var r = await window.painelAvisoInternoConsulta();
      if (!box.isConnected) return;
      if (!r || !r.para || !r.cc) { msg.textContent = 'A consulta da configuração ainda não está disponível aqui.'; return; }
      box.querySelector('[data-avisode]').textContent = r.de || '(remetente padrão)';
      box.querySelector('[data-avisopara]').textContent = r.para;
      box.querySelector('[data-avisocc]').textContent = r.cc;
      msg.hidden = true;
      lista.hidden = false;
    } catch (e) {
      if (box.isConnected) msg.textContent = 'A consulta da configuração ainda não está disponível aqui.';
    }
  }
  async function carregarAviso() {
    var f = document.getElementById('logmail');
    if (!f || !window.painelAvisoVisita || f.dataset.user === '1') return;
    try {
      var r = await window.painelAvisoVisita();
      if (!f.isConnected || f.dataset.user === '1') return;
      if (document.activeElement !== f.email) f.email.value = r && r.email || '';
      // Mostra o remetente realmente salvo: salvar só o e-mail não pode
      // sobrescrever um remetente já configurado com o padrão de teste.
      if (f.de && document.activeElement !== f.de && r && r.de) f.de.value = r.de;
      if (document.activeElement !== f.de) f.de.value = r && r.de || REMETENTE;
    } catch (e) {}
  }
  function areaDev() {
    return '<section class="card" id=logdevwrap><details id=logdev><summary>Área do desenvolvedor</summary><h3>Ativar o mapa</h3><p class=d>A conta do trajeto usa o Google, com Geocoding API e Distance Matrix API. A chave fica guardada no banco e o site não mostra de novo. Sem a chave, a instituição envia a solicitação e a supervisão completa o embarque.</p><p><a href="https://console.cloud.google.com/google/maps-apis/start" target=_blank rel=noopener>Abrir as APIs de mapa do Google</a></p><form id=logkey><label>Chave do mapa<input name=chave type=password autocomplete=off placeholder="Cole a chave aqui"></label><button class="btn g" type=submit>Salvar chave do mapa</button></form><h3 style="margin-top:16px">Chave do Resend</h3><p class=d>Cole a chave do Resend. O remetente de teste, onboarding@resend.dev, só entrega no e-mail da conta que criou a chave. Para a escola receber o aviso da solicitação, verifique um domínio no Resend e troque o remetente acima. A chave fica guardada no banco e o site não mostra de novo.</p><form id=logresend><label>Chave do Resend<input name=chave type=password autocomplete=off placeholder="Cole a chave aqui"></label><button class="btn g" type=submit>Salvar chave do Resend</button></form><h3 style="margin-top:16px">E-mail das solicitações</h3><p class=d>Estes dados aparecem nos e-mails enviados à escola: o remetente é a origem da mensagem e o e-mail abaixo é o contato para respostas e devolução de documentos. Se o aviso interno de novas solicitações (caixa do Sesc, com cópia no Gmail) for desativado, esse aviso volta a chegar no e-mail abaixo.</p><form id=logmail><label>E-mail de contato nos envios à escola<input name=email type=email placeholder="supervisao@..."></label><label>Remetente<input name=de value="' + esc(REMETENTE) + '"></label><button class=btn type=submit>Salvar e-mail</button></form><h3 style="margin-top:16px">Aviso interno de novas solicitações</h3><p class=d>Para onde o aviso vai hoje. Só consulta; a troca de destinatários é feita na configuração do aviso, não nesta tela.</p><div id=logaviso><p class=mut data-avisomsg>Consultando a configuração atual…</p><p class=mut data-avisolista hidden><b>De:</b> <span data-avisode></span><br><b>Para:</b> <span data-avisopara></span><br><b>Cc:</b> <span data-avisocc></span></p></div><section ><h3>Ler documentos da gestão</h3><p class=d>Envie a foto da tabela do outro calendário e as folhas com o detalhe de cada visita. O painel lê as imagens e preenche os agendamentos com status <b>Solicitado</b>: o horário já fica reservado e o pedido aparece no calendário desta área como solicitação em análise. O Calendário da equipe só mostra a visita depois que você abre cada um em Editar, corrige o que precisar e muda o status para Agendado. Para encontrá-los, busque por solicitado.</p><form id=agdoc><label>Fotos ou PDF da tabela e das folhas<input name=docs type=file accept="image/*,application/pdf" multiple></label><button class=btn type=submit>Ler e incluir no calendário</button><p class=mut id=agdocm></p></form><details id=agkeybox><summary>Ativar a leitura (só na primeira vez)</summary><p class=d>A leitura das fotos usa o Google. Abra o link, crie uma chave grátis e cole aqui. Ela fica guardada no banco; o site não mostra de novo.</p><p><a href="https://aistudio.google.com/apikey" target=_blank rel=noopener>Criar chave grátis no Google AI Studio</a></p><form id=agkey><label>Chave<input name=chave type=password autocomplete=off placeholder="Cole a chave aqui"></label><button class="btn g" type=submit>Salvar chave</button></form></details></section></details></section>';
  }
  function painelCard() {
    var c = cfgAtual();
    if (supervision()) queueMicrotask(carregarAviso);
    return '<h2 class=logsec>Gestão dos agendamentos</h2>' + calendarioHtml() + '<h2 class=logsec>Configurações do sistema de agendamento</h2><section class="card" id=logcard><h3>Texto do formulário de agendamento</h3><p class=d>Este é o texto que aparece no topo do formulário público de visita. Use <b>#</b> para título, <b>##</b> para subtítulo, <b>**negrito**</b> e linhas começando com <b>- </b> para tópicos; e-mails e links ficam clicáveis sozinhos. Linha em branco separa parágrafos.</p><form id=logtexto><label>Título do formulário<input name=tituloFormulario value="' + esc(c.tituloFormulario) + '"></label><label>Texto de apresentação<textarea name=textoFormulario rows=18>' + esc(c.textoFormulario) + '</textarea></label><button class=btn>Salvar texto do formulário</button></form><h3 style="margin-top:16px">Ônibus e horários de visita</h3><p class=d>A lista vale em todos os dias. A grade de uma data, quando existir, substitui a lista só naquele dia. O link público só oferece horários livres: cada visita precisa caber inteira sem cruzar outra reserva, do início ao fim real dela (pode encostar: uma termina 14:30, a outra começa 14:30). A supervisão consegue agendar em horário ocupado, com aviso de conflito em destaque. O link público não mostra equipe, status nem pós-visita.</p><form id=logcfg><label>Endereço do Sesc<input name=enderecoSesc value="' + esc(c.enderecoSesc) + '" placeholder="Rua, número, bairro, Piracicaba"></label><label>Horários da visita (um por linha)<textarea name=horarios rows=4>' + esc(c.horarios.join('\n')) + '</textarea></label><label>Duração padrão da mediação (min)<input name=durPadrao type=number min=20 max=240 value="' + c.durPadrao + '"></label><label>Duração mínima (min)<input name=durMin type=number min=15 max=240 value="' + c.durMin + '"></label><label>Margem por trecho (min)<input name=margem type=number min=0 max=60 value="' + c.margem + '"></label><label>Lotação do ônibus<input name=lotacao type=number min=1 max=80 value="' + c.lotacao + '"></label><button class=btn>Salvar lista geral</button></form><h3 style="margin-top:16px">Grade de um dia</h3><p class=d>Muda os horários de mediação só na data escolhida. Com Repetir semanalmente e uma data em Até, a mesma grade vale para toda semana nesse dia da semana, da data escolhida até o fim. Uma visita já reservada não muda sozinha. Confira a ficha para ajustar o horário ou a logística.</p><form id=logdia><label>Data<input name=data type=date></label><label>Horários deste dia (um por linha)<textarea name=horarios rows=4></textarea></label><label class=chk><input type=checkbox name=repSem> Repetir semanalmente</label><label>Até<input name=repAte type=date></label><p class=mut data-rephint hidden></p><button class=btn data-repsave>Salvar este dia</button> <button type=button class="btn g" data-logact=limpar-dia data-repclear>Usar a lista geral neste dia</button></form><h3 style="margin-top:16px">Grade de um mês</h3><p class=d>Horários especiais de um mês inteiro (ex.: janeiro/2027 já vem com 9h, 12h estendido, 15h e 18h). Uma linha por horário, no formato <b>09:00-10:30 Mediação</b>. A grade de um dia específico continua valendo acima desta. Para voltar o mês à lista geral, use o botão abaixo.</p><form id=logmes><label>Mês<input name=mes type=month value="2027-01"></label><label>Horários do mês (um por linha)<textarea name=horarios rows=5></textarea></label><button class=btn>Salvar grade do mês</button> <button type=button class="btn g" data-logact=limpar-mes>Usar a lista geral neste mês</button></form><div id=logvisitas></div></section>';
  }
  function baseConfig(f) {
    return f._baseConfig || (API.cfg ? API.cfg() : {}) || {};
  }
  function esperaConfig(patch, base) {
    return Object.fromEntries(Object.keys(patch).map(function (k) {
      return [k, (k === 'grades' || k === 'meses') ? Object.fromEntries(Object.keys(patch[k]).map(function (d) { return [d, base[k]?.[d] ?? null]; })) : base[k] ?? null];
    }));
  }
  async function gravarCfg(patch, base) {
    if (!podeAcomp()) { var e = new Error('Sem permissão para editar a configuração.'); e.code = 'not_granted'; throw e; }
    if (!cfgAtual().salvo || !window.painelSalvarConfigAgendamentos) throw new Error('Configuração não carregada.');
    var r = await window.painelSalvarConfigAgendamentos(patch, esperaConfig(patch, base));
    if (API.draw) API.draw();
    return r;
  }
  function erroSalvarCfg(err, mensagem) {
    if (err?.code === '40001') return avisar('Outra pessoa mudou esta configuração. Recarregue para conferir antes de salvar.');
    if (err?.code === 'PGRST202') return avisar('A edição das configurações ainda não foi ativada.');
    return avisar(mensagem);
  }
  function visitasDia(dia) {
    return (API.visitas ? API.visitas() : []).filter(function (v) { return v.data === dia && v.status !== 'Cancelado'; })
      .sort(function (a, b) { return String(a.hora || '').localeCompare(String(b.hora || '')); });
  }
  function desenhaDia(dia) {
    var box = document.getElementById('logvisitas');
    var f = document.getElementById('logdia');
    if (!box || !f) return;
    var c = cfgAtual();
    var horas = (dia && c.grades[dia] && c.grades[dia].length) ? c.grades[dia] : (dia ? c.horarios : []);
    if (f.elements.horarios && !f._baseConfig && document.activeElement !== f.elements.horarios) f.elements.horarios.value = horas.join('\n');
    if (!dia) { box.innerHTML = ''; return; }
    var lista = visitasDia(dia);
    if (!lista.length) { box.innerHTML = '<p class=mut>Nenhuma visita neste dia.</p>'; return; }
    var op = horas.slice();
    box.innerHTML = lista.map(function (v) {
      if (!supervision()) return '<div class=it><div><b>' + esc(v.escola || 'Grupo') + '</b> <span class=tag>' + esc(v.status || '') + '</span><div class=mut>' + esc(v.hora || '') + '</div></div><button type=button class="btn g" data-bk="' + esc(v.id) + '">Abrir ficha</button></div>';
      var opts = op.indexOf(v.hora) < 0 ? [v.hora].concat(op) : op.slice();
      var lid = 'mv-' + String(v.id || '').replace(/[^a-zA-Z0-9_-]/g, '') + '-' + Math.random().toString(36).slice(2, 6);
      return '<div class=it><div><b>' + esc(v.escola || 'Grupo') + '</b> <span class=tag>' + esc(v.status || '') + '</span><div class=mut>' + esc(v.transporte || '') + (v.logisticaManual ? ' · horário ajustado à mão' : '') + '</div></div><label>Início da mediação<input type=time step=60 data-movsel="' + esc(v.id) + '" value="' + esc(v.hora || '') + '" list="' + lid + '"><datalist id="' + lid + '">' + opts.map(function (h) { return '<option value="' + esc(h) + '">'; }).join('') + '</datalist></label><button type=button class="btn g" data-logact=mover data-id="' + esc(v.id) + '">Mover</button></div>';
    }).join('');
  }
  function textoSlotsMes(slots) {
    return (slots || []).map(function (x) { return x.hora + (x.fim ? '-' + x.fim : '') + (x.rotulo ? ' ' + x.rotulo : ''); }).join('\n');
  }
  function parseSlotsMes(txt) {
    var out = [], seen = {};
    String(txt || '').split(/\n+/).forEach(function (linha) {
      var m = linha.trim().match(/^(\d{1,2}[:h]\d{2})\s*(?:-|às|as)?\s*(\d{1,2}[:h]\d{2})?\s*(.*)$/i);
      if (!m) return;
      var hora = normHora(m[1]), fim = normHora(m[2] || '');
      if (!hora || seen[hora]) return;
      seen[hora] = 1;
      out.push({ hora: hora, fim: fim && fim > hora ? fim : '', rotulo: String(m[3] || '').replace(/^[—-]\s*/, '').trim().slice(0, 160) });
    });
    return out.sort(function (a, b) { return a.hora.localeCompare(b.hora); });
  }
  function desenhaMes(mes) {
    var f = document.getElementById('logmes');
    if (!f || !mes) return;
    var c = cfgAtual();
    if (!f._baseConfig && document.activeElement !== f.elements.horarios) f.elements.horarios.value = textoSlotsMes(c.meses[mes] || []);
  }
  async function mover(id) {
    if (!supervision()) return; // Agendamentos ajusta pela ficha, com as validações já existentes.
    var sel = document.querySelector('[data-movsel="' + CSS.escape(id) + '"]');
    var hora = sel ? String(sel.value || '').trim() : '';
    var v = (API.visitas ? API.visitas() : []).find(function (x) { return x.id === id; });
    if (!v) return;
    if (!horaOk(hora)) return avisar('Informe o horário no formato 15:30.');
    if (hora === v.hora) return avisar('Esse já é o horário da visita.');
    if (v.logisticaManual && API.ask) {
      var ok = await API.ask('Esta visita está com embarque ajustado à mão. Mover o horário recalcula e substitui esse ajuste.');
      if (!ok) return;
    }
    var transporte = v.transporte === 'Ônibus do Sesc' ? 'Ônibus do Sesc' : 'Transporte próprio';
    var enderecos = Array.isArray(v.enderecos) ? v.enderecos : [];
    var r;
    try {
      r = await window.painelLogistica({ acao: 'calcular', data: v.data, hora: hora, enderecos: enderecos, alunos: v.alunos || '', transporte: transporte, ignoreId: id });
    } catch (e) {
      return avisar('Não consegui recalcular esse horário.');
    }
    if (!r.ok && !r.pendente) return avisar(r.motivo || 'O ônibus não chega a tempo nesse horário.');
    if (r.pendente && transporte === 'Ônibus do Sesc') return avisar(r.motivo || 'Ainda não dá para recalcular o ônibus nesse horário.');
    try {
      await API.db().collection('agendamentos').doc(id).update({
        hora: hora,
        fim: r.fim || '',
        embOrigem: transporte === 'Ônibus do Sesc' ? (r.embOrigem || '') : '',
        embSesc: transporte === 'Ônibus do Sesc' ? (r.embSesc || '') : '',
        embarques: transporte === 'Ônibus do Sesc' ? (r.embarques || []) : [],
        busLivreHora: r.busLivreHora || '',
        busLivreEndereco: r.busLivreEndereco || '',
        logisticaPendente: false,
        logisticaManual: false,
        logisticaMotivo: ''
      });
      avisar('Horário deste dia atualizado');
      if (API.draw) API.draw();
      desenhaDia(v.data);
    } catch (e) {
      avisar('Não foi possível salvar o horário.');
    }
  }

  function publico() {
    return '<section class="card vpub"><h2 class=vph>' + esc(cfgAtual().tituloFormulario) + '</h2><div class="vintro">' + textoFormHtml(cfgAtual().textoFormulario) + '</div><form id=vpub novalidate><label>Escola ou grupo *<input name=escola required autocomplete=organization></label><label>Transporte *<select name=transporte><option>Transporte próprio</option><option value="Ônibus do Sesc">Ônibus do Sesc (só grupos de Piracicaba)</option></select></label><p class=vbusaviso data-tr hidden><b>Atenção:</b> para usar o ônibus do Sesc, garanta que o seu grupo tenha no mínimo 30 e no máximo 44 pessoas.</p><div class=medw data-tr data-ends hidden><label>Endereço de embarque (rua ou estrada e número, km ou s/n) *<input name=end required placeholder="Ex.: Estrada Exemplo, km 5" autocomplete=street-address></label><label>Bairro *<input name=bairro required placeholder="Bairro"></label><label>CEP *<input name=cep required inputmode=numeric autocomplete=postal-code placeholder="13400-000"></label><p class=mut>O ônibus do Sesc busca grupos somente em Piracicaba. A conta soma uma margem em cada trecho, para imprevisto.</p>' + mapHtml() + '</div><div class=medw data-tr hidden data-logres><b class=mlb>Horários do ônibus</b><div class=mut data-logmsg>Ao pedir o ônibus, informe o endereço. O embarque na origem e no destino aparecem aqui.</div></div><div class=vpcal data-vpcal><input name=data type=hidden><p class=mlb id=vpcal-label>Data *</p><div class=vpcal-nav><button type=button class="btn g" data-logact=vpcal-prev aria-label="Mês anterior">&#8592;</button><b data-vpcal-month aria-live=polite></b><button type=button class="btn g" data-logact=vpcal-next aria-label="Próximo mês">&#8594;</button></div><div class=vpcal-days data-vpcal-days role=group aria-labelledby=vpcal-label></div><p class=mut data-vpcal-sel aria-live=polite>Nenhuma data selecionada.</p></div><p class=mut>Com ônibus do Sesc, não há visita às segundas, sábados, domingos, feriados e no Carnaval. Com transporte próprio, não há visita às segundas.</p><label>Horário da visita no Sesc *<select name=hora required><option value="">Escolha a data primeiro</option></select></label><p class=mut data-onibushint hidden>Mostrando só os horários que o ônibus consegue cumprir neste dia, já com o trajeto do endereço informado.</p>' + campoLotacao('Nº de pessoas *', '', true) + '<label>Tipo de instituição *<select name=tipo>' + TIPOS.map(function (t) { return '<option>' + esc(t) + '</option>'; }).join('') + '</select></label><label>Faixa etária / ano ou série *<input name=serie required></label><label>Responsável pelo agendamento *<input name=resp required autocomplete=name></label><label>Cargo do responsável pelo agendamento *<input name=cargo required autocomplete=organization-title></label><div class=medw data-zapwrap><b class=mlb>Telefone para combinarmos os detalhes da visita *</b>' + campoContatoVisita('WhatsApp ou telefone com DDD', '', true) + '<label>Este número é…<select name=contatoTipo><option>WhatsApp</option><option>Fixo (sem WhatsApp)</option></select></label><p class=mut>Se o número tiver WhatsApp, é por ele que a supervisão conversa com você sobre os detalhes e possíveis ajustes da visita.</p></div><label>E-mail do responsável pelo agendamento *<input name=email type=email autocomplete=email required></label><label>Telefone da escola *<input name=telEscola type=tel inputmode=tel required autocomplete=off></label><div class=medw><b class=mlb>Quem acompanhará o grupo no dia da visita *</b><label>Nome de quem acompanhará o grupo<input name=acompNome required autocomplete=off></label><label>Telefone de quem acompanhará o grupo<input name=acompFone type=tel inputmode=tel required autocomplete=off></label><p class=mut>O contato de quem acompanha o grupo fica restrito à supervisão.</p></div><label>Há algum interesse pedagógico específico para esta visita? *<textarea name=interesse rows=2 required></textarea></label><label>Pessoas com deficiência (quantas e qual) *<input name=pcd required></label><label>Observações da visita<textarea name=obs rows=3 placeholder="Acessibilidade, interesses, temas"></textarea></label><div class=vfoot><label class="chk vaviso"><input type=checkbox name=ciencia> <span>Declaro estar ciente de que o preenchimento desse formulário <b>NÃO GARANTE O AGENDAMENTO DA VISITA</b>, esta será confirmada após o contato do SESC Piracicaba via e-mails ou telefone.</span></label><label class=chk><input type=checkbox name=lgpd> Li a política de privacidade e autorizo o uso desses dados para analisar e agendar a visita.</label><button type=button class="btn g" data-logact=privacidade>Política de privacidade — LGPD</button><button class=btn type=submit>Enviar solicitação</button></div></form></section>';
  }

  function bootPublico() {
    var hold = document.getElementById('visita-pub');
    if (!hold) return;
    if (!document.getElementById('vpub')) hold.innerHTML = publico();
    if (window.painelLogistica && !hold._textoBuscado) {
      hold._textoBuscado = true;
      window.painelLogistica({ acao: 'abrir_publico' }).then(function (r) {
        if (!r) return;
        var h = hold.querySelector('.vph'), intro = hold.querySelector('.vintro');
        if (h && r.tituloFormulario) h.textContent = r.tituloFormulario;
        if (intro && r.textoFormulario) intro.innerHTML = textoFormHtml(r.textoFormulario);
      }).catch(function () {});
    }
    var f = document.getElementById('vpub');
    pintarCalendarioPublico(f);
    sync(f);
  }
  function preencherSelPublico(f, horas, msgVazio) {
    var sel = f.elements.hora;
    var atual = sel.value;
    if (erroLotacaoVisita(f, null)) { horas = []; msgVazio = AVISO_LOTACAO; }
    if (!horas.length) {
      sel.innerHTML = '<option value="">' + esc(msgVazio) + '</option>';
      return;
    }
    var diaSel = f.elements.data ? f.elements.data.value : '';
    sel.innerHTML = '<option value="">Selecione…</option>' + horas.map(function (hora) {
      return '<option value="' + esc(hora) + '"' + (hora === atual ? ' selected' : '') + '>' + esc(rotuloSlot(diaSel, hora, f._slotsServidor)) + '</option>';
    }).join('');
    if (atual && horas.indexOf(atual) >= 0) sel.value = atual;
    else if (atual) sel.value = '';
  }
  async function abrirDia(f) {
    if (!f || !f.elements || !f.elements.data || !f.elements.hora) return;
    var dia = f.elements.data.value;
    var sel = f.elements.hora;
    var pedido = f._abrirDia = (f._abrirDia || 0) + 1;
    if (!dia) { sel.innerHTML = '<option value="">Escolha a data primeiro</option>'; f._livres = null; return; }
    f._livres = null;
    sel.innerHTML = '<option value="">Consultando os horários…</option>';
    var horas = listaDia(dia).map(function (h) { return { hora: h, ocupado: false }; });
    f._extAtiva = false;
    if (window.painelLogistica) {
      try {
        var r = await window.painelLogistica({ acao: 'abrir_publico', data: dia });
        if (f._abrirDia !== pedido) return;
        f._extAtiva = !!(r && r.permanenciaEstendida === true && f.elements.data.value === dia);
        if (r && Array.isArray(r.horarios) && r.horarios.length) { horas = r.horarios; f._slotsServidor = r.horarios; }
      } catch (e) {}
    }
    if (f._abrirDia !== pedido) return;
    f._livres = horas.filter(function (h) {
      return !(h && h.ocupado);
    }).map(function (h) {
      return typeof h === 'string' ? h : h.hora;
    });
    f._fok = '';
    preencherSelPublico(f, f._livres, 'Não há horário disponível neste dia');
    filtrarOnibus(f, true);
  }
  // Com ônibus do Sesc e endereço preenchido, a lista de horários mostra só os
  // horários que o ônibus consegue cumprir (ida, mediação e volta, encadeado com
  // as outras visitas do dia). Sem endereço ou com transporte próprio, mostra
  // todos os horários livres.
  function filtrarOnibus(f, forcar) {
    if (!f || f.id !== 'vpub' || !f.elements || !f.elements.hora) return;
    clearTimeout(f._fot);
    f._fot = setTimeout(function () { filtrarOnibusAgora(f); }, forcar ? 0 : 500);
  }
  async function filtrarOnibusAgora(f) {
    var versao = f._abrirDia;
    var livres = f._livres;
    if (!livres) return;
    var hint = f.querySelector('[data-onibushint]');
    var on = f.elements.transporte && f.elements.transporte.value === 'Ônibus do Sesc';
    var ends = endsDe(f);
    var dia = f.elements.data ? f.elements.data.value : '';
    if (erroLotacaoVisita(f, null) || !on || !ends.length || !dia || !window.painelLogistica) {
      preencherSelPublico(f, livres, 'Não há horário disponível neste dia');
      if (hint) hint.hidden = true;
      return;
    }
    var quantidade = f.elements.alunos ? f.elements.alunos.value : '';
    var chave = dia + '|' + ends.join('|') + '|' + (f.elements.alunos ? f.elements.alunos.value : '') + '|' + (f.elements.estendida && f.elements.estendida.checked ? 'E' : '') + '|' + (f.elements.voltaLimite ? f.elements.voltaLimite.value : '');
    if (f._fok === chave && f._fov) {
      preencherSelPublico(f, f._fov, 'Sem horário de ônibus viável neste dia; tente outra data ou transporte próprio');
      if (hint) hint.hidden = false;
      return;
    }
    var sel = f.elements.hora;
    var anterior = sel.innerHTML;
    if (f._fok !== chave) sel.innerHTML = '<option value="">Calculando os horários que o ônibus consegue cumprir…</option>';
    try {
      var est = !!(f.elements.estendida && f.elements.estendida.checked);
      var r = await window.painelLogistica({ acao: 'viaveis', data: dia, enderecos: ends, alunos: f.elements.alunos ? f.elements.alunos.value : '', estendida: est, voltaLimite: est && f.elements.voltaLimite ? f.elements.voltaLimite.value || '' : '' });
      if (!f.isConnected || f._abrirDia !== versao || (f.elements.alunos ? f.elements.alunos.value : '') !== quantidade) return;
      var v = (r && Array.isArray(r.viaveis)) ? r.viaveis.filter(function (h) { return livres.indexOf(h) >= 0; }) : livres;
      f._fok = chave; f._fov = v;
      preencherSelPublico(f, v, 'Sem horário de ônibus viável neste dia; tente outra data ou transporte próprio');
      if (hint) hint.hidden = false;
    } catch (e) {
      if (f._abrirDia === versao && (f.elements.alunos ? f.elements.alunos.value : '') === quantidade) sel.innerHTML = anterior;
    }
  }
  function pascoaDom(ano) {
    var a = ano % 19, b = Math.floor(ano / 100), c = ano % 100, d = Math.floor(b / 4), e = b % 4,
      f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30,
      i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
    return new Date(ano, Math.floor((h + l - 7 * m + 114) / 31) - 1, ((h + l - 7 * m + 114) % 31) + 1);
  }
  // Feriados nacionais, estaduais de SP e municipais de Piracicaba.
  function feriadosBR(ano) {
    function iso(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
    // Nacionais (incl. 20/11 desde 2024), 09/07 (SP), 13/06 e 08/12 (Piracicaba).
    var lista = ['01-01', '04-21', '05-01', '06-13', '07-09', '09-07', '10-12', '11-02', '11-15', '11-20', '12-08', '12-25'].map(function (x) { return ano + '-' + x; });
    var p = pascoaDom(ano);
    [-2, 60].forEach(function (off) { var d = new Date(p); d.setDate(d.getDate() + off); lista.push(iso(d)); });
    return lista;
  }
  function hojePiracicaba(agora) {
    var p = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(agora || new Date());
    function part(t) { return p.find(function (x) { return x.type === t; }).value; }
    return part('year') + '-' + part('month') + '-' + part('day');
  }
  function bloqueioDiaPublico(dia, transporte) {
    if (!dia) return '';
    var d = new Date(dia + 'T12:00:00');
    if (isNaN(d)) return '';
    if (dia < hojePiracicaba()) return 'Essa data já passou.';
    var dow = d.getDay();
    if (transporte === 'Ônibus do Sesc') {
      if (dow === 1 || dow === 6 || dow === 0) return 'Com ônibus do Sesc, as visitas não acontecem às segundas, sábados e domingos.';
      if (dia === '2027-02-09') return 'Com ônibus do Sesc, as visitas não acontecem no Carnaval.';
      if (feriadosBR(d.getFullYear()).indexOf(dia) >= 0) return 'Com ônibus do Sesc, as visitas não acontecem em feriados.';
      return '';
    }
    if (dow === 1) return 'Às segundas não há visita.';
    return '';
  }

  function diasCalendarioPublico(ano, mes, transporte) {
    var inicio = (new Date(ano, mes, 1, 12).getDay() + 6) % 7;
    var n = new Date(ano, mes + 1, 0, 12).getDate();
    return Array.from({ length: n }, function (_, i) {
      var dia = diaChave(ano, mes, i + 1);
      return { dia: dia, numero: i + 1, bloco: bloqueioDiaPublico(dia, transporte), primeiro: i === 0 ? inicio + 1 : null };
    });
  }
  function pintarCalendarioPublico(f) {
    if (!f) return;
    var grade = f.querySelector('[data-vpcal-days]');
    if (!grade) return;
    var mes = f._vpMes || (f._vpMes = new Date(new Date().getFullYear(), new Date().getMonth(), 1, 12));
    var escolhido = f.elements.data.value;
    var dias = diasCalendarioPublico(mes.getFullYear(), mes.getMonth(), f.elements.transporte.value);
    f.querySelector('[data-vpcal-month]').textContent = mes.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
    f.querySelector('[data-vpcal-sel]').textContent = escolhido ? 'Data selecionada: ' + fdBr(escolhido) : 'Nenhuma data selecionada.';
    grade.innerHTML = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'].map(function (x) { return '<span aria-hidden=true>' + x + '</span>'; }).join('') + dias.map(function (d) {
      return '<button type=button data-logact=vpcal-dia data-dia="' + esc(d.dia) + '" aria-label="' + esc(fdBr(d.dia) + (d.bloco ? ': indisponível' : '')) + '" aria-pressed="' + String(d.dia === escolhido) + '"' + (d.bloco ? ' disabled' : '') + (d.primeiro ? ' style="grid-column-start:' + d.primeiro + '"' : '') + '>' + d.numero + '</button>';
    }).join('');
  }

  var AVISO_LOTACAO = 'Para usar o ônibus do Sesc, informe de 30 a 44 pessoas.';
  function lotacaoPublicaOk(valor) {
    var s = String(valor == null ? '' : valor).trim();
    return /^\d+$/.test(s) && Number(s) >= 30 && Number(s) <= 44;
  }
  var seqCampoLotacao = 0;
  function campoLotacao(rotulo, valor, publico) {
    var id = 'lotacao-visita-' + (++seqCampoLotacao);
    return '<label>' + esc(rotulo) + '<input name=alunos type=number inputmode=numeric aria-describedby="' + id + '" value="' + esc(valor == null ? '' : valor) + '"' + (publico ? ' min=1 max=500 required' : '') + '><span data-lotacao-msg id="' + id + '" role=status></span></label>';
  }
  function erroLotacaoVisita(f, anterior) {
    var el = f.elements;
    if (!el.alunos || el.transporte?.value !== 'Ônibus do Sesc' || el.categoriaEvento?.value === 'equipe') return '';
    if (anterior && anterior.transporte === el.transporte.value && String(anterior.alunos ?? '').trim() === el.alunos.value.trim()) return '';
    return lotacaoPublicaOk(el.alunos.value) ? '' : AVISO_LOTACAO;
  }
  function fichaAnterior(f) {
    return f.dataset.vid && API.visitas ? (API.visitas() || []).find(function (x) { return x.id === f.dataset.vid; }) : null;
  }
  function syncLotacaoVisita(f) {
    var msg = f.querySelector('[data-lotacao-msg]');
    if (!msg) return '';
    var campo = f.elements.alunos, hora = f.elements.hora, erro = erroLotacaoVisita(f, fichaAnterior(f));
    campo.toggleAttribute('data-lotacao-invalida', !!erro);
    if (erro) campo.setAttribute('aria-invalid', 'true');
    else if (!campo.hasAttribute('data-ag-invalido')) campo.removeAttribute('aria-invalid');
    if (msg.textContent !== erro) msg.textContent = erro;
    if (hora && erro && !hora.disabled) { hora.dataset.lotacaoBloqueia = '1'; hora.disabled = true; }
    else if (hora && !erro && hora.dataset.lotacaoBloqueia) { hora.disabled = false; delete hora.dataset.lotacaoBloqueia; }
    return erro;
  }

  function coletarPublico(f) {
    function val(n) { return f.elements[n] ? String(f.elements[n].value || '').trim() : ''; }
    return {
      escola: val('escola'), data: val('data'), hora: val('hora'), alunos: val('alunos'), tipo: val('tipo'),
      serie: val('serie'), resp: val('resp'), cargo: val('cargo'), telEscola: val('telEscola'), interesse: val('interesse'),
      acompNome: val('acompNome'), acompFone: val('acompFone'),
      contato: val('contato'), email: val('email').toLowerCase(), pcd: val('pcd'), obs: val('obs'),
      transporte: val('transporte') === 'Ônibus do Sesc' ? 'Ônibus do Sesc' : 'Transporte próprio',
      enderecos: endsDe(f),
      estendida: !!(f.elements.estendida && f.elements.estendida.checked),
      voltaLimite: val('voltaLimite'),
      contatoTipo: val('contatoTipo') || 'WhatsApp',
      ciencia: !!(f.elements.ciencia && f.elements.ciencia.checked),
      lgpd: !!(f.elements.lgpd && f.elements.lgpd.checked)
    };
  }
  var ULTIMO = null;
  function linhasComp(ctx, texto, max) {
    var out = [], cur = '';
    String(texto || '').split(' ').forEach(function (w) {
      var t = cur ? cur + ' ' + w : w;
      if (ctx.measureText(t).width > max && cur) { out.push(cur); cur = w; }
      else cur = t;
    });
    if (cur) out.push(cur);
    return out.length ? out : [''];
  }
  function comprovanteVisita(r, d) {
    r = r || {}; d = d || {};
    var w = 900, pad = 56;
    var c = document.createElement('canvas');
    c.width = w;
    var ctx = c.getContext('2d');
    ctx.font = '700 28px Nunito, sans-serif';
    var blocos = [];
    blocos.push({ t: 'Letras & Filetes · Sesc Piracicaba', f: '400 40px Bevan, Georgia, serif', c: '#2d2e5f', gap: 18 });
    blocos.push({ t: 'Pré-reserva enviada!', f: '800 32px Nunito, sans-serif', c: '#c4301b', gap: 26 });
    blocos.push({ t: d.escola || '', f: '800 34px Nunito, sans-serif', c: '#23243f', gap: 12 });
    if (d.resp) blocos.push({ t: 'Solicitante: ' + d.resp, f: '700 26px Nunito, sans-serif', c: '#23243f', gap: 8 });
    blocos.push({ t: 'Data e horário solicitados: ' + diaSemana(d.data) + ', ' + fdBr(d.data) + ', às ' + (d.hora || ''), f: '700 28px Nunito, sans-serif', c: '#23243f', gap: 14 });
    blocos.push({ t: d.transporte || '', f: '700 26px Nunito, sans-serif', c: '#23243f', gap: 14 });
    blocos.push({ t: 'Até a confirmação da equipe, sua visita ainda não está agendada.', f: '800 24px Nunito, sans-serif', c: '#6b6c85', gap: 8 });
    blocos.push({ t: 'Dúvidas: agendamentoexposicao.piracicaba@sescsp.org.br', f: '700 23px Nunito, sans-serif', c: '#6b6c85', gap: 8 });
    var y = 78;
    blocos.forEach(function (b) {
      ctx.font = b.f;
      y += linhasComp(ctx, b.t, w - pad * 2).length * 40 + b.gap;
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
      linhasComp(ctx, b.t, w - pad * 2).forEach(function (ln) { ctx.fillText(ln, pad, y); y += 40; });
      y += b.gap;
    });
    return c;
  }
  async function salvarComprovanteVisita() {
    if (!ULTIMO) return;
    var canvas = comprovanteVisita(ULTIMO.r, ULTIMO.d);
    var blob = await new Promise(function (ok) { canvas.toBlob(ok, 'image/png'); });
    if (!blob) return avisar('Não foi possível gerar o comprovante.');
    var file = new File([blob], 'confirmacao-pre-reserva-letras-filetes.png', { type: 'image/png' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], title: 'Comprovante da solicitação de visita' }); return; }
      catch (e) { if (e && e.name === 'AbortError') return; }
    }
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = file.name;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 2500);
  }
  function sucesso(r, d) {
    var hold = document.getElementById('visita-pub');
    if (!hold) return;
    r = r || {}; d = d || {};
    ULTIMO = { r: r, d: d };
    var quadro = '<div class=vconf><span class=vconf-l>Pré-reserva enviada!</span><b class=vconf-t>' + esc(d.escola || '') + '</b><span class=vconf-s>' +
      (d.resp ? 'Solicitante: ' + esc(d.resp) + '<br>' : '') +
      'Data e horário solicitados: ' + esc(diaSemana(d.data) + ', ' + fdBr(d.data)) + (d.hora ? ', às ' + esc(d.hora) : '') +
      (d.transporte ? '<br>' + esc(d.transporte) : '') + '</span></div>';
    var nota = d.transporte === 'Ônibus do Sesc'
      ? '<p class=mut>O horário de embarque do ônibus será confirmado pela equipe junto com a visita.</p>'
      : '';
    var img = '';
    try { img = comprovanteVisita(r, d).toDataURL('image/png'); } catch (e) {}
    var comp = img
      ? '<p><button type=button class="btn vcomp" data-logact=salvar-comprovante>Baixar confirmação da pré-reserva</button></p>' +
        '<p class=mut>No celular, o botão abre a opção de salvar a imagem na galeria. No computador, o arquivo vai para a pasta de downloads.</p>' +
        '<img class=logcomp src="' + img + '" alt="Confirmação da pré-reserva da visita">'
      : '';
    hold.innerHTML = '<section class="card vpub"><h2 class=vph>Pré-reserva enviada!</h2>' +
      '<p>Agradecemos o interesse em participar da Mediação Cultural na exposição <i>Letras & Filetes: Memória Afetiva e Latinidades</i>, no Sesc Piracicaba.</p>' +
      '<p>Recebemos sua solicitação de pré-reserva! Em breve, nossa equipe entrará em contato por e-mail para alinhar os detalhes e confirmar o agendamento. <b>Até lá, sua visita ainda não está confirmada.</b></p>' +
      '<p>Em caso de dúvidas, entre em contato pelo e-mail: <a href="mailto:agendamentoexposicao.piracicaba@sescsp.org.br">agendamentoexposicao.piracicaba@sescsp.org.br</a>.</p>' +
      '<p>Esperamos receber seu grupo em breve!</p>' +
      quadro + nota + comp +
      '<p><button type=button class="btn g" data-logact=outra>Enviar outra solicitação</button></p></section>';
  }
  async function enviarPublico(f) {
    var d = coletarPublico(f);
    if (d.transporte === 'Ônibus do Sesc' && !lotacaoPublicaOk(d.alunos)) {
      syncLotacaoVisita(f);
      f.elements.alunos.focus();
      return avisar(AVISO_LOTACAO);
    }
    if (d.escola.length < 2) return avisar('Informe a escola ou o grupo.');
    var blDia = bloqueioDiaPublico(d.data, d.transporte);
    if (blDia) return avisar(blDia + ' Escolha outra data.');
    if (!d.data) return avisar('Informe a data.');
    if (!d.hora) return avisar('Escolha um horário.');
    if (!d.alunos) return avisar('Informe o número de pessoas.');
    if (!d.serie) return avisar('Informe a faixa etária, ano ou série.');
    if (!d.resp) return avisar('Informe o responsável pelo agendamento.');
    if (!d.cargo) return avisar('Informe o cargo do responsável pelo agendamento.');
    if (!d.telEscola) return avisar('Informe o telefone da escola.');
    if (!d.acompNome) return avisar('Informe quem acompanhará o grupo no dia da visita.');
    if (!d.acompFone) return avisar('Informe o telefone de quem acompanhará o grupo.');
    if (!d.interesse) return avisar('Conte se há algum interesse pedagógico específico. Se não houver, escreva "não há".');
    if (!d.pcd) return avisar('Informe se há pessoas com deficiência no grupo.');
    if (d.estendida && !f._extAtiva) return avisar('A permanência estendida ainda não está disponível. Use o botão Preciso de ajuda para falar com a supervisão.');
    if (!d.contato || validarContatoPublico(f)) {
      f.elements.contato.focus();
      return avisar(d.contato ? f.querySelector('#vcontato-erro').textContent : 'Informe um telefone com DDD.');
    }
    if (!EMAIL.test(d.email)) return avisar('Informe um e-mail válido.');
    if (!d.ciencia) return avisar('Marque a declaração de ciência: o envio é uma pré-reserva e a visita só é confirmada pelo Sesc.');
    if (!d.lgpd) return avisar('Leia a política de privacidade e marque a autorização.');
    if (d.transporte === 'Ônibus do Sesc' && !(f.elements.end && f.elements.end.value.trim() && f.elements.bairro && f.elements.bairro.value.trim() && f.elements.cep && f.elements.cep.value.trim())) return avisar('Informe o endereço completo de embarque: rua ou estrada, número, km ou s/n, bairro e CEP.');
    if (d.transporte === 'Ônibus do Sesc' && !d.enderecos.length) return avisar('Informe o endereço de embarque.');
    if (d.estendida && d.transporte === 'Ônibus do Sesc' && !d.voltaLimite) return avisar('Informe até que horas o grupo precisa chegar de volta à origem.');
    var bt = f.querySelector('button[type=submit]');
    if (bt) { bt.disabled = true; bt.textContent = 'Enviando…'; }
    var compat;
    try { compat = await window.painelLogistica({ acao: 'abrir_publico', data: d.data }); } catch (e) {}
    if (!compat || compat.formularioPublicoV2 !== true || compat.janelaConflitoPublica !== 90 || (d.transporte === 'Ônibus do Sesc' && Number(compat.lotacao) !== 44)) {
      avisar('Não foi possível conferir se o formulário está disponível. Nenhum pedido foi enviado. Tente novamente mais tarde.');
      if (bt) { bt.disabled = false; bt.textContent = 'Enviar solicitação'; }
      return;
    }
    try {
      var r = await window.painelLogistica(Object.assign({ acao: 'enviar_v2' }, d));
      r.hora = d.hora;
      // A função devolve os horários calculados sem a marca de cálculo ok; o envio
      // só é aceito quando o trajeto coube (ou ficou pendente), então marcamos aqui.
      r.ok = !r.pendente;
      sucesso(r, d);
    } catch (e) {
      if (e && e.status === 409) {
        avisar(e.message);
        if (bt) { bt.disabled = false; bt.textContent = 'Enviar solicitação'; }
        return;
      }
      var rede = !e || !e.status || e.status === 404 || e.status >= 500;
      if (rede) {
        avisar('Não foi possível confirmar se o pedido entrou. Não envie de novo agora. Use o botão Preciso de ajuda para a supervisão conferir.');
        return;
      }
      avisar((e && e.message) || 'Não foi possível enviar a solicitação.');
      if (bt) { bt.disabled = false; bt.textContent = 'Enviar solicitação'; }
    }
  }

  function onChange(e) {
    var f = e.target.closest && e.target.closest('form');
    if (!f) return;
    if (['alunos','transporte','categoriaEvento'].indexOf(e.target.name) >= 0) syncLotacaoVisita(f);
    if (f.id === 'vpub' && e.target.name === 'contato') validarContatoPublico(f);
    if (campoEmbarqueManual(e.target)) { f._mapEndRow = e.target.closest('[data-parada]'); atualizarEnderecoManual(f); }
    if (e.target.matches('[data-manual-hora]') && e.target.value) {
      f.elements.hora.value = e.target.value;
      f.elements.hora.dispatchEvent(new Event('input', { bubbles: true }));
      f.elements.hora.dispatchEvent(new Event('change', { bubbles: true }));
    }
    if (f.id === 'logdia' && e.target.name === 'data') { delete f._baseConfig; desenhaDia(e.target.value); atualizarRepHint(f); return; }
    if (f.id === 'logmes' && e.target.name === 'mes') { delete f._baseConfig; desenhaMes(e.target.value); return; }
    if (f.id === 'logdia' && (e.target.name === 'repSem' || e.target.name === 'repAte')) { atualizarRepHint(f); return; }
    if (f.id === 'vpub' && (e.target.name === 'data' || e.target.name === 'transporte')) {
      var bl = bloqueioDiaPublico(f.elements.data ? f.elements.data.value : '', f.elements.transporte ? f.elements.transporte.value : '');
      if (bl) { avisar(bl + ' Escolha outra data.'); f.elements.data.value = ''; }
    }
    if (f.id === 'vpub' && (e.target.name === 'data' || e.target.name === 'transporte')) {
      pintarCalendarioPublico(f);
      abrirDia(f);
    }
    if (e.target.name === 'varios' || e.target.name === 'logmanual' || e.target.name === 'data' || e.target.name === 'transporte' || e.target.name === 'estendida' || e.target.name === 'contatoTipo') sync(f);
    if (f.id === 'vpub' && (e.target.name === 'transporte' || e.target.name === 'alunos' || e.target.name === 'estendida' || e.target.name === 'voltaLimite')) filtrarOnibus(f);
    if (f.elements.excecaoDispon && ['data','hora','fim','transporte','alunos','estendida','voltaLimite'].indexOf(e.target.name) >= 0) f.elements.excecaoDispon.checked = false;
    if (e.target.name === 'hora' || e.target.name === 'fim') {
      if (e.target.name === 'hora') sugerirFimProprio(f);
      if (f._manualConsulta) mostrarSugestoesManual(f, pedidoManual(f), f._manualConsulta);
    }
    if (['data', 'hora', 'transporte', 'alunos', 'varios', 'estendida', 'voltaLimite', 'embSesc'].indexOf(e.target.name) >= 0) prever(f);
    if (e.target.name === 'logmanual' && !e.target.checked) prever(f);
    if (['categoriaEvento','data','transporte','alunos','estendida','voltaLimite','embSesc'].indexOf(e.target.name) >= 0) atualizarDisponManual(f);
  }
  function atualizarEnderecoManual(f) {
    clearTimeout(atualizarMapa._t);
    atualizarMapa(f);
    prever(f);
    atualizarDisponManual(f);
  }
  function enterEnderecoManual(e) {
    var input = e.target;
    if (e.defaultPrevented || e.isComposing || e.keyCode === 229 || e.key !== 'Enter' || !campoEmbarqueManual(input)) return;
    // Enter no endereço atualiza o mapa. O botão continua sendo a forma de salvar.
    e.preventDefault();
    input.form._mapEndRow = input.closest('[data-parada]');
    atualizarEnderecoManual(input.form);
  }
  function onInput(e) {
    var f = e.target.closest && e.target.closest('form');
    if (!f) return;
    if (e.target.name === 'alunos') {
      syncLotacaoVisita(f);
      if (formularioManual(f)) { atualizarDisponManual(f); prever(f); }
      else if (f.id === 'vpub') filtrarOnibus(f);
    }
    if (e.target.name === 'contato') {
      if (f.id !== 'vpub') zapEscola(f);
      else if (e.target.hasAttribute('aria-invalid')) validarContatoPublico(f);
    }
    if (f.id === 'logcfg' || f.id === 'logdia' || f.id === 'logmes' || f.id === 'logtexto') f._baseConfig ||= structuredClone(baseConfig(f));
    if (f.id === 'logcfg' || f.id === 'logmail') f.dataset.user = '1';
    if (e.target.name === 'fim' && !e.target.readOnly) e.target.dataset.user = '1';
    if (e.target.name === 'hora' && e.target.dataset && e.target.dataset.slot != null) {
      if (f.elements.excecaoDispon) f.elements.excecaoDispon.checked = false;
      e.target.dataset.atual = e.target.value || '';
      sugerirFimProprio(f);
      prever(f);
    }
    if (e.target.name === 'end' || campoEmbarqueManual(e.target)) {
      if (campoEmbarqueManual(e.target)) f._mapEndRow = e.target.closest('[data-parada]');
      if (f.elements.excecaoDispon) f.elements.excecaoDispon.checked = false;
      clearTimeout(atualizarMapa._t);
      atualizarMapa._t = setTimeout(function () { atualizarMapa(f); }, 400);
      prever(f);
      filtrarOnibus(f);
      atualizarDisponManual(f);
    }
  }
  async function onSubmit(e) {
    var f = e.target;
    if (!f || !f.id) return;
    if (f.id === 'vpub') { e.preventDefault(); e.stopPropagation(); return enviarPublico(f); }
    if (f.id === 'logtexto') {
      e.preventDefault(); e.stopPropagation();
      var titulo = f.tituloFormulario.value.trim().slice(0, 120);
      var texto = f.textoFormulario.value.trim().slice(0, 8000);
      if (!titulo) return avisar('Informe o título do formulário.');
      if (!texto) return avisar('Informe o texto do formulário.');
      try { await gravarCfg({ tituloFormulario: titulo, textoFormulario: texto }, baseConfig(f)); delete f._baseConfig; avisar('Texto do formulário salvo'); }
      catch (err) { erroSalvarCfg(err, 'Não foi possível salvar o texto.'); }
      return;
    }
    if (f.id === 'logcfg') {
      e.preventDefault(); e.stopPropagation();
      var horarios = parseHoras(f.horarios.value);
      if (!horarios.length) return avisar('Informe ao menos um horário, no formato 09:00.');
      var body = {
        enderecoSesc: f.enderecoSesc.value.trim(),
        horarios: horarios,
        durPadrao: num(f.durPadrao.value, 60, 20, 240),
        durMin: num(f.durMin.value, 40, 15, 240),
        margem: num(f.margem.value, 10, 0, 60),
        lotacao: num(f.lotacao.value, 40, 1, 80)
      };
      if (body.durMin > body.durPadrao) return avisar('A duração mínima não pode passar da duração padrão.');
      try { await gravarCfg(body, baseConfig(f)); delete f._baseConfig; delete f.dataset.user; avisar('Lista de horários salva'); }
      catch (err) { erroSalvarCfg(err, 'Não foi possível salvar a lista.'); }
      return;
    }
    if (f.id === 'logdia') {
      e.preventDefault(); e.stopPropagation();
      var dia = f.elements.data.value;
      var hs = parseHoras(f.elements.horarios.value);
      if (!dia) return avisar('Escolha a data.');
      if (!hs.length) return avisar('Informe ao menos um horário neste dia.');
      var atual = {grades:{}};
      var base = baseConfig(f), datas = [dia];
      if (f.elements.repSem && f.elements.repSem.checked) {
        var ate = f.elements.repAte.value;
        if (!ate) return avisar('Escolha até quando repetir.');
        if (ate < dia) return avisar('A data final precisa ser igual ou depois da data escolhida.');
        datas = datasSemanais(dia, ate);
        if (datas.length > 104) return avisar('A repetição passa de 2 anos; escolha um fim mais perto.');
        var c0 = cfgAtual();
        var jaTem = datas.filter(function (d) { return c0.grades[d]; });
        if (jaTem.length && API.ask) {
          var okS = await API.ask(jaTem.length + ' das ' + datas.length + ' datas já têm grade específica salva e serão substituídas: ' + jaTem.map(function (d) { return fdBr(d); }).join(', ') + '. Continuar?');
          if (!okS) return;
        }
      }
      var foraTotal = 0;
      datas.forEach(function (d) {
        atual.grades[d] = hs;
        foraTotal += visitasDia(d).filter(function (v) { return OCUPA[v.status] && hs.indexOf(v.hora) < 0; }).length;
      });
      try {
        await gravarCfg(atual, base);
        delete f._baseConfig;
        var msg = datas.length > 1 ? 'Grade salva em ' + datas.length + ' datas (toda ' + diaSemana(dia) + ', até ' + fdBr(f.elements.repAte.value) + ')' : 'Grade deste dia salva';
        if (foraTotal) msg += '. ' + foraTotal + ' visita(s) já reservada(s) ficaram fora da grade, até você mover o horário.';
        avisar(msg);
        desenhaDia(dia);
      } catch (err) { erroSalvarCfg(err, 'Não foi possível salvar a grade do dia.'); }
      return;
    }
    if (f.id === 'logmes') {
      e.preventDefault(); e.stopPropagation();
      var mes = f.elements.mes.value;
      var slots = parseSlotsMes(f.elements.horarios.value);
      if (!/^\d{4}-\d{2}$/.test(mes)) return avisar('Escolha o mês.');
      if (!slots.length) return avisar('Informe ao menos um horário, no formato 09:00-10:30 Mediação.');
      try {
        var patchMes = { meses: {} }; patchMes.meses[mes] = slots;
        await gravarCfg(patchMes, baseConfig(f));
        delete f._baseConfig;
        avisar('Grade do mês salva');
      } catch (err) { erroSalvarCfg(err, 'Não foi possível salvar a grade do mês.'); }
      return;
    }
    if (f.id === 'logkey') {
      e.preventDefault(); e.stopPropagation();
      var chave = (f.chave.value || '').trim();
      if (chave.length < 20) return avisar('Cole a chave completa.');
      try {
        await window.painelSalvarChaveMapa(chave);
        f.reset();
        avisar('Mapa ativado. Já dá para calcular o embarque.');
      } catch (err) { avisar('Não foi possível salvar a chave.'); }
      return;
    }
    if (f.id === 'logmail') {
      e.preventDefault(); e.stopPropagation();
      var emailSup = (f.email.value || '').trim();
      var de = (f.de.value || '').trim();
      if (emailSup && !EMAIL.test(emailSup)) return avisar('Informe um e-mail válido para receber as solicitações.');
      if (de && de.indexOf('@') < 0) return avisar('O remetente precisa ter um e-mail.');
      var bt = f.querySelector('button');
      if (bt) bt.disabled = true;
      try {
        await window.painelSalvarAvisoVisita(emailSup, de || REMETENTE);
        f.dataset.user = '';
        avisar('E-mails da solicitação salvos.');
      } catch (err) { avisar('Não foi possível salvar o envio de e-mail.'); }
      if (bt) bt.disabled = false;
      return;
    }
    if (f.id === 'logresend') {
      e.preventDefault(); e.stopPropagation();
      var chaveMail = (f.chave.value || '').trim();
      if (chaveMail.length < 20) return avisar('Cole a chave completa.');
      var btMail = f.querySelector('button');
      if (btMail) btMail.disabled = true;
      try {
        await window.painelSalvarChaveResend(chaveMail);
        f.reset();
        avisar('Envio de e-mail ativado.');
      } catch (err) { avisar('Não foi possível salvar a chave.'); }
      if (btMail) btMail.disabled = false;
    }
  }
  function onClick(e) {
    var b = e.target.closest && e.target.closest('[data-logact]');
    if (!b) return;
    var act = b.dataset.logact;
    var f = b.closest('form');
    if (act === 'compartilhar') {
      e.preventDefault();
      var menu = b.parentElement && b.parentElement.querySelector('.sharemenu');
      if (menu) { menu.hidden = !menu.hidden; b.setAttribute('aria-expanded', menu.hidden ? 'false' : 'true'); }
      return;
    }
    if (f && f.id === 'vpub' && (act === 'vpcal-prev' || act === 'vpcal-next' || act === 'vpcal-dia')) {
      e.preventDefault();
      if (act !== 'vpcal-dia') {
        f._vpMes.setMonth(f._vpMes.getMonth() + (act === 'vpcal-prev' ? -1 : 1));
        pintarCalendarioPublico(f);
        return;
      }
      var dia = b.dataset.dia;
      if (b.disabled || !dia || bloqueioDiaPublico(dia, f.elements.transporte.value)) return;
      f.elements.data.value = dia;
      f.elements.data.dispatchEvent(new Event('change', { bubbles: true }));
      var selecionado = f.querySelector('[data-vpcal-days] [aria-pressed=true]');
      if (selecionado) selecionado.focus();
      return;
    }
    if (act === 'copiar') {
      var url = location.origin + '/grupos';
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(url).then(function () { avisar('Link copiado'); }, function () { avisar(url); });
      else avisar(url);
      return;
    }
    if (act === 'mais-end') {
      e.preventDefault();
      var list = f && f.querySelector('[data-endlist]');
      if (!list || list.querySelectorAll('[name=end]').length >= 4) return avisar('O embarque aceita até 4 endereços.');
      list.insertAdjacentHTML('beforeend', rowEnd(''));
      return;
    }
    if (act === 'tirar-end') {
      e.preventDefault();
      var rows = f ? f.querySelectorAll('.endrow') : [];
      var row = b.closest('.endrow');
      if (!row) return;
      if (rows.length <= 1) row.querySelectorAll('input').forEach(function (el) { el.value = ''; });
      else row.remove();
      if (f) {
        if (f._mapEndRow === row) f._mapEndRow = null;
        if (f.elements.excecaoDispon) f.elements.excecaoDispon.checked = false;
        atualizarEnderecoManual(f);
      }
      return;
    }
    if (act === 'limpar-mes') {
      var mesF = document.getElementById('logmes');
      var mesLimpar = mesF && mesF.elements.mes.value;
      if (!mesLimpar) return avisar('Escolha o mês.');
      var patchLimpar = { meses: {} }; patchLimpar.meses[mesLimpar] = [];
      gravarCfg(patchLimpar, baseConfig(mesF)).then(function () { delete mesF._baseConfig; avisar('Este mês voltou a usar a lista geral'); desenhaMes(mesLimpar); }, function (err) { erroSalvarCfg(err, 'Não foi possível atualizar o mês.'); });
      return;
    }
    if (act === 'limpar-dia') {
      e.preventDefault();
      var diaF = document.getElementById('logdia');
      var dia = diaF && diaF.elements.data.value;
      if (!dia) return avisar('Escolha a data.');
      var body = {grades:{}}, base = baseConfig(diaF);
      var datas = [dia];
      if (diaF.elements.repSem && diaF.elements.repSem.checked) {
        var ate = diaF.elements.repAte.value;
        if (!ate) return avisar('Escolha até quando repetir.');
        if (ate < dia) return avisar('A data final precisa ser igual ou depois da data escolhida.');
        datas = datasSemanais(dia, ate);
        if (datas.length > 104) return avisar('A repetição passa de 2 anos; escolha um fim mais perto.');
      }
      var c0 = cfgAtual();
      var jaTem = datas.filter(function (d) { return c0.grades[d]; });
      var seguir = function () {
        datas.forEach(function (d) { body.grades[d] = null; });
        gravarCfg(body, base).then(function () { delete diaF._baseConfig; avisar(datas.length > 1 ? datas.length + ' datas dessa semana voltaram a usar a lista geral' : 'Este dia voltou a usar a lista geral'); desenhaDia(dia); }, function (err) { erroSalvarCfg(err, 'Não foi possível atualizar o dia.'); });
      };
      if (datas.length > 1 && jaTem.length && API.ask) {
        Promise.resolve(API.ask('Limpar a série remove a grade específica salva em ' + jaTem.length + ' de ' + datas.length + ' datas (' + jaTem.map(function (d) { return fdBr(d); }).join(', ') + '); todas voltam a usar a lista geral. Continuar?')).then(function (okL) { if (okL) seguir(); });
        return;
      }
      seguir();
      return;
    }
    if (act === 'mover') { e.preventDefault(); mover(b.dataset.id); return; }
    if (act === 'ag-recarregar') { e.preventDefault(); if (API.recarregarAgenda) API.recarregarAgenda(); return; }
    if (act === 'cal-mes') {
      e.preventDefault();
      mesCal.setMonth(mesCal.getMonth() + Number(b.dataset.dir || 0));
      pintarCal();
      return;
    }
    if (act === 'cal-visao') {
      e.preventDefault();
      visaoDetalhe = !visaoDetalhe;
      pintarCal();
      return;
    }
    if (act === 'cal-onibus') {
      e.preventDefault();
      soOnibus = !soOnibus;
      pintarCal();
      return;
    }
    if (act === 'cal-pdf') { e.preventDefault(); abrirPeriodoItinerario(b); return; }
    if (act === 'privacidade') { e.preventDefault(); abrirPrivacidade(); return; }
    if (act === 'fechar-privacidade') {
      e.preventDefault();
      var lgpd = document.getElementById('lgpd-box');
      if (lgpd) lgpd.hidden = true;
      return;
    }
    if (act === 'salvar-comprovante') { e.preventDefault(); salvarComprovanteVisita(); return; }
    if (act === 'outra') { var hold = document.getElementById('visita-pub'); if (hold) { hold.innerHTML = publico(); bootPublico(); } }
  }

  document.addEventListener('change', onChange);
  document.addEventListener('input', onInput);
  document.addEventListener('keydown', enterEnderecoManual);
  document.addEventListener('reset', function (e) {
    var f = e.target;
    if (!formularioManual(f)) return;
    var slot = f.elements.hora;
    delete slot.dataset.atual;
    f._manualChave = '';
    f._manualConsulta = null;
    prever(f);
    setTimeout(function () { sync(f); }, 0);
  });
  document.addEventListener('submit', onSubmit, true);
  document.addEventListener('click', onClick);
  document.addEventListener('click', function (e) {
    var dia = e.target.closest && e.target.closest('#logcal .cd[data-agd]');
    if (!dia || e.target.closest('button,a,[data-bk]')) return;
    if (typeof window.abrirAg === 'function') window.abrirAg(dia.dataset.agd, '', '');
  });
  if (!document.getElementById('log-css')) {
    var s = document.createElement('style');
    s.id = 'log-css';
    s.textContent = '[data-manual-dispon][hidden],[data-manual-excecao][hidden]{display:none} [data-manual-dispon]{min-width:0} @media(max-width:600px){form[data-c=agendamentos] .logmap iframe,#agf .logmap iframe,#bkf .logmap iframe{height:180px}} [data-manual-dispon] .chk{align-items:flex-start} [data-manual-dispon] .chk input{flex:none} .vpub a{overflow-wrap:anywhere}#logcal .calbar a.btn{text-decoration:none;color:#fff}#logcal .calbar .btn.mn{background:#c4301b;color:#fff;font-size:15px;padding:8px 14px}#logcal .sharewrap{display:contents}#logcal .calbar{flex-wrap:wrap}#logcal .sharemenu[hidden]{display:none}#logcal .sharemenu{display:grid;gap:6px;background:#fff;border:1.5px solid #ead9a4;border-radius:10px;padding:8px;box-shadow:0 4px 14px rgba(0,0,0,.18);flex-basis:100%;order:9;margin:2px 0}.medw input[type=time][readonly]{background:#f4f1e8}.vpub{max-width:760px;margin:0 auto}#vpub .vfoot{grid-column:1/-1;display:grid;grid-template-columns:auto auto;grid-template-areas:"aviso aviso" "consent consent" "privacy submit";justify-content:space-between;align-items:center;gap:12px 16px;margin-top:2px;padding-top:12px;border-top:1.5px solid #ead9a4}#vpub .vfoot .chk{grid-area:consent;align-items:flex-start;gap:10px;margin:0;font-size:14.5px;font-weight:700;line-height:1.4}#vpub .vfoot .chk input{width:18px;height:18px;min-width:18px;margin:2px 0 0;padding:0;flex:none;accent-color:#2d2e5f}#vpub .vfoot .vaviso{grid-area:aviso;background:#fdf1d0;border:1.5px solid #e2d3a4;border-radius:10px;padding:10px 12px;font-size:14px;line-height:1.45;display:flex;align-items:flex-start;gap:10px;font-weight:400;cursor:pointer}#vpub .vfoot .vaviso input{width:18px;height:18px;min-width:18px;margin:1px 0 0;padding:0;flex:none;accent-color:#c4301b}#vpub .vfoot .btn{align-self:center;width:auto;margin:0;white-space:nowrap}#vpub .vfoot [data-logact=privacidade]{grid-area:privacy;justify-self:start}#vpub .vfoot [type=submit]{grid-area:submit;justify-self:end}@media(max-width:700px){#vpub .vfoot{grid-template-columns:1fr;grid-template-areas:"aviso" "consent" "privacy" "submit"}#vpub .vfoot .btn{width:100%;white-space:normal;justify-self:stretch}}.vpub h2{font-family:Bevan,Georgia,serif;font-weight:400;color:#2d2e5f;font-size:1.6rem}.vpub .vph{text-align:center}.vpub .vintro{line-height:1.5;margin-bottom:18px}.vpub .vintro h3,.vpub .vintro h4{margin:12px 0 8px}.vpub .vintro p{margin:0 0 10px}.vpub .vintro ul{padding-inline-start:1.3em;margin:0}.vpub .vintro li+li{margin-top:8px}.vpub .vintro a{overflow-wrap:anywhere}.vpcal{min-width:0}.vpcal-nav{display:flex;justify-content:space-between;align-items:center;gap:6px;text-align:center}.vpcal-nav .btn{margin:0;padding:6px 10px}.vpcal-days{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:3px;margin:8px 0;text-align:center;font-size:12px}.vpcal-days button{background:#fff;color:#2d2e5f;border:1px solid #b9b8ca;border-radius:6px;padding:0;min-height:40px;font:inherit;font-size:14px;font-weight:700;cursor:pointer}.vpcal-days button:disabled{background:#eee;color:#6b6b6b;text-decoration:line-through;cursor:default}.vpcal-days button[aria-pressed=true]{background:#2d2e5f;color:#fff}.vpcal-days button:focus-visible{outline:2px solid #c4301b;outline-offset:1px}.vpub .vbusaviso{margin:0;padding:10px 12px;border-radius:10px;background:#fff3cd;border:1.5px solid #e0a800;color:#5c4400;font-size:14px;line-height:1.4}[data-logmsg]{white-space:pre-wrap}.endrow{display:flex;gap:8px;align-items:end}.endrow label{flex:1}.endrow-manual{display:grid;grid-template-columns:minmax(0,2.1fr) minmax(0,1fr) minmax(0,.8fr) auto;margin-top:6px}.endrow-manual label{min-width:0}@media(max-width:600px){.endrow-manual{grid-template-columns:minmax(0,1fr) minmax(0,.8fr) auto}.endrow-manual label:first-child{grid-column:1/-1}}.endrow .btn{flex:none}.logmap{margin-top:8px;border:1.5px solid #d4d4e0;border-radius:10px;overflow:hidden;background:#eef0f6}.logmap iframe{display:block;width:100%;height:220px;border:0}#logvisitas .it{align-items:end}#logcal .cg{min-width:0}#logcal .logchip{display:block;width:100%;margin-top:2px;padding:1px 4px;border-radius:4px;font:700 11px Nunito,sans-serif;line-height:1.2;text-align:left;white-space:normal;cursor:pointer}#logcal .logsol{background:#fff;color:#8a5a00;border:1.5px dashed #c48a12}#logcal .logfeito{background:#f6e4e4;color:#7a3030;border:1.5px solid #e4c4c4}#logcal .logchip.logbus{background:#d7f3ea;color:#0c6b5a;border:1.5px solid #9ed9c8;display:flex;flex-direction:column;align-items:flex-start;gap:1px;white-space:normal;text-align:left}#logcal .logchip.logbus.logsol{border-style:dashed}#logcal .logchip b{display:block;font-size:9px;letter-spacing:.02em;text-transform:uppercase}#logcal .logscroll{overflow:auto;max-width:100%;max-height:min(78vh,calc(100dvh - 7rem));overscroll-behavior:contain}#logcal .loggrade{border-collapse:separate;border-spacing:0;border-left:1px solid #ead9a4;min-width:1100px;font-size:12.5px}#logcal .loggrade th{position:sticky;top:0;z-index:3;background:#2d2e5f;color:#fff;font-weight:700;text-align:left;padding:6px 8px;white-space:nowrap;box-shadow:0 1px 0 #2d2e5f}#logcal .loggrade th:first-child{box-shadow:-1px 0 0 #2d2e5f,0 1px 0 #2d2e5f}#logcal .loggrade td{border-right:1px solid #ead9a4;border-bottom:1px solid #ead9a4;padding:6px 8px;vertical-align:top;background:#fff}#logcal .loggrade tbody tr:first-child td{border-top:1px solid #ead9a4}#logcal .loggrade tbody tr.logrow{cursor:pointer}#logcal .loggrade tbody tr.logrow:hover td{background:#fdf1d0}#logcal .loggrade td.mes{writing-mode:vertical-rl;transform:rotate(180deg);font-weight:800;text-align:center;background:#f6e4e4;letter-spacing:.04em}#logcal .loggrade tr.bus td{background:#e5f6f0}#logcal .loggrade td.qtd{text-align:center;font-weight:800}#logcal .sttag{display:inline-block;padding:1px 8px;border-radius:999px;font-size:11.5px;font-weight:800}#logcal .loglink{background:none;border:0;padding:0;color:#2d2e5f;font-weight:800;text-decoration:underline;cursor:pointer;font:inherit;text-align:left}#logcal .bustit{display:block;font-size:10px;font-weight:800;color:#0c6b5a;margin-top:2px}#logcal .loggrade tr.bus td.mes{background:#f6e4e4;color:#2d2e5f}html.sovis nav,html.sovis #authbtn,html.sovis .vsel{display:none!important}html.sovis [data-hhome]{cursor:default}#logdev>summary{display:block;cursor:pointer;background:#2d2e5f;color:#fff;border-radius:10px;padding:10px 14px;list-style:none;font-weight:800}#logdev>summary::-webkit-details-marker{display:none}#logdev>summary::before{content:"▸ "}#logdev[open]>summary::before{content:"▾ "}#logdev[open]>summary{margin-bottom:12px}#logdev:not([open])>:not(summary){display:none}#logmail{grid-template-columns:1fr}#logmail .btn{justify-self:start;width:auto}h2.logsec{margin:8px 2px 12px;font-size:1.55rem;line-height:1.2}.vconf{display:block;border:2.5px solid #2d2e5f;border-left:10px solid #ebb819;border-radius:12px;background:#fff;padding:12px 16px;margin:12px 0}.vconf-l{display:block;font:800 12px Nunito,sans-serif;letter-spacing:.06em;text-transform:uppercase;color:#c4301b;margin-bottom:4px}.vconf-t{display:block;font:800 1.35rem Nunito,sans-serif;color:#2d2e5f;line-height:1.25}.vconf-s{display:block;font:700 .95rem Nunito,sans-serif;color:#4a4b63;margin-top:4px}.logcomp{width:100%;max-width:420px;border:2px solid #2d2e5f;border-radius:12px;display:block;margin:8px 0}.btn.vcomp{width:100%;font-size:1.1rem;padding:14px 18px}.vbus{display:grid;gap:8px;margin-top:6px}.vbus-r{display:flex;gap:12px;align-items:baseline}.vbus-t{font:800 1.2rem Nunito,sans-serif;color:#2d2e5f;min-width:62px;flex:none}#logcal .confok{color:#0c6b5a;font-weight:800}#logcal .conffalta{margin:0;padding-left:16px;color:#9a3d12;font-weight:700;font-size:12px}#logcal .conffalta li{margin:0 0 2px}';
    s.textContent += '#logcal .logchip-choque{box-shadow:inset 0 0 0 2px #a4221a}#logcal .log-choque{display:block;width:fit-content;max-width:100%;margin-top:3px;padding:2px 5px;border:1px solid #9b2a19;border-radius:5px;background:#fff0bd;color:#722018;font-weight:800;font-size:11px;line-height:1.25;white-space:normal;overflow-wrap:anywhere}@media(max-width:600px){#logcal .logchip .log-choque{padding:1px 3px}#logcal .logchip .log-choque-texto{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}}';
    document.head.appendChild(s);
  }

  // Não retém o contato na lista, na ficha comum nem no rascunho. Carrega
  // somente com a ficha aberta; não permite alteração antes da leitura.
  async function carregarAcomp(f, id) {
    var nome = f.elements.acompNome, fone = f.elements.acompFone;
    nome.disabled = fone.disabled = true;
    var aviso = document.createElement('p');
    aviso.className = 'mut'; aviso.textContent = 'Carregando contato do acompanhante…';
    nome.closest('label').before(aviso);
    try {
      var ac = await API.lerAcomp(id);
      if (!f.isConnected) return;
      nome.value = ac?.acompNome || ''; fone.value = ac?.acompFone || '';
      f._acompAnterior = {nome:nome.value, fone:fone.value};
      nome.disabled = fone.disabled = false;
      aviso.remove();
    } catch (e) {
      aviso.textContent = 'Não foi possível carregar o contato do acompanhante. Reabra a ficha para tentar.';
    }
  }
  async function salvarAcomp(id, f) {
    if (!id || !f || !f.elements || !podeAcomp()) return;
    var est = !!(f.elements.estendida && f.elements.estendida.checked);
    var nome = est && f.elements.acompNome ? String(f.elements.acompNome.value || '').trim() : '';
    var fone = est && f.elements.acompFone ? String(f.elements.acompFone.value || '').trim() : '';
    var anterior = (API.agendsup ? API.agendsup() : []).find(function (x) { return x.agendamento === id; });
    if (gestorAg() && f.elements.acompNome?.disabled) return '';
    if (gestorAg() && f._acompAnterior) {
      if (nome === f._acompAnterior.nome && fone === f._acompAnterior.fone) return '';
      anterior = f._acompAnterior;
    }
    if (!nome && !fone && !anterior) return '';
    try {
      await API.salvarAcomp(id, nome, fone);
      return '';
    } catch (e) {
      return 'A visita foi salva, mas o contato do acompanhante não. Confira se o acesso privado já está ativo.';
    }
  }
  window.LOG = {
    fld: fld,
    sync: sync,
    hidratar: hidratar,
    rascunhoEmbarques: rascunhoEmbarques,
    preparar: preparar,
    prepararOcorrencia: prepararOcorrencia,
    salvarAcomp: salvarAcomp,
    linha: linha,
    painelCard: painelCard,
    calendarioHtml: calendarioHtml,
    pintarCal: pintarCal,
    areaDev: areaDev,
    bootPublico: bootPublico,
    ligar: function (o) { API = o || {}; },
    cfgChegou: function () {
      var f = document.getElementById('logcfg');
      var c = cfgAtual();
      if (f && f.dataset.user !== '1' && c.salvo) {
        if (document.activeElement !== f.enderecoSesc) f.enderecoSesc.value = c.enderecoSesc;
        if (document.activeElement !== f.horarios) f.horarios.value = c.horarios.join('\n');
        f.durPadrao.value = c.durPadrao;
        f.durMin.value = c.durMin;
        f.margem.value = c.margem;
        f.lotacao.value = c.lotacao;
      }
      document.querySelectorAll('form').forEach(sync);
      var dia = document.querySelector('#logdia [name=data]');
      if (dia && dia.value) desenhaDia(dia.value);
      var mesEl = document.querySelector('#logmes [name=mes]');
      if (mesEl && mesEl.value) desenhaMes(mesEl.value);
      pintarCal();
      carregarAviso();
      carregarAvisoInterno();
      var pub = document.getElementById('vpub');
      if (pub && pub.elements.data && pub.elements.data.value) abrirDia(pub);
    }
  };
})();

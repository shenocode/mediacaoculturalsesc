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
      salvo: !!(raw.horarios || raw.enderecoSesc || raw.grades)
    };
  }
  function listaDia(dia) {
    var c = cfgAtual();
    if (dia && c.grades[dia] && c.grades[dia].length) return c.grades[dia].slice();
    return c.horarios.slice();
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
    d.embOrigem = '';
    d.embSesc = '';
    d.embarques = [];
    return '';
  }
  function supervision() { return !!(window.__logEd && window.__logEd()); }
  function gestorAg() { return !!window.__logGestorAg?.(); }
  function podeAcomp() { return supervision() || gestorAg(); }

  function rowEnd(valor) {
    return '<div class=endrow><label>Endereço de embarque<input name=end value="' + esc(valor || '') + '" placeholder="Rua, número, bairro, cidade" autocomplete=street-address></label><button type=button class="btn g" data-logact=tirar-end aria-label="Tirar endereço">✕</button></div>';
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
      return;
    }
    wrap.hidden = false;
    var q = ends[0] + (/,?\s*brasil$/i.test(ends[0]) ? '' : ', Brasil');
    var src = 'https://maps.google.com/maps?q=' + encodeURIComponent(q) + '&hl=pt-BR&z=16&output=embed';
    if (iframe.dataset.q !== q) {
      iframe.dataset.q = q;
      iframe.src = src;
    }
  }
  function fld(k, l, t, v) {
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
    return '<label>Horário da visita no Sesc<input name=hora type=time step=60 data-slot data-atual="' + esc(atual) + '" value="' + esc(atual) + '" list="' + id + '"><datalist id="' + id + '"></datalist></label><p class=mut data-slothint>Sugestões da grade do dia; você também pode digitar outro horário (ex.: 15:30).</p><p data-conflito hidden style="margin:6px 0 0;padding:8px 10px;border-radius:8px;background:#fff3cd;border:1px solid #e0a800;color:#5c4400;font-size:13px"></p>';
  }
  function endsHtml(v) {
    var list = Array.isArray(v) ? v.filter(Boolean) : [];
    if (!list.length) list = [''];
    var varios = list.length > 1;
    return '<div class=medw data-tr data-ends hidden><label class=chk><input type=checkbox name=varios' + (varios ? ' checked' : '') + '> Embarque em mais de um endereço, antes de ir ao Sesc</label><div data-endlist>' + list.map(rowEnd).join('') + '</div><p data-maiswrap' + (varios ? '' : ' hidden') + '><button type=button class="btn g" data-logact=mais-end>Incluir outro endereço</button></p><p class=mut data-maiswrap' + (varios ? '' : ' hidden') + '>A conta soma uma margem em cada trecho, para imprevisto.</p>' + mapHtml() + '</div>';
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
    return '<div class=medw data-estbox><label class=chk style="border-bottom:0"><input type=checkbox name=estendida' + (v === true || v === 'on' ? ' checked' : '') + '> <b>Permanência estendida no Sesc</b></label><p class=mut style="margin-top:0">O grupo fica para outras atividades depois da mediação; a saída do Sesc para a volta é definida depois, sem bloquear o dia para outros grupos.</p>' + det + '</div>';
  }
  function sugerirFimProprio(f) {
    if (!f || !f.elements || !f.elements.fim || !f.elements.hora) return;
    var on = f.elements.transporte && f.elements.transporte.value === 'Ônibus do Sesc';
    if (on) return;
    if (f.elements.fim.dataset.user === '1') return;
    if (f.elements.fim.value && f.elements.fim.dataset.auto !== '1') return;
    var fim = maisMin(f.elements.hora.value, cfgAtual().durPadrao);
    if (!fim) return;
    f.elements.fim.value = fim;
    f.elements.fim.dataset.auto = '1';
  }
  function sync(f) {
    if (!f || !f.elements) return;
    var sel = f.elements.hora;
    if (sel && sel.dataset && sel.dataset.slot != null) {
      var dia = f.elements.data ? f.elements.data.value : '';
      var atual = sel.value || sel.dataset.atual || '';
      var vid = f.dataset.vid || '';
      var horas = listaDia(dia);
      if (atual && horas.indexOf(atual) < 0) horas.push(atual);
      var visitas = (API.visitas ? API.visitas() : []).filter(function (v) { return v.data === dia && OCUPA[v.status || 'Agendado']; });
      var dur = cfgAtual().durPadrao;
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
          aviso.textContent = 'Atenção: este horário encavala com ' + conf.map(function (v) { return 'a visita das ' + (v.hora || '?') + (v.escola ? ' (' + v.escola + ')' : ''); }).join(' e ') + '. Cada visita precisa de ' + dur + ' min sem cruzar outra. Você pode salvar mesmo assim.';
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
  }
  // Atalho da supervisão para abrir a conversa com o contato da escola.
  // Só abre a conversa; não envia nada. Some quando o número é fixo.
  function zapEscola(f) {
    if (!f || f.id === 'vpub' || !f.elements || !f.elements.contato) return;
    var cz = f.elements.contato;
    var za = f.querySelector('[data-zapesc]');
    if (!za) {
      // O atalho fica colado no campo de telefone, dentro do próprio rótulo.
      za = document.createElement('a');
      za.className = 'btn g';
      za.dataset.zapesc = '1';
      za.target = '_blank';
      za.rel = 'noopener';
      za.style.marginTop = '6px';
      cz.insertAdjacentElement('afterend', za);
    }
    var tipo = f.elements.contatoTipo ? f.elements.contatoTipo.value : 'WhatsApp';
    var digs = String(cz.value || '').replace(/\D/g, '');
    if (/^fixo/i.test(tipo)) {
      za.removeAttribute('href');
      za.textContent = 'Número fixo, sem WhatsApp';
      za.style.opacity = '.55';
      za.style.pointerEvents = 'none';
    } else if (digs.length >= 10) {
      za.href = 'https://wa.me/' + (digs.length <= 11 ? '55' + digs : digs);
      za.textContent = 'Abrir WhatsApp da escola';
      za.style.opacity = '';
      za.style.pointerEvents = '';
    } else {
      za.removeAttribute('href');
      za.textContent = 'Abrir WhatsApp da escola (preencha o telefone)';
      za.style.opacity = '.55';
      za.style.pointerEvents = 'none';
    }
  }
  function hidratar(f, rec) {
    if (!f) return;
    rec = rec || {};
    if (rec.id) f.dataset.vid = rec.id;
    var list = f.querySelector('[data-endlist]');
    if (list && Array.isArray(rec.enderecos) && rec.enderecos.length) {
      list.innerHTML = rec.enderecos.map(rowEnd).join('');
      if (f.elements.varios) f.elements.varios.checked = rec.enderecos.length > 1;
    }
    if (f.elements.fim && rec.fim) f.elements.fim.value = rec.fim;
    if (f.elements.embOrigem && rec.embOrigem) f.elements.embOrigem.value = rec.embOrigem;
    if (f.elements.embSesc && rec.embSesc) f.elements.embSesc.value = rec.embSesc;
    if (f.elements.logmanual) f.elements.logmanual.checked = !!rec.logisticaManual;
    if (f.elements.hora && rec.hora) f.elements.hora.dataset.atual = rec.hora;
    if (f.elements.estendida) f.elements.estendida.checked = !!rec.estendida;
    if (f.elements.voltaLimite) f.elements.voltaLimite.value = rec.voltaLimite || '';
    var ac = rec.id && API.agendsup ? (API.agendsup() || []).find(function (x) { return x.agendamento === rec.id; }) : null;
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
    return Array.prototype.map.call(f.querySelectorAll('[name=end]'), function (el) { return el.value.trim(); }).filter(Boolean).slice(0, 4);
  }
  function prever(f) {
    if (!f || f.id === 'logcfg' || f.id === 'logdia' || f.id === 'logkey' || f.id === 'logmail' || f.id === 'logresend') return;
    clearTimeout(timers.get(f));
    timers.set(f, setTimeout(function () { preview(f); }, 450));
  }
  async function preview(f) {
    if (!f.elements || !f.elements.transporte || f.elements.transporte.value !== 'Ônibus do Sesc') return;
    var dia = f.elements.data && f.elements.data.value;
    var hora = f.elements.hora && f.elements.hora.value;
    var enderecos = endsDe(f);
    if (!dia || !hora || !enderecos.length || !window.painelLogistica) return;
    var box0 = f.querySelector('[data-logmsg]');
    if (box0 && !(f.elements.embOrigem && f.elements.embOrigem.value)) box0.textContent = 'Calculando o embarque, a volta e o fim da mediação…';
    try {
      var est = !!(f.elements.estendida && f.elements.estendida.checked);
      var r = await window.painelLogistica({
        acao: 'calcular', data: dia, hora: hora, enderecos: enderecos,
        alunos: f.elements.alunos ? f.elements.alunos.value : '',
        transporte: 'Ônibus do Sesc', ignoreId: f.dataset.vid || '', horarioLivre: horarioLivre(),
        estendida: est,
        voltaLimite: est && f.elements.voltaLimite ? f.elements.voltaLimite.value || '' : '',
        saidaSesc: est && f.elements.embSesc ? f.elements.embSesc.value || '' : ''
      });
      r.estendida = est;
      pintar(f, r, hora);
    } catch (e) {
      var box = f.querySelector('[data-logmsg]');
      if (box) box.textContent = 'Não consegui calcular o trajeto agora. A supervisão pode confirmar o embarque.';
    }
  }
  async function preparar(d, f) {
    if (!f) return '';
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
    if (!bus) {
      d.embOrigem = '';
      d.embSesc = '';
      var fimProprio = f.elements.fim && f.elements.fim.value;
      if (!fimProprio && d.hora) fimProprio = maisMin(d.hora, cfgAtual().durPadrao);
      if (fimProprio) d.fim = fimProprio;
      return '';
    }
    if (!ends.length) return 'No ônibus do Sesc, informe o endereço de embarque';
    var manual = !est && !!(f.elements.logmanual && f.elements.logmanual.checked);
    if (manual) {
      d.logisticaManual = true;
      d.embOrigem = f.elements.embOrigem ? f.elements.embOrigem.value : '';
      d.embSesc = f.elements.embSesc ? f.elements.embSesc.value : '';
      d.fim = (f.elements.fim && f.elements.fim.value) || d.embSesc;
      d.embarques = [{ endereco: ends[0], hora: d.embOrigem }];
      d.busLivreHora = d.embSesc;
      d.busLivreEndereco = ends[0];
      if (horarioLivre() && (!d.embOrigem || !d.embSesc)) { d.logisticaManual = false; return semBloqueio(d, 'Horário definido pela supervisão, embarque a confirmar.'); }
      if (!d.embOrigem || !d.embSesc) return 'Informe o embarque e a volta, ou desmarque o ajuste manual para o sistema calcular.';
      if (d.hora && d.fim && d.fim <= d.hora) return 'O fim da mediação precisa ser depois do início';
      return '';
    }
    // Visita já existente e sem mudança de dia, horário, endereço ou nº de alunos (ex.: só observações):
    // mantém o embarque e o fim já gravados. Recalcular aqui batia em outra visita no mesmo
    // horário e bloqueava o salvamento com "horário já reservado".
    var vidAtual = f.dataset.vid || '';
    var antes = vidAtual ? (API.visitas ? API.visitas() : []).find(function (x) { return x.id === vidAtual; }) : null;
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
    var r;
    try {
      r = await window.painelLogistica({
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
  function gradeHtml(visitas) {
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
        rows += '<td><button type=button class=loglink data-bk="' + esc(v.id) + '">' + esc(v.escola || 'Grupo') + '</button>' + (bus ? '<span class=bustit>Com ônibus do Sesc</span>' : '') + '</td>';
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
  function gerarPdfItinerario() {
    var visitas = visitasMes().filter(ehOnibus);
    if (!visitas.length) return avisar('N\u00e3o h\u00e1 visitas com \u00f4nibus do Sesc neste m\u00eas.');
    var nome = mesCal.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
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
    var doc = '<!doctype html><html lang=pt-BR><head><meta charset=utf-8><title>Itiner\u00e1rio do \u00f4nibus \u2014 ' + esc(nome) + '</title>'
      + '<style>'
      + 'body{font-family:Arial,Helvetica,sans-serif;color:#1d1d1d;font-size:12.5pt;margin:0;padding:24px}'
      + 'h1{font-size:19pt;margin:0 0 4px}'
      + '.sub{font-size:12pt;color:#444;margin:0 0 18px}'
      + 'table{border-collapse:collapse;width:100%;margin:0 0 20px}'
      + 'th{background:#eee;text-align:left;font-size:11.5pt}'
      + 'th,td{border:1px solid #999;padding:7px 9px;vertical-align:top;font-size:11.5pt;line-height:1.35}'
      + 'h2{font-size:14pt;margin:0 0 8px}'
      + 'ul{margin:0 0 16px;padding-left:22px}li{margin:0 0 6px;line-height:1.4}'
      + '.foot{font-size:10.5pt;color:#555}'
      + '@page{margin:14mm}'
      + '</style></head><body>'
      + '<h1>Itiner\u00e1rio do \u00f4nibus</h1>'
      + '<p class=sub>Media\u00e7\u00e3o Cultural na exposi\u00e7\u00e3o Letras &amp; Filetes \u2014 Sesc Piracicaba \u00b7 ' + esc(nome) + '</p>'
      + '<table><thead><tr><th>Dia</th><th>Embarque na origem</th><th>Visita no Sesc</th><th>Sa\u00edda do Sesc</th><th>Passageiros</th><th>Institui\u00e7\u00e3o</th><th>Contato</th><th>Status</th></tr></thead><tbody>' + rows + '</tbody></table>'
      + '<h2>Orienta\u00e7\u00f5es</h2><ul>'
      + '<li>Antes de cada data, a equipe confirma os dados do motorista (nome e telefone) e os endere\u00e7os de embarque.</li>'
      + '<li>Ajustes de trajeto, hor\u00e1rio ou endere\u00e7o devem ser alinhados antes pelo e-mail <b>agendamentoexposicao.piracicaba@sescsp.org.br</b>.</li>'
      + '</ul>'
      + '<p class=foot>Gerado em ' + esc(hoje) + ' pelo painel de agendamentos.</p>'
      + '</body></html>';
    var w = window.open('', '_blank');
    if (!w) return avisar('O navegador bloqueou a janela do PDF. Libere pop-ups para este site.');
    w.document.write(doc);
    w.document.close();
    w.focus();
    setTimeout(function () { w.print(); }, 300);
  }
  function calendarioHtml() {
    var y = mesCal.getFullYear(), m = mesCal.getMonth();
    var first = (new Date(y, m, 1).getDay() + 6) % 7;
    var n = new Date(y, m + 1, 0).getDate();
    var hoje = diaChave(new Date().getFullYear(), new Date().getMonth(), new Date().getDate());
    var visitas = visitasMes();
    var sol = visitas.filter(function (v) { return v.status === 'Solicitado'; }).length;
    var marcadas = visitas.length - sol;
    var nome = mesCal.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
    var cells = '';
    var i;
    for (i = 0; i < first; i++) cells += '<div class="cd off"></div>';
    for (var d = 1; d <= n; d++) {
      var k = diaChave(y, m, d);
      var chips = visitas.filter(function (v) { return v.data === k; }).map(function (v) {
        var pedido = v.status === 'Solicitado', bus = ehOnibus(v);
        var cs = corStatus(v.status || 'Agendado');
        return '<button type=button class="logchip" style="background:' + cs[0] + ';color:' + cs[1] + ';border:1.5px ' + (cs[3] ? 'dashed' : 'solid') + ' ' + cs[2] + '" data-bk="' + esc(v.id) + '">' + (bus ? '<b>Com ônibus do Sesc</b>' : '') + esc((v.hora ? v.hora + ' ' : '') + (v.escola || 'Grupo')) + '</button>';
      }).join('');
      cells += '<div class="cd' + (k === hoje ? ' today' : '') + '" data-agd="' + k + '" title="Clique para agendar neste dia"><b>' + d + '</b>' + chips + '</div>';
    }
    var corpo = visaoDetalhe
      ? gradeHtml(visitas)
      : '<div class=cw><div class=cg>' + ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'].map(function (x) { return '<div class=ch0>' + x + '</div>'; }).join('') + cells + '</div></div>';
    return '<section class="card" id=logcal><h3>Calendário das solicitações</h3><p class=d>Clique num dia para abrir o agendamento já com essa data. Clique numa visita para abrir a ficha dela. A cor mostra o status: âmbar tracejado é pedido em análise (já reserva o horário), verde é agendado, cinza é realizado e vermelho é cancelado. A etiqueta em destaque marca visita com ônibus do Sesc. A visão detalhada lista os dados do mês, no formato da planilha de ônibus.</p><div class=calbar><button type=button class="btn mn" data-logact=cal-mes data-dir=-1 aria-label="Mês anterior" title="Mês anterior">←</button><b>' + esc(nome) + '</b><button type=button class="btn mn" data-logact=cal-mes data-dir=1 aria-label="Próximo mês" title="Próximo mês">→</button><button type=button class="btn g" data-logact=cal-visao>' + (visaoDetalhe ? 'Voltar ao calendário' : 'Visão detalhada') + '</button>' + (visaoDetalhe ? '<button type=button class="btn g" data-logact=cal-onibus>' + (soOnibus ? 'Ver todas as visitas' : 'Ver itinerário do ônibus') + '</button><button type=button class="btn g" data-logact=cal-pdf>Gerar PDF do itinerário</button>' : '') + '<a class="btn g" href="' + esc(location.origin + '/grupos') + '" target=_blank rel=noopener>Ver formulário de agendamento</a><span class=sharewrap><button type=button class="btn g" data-logact=compartilhar aria-expanded=false>Compartilhar link do formulário</button><span class=sharemenu hidden><button type=button class="btn g" data-logact=copiar>Copiar link</button><a class="btn g" data-sharewa target=_blank rel=noopener href="https://wa.me/?text=' + encodeURIComponent('Agende a visita do seu grupo na exposição Letras & Filetes (Sesc Piracicaba): ' + location.origin + '/grupos') + '">Compartilhar pelo WhatsApp</a></span></span></div><p class=mut>' + sol + (sol === 1 ? ' solicitação' : ' solicitações') + ' · ' + marcadas + (marcadas === 1 ? ' já programada.' : ' já programadas.') + '</p>' + corpo + '</section>';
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
    queueMicrotask(carregarAviso);
    return '<h2 class=logsec>Gestão dos agendamentos</h2>' + calendarioHtml() + '<h2 class=logsec>Configurações do sistema de agendamento</h2><section class="card" id=logcard><h3>Ônibus e horários de visita</h3><p class=d>A lista vale em todos os dias. A grade de uma data, quando existir, substitui a lista só naquele dia. O link público só oferece horários livres: cada visita precisa caber inteira sem cruzar outra reserva, do início ao fim real dela (pode encostar: uma termina 14:30, a outra começa 14:30). A supervisão consegue agendar em horário ocupado, com aviso de conflito em destaque. O link público não mostra equipe, status nem pós-visita.</p><form id=logcfg><label>Endereço do Sesc<input name=enderecoSesc value="' + esc(c.enderecoSesc) + '" placeholder="Rua, número, bairro, Piracicaba"></label><label>Horários da visita (um por linha)<textarea name=horarios rows=4>' + esc(c.horarios.join('\n')) + '</textarea></label><label>Duração padrão da mediação (min)<input name=durPadrao type=number min=20 max=240 value="' + c.durPadrao + '"></label><label>Duração mínima (min)<input name=durMin type=number min=15 max=240 value="' + c.durMin + '"></label><label>Margem por trecho (min)<input name=margem type=number min=0 max=60 value="' + c.margem + '"></label><label>Lotação do ônibus<input name=lotacao type=number min=1 max=80 value="' + c.lotacao + '"></label><button class=btn>Salvar lista geral</button></form><h3 style="margin-top:16px">Grade de um dia</h3><p class=d>Muda os horários de mediação só na data escolhida. Com Repetir semanalmente e uma data em Até, a mesma grade vale para toda semana nesse dia da semana, da data escolhida até o fim. Uma visita já reservada não muda sozinha: use Mover para recalcular o embarque e a volta dela.</p><form id=logdia><label>Data<input name=data type=date></label><label>Horários deste dia (um por linha)<textarea name=horarios rows=4></textarea></label><label class=chk><input type=checkbox name=repSem> Repetir semanalmente</label><label>Até<input name=repAte type=date></label><p class=mut data-rephint hidden></p><button class=btn data-repsave>Salvar este dia</button> <button type=button class="btn g" data-logact=limpar-dia data-repclear>Usar a lista geral neste dia</button></form><div id=logvisitas></div></section>';
  }
  function cfgBody(extra) {
    var c = cfgAtual();
    var body = {
      enderecoSesc: c.enderecoSesc,
      horarios: c.horarios.slice(),
      durPadrao: c.durPadrao,
      durMin: c.durMin,
      margem: c.margem,
      lotacao: c.lotacao,
      grades: Object.assign({}, c.grades)
    };
    return Object.assign(body, extra || {});
  }
  async function gravarCfg(body) {
    if (!API.db) return avisar('Abra o painel de novo para salvar.');
    await API.db().collection('config').doc('logistica').set(body);
    if (API.draw) API.draw();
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
    if (f.elements.horarios && document.activeElement !== f.elements.horarios) f.elements.horarios.value = horas.join('\n');
    if (!dia) { box.innerHTML = ''; return; }
    var lista = visitasDia(dia);
    if (!lista.length) { box.innerHTML = '<p class=mut>Nenhuma visita neste dia.</p>'; return; }
    var op = horas.slice();
    box.innerHTML = lista.map(function (v) {
      var opts = op.indexOf(v.hora) < 0 ? [v.hora].concat(op) : op.slice();
      var lid = 'mv-' + String(v.id || '').replace(/[^a-zA-Z0-9_-]/g, '') + '-' + Math.random().toString(36).slice(2, 6);
      return '<div class=it><div><b>' + esc(v.escola || 'Grupo') + '</b> <span class=tag>' + esc(v.status || '') + '</span><div class=mut>' + esc(v.transporte || '') + (v.logisticaManual ? ' · horário ajustado à mão' : '') + '</div></div><label>Início da mediação<input type=time step=60 data-movsel="' + esc(v.id) + '" value="' + esc(v.hora || '') + '" list="' + lid + '"><datalist id="' + lid + '">' + opts.map(function (h) { return '<option value="' + esc(h) + '">'; }).join('') + '</datalist></label><button type=button class="btn g" data-logact=mover data-id="' + esc(v.id) + '">Mover</button></div>';
    }).join('');
  }
  async function mover(id) {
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
    return '<section class="card vpub"><h2>Pedir uma visita</h2><p class=d>Mediação cultural · Sesc Piracicaba. Se o grupo vier no ônibus do Sesc, informe logo o endereço de embarque: a lista já mostra só os horários que o ônibus consegue cumprir. Depois escolha a data e o horário da visita. A supervisão analisa o pedido e confirma a visita.</p><form id=vpub novalidate><label>Escola ou grupo<input name=escola required autocomplete=organization></label><label>Transporte<select name=transporte><option>Transporte próprio</option><option>Ônibus do Sesc</option></select></label><div class=medw data-tr data-ends hidden><label class=chk><input type=checkbox name=varios> Embarque em mais de um endereço, antes de ir ao Sesc</label><div data-endlist>' + rowEnd('') + '</div><p data-maiswrap hidden><button type=button class="btn g" data-logact=mais-end>Incluir outro endereço</button></p><p class=mut data-maiswrap hidden>A conta soma uma margem em cada trecho, para imprevisto.</p>' + mapHtml() + '</div><div class=medw data-tr hidden data-logres><b class=mlb>Horários do ônibus</b><div class=mut data-logmsg>Ao pedir o ônibus, informe o endereço. O embarque na origem e no destino aparecem aqui.</div></div><div class=medw data-estwrap><label class=chk style="border-bottom:0"><input type=checkbox name=estendida> <b>Permanência estendida no Sesc</b></label><p class=mut style="margin-top:0">O grupo fica para outras atividades depois da mediação.</p><div data-estdet hidden><label data-tr hidden>Até que horas o grupo precisa chegar de volta à origem?<input name=voltaLimite type=time></label><p class=mut>A mediação fica com a duração normal. A supervisão confere o ônibus e confirma a saída do Sesc depois: pedir a extensão não bloqueia o resto do dia para outros grupos.</p></div></div><label>Data<input name=data type=date required></label><label>Horário da visita no Sesc<select name=hora required><option value="">Escolha a data primeiro</option></select></label><p class=mut data-onibushint hidden>Mostrando só os horários que o ônibus consegue cumprir neste dia, já com o trajeto do endereço informado.</p><label>Nº de pessoas<input name=alunos type=number min=1 max=500></label><label>Tipo de instituição<select name=tipo>' + TIPOS.map(function (t) { return '<option>' + esc(t) + '</option>'; }).join('') + '</select></label><label>Faixa etária / ano ou série<input name=serie></label><label>Responsável pelo grupo<input name=resp autocomplete=name></label><div class=medw data-zapwrap><b class=mlb>Telefone para combinarmos os detalhes da visita</b><label>WhatsApp ou telefone<input name=contato type=tel autocomplete=tel required inputmode=tel></label><label>Este número é…<select name=contatoTipo><option>WhatsApp</option><option>Fixo (sem WhatsApp)</option></select></label><p class=mut>Se o número tiver WhatsApp, é por ele que a supervisão conversa com você sobre os detalhes e possíveis ajustes da visita.</p></div><label>E-mail<input name=email type=email autocomplete=email required></label><label>Pessoas com deficiência (quantas e qual)<input name=pcd></label><label>Observações da visita<textarea name=obs rows=3 placeholder="Acessibilidade, interesses, temas"></textarea></label><div class=vfoot><label class=chk><input type=checkbox name=lgpd> Li a política de privacidade e autorizo o uso desses dados para analisar e agendar a visita.</label><button type=button class="btn g" data-logact=privacidade>Política de privacidade — LGPD</button><button class=btn type=submit>Enviar solicitação</button></div></form></section>';
  }
  function bootPublico() {
    var hold = document.getElementById('visita-pub');
    if (!hold) return;
    if (!document.getElementById('vpub')) hold.innerHTML = publico();
    sync(document.getElementById('vpub'));
  }
  function preencherSelPublico(f, horas, msgVazio) {
    var sel = f.elements.hora;
    var atual = sel.value;
    if (!horas.length) {
      sel.innerHTML = '<option value="">' + esc(msgVazio) + '</option>';
      return;
    }
    sel.innerHTML = '<option value="">Selecione…</option>' + horas.map(function (hora) {
      return '<option value="' + esc(hora) + '"' + (hora === atual ? ' selected' : '') + '>' + esc(hora) + '</option>';
    }).join('');
    if (atual && horas.indexOf(atual) >= 0) sel.value = atual;
    else if (atual) sel.value = '';
  }
  async function abrirDia(f) {
    if (!f || !f.elements || !f.elements.data || !f.elements.hora) return;
    var dia = f.elements.data.value;
    var sel = f.elements.hora;
    if (!dia) { sel.innerHTML = '<option value="">Escolha a data primeiro</option>'; f._livres = null; return; }
    var horas = listaDia(dia).map(function (h) { return { hora: h, ocupado: false }; });
    f._extAtiva = false;
    if (window.painelLogistica) {
      try {
        var r = await window.painelLogistica({ acao: 'abrir', data: dia });
        f._extAtiva = !!(r && r.permanenciaEstendida === true && f.elements.data.value === dia);
        if (r && Array.isArray(r.horarios) && r.horarios.length) horas = r.horarios;
      } catch (e) {}
    }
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
    var livres = f._livres;
    if (!livres) return;
    var hint = f.querySelector('[data-onibushint]');
    var on = f.elements.transporte && f.elements.transporte.value === 'Ônibus do Sesc';
    var ends = endsDe(f);
    var dia = f.elements.data ? f.elements.data.value : '';
    if (!on || !ends.length || !dia || !window.painelLogistica) {
      preencherSelPublico(f, livres, 'Não há horário disponível neste dia');
      if (hint) hint.hidden = true;
      return;
    }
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
      if (!f.isConnected) return;
      var v = (r && Array.isArray(r.viaveis)) ? r.viaveis.filter(function (h) { return livres.indexOf(h) >= 0; }) : livres;
      f._fok = chave; f._fov = v;
      preencherSelPublico(f, v, 'Sem horário de ônibus viável neste dia; tente outra data ou transporte próprio');
      if (hint) hint.hidden = false;
    } catch (e) {
      sel.innerHTML = anterior;
    }
  }
  function coletarPublico(f) {
    function val(n) { return f.elements[n] ? String(f.elements[n].value || '').trim() : ''; }
    return {
      escola: val('escola'), data: val('data'), hora: val('hora'), alunos: val('alunos'), tipo: val('tipo'),
      serie: val('serie'), resp: val('resp'), contato: val('contato'), email: val('email').toLowerCase(), pcd: val('pcd'), obs: val('obs'),
      transporte: val('transporte') === 'Ônibus do Sesc' ? 'Ônibus do Sesc' : 'Transporte próprio',
      enderecos: endsDe(f),
      estendida: !!(f.elements.estendida && f.elements.estendida.checked),
      voltaLimite: val('voltaLimite'),
      contatoTipo: val('contatoTipo') || 'WhatsApp',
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
    blocos.push({ t: 'Solicitação de visita registrada', f: '800 30px Nunito, sans-serif', c: '#c4301b', gap: 26 });
    blocos.push({ t: d.escola || '', f: '800 34px Nunito, sans-serif', c: '#23243f', gap: 12 });
    blocos.push({ t: diaSemana(d.data) + ', ' + fdBr(d.data), f: '700 28px Nunito, sans-serif', c: '#23243f', gap: 8 });
    blocos.push({ t: 'Visita às ' + (d.hora || '') + (r.fim ? ', até ' + r.fim : ''), f: '800 30px Nunito, sans-serif', c: '#23243f', gap: 14 });
    blocos.push({ t: d.transporte || '', f: '700 26px Nunito, sans-serif', c: '#23243f', gap: 14 });
    var emb0 = (r.embarques && r.embarques[0]) || (r.embOrigem ? { hora: r.embOrigem, endereco: (d.enderecos || [])[0] || '' } : null);
    if (emb0) {
      blocos.push({ t: 'Embarque na origem às ' + emb0.hora, f: '800 28px Nunito, sans-serif', c: '#2d2e5f', gap: 6 });
      if (emb0.endereco) blocos.push({ t: emb0.endereco, f: '700 24px Nunito, sans-serif', c: '#2d2e5f', gap: 8 });
      (r.embarques || []).slice(1).forEach(function (eb) {
        blocos.push({ t: 'Parada às ' + eb.hora + (eb.endereco ? ' · ' + eb.endereco : ''), f: '700 24px Nunito, sans-serif', c: '#2d2e5f', gap: 6 });
      });
      blocos.push({ t: 'Chegada ao Sesc às ' + (d.hora || ''), f: '700 25px Nunito, sans-serif', c: '#2d2e5f', gap: 6 });
      if (r.fim) blocos.push({ t: 'Mediação até ' + r.fim, f: '700 25px Nunito, sans-serif', c: '#2d2e5f', gap: 6 });
      if (r.embSesc) blocos.push({ t: 'Saída do Sesc para a volta às ' + r.embSesc, f: '800 28px Nunito, sans-serif', c: '#2d2e5f', gap: 12 });
      if (d.estendida) blocos.push({ t: 'Permanência estendida pedida' + (d.voltaLimite ? ' · volta à origem até ' + d.voltaLimite : '') + ' (a supervisão confirma a saída do Sesc)', f: '700 25px Nunito, sans-serif', c: '#6b6c85', gap: 12 });
    } else if (r.pendente && d.transporte === 'Ônibus do Sesc') {
      blocos.push({ t: 'Embarque do ônibus: a supervisão confirma.', f: '700 25px Nunito, sans-serif', c: '#2d2e5f', gap: 12 });
    }
    blocos.push({ t: 'A visita será confirmada pela supervisão da mediação cultural.', f: '800 24px Nunito, sans-serif', c: '#6b6c85', gap: 8 });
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
    var file = new File([blob], 'comprovante-visita-letras-filetes.png', { type: 'image/png' });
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
    var faixaTxt = r.fim ? 'das ' + (d.hora || '') + ' às ' + r.fim : 'às ' + (d.hora || '');
    var resumo = '<div class=vconf><span class=vconf-l>Horário reservado</span><b class=vconf-t>' + esc(diaSemana(d.data) + ', ' + fdBr(d.data)) + '</b><b class=vconf-t>' + esc(faixaTxt) + '</b><span class=vconf-s>' + esc(d.escola || '') + (d.transporte ? ' · ' + esc(d.transporte) : '') + '</span></div>';
    if (d.estendida) resumo += '<p class=mut>⏱ Permanência estendida pedida' + (d.voltaLimite ? ', com volta à origem até ' + esc(d.voltaLimite) : '') + '. A supervisão confere o ônibus e confirma a saída do Sesc; o resto do dia segue livre para outros grupos.</p>';
    var extra = '';
    var embL = (r.embarques && r.embarques.length ? r.embarques : (r.embOrigem ? [{ hora: r.embOrigem, endereco: (d.enderecos || [])[0] || '' }] : []));
    if (embL.length) {
      var linhasBus = embL.map(function (eb, i) {
        return '<div class=vbus-r><b class=vbus-t>' + esc(eb.hora) + '</b><span>' + (i === 0 ? 'O ônibus busca o grupo neste endereço' : 'Parada de embarque') + (eb.endereco ? ' · ' + esc(eb.endereco) : '') + '</span></div>';
      });
      linhasBus.push('<div class=vbus-r><b class=vbus-t>' + esc(d.hora || '') + '</b><span>Chegada ao Sesc e início da visita</span></div>');
      if (r.fim) linhasBus.push('<div class=vbus-r><b class=vbus-t>' + esc(r.fim) + '</b><span>Fim da mediação' + (r.duracao ? ' (' + r.duracao + ' min)' : '') + (r.encurtada ? ', ajustado para o ônibus buscar a próxima visita' : '') + '</span></div>');
      if (r.embSesc) linhasBus.push('<div class=vbus-r><b class=vbus-t>' + esc(r.embSesc) + '</b><span>O ônibus sai do Sesc para a volta</span></div>');
      extra = '<div class=medw><b class=mlb>Horários previstos do ônibus</b><div class=vbus>' + linhasBus.join('') + '</div>' + (r.estimativa ? '<p class=mut>O tempo de rua é uma estimativa.</p>' : '') + '</div>';
    } else if (r.pendente && d.transporte === 'Ônibus do Sesc') {
      extra = '<p>A supervisão ainda vai confirmar o horário de embarque.</p>';
    }
    var img = '';
    try { img = comprovanteVisita(r, d).toDataURL('image/png'); } catch (e) {}
    var comp = img
      ? '<img class=logcomp src="' + img + '" alt="Comprovante da solicitação de visita">' +
        '<p><button type=button class="btn vcomp" data-logact=salvar-comprovante>Baixar comprovante</button></p>' +
        '<p class=mut>No celular, o botão abre a opção de salvar a imagem na galeria. No computador, o arquivo vai para a pasta de downloads. A imagem acima também pode ser salva com um toque longo.</p>'
      : '';
    hold.innerHTML = '<section class="card vpub"><h2>Solicitação enviada</h2>' + resumo + '<p>O horário ficou reservado. A supervisão da mediação cultural analisa o pedido e entra em contato quando a visita for confirmada.</p>' + comp + extra + '<p><button type=button class="btn g" data-logact=outra>Enviar outra solicitação</button></p></section>';
  }
  async function enviarPublico(f) {
    var d = coletarPublico(f);
    if (d.escola.length < 2) return avisar('Informe a escola ou o grupo.');
    if (!d.data) return avisar('Informe a data.');
    if (!d.hora) return avisar('Escolha um horário.');
    if (d.estendida && !f._extAtiva) return avisar('A permanência estendida ainda não está disponível. Use o botão Preciso de ajuda para falar com a supervisão.');
    if (!d.contato) return avisar('Informe um telefone.');
    if (!EMAIL.test(d.email)) return avisar('Informe um e-mail válido.');
    if (!d.lgpd) return avisar('Leia a política de privacidade e marque a autorização.');
    if (d.transporte === 'Ônibus do Sesc' && !d.enderecos.length) return avisar('Informe o endereço de embarque.');
    if (d.estendida && d.transporte === 'Ônibus do Sesc' && !d.voltaLimite) return avisar('Informe até que horas o grupo precisa chegar de volta à origem.');
    var bt = f.querySelector('button[type=submit]');
    if (bt) { bt.disabled = true; bt.textContent = 'Enviando…'; }
    try {
      var r = await window.painelLogistica(Object.assign({ acao: 'enviar' }, d));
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
      if (rede && !d.estendida && window.painelSolicitarVisita) {
        try {
          await window.painelSolicitarVisita(Object.assign({}, d, { logisticaMotivo: 'A supervisão confirma o horário de embarque.' }));
          sucesso({ pendente: true }, d);
          return;
        } catch (e2) {}
      }
      avisar((e && e.message) || 'Não foi possível enviar a solicitação.');
      if (bt) { bt.disabled = false; bt.textContent = 'Enviar solicitação'; }
    }
  }

  function onChange(e) {
    var f = e.target.closest && e.target.closest('form');
    if (!f) return;
    if (f.id === 'logdia' && e.target.name === 'data') { desenhaDia(e.target.value); atualizarRepHint(f); return; }
    if (f.id === 'logdia' && (e.target.name === 'repSem' || e.target.name === 'repAte')) { atualizarRepHint(f); return; }
    if (e.target.name === 'data' && f.id === 'vpub') abrirDia(f);
    if (e.target.name === 'varios' || e.target.name === 'logmanual' || e.target.name === 'data' || e.target.name === 'transporte' || e.target.name === 'estendida' || e.target.name === 'contatoTipo') sync(f);
    if (f.id === 'vpub' && (e.target.name === 'transporte' || e.target.name === 'alunos' || e.target.name === 'estendida' || e.target.name === 'voltaLimite')) filtrarOnibus(f);
    if (e.target.name === 'hora') sugerirFimProprio(f);
    if (['data', 'hora', 'transporte', 'alunos', 'varios', 'estendida', 'voltaLimite', 'embSesc'].indexOf(e.target.name) >= 0) prever(f);
    if (e.target.name === 'logmanual' && !e.target.checked) prever(f);
  }
  function onInput(e) {
    var f = e.target.closest && e.target.closest('form');
    if (!f) return;
    if (f.id === 'logcfg' || f.id === 'logmail') f.dataset.user = '1';
    if (e.target.name === 'fim' && !e.target.readOnly) e.target.dataset.user = '1';
    if (e.target.name === 'hora' && e.target.dataset && e.target.dataset.slot != null) {
      e.target.dataset.atual = e.target.value || '';
      sugerirFimProprio(f);
      prever(f);
    }
    if (e.target.name === 'end') {
      clearTimeout(atualizarMapa._t);
      atualizarMapa._t = setTimeout(function () { atualizarMapa(f); }, 400);
      prever(f);
      filtrarOnibus(f);
    }
  }
  async function onSubmit(e) {
    var f = e.target;
    if (!f || !f.id) return;
    if (f.id === 'vpub') { e.preventDefault(); e.stopPropagation(); return enviarPublico(f); }
    if (f.id === 'logcfg') {
      e.preventDefault(); e.stopPropagation();
      var horarios = parseHoras(f.horarios.value);
      if (!horarios.length) return avisar('Informe ao menos um horário, no formato 09:00.');
      var body = cfgBody({
        enderecoSesc: f.enderecoSesc.value.trim(),
        horarios: horarios,
        durPadrao: num(f.durPadrao.value, 60, 20, 240),
        durMin: num(f.durMin.value, 40, 15, 240),
        margem: num(f.margem.value, 10, 0, 60),
        lotacao: num(f.lotacao.value, 40, 1, 80)
      });
      if (body.durMin > body.durPadrao) return avisar('A duração mínima não pode passar da duração padrão.');
      try { await gravarCfg(body); avisar('Lista de horários salva'); }
      catch (err) { avisar('Não foi possível salvar a lista.'); }
      return;
    }
    if (f.id === 'logdia') {
      e.preventDefault(); e.stopPropagation();
      var dia = f.elements.data.value;
      var hs = parseHoras(f.elements.horarios.value);
      if (!dia) return avisar('Escolha a data.');
      if (!hs.length) return avisar('Informe ao menos um horário neste dia.');
      var atual = cfgBody();
      var datas = [dia];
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
        await gravarCfg(atual);
        var msg = datas.length > 1 ? 'Grade salva em ' + datas.length + ' datas (toda ' + diaSemana(dia) + ', até ' + fdBr(f.elements.repAte.value) + ')' : 'Grade deste dia salva';
        if (foraTotal) msg += '. ' + foraTotal + ' visita(s) já reservada(s) ficaram fora da grade, até você mover o horário.';
        avisar(msg);
        desenhaDia(dia);
      } catch (err) { avisar('Não foi possível salvar a grade do dia.'); }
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
      if (rows.length <= 1) { var inp = b.closest('.endrow').querySelector('input'); if (inp) inp.value = ''; return; }
      b.closest('.endrow').remove();
      if (f) prever(f);
      return;
    }
    if (act === 'limpar-dia') {
      e.preventDefault();
      var diaF = document.getElementById('logdia');
      var dia = diaF && diaF.elements.data.value;
      if (!dia) return avisar('Escolha a data.');
      var body = cfgBody();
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
        datas.forEach(function (d) { delete body.grades[d]; });
        gravarCfg(body).then(function () { avisar(datas.length > 1 ? datas.length + ' datas dessa semana voltaram a usar a lista geral' : 'Este dia voltou a usar a lista geral'); desenhaDia(dia); }, function () { avisar('Não foi possível atualizar o dia.'); });
      };
      if (datas.length > 1 && jaTem.length && API.ask) {
        Promise.resolve(API.ask('Limpar a série remove a grade específica salva em ' + jaTem.length + ' de ' + datas.length + ' datas (' + jaTem.map(function (d) { return fdBr(d); }).join(', ') + '); todas voltam a usar a lista geral. Continuar?')).then(function (okL) { if (okL) seguir(); });
        return;
      }
      seguir();
      return;
    }
    if (act === 'mover') { e.preventDefault(); mover(b.dataset.id); return; }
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
    if (act === 'cal-pdf') { e.preventDefault(); gerarPdfItinerario(); return; }
    if (act === 'privacidade') { e.preventDefault(); abrirPrivacidade(); return; }
    if (act === 'fechar-privacidade') {
      e.preventDefault();
      var lgpd = document.getElementById('lgpd-box');
      if (lgpd) lgpd.hidden = true;
      return;
    }
    if (act === 'salvar-comprovante') { e.preventDefault(); salvarComprovanteVisita(); return; }
    if (act === 'outra') { var hold = document.getElementById('visita-pub'); if (hold) { hold.innerHTML = publico(); sync(hold.querySelector('#vpub')); } }
  }

  document.addEventListener('change', onChange);
  document.addEventListener('input', onInput);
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
    s.textContent = '#logcal .calbar a.btn{text-decoration:none;color:#fff}#logcal .calbar .btn.mn{background:#c4301b;color:#fff;font-size:15px;padding:8px 14px}#logcal .sharewrap{display:contents}#logcal .calbar{flex-wrap:wrap}#logcal .sharemenu[hidden]{display:none}#logcal .sharemenu{display:grid;gap:6px;background:#fff;border:1.5px solid #ead9a4;border-radius:10px;padding:8px;box-shadow:0 4px 14px rgba(0,0,0,.18);flex-basis:100%;order:9;margin:2px 0}.medw input[type=time][readonly]{background:#f4f1e8}.vpub{max-width:760px;margin:0 auto}#vpub .vfoot{grid-column:1/-1;display:grid;grid-template-columns:auto auto;grid-template-areas:"consent consent" "privacy submit";justify-content:space-between;align-items:center;gap:12px 16px;margin-top:2px;padding-top:12px;border-top:1.5px solid #ead9a4}#vpub .vfoot .chk{grid-area:consent;align-items:flex-start;gap:10px;margin:0;font-size:14.5px;font-weight:700;line-height:1.4}#vpub .vfoot .chk input{width:18px;height:18px;min-width:18px;margin:2px 0 0;padding:0;flex:none;accent-color:#2d2e5f}#vpub .vfoot .btn{align-self:center;width:auto;margin:0;white-space:nowrap}#vpub .vfoot [data-logact=privacidade]{grid-area:privacy;justify-self:start}#vpub .vfoot [type=submit]{grid-area:submit;justify-self:end}@media(max-width:700px){#vpub .vfoot{grid-template-columns:1fr;grid-template-areas:"consent" "privacy" "submit"}#vpub .vfoot .btn{width:100%;white-space:normal;justify-self:stretch}}.vpub h2{font-family:Bevan,Georgia,serif;font-weight:400;color:#2d2e5f;font-size:1.6rem}[data-logmsg]{white-space:pre-wrap}.endrow{display:flex;gap:8px;align-items:end}.endrow label{flex:1}.endrow .btn{flex:none}.logmap{margin-top:8px;border:1.5px solid #d4d4e0;border-radius:10px;overflow:hidden;background:#eef0f6}.logmap iframe{display:block;width:100%;height:220px;border:0}#logvisitas .it{align-items:end}#logcal .cg{min-width:0}#logcal .logchip{display:block;width:100%;margin-top:2px;padding:1px 4px;border-radius:4px;font:700 11px Nunito,sans-serif;line-height:1.2;text-align:left;white-space:normal;cursor:pointer}#logcal .logsol{background:#fff;color:#8a5a00;border:1.5px dashed #c48a12}#logcal .logfeito{background:#f6e4e4;color:#7a3030;border:1.5px solid #e4c4c4}#logcal .logchip.logbus{background:#d7f3ea;color:#0c6b5a;border:1.5px solid #9ed9c8;display:flex;flex-direction:column;align-items:flex-start;gap:1px;white-space:normal;text-align:left}#logcal .logchip.logbus.logsol{border-style:dashed}#logcal .logchip b{display:block;font-size:9px;letter-spacing:.02em;text-transform:uppercase}#logcal .logscroll{overflow:auto;max-width:100%;max-height:min(78vh,calc(100dvh - 7rem));overscroll-behavior:contain}#logcal .loggrade{border-collapse:separate;border-spacing:0;border-left:1px solid #ead9a4;min-width:1100px;font-size:12.5px}#logcal .loggrade th{position:sticky;top:0;z-index:3;background:#2d2e5f;color:#fff;font-weight:700;text-align:left;padding:6px 8px;white-space:nowrap;box-shadow:0 1px 0 #2d2e5f}#logcal .loggrade th:first-child{box-shadow:-1px 0 0 #2d2e5f,0 1px 0 #2d2e5f}#logcal .loggrade td{border-right:1px solid #ead9a4;border-bottom:1px solid #ead9a4;padding:6px 8px;vertical-align:top;background:#fff}#logcal .loggrade tbody tr:first-child td{border-top:1px solid #ead9a4}#logcal .loggrade tbody tr.logrow{cursor:pointer}#logcal .loggrade tbody tr.logrow:hover td{background:#fdf1d0}#logcal .loggrade td.mes{writing-mode:vertical-rl;transform:rotate(180deg);font-weight:800;text-align:center;background:#f6e4e4;letter-spacing:.04em}#logcal .loggrade tr.bus td{background:#e5f6f0}#logcal .loggrade td.qtd{text-align:center;font-weight:800}#logcal .sttag{display:inline-block;padding:1px 8px;border-radius:999px;font-size:11.5px;font-weight:800}#logcal .loglink{background:none;border:0;padding:0;color:#2d2e5f;font-weight:800;text-decoration:underline;cursor:pointer;font:inherit;text-align:left}#logcal .bustit{display:block;font-size:10px;font-weight:800;color:#0c6b5a;margin-top:2px}#logcal .loggrade tr.bus td.mes{background:#f6e4e4;color:#2d2e5f}html.sovis nav,html.sovis #authbtn,html.sovis .vsel{display:none!important}html.sovis [data-hhome]{cursor:default}#logdev>summary{display:block;cursor:pointer;background:#2d2e5f;color:#fff;border-radius:10px;padding:10px 14px;list-style:none;font-weight:800}#logdev>summary::-webkit-details-marker{display:none}#logdev>summary::before{content:"▸ "}#logdev[open]>summary::before{content:"▾ "}#logdev[open]>summary{margin-bottom:12px}#logdev:not([open])>:not(summary){display:none}#logmail{grid-template-columns:1fr}#logmail .btn{justify-self:start;width:auto}h2.logsec{margin:8px 2px 12px;font-size:1.55rem;line-height:1.2}.vconf{display:block;border:2.5px solid #2d2e5f;border-left:10px solid #ebb819;border-radius:12px;background:#fff;padding:12px 16px;margin:12px 0}.vconf-l{display:block;font:800 12px Nunito,sans-serif;letter-spacing:.06em;text-transform:uppercase;color:#c4301b;margin-bottom:4px}.vconf-t{display:block;font:800 1.35rem Nunito,sans-serif;color:#2d2e5f;line-height:1.25}.vconf-s{display:block;font:700 .95rem Nunito,sans-serif;color:#4a4b63;margin-top:4px}.logcomp{width:100%;max-width:420px;border:2px solid #2d2e5f;border-radius:12px;display:block;margin:8px 0}.btn.vcomp{width:100%;font-size:1.1rem;padding:14px 18px}.vbus{display:grid;gap:8px;margin-top:6px}.vbus-r{display:flex;gap:12px;align-items:baseline}.vbus-t{font:800 1.2rem Nunito,sans-serif;color:#2d2e5f;min-width:62px;flex:none}#logcal .confok{color:#0c6b5a;font-weight:800}#logcal .conffalta{margin:0;padding-left:16px;color:#9a3d12;font-weight:700;font-size:12px}#logcal .conffalta li{margin:0 0 2px}';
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
    preparar: preparar,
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
      pintarCal();
      carregarAviso();
      carregarAvisoInterno();
      var pub = document.getElementById('vpub');
      if (pub && pub.elements.data && pub.elements.data.value) abrirDia(pub);
    }
  };
})();

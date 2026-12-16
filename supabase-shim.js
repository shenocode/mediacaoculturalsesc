/* Adaptador: faz o painel (feito para o runtime do Claude) falar com o Supabase.
   Implementa window.claude.use('db' | 'user' | 'assets' | 'downloads' | 'room').
   Também mostra a tela de login (e-mail + senha) antes de abrir o painel. */
(function () {
  'use strict';
  var CFG = window.PAINEL_CONFIG || {};
  var BUCKET = CFG.BUCKET || 'midia';
  var sb = window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
  });

  var ME = null;                 // { id, email, nome, role }
  var readyResolve, ready = new Promise(function (r) { readyResolve = r; });

  /* ---------- erros no formato que o painel entende (ER) ---------- */
  function ehSessao(error) {
    var c = String((error && error.code) || '');
    var m = String((error && error.message) || '');
    return c === 'PGRST301' || /jwt expired|invalid refresh token|refresh token not found/i.test(m);
  }
  function wrap(error) {
    if (!error) return null;
    var e = new Error(error.message || 'erro');
    var c = String(error.code || '');
    e.code = ehSessao(error) ? 'sessao'
           : (c === '42501' || /row-level security|permission denied/i.test(error.message || '')) ? 'not_granted'
           : (c === 'P0002') ? 'not_granted'
           : (c === '22023' || c === '22P02' || c === '23502') ? 'invalid_argument'
           : (c === '53300' || c === '54000') ? 'resource_exhausted'
           : 'unavailable';
    return e;
  }
  async function ok(p) { var r = await p; if (r.error) throw wrap(r.error); return r; }
  /* Se a chamada falha por sessão vencida, tenta renovar e repete uma vez antes de desistir. */
  async function ok2(fn) {
    var r = await fn();
    if (r && r.error && ehSessao(r.error)) {
      try {
        var rr = await sb.auth.refreshSession();
        if (rr && rr.data && rr.data.session) r = await fn();
      } catch (e) { /* sem conexão: fica o erro original */ }
    }
    if (r.error) throw wrap(r.error);
    return r;
  }

  /* ---------- dados ---------- */
  var USER_PREFIX = 'data/users/';
  function isUserPath(p) { return p.indexOf(USER_PREFIX) === 0; }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function splitDel(d) {            // separa {__delete__:true} dos demais campos
    var patch = {}, del = [];
    Object.keys(d || {}).forEach(function (k) {
      var v = d[k];
      if (v && typeof v === 'object' && v.__delete__) del.push(k);
      else if (v !== undefined) patch[k] = v;
    });
    return { patch: patch, del: del };
  }
  function strip(d) {                // remove campos {__delete__} e undefined num set()
    return splitDel(d).patch;
  }

  var caches = {};                   // path -> Map(id -> data)
  var agendaEmVoo = {};               // mudanças confirmadas durante a leitura
  function caminhoAgenda(p) { return p === "agendamentos" || p === "agendamentos/gestao"; }
  var subs = {};                     // path -> Set(handlers)
  function cache(p) { return caches[p] || (caches[p] = new Map()); }
  function snap(p) {
    var docs = [];
    cache(p).forEach(function (data, id) {
      docs.push({ id: id, exists: true, data: function () { return clone(data); } });
    });
    return { docs: docs, size: docs.length, empty: !docs.length, leituraCompleta: !caminhoAgenda(p) || !!lastFetch[p], forEach: function (f) { docs.forEach(f); } };
  }
  function emit(p, leituraConcluida) {
    (subs[p] || new Set()).forEach(function (h) { try { h.ok({...snap(p),leituraConcluida: !!leituraConcluida}); } catch (e) { console.error(e); } });
  }

  // Economia de tráfego (cota do Supabase): evita baixar a mesma coleção várias vezes seguidas.
  var inflight = {};                 // path -> Promise (busca em andamento)
  var lastFetch = {};                // path -> timestamp da última busca completa
  var FRESCO_MS = 60000;
  async function fetchPath(p) {
    if (inflight[p]) return inflight[p];
    if (caminhoAgenda(p)) agendaEmVoo[p] = new Map();
    inflight[p] = fetchPathReal(p).then(function (v) {
      delete inflight[p]; delete agendaEmVoo[p];
      if (!caminhoAgenda(p)) lastFetch[p] = Date.now();
      return v;
    }, function (e) {
      delete inflight[p]; delete agendaEmVoo[p];
      if (caminhoAgenda(p)) (subs[p] || new Set()).forEach(function (h) { try { h.err(e); } catch (err) { console.error(err); } });
      throw e;
    });
    return inflight[p];
  }
  async function fetchPathReal(p) {
    var r;
    if (isUserPath(p)) {
      r = await ok(sb.from('user_docs').select('id,data').eq('owner', p.slice(USER_PREFIX.length)).limit(5000));
    } else if (p === 'agendamentos' && (!ME || ME.role === 'agendamentos')) {
      // sem login: só a versão pública (sem contato nem observações), ver 10_agenda_publica.sql
      r = await ok(sb.rpc('agenda_publica'));
    } else {
      r = await ok(sb.from('docs').select('id,data').eq('path', p === 'agendamentos/gestao' ? 'agendamentos' : p).limit(5000));
    }
    var m = new Map();
    (r.data || []).forEach(function (row) { m.set(row.id, row.data); });
    if (p === 'agendamentos/gestao' && !subs[p]?.size) return;
    if (caminhoAgenda(p)) {
      // Uma lista solicitada antes do salvamento não pode apagar a alteração já confirmada.
      (agendaEmVoo[p] || new Map()).forEach(function (x, id) {
        if (x.tipo === 'DELETE') m.delete(id); else m.set(id, x.dados);
      });
      lastFetch[p] = Date.now();
    }
    caches[p] = m;
    emit(p, caminhoAgenda(p));
  }
  // Ao reconectar o realtime, só rebusca o que está velho, e só com a aba visível.
  function refetchVelhos() {
    Object.keys(subs).forEach(function (p) {
      if (subs[p].size && Date.now() - (lastFetch[p] || 0) > FRESCO_MS) fetchPath(p).catch(function () {});
    });
  }
  var staleAoVoltar = false;
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible' && staleAoVoltar) { staleAoVoltar = false; refetchVelhos(); }
  });

  var channel = null;
  function ensureChannel() {
    if (channel) return;
    channel = sb.channel('painel-db')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'docs' }, function (pl) {
        var row = pl.new && pl.new.path ? pl.new : pl.old; if (!row || !row.path) return;
        if (ME && ME.role === 'agendamentos' && row.path === 'agendamentos') {
          if (subs['agendamentos/gestao']?.size) fetchPath('agendamentos/gestao').catch(function () {});
          if (subs.agendamentos?.size) fetchPath('agendamentos').catch(function () {});
        } else apply(row.path, row.id, pl.eventType, pl.new && pl.new.data);
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'user_docs' }, function (pl) {
        var row = pl.new && pl.new.owner ? pl.new : pl.old; if (!row || !row.owner) return;
        apply(USER_PREFIX + row.owner, row.id, pl.eventType, pl.new && pl.new.data);
      })
      .subscribe(function (status) {
        if (status === 'SUBSCRIBED') {
          // If we missed changes while disconnected, verify the catalogue at
          // the next visit without reloading it on an unrelated screen.
          if (caches.obras && !subs.obras?.size) delete lastFetch.obras;
          if (document.visibilityState === 'hidden') staleAoVoltar = true; else refetchVelhos();
        }
      });
  }
  function apply(p, id, type, data) {
    // If Obras was opened before, keep its in-memory cache current even when
    // the tab is on another screen. This applies Realtime events; it never
    // fetches the catalogue in a tab that hasn't requested it.
    if ((!subs[p] || !subs[p].size) && !(p === 'obras' && caches[p])) return;
    if (caminhoAgenda(p) && agendaEmVoo[p]) agendaEmVoo[p].set(id, {tipo: type, dados: data});
    if (type === 'DELETE') cache(p).delete(id); else cache(p).set(id, data);
    emit(p);
  }

  function collection(path) {
    return {
      onSnapshot: function (okCb, errCb) {
        var h = { ok: okCb, err: errCb || function () {} };
        (subs[path] = subs[path] || new Set()).add(h);
        ensureChannel();
        if (caches[path] && Date.now() - (lastFetch[path] || 0) < FRESCO_MS) {
          try { h.ok({...snap(path),leituraConcluida: caminhoAgenda(path)}); } catch (e) { console.error(e); }   // dados recentes em memória: não baixa de novo
        } else {
          fetchPath(path).catch(function (e) { if (!caminhoAgenda(path)) h.err(e); });
        }
        return function () { subs[path].delete(h); if (path === 'agendamentos/gestao') { delete caches[path]; delete lastFetch[path]; } };
      },
      doc: function (id) { return docRef(path, id); },
      recarregar: function () { return fetchPath(path); }
    };
  }

  var PLANILHA_PATHS = { agendamentos: 1, ideias: 1, relatorio_dias: 1 };
  var PLANILHA_PULA = { hora: 1, fim: 1, embOrigem: 1, embSesc: 1, embarques: 1, busLivreHora: 1, busLivreEndereco: 1, logisticaPendente: 1, logisticaManual: 1, logisticaMotivo: 1, motorista: 1, motoristaContato: 1 };
  var planilhaTimer = null, planilhaFila = false, planilhaRodando = false, planilhaAvisou = '', planilhaAvisouEm = 0;
  function planilhaAvisar(msg) {
    var agora = Date.now();
    if (!msg || (msg === planilhaAvisou && agora - planilhaAvisouEm < 60000)) return;
    planilhaAvisou = msg;
    planilhaAvisouEm = agora;
    try { if (typeof window.painelPlanilhaAviso === 'function') window.painelPlanilhaAviso(msg); } catch (e) {}
  }
  function planilhaTocar(path, patch) {
    if (!PLANILHA_PATHS[path] || !ME || (ME.role !== 'supervisao' && ME.role !== 'equipe')) return;
    if (patch) {
      var keys = Object.keys(patch);
      if (keys.length && keys.every(function (k) { return PLANILHA_PULA[k]; })) return;
    }
    clearTimeout(planilhaTimer);
    planilhaTimer = setTimeout(planilhaEnviar, 1200);
  }
  async function planilhaEnviar() {
    if (planilhaRodando) { planilhaFila = true; return; }
    if (!ME || (ME.role !== 'supervisao' && ME.role !== 'equipe')) return;
    planilhaRodando = true;
    try {
      var session = (await sb.auth.getSession()).data.session;
      if (!session) return;
      var r = await fetch(CFG.SUPABASE_URL + '/functions/v1/sincronizar-planilha', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + session.access_token, apikey: CFG.SUPABASE_ANON_KEY },
        body: '{}'
      });
      var j = {};
      try { j = await r.json(); } catch (e) {}
      if (!r.ok) planilhaAvisar(j.error || 'A planilha da gestão não atualizou.');
    } catch (e) {
      planilhaAvisar('A planilha da gestão não atualizou.');
    } finally {
      planilhaRodando = false;
      if (planilhaFila) { planilhaFila = false; planilhaTimer = setTimeout(planilhaEnviar, 800); }
    }
  }

  function docRef(path, id) {
    id = String(id);
    var user = isUserPath(path);
    return {
      id: id,
      get: async function () {
        var r = user
          ? await ok2(function () { return sb.from('user_docs').select('data').eq('owner', path.slice(USER_PREFIX.length)).eq('id', id).maybeSingle(); })
          : await ok2(function () { return sb.from('docs').select('data').eq('path', path).eq('id', id).maybeSingle(); });
        var d = r.data ? r.data.data : null;
        return { id: id, exists: !!d, data: function () { return d ? clone(d) : undefined; } };
      },
      set: async function (d) {
        var body = strip(d);
        if (user) await ok2(function () { return sb.from('user_docs').upsert({ owner: path.slice(USER_PREFIX.length), id: id, data: body, updated_at: new Date().toISOString() }); });
        else await ok2(function () { return sb.from('docs').upsert({ path: path, id: id, data: body, updated_at: new Date().toISOString() }); });
        // O perfil limitado só recebe a ficha completa na sua assinatura de gestão.
        var destino = path === 'agendamentos' && ME?.role === 'agendamentos' ? 'agendamentos/gestao' : path;
        if (caminhoAgenda(destino)) apply(destino, id, 'INSERT', body);
        else if (subs[path] && subs[path].size) { cache(path).set(id, body); emit(path); }
        if (!user) planilhaTocar(path, null);
      },
      update: async function (d) {
        var s = splitDel(d);
        if (user) await ok2(function () { return sb.rpc('user_doc_update', { p_id: id, p_patch: s.patch, p_del: s.del }); });
        else await ok2(function () { return sb.rpc('doc_update', { p_path: path, p_id: id, p_patch: s.patch, p_del: s.del }); });
        var destino = path === 'agendamentos' && ME?.role === 'agendamentos' ? 'agendamentos/gestao' : path;
        if (subs[destino]?.size && cache(destino).has(id)) {
          var cur = Object.assign({}, cache(destino).get(id), s.patch);
          s.del.forEach(function (k) { delete cur[k]; });
          if (caminhoAgenda(destino)) apply(destino, id, 'UPDATE', cur); else { cache(destino).set(id, cur); emit(destino); }
        } else if (destino !== path && subs[destino]?.size) fetchPath(destino).catch(function () {});
        if (!user) planilhaTocar(path, s.patch);
      },
      delete: async function () {
        if (user) await ok2(function () { return sb.from('user_docs').delete().eq('owner', path.slice(USER_PREFIX.length)).eq('id', id); });
        else await ok2(function () { return sb.from('docs').delete().eq('path', path).eq('id', id); });
        var destino = path === 'agendamentos' && ME?.role === 'agendamentos' ? 'agendamentos/gestao' : path;
        if (caminhoAgenda(destino)) apply(destino, id, 'DELETE');
        else if (subs[path] && subs[path].size) { cache(path).delete(id); emit(path); }
        if (!user) planilhaTocar(path, null);
      }
    };
  }
  var dbApi = { collection: collection };

  /* ---------- usuário ---------- */
  var userApi = {
    id: async function () { return ME ? ME.id : null; },
    gerenciaAgendamentos: function () { return !!ME && ME.role === 'agendamentos'; },
    isOwner: function () { return !!ME && ME.role === 'supervisao'; },
    canEdit: function () { return !!ME && (ME.role === 'supervisao' || ME.role === 'equipe'); },
    me: async function () { return ME ? { id: ME.id, name: ME.nome, email: ME.email } : null; },
    profiles: async function (ids) {
      var r = await ok(sb.from('profiles').select('id,nome').in('id', ids));
      return (r.data || []).map(function (p) { return { id: p.id, name: p.nome }; });
    },
    listarAcessos: async function () {
      var r = await ok(sb.rpc('listar_acessos'));
      return r.data || [];
    },
    autorizarMembro: async function (email, nome, role) {
      var r = await ok(sb.rpc('autorizar_membro', {
        p_email: String(email || '').trim().toLowerCase(),
        p_nome: nome || null,
        p_role: role === 'supervisao' ? 'supervisao' : 'equipe'
      }));
      return r.data;
    },
    resumoCadernosSemana: async function () {
      var r = await ok(sb.rpc('resumo_cadernos_semana'));
      return (r.data || []).map(function (row) {
        return {
          owner: row.owner,
          nome: row.nome || '',
          email: row.email || '',
          texto: row.texto || '',
          ts: row.ts || 0,
          criado: row.criado || row.ts || 0,
          titulo: row.titulo || '',
          entry_id: row.entry_id || null
        };
      });
    }
  };

  /* ---------- arquivos ---------- */
  function ext(file) {
    var n = (file.name || '').split('.').pop().toLowerCase();
    if (n && n.length <= 5 && n !== (file.name || '').toLowerCase()) return n;
    var t = file.type || '';
    return t.indexOf('png') > -1 ? 'png' : t.indexOf('webp') > -1 ? 'webp' : t.indexOf('mp4') > -1 ? 'mp4'
         : t.indexOf('quicktime') > -1 ? 'mov' : t.indexOf('gif') > -1 ? 'gif' : 'jpg';
  }
  function rid() {
    var a = new Uint8Array(16); crypto.getRandomValues(a);
    return Array.prototype.map.call(a, function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
  }
  /* Envio de arquivos: só o e-mail da supervisão (a regra de verdade está no banco, 11_upload_somente_supervisao.sql)
     e otimização automática antes de subir, para poupar a cota do Supabase. */
  function podeEnviar() { return !!ME && ME.role === 'supervisao'; }
  var OPT = { imgMax: 1600, imgQ: 0.8, imgKeep: 300 * 1024, videoMax: 30 * 1024 * 1024, fileMax: 15 * 1024 * 1024 };
  function mb(n) { return (n / 1048576).toFixed(0) + ' MB'; }
  async function otimizar(file) {
    var t = file.type || '', n = (file.name || '').toLowerCase();
    var img = /^image\//.test(t) || /\.(jpe?g|png|webp)$/.test(n);
    if (/gif|svg/.test(t) || /\.(gif|svg)$/.test(n)) return file;
    if (img) {
      try {
        var bm = await createImageBitmap(file, { imageOrientation: 'from-image' });
        var r = Math.min(1, OPT.imgMax / Math.max(bm.width, bm.height));
        if (r === 1 && /jpe?g/.test(t) && file.size <= OPT.imgKeep) return file;
        var c = document.createElement('canvas');
        c.width = Math.round(bm.width * r); c.height = Math.round(bm.height * r);
        var g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(bm, 0, 0, c.width, c.height);
        var b = await new Promise(function (ok) { c.toBlob(ok, 'image/jpeg', OPT.imgQ); });
        if (b && (b.size < file.size || r < 1 || !/jpe?g/.test(t))) return new File([b], 'foto.jpg', { type: 'image/jpeg' });
      } catch (e) { /* segue com o original */ }
      return file;
    }
    var vid = /^video\//.test(t) || /\.(mp4|mov|m4v|webm)$/.test(n);
    var lim = vid ? OPT.videoMax : OPT.fileMax;
    if (file.size > lim) {
      var e2 = new Error((vid ? 'Vídeo' : 'Arquivo') + ' de ' + mb(file.size) + ' passa do limite de ' + mb(lim) + '. Comprima antes de enviar.');
      e2.code = 'invalid_argument'; throw e2;
    }
    return file;
  }
  var assetsApi = {
    upload: async function (file) {
      if (!podeEnviar()) { var eg = new Error('Somente a supervisão envia arquivos'); eg.code = 'not_granted'; throw eg; }
      file = await otimizar(file);
      var id = rid(), name = id + '.' + ext(file);
      var r = await sb.storage.from(BUCKET).upload(name, file, { contentType: file.type || undefined, cacheControl: '31536000', upsert: false });
      if (r.error) { var e = new Error(r.error.message); e.code = /exceed|too large|size/i.test(r.error.message) ? 'quota_exceeded' : 'unavailable'; throw e; }
      return { id: id, url: sb.storage.from(BUCKET).getPublicUrl(name).data.publicUrl };
    }
  };

  var dlApi = {
    save: async function (o) {
      var blob = o.data instanceof Blob ? o.data : new Blob([o.data], { type: o.type || 'text/plain;charset=utf-8' });
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = o.filename || 'arquivo';
      document.body.appendChild(a); a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
    }
  };

  /* ---------- presença (quem está online) ---------- */
  var roomApi = null;
  function makeRoom() {
    var cbs = [], ch = sb.channel('painel-room', { config: { presence: { key: ME.id } } });
    function peers() {
      var st = ch.presenceState(), out = [];
      Object.keys(st).forEach(function (k) { st[k].forEach(function (m) { out.push(Object.assign({}, m, { by: k })); }); });
      return out;
    }
    ch.on('presence', { event: 'sync' }, function () { var p = peers(); cbs.forEach(function (f) { f({ peers: p }); }); });
    var subscribed = new Promise(function (res) { ch.subscribe(function (s) { if (s === 'SUBSCRIBED') res(); }); });
    return {
      presence: async function (state) { await subscribed; await ch.track(Object.assign({}, state)); },
      onPeers: function (f) { cbs.push(f); return function () { cbs = cbs.filter(function (x) { return x !== f; }); }; }
    };
  }

  /* ---------- tela de login ---------- */
  var css = '#pm-login{position:fixed;inset:0;z-index:99999;background:rgba(244,241,232,.92);display:flex;align-items:center;justify-content:center;padding:16px;font-family:Nunito,system-ui,sans-serif}'
    + '#pm-login form{position:relative;background:#fff;border-radius:16px;box-shadow:0 6px 30px rgba(0,0,0,.12);padding:24px;width:100%;max-width:360px}'
    + '#pm-login h1{font-size:20px;margin:0 0 4px}#pm-login p{margin:0 0 14px;color:#6b6858;font-size:14px}'
    + '#pm-login input{width:100%;box-sizing:border-box;padding:12px;margin:0 0 10px;border:1px solid #cfc9b5;border-radius:10px;font-size:16px}'
    + '#pm-login button{width:100%;padding:12px;border:0;border-radius:10px;font-size:16px;font-weight:800;background:#c8372d;color:#fff;margin-top:2px}'
    + '#pm-login .l{background:none;color:#555;font-weight:700;font-size:14px;margin-top:6px;text-decoration:underline}'
    + '#pm-login .x{position:absolute;top:8px;right:8px;width:36px;height:36px;padding:0;border-radius:50%;background:#f4f1e8;color:#23243f}'
    + '#pm-login .m{min-height:20px;font-size:14px;color:#b3261e;margin:8px 0 0}';
  function el(h) { var d = document.createElement('div'); d.innerHTML = h; return d.firstChild; }

  /* ---------- olho: mostrar/ocultar a senha digitada (todo campo de senha) ---------- */
  var EYE_ON = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1.5 12S5.5 5 12 5s10.5 7 10.5 7-4 7-10.5 7S1.5 12 1.5 12Z"/><circle cx="12" cy="12" r="3"/></svg>';
  var EYE_OFF = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 3l18 18"/><path d="M10.6 5.1A10.9 10.9 0 0 1 12 5c6.5 0 10.5 7 10.5 7a17 17 0 0 1-3.2 3.9M6.4 6.4A17 17 0 0 0 1.5 12S5.5 19 12 19c1.7 0 3.2-.4 4.5-1"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/></svg>';
  var eyeCss = '.pw-w{position:relative;display:block;width:100%}.pw-w>input{padding-right:48px!important}'
    + '.pw-w>.pw-eye{position:absolute;top:0;right:2px;width:44px;min-width:0;padding:0;margin:0;border:0;border-radius:10px;background:none;color:#6b6858;cursor:pointer;display:flex;align-items:center;justify-content:center}'
    + '#pm-login .pw-w>.pw-eye{width:44px;margin:0;background:none;color:#6b6858}';
  function eyeify(inp) {
    if (!inp || inp.dataset.pwEye || inp.type !== 'password') return;
    inp.dataset.pwEye = '1';
    var w = document.createElement('span'); w.className = 'pw-w';
    inp.parentNode.insertBefore(w, inp); w.appendChild(inp);
    var b = document.createElement('button'); b.type = 'button'; b.className = 'pw-eye';
    function paint(show) { b.innerHTML = show ? EYE_OFF : EYE_ON; b.setAttribute('aria-label', show ? 'Ocultar senha' : 'Mostrar senha'); b.setAttribute('aria-pressed', show ? 'true' : 'false'); }
    paint(false);
    b.onclick = function (e) { e.preventDefault(); var show = inp.type === 'password'; inp.type = show ? 'text' : 'password'; paint(show); inp.focus(); };
    w.appendChild(b);
    var h = inp.offsetHeight; if (h) b.style.height = h + 'px';
  }
  function eyeScan(root) { (root || document).querySelectorAll('input[type=password]').forEach(eyeify); }
  (function () {
    var st = document.createElement('style'); st.id = 'pw-eye-css'; st.textContent = eyeCss; document.head.appendChild(st);
    new MutationObserver(function () { eyeScan(); }).observe(document.documentElement, { childList: true, subtree: true });
    eyeScan();
  })();

  function showLogin(msg) {
    var old = document.getElementById('pm-login'); if (old) old.remove();
    if (!document.getElementById('pm-css')) { var s = document.createElement('style'); s.id = 'pm-css'; s.textContent = css; document.head.appendChild(s); }
    var box = el('<div id="pm-login"><form>'
      + '<button type=button class=x data-x=1 aria-label="Fechar">✕</button>'
      + '<h1>Entrar para alterar</h1><p>Sesc Piracicaba · a consulta do painel é livre</p>'
      + '<input name=email type=email autocomplete=username placeholder="E-mail" required>'
      + '<input name=senha type=password autocomplete=current-password placeholder="Senha (mín. 8 caracteres)" minlength=8>'
      + '<button type=submit>Entrar</button>'
      + '<button type=button class=l data-a=new>Primeiro acesso? Criar minha senha</button>'
      + '<button type=button class=l data-a=reset>Esqueci minha senha</button>'
      + '<div class=m></div></form></div>');
    document.body.appendChild(box);
    var f = box.querySelector('form'), m = box.querySelector('.m');
    if (msg) m.textContent = msg;
    box.querySelector('[data-x]').onclick = function () { box.remove(); };
    function say(t, good) { m.style.color = good ? '#1b7f3b' : '#b3261e'; m.textContent = t; }
    f.onsubmit = async function (e) {
      e.preventDefault(); say('Entrando…', true);
      var r = await sb.auth.signInWithPassword({ email: f.email.value.trim(), password: f.senha.value });
      if (r.error) say(/invalid/i.test(r.error.message) ? 'E-mail ou senha incorretos.' : r.error.message);
    };
    box.querySelector('[data-a=new]').onclick = async function () {
      if (!f.email.value || f.senha.value.length < 8) return say('Informe seu e-mail e uma senha de pelo menos 8 caracteres.');
      var r = await sb.auth.signUp({ email: f.email.value.trim(), password: f.senha.value });
      if (r.error) return say(r.error.message);
      if (!r.data.session) say('Enviamos um e-mail de confirmação. Abra-o e depois volte aqui para entrar.', true);
    };
    box.querySelector('[data-a=reset]').onclick = async function () {
      if (!f.email.value) return say('Digite seu e-mail acima primeiro.');
      var r = await sb.auth.resetPasswordForEmail(f.email.value.trim(), { redirectTo: location.origin + location.pathname });
      say(r.error ? r.error.message : 'Enviamos um link para redefinir a senha.', !r.error);
    };
  }
  function showNewPassword() {
    var old = document.getElementById('pm-login'); if (old) old.remove();
    var box = el('<div id="pm-login"><form><h1>Nova senha</h1><p>Escolha uma senha nova.</p>'
      + '<input name=senha type=password autocomplete=new-password minlength=8 placeholder="Nova senha (mín. 8)" required>'
      + '<button type=submit>Salvar</button><div class=m></div></form></div>');
    document.body.appendChild(box);
    box.querySelector('form').onsubmit = async function (e) {
      e.preventDefault();
      var r = await sb.auth.updateUser({ password: e.target.senha.value });
      if (r.error) box.querySelector('.m').textContent = r.error.message; else location.replace(location.pathname);
    };
  }
  function showPending() {
    var old = document.getElementById('pm-login'); if (old) old.remove();
    var box = el('<div id="pm-login"><form><button type=button class=x data-x=1 aria-label="Fechar">✕</button><h1>Aguardando liberação</h1><p>Sua conta foi criada, mas seu e-mail ainda não foi autorizado pela supervisão. Dá para ver o painel; alterações ficam bloqueadas.</p><button type=button data-out=1>Sair</button><button type=button class=l data-x=1>Continuar só vendo</button></form></div>');
    document.body.appendChild(box);
    box.querySelector('[data-out]').onclick = function () { sb.auth.signOut().then(function () { location.reload(); }); };
    box.querySelectorAll('[data-x]').forEach(function (b) { b.onclick = function () { box.remove(); }; });
  }

  async function loadProfile(session) {
    var r = await sb.from('profiles').select('id,email,nome,role').eq('id', session.user.id).maybeSingle();
    return r.data || { id: session.user.id, email: session.user.email, nome: session.user.email, role: 'pendente' };
  }

  var started = false;
  function boot() { if (!started) { started = true; readyResolve(); } }
  async function onSession(session, ev) {
    if (!session) { ME = null; boot(); return; }
    var p = await loadProfile(session);
    if (p.role === 'pendente') { ME = null; showPending(); boot(); return; }
    var same = !!(ME && session.user && ME.id === session.user.id);
    ME = p;
    var box = document.getElementById('pm-login'); if (box) box.remove();
    if (started && ev === 'SIGNED_IN' && !same) { location.reload(); return; }
    if (!same && (p.role === 'equipe' || p.role === 'supervisao')) setTimeout(planilhaEnviar, 2500);
    boot();
  }

  /* No celular a página "dorme" em segundo plano e a sessão vence: ao voltar para a página,
     renova antes do próximo salvamento. */
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState !== 'visible' || !ME) return;
    sb.auth.getSession().then(function (r) {
      var s = r && r.data && r.data.session;
      if (s && s.expires_at && s.expires_at * 1000 < Date.now() + 60000) return sb.auth.refreshSession();
    }).catch(function () {});
  });

  sb.auth.onAuthStateChange(function (ev, session) {
    if (ev === 'PASSWORD_RECOVERY') { showNewPassword(); return; }
    if (ev === 'SIGNED_OUT') { if (started) location.reload(); else { ME = null; boot(); } return; }
    if (ev === 'INITIAL_SESSION' || ev === 'SIGNED_IN') setTimeout(function () { onSession(session, ev); }, 0);
  });

  window.painelSalvarChaveMapa = async function (chave) {
    await ready;
    if (!ME || ME.role !== 'supervisao') { var e = new Error('Somente a supervisão ativa o mapa'); e.code = 'not_granted'; throw e; }
    await ok(sb.rpc('definir_chave_mapa', { p_chave: String(chave || '').trim() }));
  };
  window.painelSalvarChaveResend = async function (chave) {
    await ready;
    if (!ME || ME.role !== 'supervisao') { var e = new Error('Somente a supervisão ativa o e-mail'); e.code = 'not_granted'; throw e; }
    await ok(sb.rpc('definir_chave_resend', { p_chave: String(chave || '').trim() }));
  };
  window.painelSalvarAvisoVisita = async function (email, de) {
    await ready;
    if (!ME || ME.role !== 'supervisao') { var e = new Error('Somente a supervisão define o e-mail'); e.code = 'not_granted'; throw e; }
    await ok(sb.rpc('definir_aviso_visita', { p_email: String(email || '').trim(), p_de: String(de || '').trim() }));
  };
  window.painelAvisoVisita = async function () {
    await ready;
    if (!ME || ME.role !== 'supervisao') return { email: '', de: '' };
    var r = await ok(sb.rpc('aviso_visita'));
    return r.data || { email: '', de: '' };
  };
  window.painelAvisoInternoConsulta = async function () {
    await ready;
    if (!ME || ME.role !== 'supervisao') return {};
    var r = await ok(sb.rpc('aviso_interno_visita_consulta'));
    return r.data || {};
  };
  window.painelSalvarConfigAgendamentos = async function (patch, esperado) {
    await ready;
    if (!ME || !['supervisao','agendamentos'].includes(ME.role)) {
      var e = new Error('Sem permissão para editar a configuração de agendamentos.'); e.code = 'not_granted'; throw e;
    }
    var r, codigo;
    try {
      r = await ok2(async function () {
        var resposta = await sb.rpc('salvar_config_agendamentos', {p_patch: patch, p_esperado: esperado});
        codigo = resposta.error?.code;
        return resposta;
      });
    } catch (err) {
      if (['40001','PGRST202'].includes(codigo)) err.code = codigo;
      throw err;
    }
    if (r.data && subs.config && subs.config.size) {
      cache('config').set('logistica', Object.assign({}, cache('config').get('logistica'), r.data));
      emit('config');
    }
    return r.data;
  };
  window.painelContatoAcomp = async function (id) {
    await ready;
    return (await ok(sb.rpc('contato_acomp_agendamento', { p_id: id }))).data;
  };
  window.painelSalvarAcomp = async function (id, nome, telefone) {
    await ready;
    await ok(sb.rpc('salvar_acomp_agendamento', { p_id: id, p_nome: nome, p_fone: telefone }));
  };
  window.painelLogistica = async function (body) {
    await ready;
    var session = (await sb.auth.getSession()).data.session;
    var token = session ? session.access_token : CFG.SUPABASE_ANON_KEY;
    var r = await fetch(CFG.SUPABASE_URL + '/functions/v1/logistica-visita', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token, apikey: CFG.SUPABASE_ANON_KEY },
      body: JSON.stringify(body || {})
    });
    var j = {};
    try { j = await r.json(); } catch (err) {}
    if (!r.ok) {
      var e3 = new Error(j.error || 'Não foi possível consultar os horários');
      e3.status = r.status;
      if (r.status === 401 || r.status === 403) e3.code = 'not_granted';
      throw e3;
    }
    return j;
  };
  window.painelInscricaoPublica = async function () {
    await ready;
    var r = await Promise.all([ok(sb.rpc('inscricao_publica')), ok(sb.rpc('inscricao_multiplas_habilitadas')).catch(function () { return null; })]);
    var dados = r[0].data || {};
    dados.multiplas = !!(r[1] && r[1].data === true);
    return dados;
  };
  window.painelInscrever = async function (ficha) {
    await ready;
    var r = await ok(sb.rpc(Array.isArray(ficha && ficha.sessoes) ? 'inscrever_encontro_lote' : 'inscrever_encontro', { p: ficha || {} }));
    return r.data;
  };
  window.painelSalvarChaveLeitura = async function (chave) {
    await ready;
    if (!ME || ME.role !== 'supervisao') { var e = new Error('Somente a supervisão ativa a leitura'); e.code = 'not_granted'; throw e; }
    await ok(sb.rpc('definir_chave_leitura', { p_chave: String(chave || '').trim() }));
  };
  window.painelLerAgenda = async function (images, hoje) {
    await ready;
    if (!ME || ME.role !== 'supervisao') { var e = new Error('Somente a supervisão lê documentos'); e.code = 'not_granted'; throw e; }
    var session = (await sb.auth.getSession()).data.session;
    if (!session) { var e2 = new Error('Entre de novo para ler documentos'); e2.code = 'not_granted'; throw e2; }
    var r = await fetch(CFG.SUPABASE_URL + '/functions/v1/ler-agenda', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + session.access_token, apikey: CFG.SUPABASE_ANON_KEY },
      body: JSON.stringify({ images: images || [], hoje: hoje || '' })
    });
    var j = {};
    try { j = await r.json(); } catch (err) {}
    if (!r.ok) { var e3 = new Error(j.error || 'Não foi possível ler os documentos'); if (r.status === 401 || r.status === 403) e3.code = 'not_granted'; throw e3; }
    return j;
  };
  window.painelSignOut = function () { return sb.auth.signOut(); };
  window.painelLogin = function () { showLogin(); };
  window.painelSetPassword = async function (password) {
    if (!ME) throw new Error('Entre na sua conta para alterar a senha.');
    if (!password || String(password).length < 8) throw new Error('Use pelo menos 8 caracteres.');
    var r = await sb.auth.updateUser({ password: String(password) });
    if (r.error) throw new Error(r.error.message);
  };

  /* ---------- ponto de entrada esperado pelo painel ---------- */
  window.claude = {
    use: async function (name) {
      await ready;
      if (name === 'db') return dbApi;
      if (name === 'user') return userApi;
      if (name === 'assets') return assetsApi;
      if (name === 'downloads') return dlApi;
      if (name === 'room') { if (!ME || ME.role === 'agendamentos') return null; return roomApi || (roomApi = makeRoom()); }
      return null;
    }
  };
  window.__painelShim = { sb: sb, wrap: wrap, collection: collection, _setMe: function (m) { ME = m; } }; // _setMe: só para testes
})();

(function (root) {
  'use strict';
  const horaOk = s => typeof s === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
  const limpo = (s,n) => String(s??'').replace(/[\u0000-\u001f\u007f]/g,' ').trim().slice(0,n);
  function linhas(v) {
    if (!v || v.status !== 'Agendado') throw new Error('Salve a visita como Agendado antes de gerar o ofício.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v.data || '') || !horaOk(v.hora)) throw new Error('Confira a data e o horário da visita antes de gerar o ofício.');
    const out = ['PRÉVIA PARA REVISÃO · NÃO ENVIAR', 'Ofício de confirmação de visita', 'Data da visita: ' + v.data.split('-').reverse().join('/'), 'Horário da visita no Sesc: ' + v.hora + (horaOk(v.fim) ? ' a ' + v.fim : '')];
    if (v.transporte === 'Ônibus do Sesc') {
      const embarques = Array.isArray(v.embarques) && v.embarques.length ? v.embarques : [{hora:v.embOrigem,endereco:Array.isArray(v.enderecos)?v.enderecos[0]:v.endereco}];
      if (v.logisticaPendente || v.extensaoPendente || !horaOk(v.embSesc) || embarques.some(p=>!p || !horaOk(p.hora) || !limpo(p.endereco,180))) throw new Error('Confira endereço, embarque e horário da volta do ônibus antes de gerar o ofício.');
      out.push('', 'Itinerário do ônibus do Sesc');
      for (const p of embarques) out.push('Embarque: ' + p.hora + ' | ' + limpo(p.endereco,180));
      out.push('Embarque no Sesc para a volta: ' + v.embSesc);
    }
    return out;
  }
  function pdf(visitas) {
    const pages=[];
    for (const v of visitas) {
      const ls = linhas(v).flatMap(s=>s ? (s.match(/.{1,76}(\s|$)|.{1,76}/g)||[]) : ['']);
      for(let i=0;i<ls.length;i+=40) pages.push(ls.slice(i,i+40));
    }
    if(!pages.length) throw new Error('Selecione pelo menos um agendamento.');
    const encode = s => [...s].map(c=>{ const n=c.codePointAt(0); return n>255?'?':n>126?'\\'+n.toString(8).padStart(3,'0'):/[()\\]/.test(c)?'\\'+c:c; }).join('');
    const obj=['<< /Type /Catalog /Pages 2 0 R >>', `<< /Type /Pages /Kids [${pages.map((_,i)=>`${4+i*2} 0 R`).join(' ')}] /Count ${pages.length} >>`, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'];
    pages.forEach((ls,i)=>{
      const text='BT\n/F1 12 Tf\n17 TL\n50 788 Td\n'+ls.map(l=>`(${encode(l)}) Tj\nT*`).join('\n')+'\nET\n';
      obj.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents ${5+i*2} 0 R /Resources << /Font << /F1 3 0 R >> >> >>`);
      obj.push(`<< /Length ${text.length} >>\nstream\n${text}endstream`);
    });
    let doc='%PDF-1.4\n'; const offsets=[];
    obj.forEach((o,i)=>{offsets.push(doc.length);doc+=`${i+1} 0 obj\n${o}\nendobj\n`;});
    const start=doc.length;
    doc+=`xref\n0 ${obj.length+1}\n0000000000 65535 f \n`+offsets.map(n=>`${String(n).padStart(10,'0')} 00000 n \n`).join('')+`trailer\n<< /Size ${obj.length+1} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`;
    return new TextEncoder().encode(doc);
  }
  function baixar(visitas) {
    const url=URL.createObjectURL(new Blob([pdf(visitas)],{type:'application/pdf'}));
    const link=document.createElement('a');
    link.href=url;
    link.download=visitas.length===1 ? 'previa-oficio-'+visitas[0].data+'-'+limpo(visitas[0].id,40).replace(/[^a-zA-Z0-9_-]/g,'')+'.pdf' : 'previa-oficios-agendados.pdf';
    link.click();
    setTimeout(()=>URL.revokeObjectURL(url),30000);
  }
  root.OficioDownload={pdf,baixar};
})(globalThis);

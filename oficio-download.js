(function (root) {
  'use strict';
  const horaOk = s => typeof s === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
  const limpo = (s,n) => String(s??'').replace(/[\u0000-\u001f\u007f]/g,' ').trim().slice(0,n);
  function linhas(v) {
    if (!v || v.status !== 'Agendado') throw new Error('Salve a visita como Agendado antes de gerar o ofício.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v.data || '') || !horaOk(v.hora)) throw new Error('Confira a data e o horário da visita antes de gerar o ofício.');
    const out = ['PRÉVIA PARA REVISÃO | NÃO ENVIAR', 'Ofício de confirmação de visita', 'Sesc Piracicaba', '', 'Dados do grupo'];
    const campo = (rotulo, valor, limite) => { const t=limpo(valor,limite); if(t)out.push(rotulo+': '+t); };
    campo('Instituição ou grupo',v.escola,120);
    if (/^[1-9]\d*$/.test(String(v.alunos??'').trim())) campo('Total de pessoas',v.alunos,12);
    campo('Faixa etária, ano/série ou perfil',v.serie,80);
    campo('Responsável que chega com o grupo',v.resp,120);
    out.push('', 'Dados da visita', 'Data da visita: ' + v.data.split('-').reverse().join('/'), 'Horário da visita no Sesc: ' + v.hora + (horaOk(v.fim) ? ' a ' + v.fim : ''));
    if (['Ônibus do Sesc','Transporte próprio'].includes(v.transporte)) campo('Transporte',v.transporte,32);
    if (v.transporte === 'Ônibus do Sesc') {
      const embarques = Array.isArray(v.embarques) && v.embarques.length ? v.embarques : [{hora:v.embOrigem,endereco:Array.isArray(v.enderecos)?v.enderecos[0]:v.endereco}];
      if (v.logisticaPendente || v.extensaoPendente || !horaOk(v.embSesc) || embarques.some(p=>!p || !horaOk(p.hora) || !limpo(p.endereco,180))) throw new Error('Confira endereço, embarque e horário da volta do ônibus antes de gerar o ofício.');
      out.push('', 'Itinerário do ônibus do Sesc');
      for (const p of embarques) out.push('Embarque: ' + p.hora + ' | ' + limpo(p.endereco,180));
      out.push('Embarque no Sesc para a volta: ' + v.embSesc);
    }
    out.push('', 'Confira os dados acima. Se algo estiver diferente do combinado,', 'avise a equipe de agendamentos do Sesc antes da visita.');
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
      const format = l => l.startsWith('PRÉVIA') ? ['/F2',10,'0.55 0.20 0.20'] : l === 'Ofício de confirmação de visita' ? ['/F2',23,'0.145 0.122 0.129'] : ['Dados do grupo','Dados da visita','Itinerário do ônibus do Sesc'].includes(l) ? ['/F2',12,'0.16 0.37 0.34'] : ['/F1',11,'0.145 0.122 0.129'];
      let y=784;
      const text=ls.map(l=>{const [font,size,cor]=format(l);const linha=`BT ${font} ${size} Tf ${cor} rg 1 0 0 1 53 ${y} Tm (${encode(l)}) Tj ET`;
        y-=l.startsWith('PRÉVIA')?26:size>=20?27:18;return linha;}).join('\n')+'\n';
      obj.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents ${5+i*2} 0 R /Resources << /Font << /F1 3 0 R /F2 ${4+pages.length*2} 0 R >> >> >>`);
      obj.push(`<< /Length ${text.length} >>\nstream\n${text}endstream`);
    });
    obj.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
    let doc='%PDF-1.4\n'; const offsets=[];
    obj.forEach((o,i)=>{offsets.push(doc.length);doc+=`${i+1} 0 obj\n${o}\nendobj\n`;});
    const start=doc.length;
    doc+=`xref\n0 ${obj.length+1}\n0000000000 65535 f \n`+offsets.map(n=>`${String(n).padStart(10,'0')} 00000 n \n`).join('')+`trailer\n<< /Size ${obj.length+1} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`;
    return new TextEncoder().encode(doc);
  }
  const nomePdf = v => 'previa-oficio-'+v.data+'-'+limpo(v.id,40).replace(/[^a-zA-Z0-9_-]/g,'')+'.pdf';
  function zip(visitas) {
    if (!visitas.length) throw new Error('Selecione pelo menos um agendamento.');
    if (visitas.length > 65535) throw new Error('Selecione menos agendamentos por vez.');
    const locais=[], indice=[], nomes=new Set();
    let pos=0, tamanhoIndice=0;
    const bloco=n=>{const bytes=new Uint8Array(n),d=new DataView(bytes.buffer);return {bytes,u16:(i,v)=>d.setUint16(i,v,true),u32:(i,v)=>d.setUint32(i,v,true)};};
    for (const v of visitas) {
      const dados=pdf([v]), nome=nomePdf(v);
      if(nomes.has(nome)) throw new Error('Há um agendamento repetido na seleção.');
      nomes.add(nome);
      const n=new TextEncoder().encode(nome);
      let crc=-1;
      for(const b of dados){crc^=b;for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);}
      crc=(crc^-1)>>>0;
      const l=bloco(30+n.length), c=bloco(46+n.length);
      l.u32(0,0x04034b50);l.u16(4,20);l.u16(12,33);l.u32(14,crc);l.u32(18,dados.length);l.u32(22,dados.length);l.u16(26,n.length);l.bytes.set(n,30);
      c.u32(0,0x02014b50);c.u16(4,20);c.u16(6,20);c.u16(14,33);c.u32(16,crc);c.u32(20,dados.length);c.u32(24,dados.length);c.u16(28,n.length);c.u32(42,pos);c.bytes.set(n,46);
      locais.push(l.bytes,dados);indice.push(c.bytes);pos+=l.bytes.length+dados.length;tamanhoIndice+=c.bytes.length;
    }
    const fim=bloco(22);fim.u32(0,0x06054b50);fim.u16(8,visitas.length);fim.u16(10,visitas.length);fim.u32(12,tamanhoIndice);fim.u32(16,pos);
    return new Blob([...locais,...indice,fim.bytes],{type:'application/zip'});
  }
  function baixar(visitas,lote=false) {
    const arquivo=lote?zip(visitas):new Blob([pdf(visitas)],{type:'application/pdf'});
    const url=URL.createObjectURL(arquivo);
    const link=document.createElement('a');
    link.href=url;
    link.download=lote?'previa-oficios-agendados.zip':nomePdf(visitas[0]);
    link.click();
    setTimeout(()=>URL.revokeObjectURL(url),30000);
  }
  root.OficioDownload={pdf,zip,baixar};
})(globalThis);

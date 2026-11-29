// Coleta diária do Ecommerce Financeiro para a aba "Lucro Real".
// Roda DENTRO de uma página de app.ecommercefinanceiro.com.br, com o login
// que a pessoa já fez. Só lê. Devolve o SQL que grava os dados no Supabase
// (tabelas fin_pedidos_dia e fin_ads_dia) e os totais para conferência.
// Janela: os últimos DIAS dias, incluindo hoje (parcial; a aba o deixa fora
// do lucro real até ser lido de novo num dia seguinte). Reler os dias
// anteriores pega cancelamentos, devoluções e ajustes de Ads que chegam depois.
await (async (DIAS) => {
  if (location.hostname !== 'app.ecommercefinanceiro.com.br') return { erro: 'PAGINA_ERRADA' };
  const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const fim = new Date();
  const ini = new Date(fim); ini.setDate(ini.getDate() - (DIAS - 1));
  const de = iso(ini), ate = iso(fim);
  const ler = async url => {
    const r = await fetch(url, { credentials: 'same-origin' });
    if (/\/login/.test(r.url)) throw new Error('LOGIN');
    if (!r.ok) throw new Error('HTTP ' + r.status + ' em ' + url);
    return r.text();
  };
  try {
    const csv = await ler(`/api/pedidos/exportar?de=${de}&ate=${ate}&status=todos`);
    const html = await ler(`/dashboard?de=${de}&ate=${ate}`);
    const marca = '\\"porDia\\":';
    const i = html.indexOf(marca);
    if (i < 0) throw new Error('FORMATO: não achei porDia no dashboard');
    const dias = JSON.parse(html.slice(i + marca.length, html.indexOf(']', i) + 1).replace(/\\"/g, '"'))
      .map(d => ({ data: String(d.dia).slice(0, 10), ads: d.gastoAds, margem: d.resultado }))
      .filter(d => d.data >= de && d.data <= ate);

    const linhas = csv.replace(/^﻿/, '').split(/\r?\n/).filter(l => l.trim() && !/^sep=/i.test(l));
    const cab = linhas[0].split(';').map(s => s.trim());
    const ix = Object.fromEntries(cab.map((k, n) => [k, n]));
    const falta = ['data', 'canal', 'loja', 'situacao', 'produtos', 'faturamento', 'repasse', 'imposto', 'cmv', 'margem_contribuicao', 'custo_cadastrado'].filter(k => !(k in ix));
    if (falta.length) throw new Error('FORMATO: faltam colunas no CSV: ' + falta.join(', '));
    const num = s => parseFloat(String(s || '0').replace(/\./g, '').replace(',', '.')) || 0;
    const g = {}, skusSemCusto = new Set();
    for (const l of linhas.slice(1)) {
      const c = l.split(';');
      const m = String(c[ix.data]).match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
      const loja = String(c[ix.loja] || '').trim();
      if (!m || !loja) continue;
      const data = `${m[3]}-${m[2]}-${m[1]}`;
      const o = g[data + '|' + loja] || (g[data + '|' + loja] = { data, loja, canal: c[ix.canal], p: 0, a: 0, x: 0, d: 0, f: 0, r: 0, v: 0, i: 0, m: 0, s: 0 });
      const sit = c[ix.situacao];
      if (sit.startsWith('Conclu')) {
        if (num(c[ix.faturamento]) === 0) o.a++; else o.p++;
        o.f += num(c[ix.faturamento]); o.r += num(c[ix.repasse]); o.v += num(c[ix.cmv]); o.i += num(c[ix.imposto]); o.m += num(c[ix.margem_contribuicao]);
        if (c[ix.custo_cadastrado] !== 'Sim') { o.s++; skusSemCusto.add(loja + ': ' + c[ix.produtos]); }
      } else if (sit.startsWith('Cancel')) o.x++;
      else if (sit.startsWith('Devol')) o.d++;
    }
    const grupos = Object.values(g).sort((a, b) => a.data.localeCompare(b.data) || a.loja.localeCompare(b.loja));
    // sem pedidos no período é sinal de falha na leitura: não gravar nada
    if (!grupos.length || !dias.length) throw new Error('VAZIO: o Ecommerce Financeiro não devolveu dados de ' + de + ' a ' + ate);

    const q = s => "'" + String(s).replace(/'/g, "''") + "'";
    const n2 = x => +x.toFixed(2);
    const vp = grupos.map(o => `(${q(o.data)},${q(o.loja)},${q(o.canal)},${o.p},${o.a},${o.x},${o.d},${n2(o.f)},${n2(o.r)},${n2(o.v)},${n2(o.i)},${n2(o.m)},${o.s})`).join(',');
    const va = dias.map(d => `(${q(d.data)},${n2(d.ads)})`).join(',');
    const sql = `with p(data,loja,canal,pedidos,amostras,cancelados,devolvidos,faturamento,repasse,cmv,imposto,margem,sem_custo) as (values ${vp}),
a(data,valor) as (values ${va}),
gp as (insert into public.fin_pedidos_dia (data,loja,canal,pedidos,amostras,cancelados,devolvidos,faturamento,repasse,cmv,imposto,margem,sem_custo,importado_em)
 select p.data::date,loja,canal,pedidos,amostras,cancelados,devolvidos,faturamento,repasse,cmv,imposto,margem,sem_custo,now() from p
 on conflict (data,loja) do update set canal=excluded.canal,pedidos=excluded.pedidos,amostras=excluded.amostras,cancelados=excluded.cancelados,devolvidos=excluded.devolvidos,faturamento=excluded.faturamento,repasse=excluded.repasse,cmv=excluded.cmv,imposto=excluded.imposto,margem=excluded.margem,sem_custo=excluded.sem_custo,importado_em=excluded.importado_em
 returning faturamento,margem),
ga as (insert into public.fin_ads_dia (data,valor) select a.data::date,valor from a on conflict (data) do update set valor=excluded.valor returning valor)
select (select count(*) from gp) linhas, (select sum(faturamento) from gp) faturamento, (select sum(margem) from gp) margem, (select count(*) from ga) dias_ads, (select sum(valor) from ga) ads;`;

    const margemCsv = {};
    grupos.forEach(o => margemCsv[o.data] = (margemCsv[o.data] || 0) + o.m);
    return {
      periodo: [de, ate],
      conferencia: {
        linhas: grupos.length,
        faturamento: n2(grupos.reduce((s, o) => s + o.f, 0)),
        margem: n2(grupos.reduce((s, o) => s + o.m, 0)),
        dias_ads: dias.length,
        ads: n2(dias.reduce((s, d) => s + d.ads, 0)),
      },
      diasQueNaoBatemComDashboard: dias.filter(d => Math.abs((margemCsv[d.data] || 0) - d.margem) > 1).map(d => d.data),
      pedidosSemCusto: grupos.reduce((s, o) => s + o.s, 0),
      skusSemCusto: [...skusSemCusto],
      sql,
    };
  } catch (e) {
    return { erro: e.message };
  }
})(14)

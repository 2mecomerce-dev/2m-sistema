-- ============================================================
-- 0017 — Lucro Real
--
-- Aba "Lucro Real" (admin): pega o resultado diário do Ecommerce
-- Financeiro (CSV de "Pedidos de venda", importado pela própria aba) +
-- o gasto de anúncios do dia, desconta os custos fixos da operação e
-- mostra o ponto de equilíbrio diário.
--
-- O Ecommerce Financeiro não tem API pública; por isso a entrada é por
-- arquivo exportado (CSV) e digitação do valor de Ads.
-- ============================================================

create table if not exists public.custos_fixos (
  id          bigint generated always as identity primary key,
  nome        text          not null,
  categoria   text          not null default 'Outros',
  valor_mensal numeric(12,2) not null check (valor_mensal >= 0),
  mes_inicio  date          not null,
  mes_fim     date,
  created_at  timestamptz   not null default now(),
  updated_at  timestamptz   not null default now(),
  check (mes_fim is null or mes_fim >= mes_inicio)
);
comment on table public.custos_fixos is 'Custos fixos mensais da operação. mes_inicio/mes_fim guardam o 1º dia do mês; mes_fim nulo = continua valendo.';

create table if not exists public.fin_pedidos_dia (
  data        date          not null,
  loja        text          not null,
  canal       text,
  pedidos     integer       not null default 0,
  amostras    integer       not null default 0,
  cancelados  integer       not null default 0,
  devolvidos  integer       not null default 0,
  faturamento numeric(12,2) not null default 0,
  repasse     numeric(12,2) not null default 0,
  cmv         numeric(12,2) not null default 0,
  imposto     numeric(12,2) not null default 0,
  margem      numeric(12,2) not null default 0,
  sem_custo   integer       not null default 0,
  importado_em timestamptz  not null default now(),
  primary key (data, loja)
);
comment on table public.fin_pedidos_dia is 'Resumo por dia e loja do CSV de pedidos do Ecommerce Financeiro. margem = margem de contribuição (antes dos Ads).';

create table if not exists public.fin_ads_dia (
  data        date          not null primary key,
  valor       numeric(12,2) not null check (valor >= 0),
  updated_at  timestamptz   not null default now()
);
comment on table public.fin_ads_dia is 'Gasto total de anúncios do dia (todas as lojas), como mostrado no dashboard do Ecommerce Financeiro.';

drop trigger if exists custos_fixos_touch on public.custos_fixos;
create trigger custos_fixos_touch before update on public.custos_fixos
  for each row execute function public.touch_updated_at();
drop trigger if exists fin_ads_dia_touch on public.fin_ads_dia;
create trigger fin_ads_dia_touch before update on public.fin_ads_dia
  for each row execute function public.touch_updated_at();

alter table public.custos_fixos    enable row level security;
alter table public.fin_pedidos_dia enable row level security;
alter table public.fin_ads_dia     enable row level security;

drop policy if exists custos_fixos_admin_all on public.custos_fixos;
create policy custos_fixos_admin_all on public.custos_fixos
  for all to authenticated using (public.is_admin()) with check (public.is_admin());
drop policy if exists fin_pedidos_dia_admin_all on public.fin_pedidos_dia;
create policy fin_pedidos_dia_admin_all on public.fin_pedidos_dia
  for all to authenticated using (public.is_admin()) with check (public.is_admin());
drop policy if exists fin_ads_dia_admin_all on public.fin_ads_dia;
create policy fin_ads_dia_admin_all on public.fin_ads_dia
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

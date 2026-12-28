begin;

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

-- Explicit per-function grants will be required as RPCs are introduced.
alter default privileges revoke execute on functions from public, anon, authenticated;
alter default privileges in schema public revoke execute on functions from public, anon, authenticated;
alter default privileges in schema private revoke execute on functions from public, anon, authenticated;

create type public.app_role as enum ('supervisor','junior','senior','admin');
create type public.inspection_state as enum ('draft','submitted');
create type public.answer_value as enum ('ok','defect','na');
create type public.evidence_state as enum ('reserved','ready','failed','removed');
create type public.defect_state as enum ('open','under_review','resolved','closed');
create type public.job_state as enum ('pending','processing','retry','done','dead');

create table public.profiles (
  id uuid primary key references auth.users(id) on delete restrict,
  display_name text not null check (length(btrim(display_name)) between 1 and 120),
  role public.app_role not null,
  active boolean not null default true,
  must_change_password boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.sites (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (length(btrim(name)) between 1 and 120),
  active boolean not null default true
);

create table public.site_memberships (
  profile_id uuid references public.profiles(id) on delete restrict,
  site_id uuid references public.sites(id) on delete restrict,
  primary key (profile_id,site_id)
);

create table public.vehicles (
  id uuid primary key default gen_random_uuid(),
  registration text not null,
  category text not null,
  site_id uuid not null references public.sites(id),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  check (registration = upper(btrim(registration)) and length(registration) between 1 and 32)
);
create unique index vehicles_reg_uq on public.vehicles(registration);

create table public.drivers (
  id uuid primary key default gen_random_uuid(),
  employee_code text not null unique check(length(btrim(employee_code)) between 1 and 64),
  display_name text not null check(length(btrim(display_name)) between 1 and 120),
  site_id uuid not null references public.sites(id),
  active boolean not null default true
);

create table public.assignments (
  id uuid primary key default gen_random_uuid(),
  vehicle_id uuid not null references public.vehicles(id),
  supervisor_id uuid not null references public.profiles(id),
  valid_from date not null,
  valid_until date,
  check (valid_until is null or valid_until >= valid_from)
);
create index assignments_scope_idx on public.assignments(supervisor_id,vehicle_id,valid_from,valid_until);

create index vehicles_site_idx on public.vehicles(site_id);
create index drivers_site_idx on public.drivers(site_id);
create index assignments_vehicle_idx on public.assignments(vehicle_id,valid_from,valid_until);

create table public.checklist_templates (
  id uuid primary key default gen_random_uuid(),
  code text not null, version integer not null check(version > 0),
  category text not null, title text not null,
  published_at timestamptz,
  demo_only boolean not null default false,
  unique(category,id),
  unique(code, version)
);
-- Explicit active template pointer; switching does not modify old versions.

create table public.category_templates (
  category text primary key,
  template_id uuid not null,
  foreign key (category, template_id) references public.checklist_templates(category, id)
);

create table public.checklist_items (
  id uuid primary key default gen_random_uuid(),
  template_id uuid not null references public.checklist_templates(id),
  item_code text not null, section text not null,
  label_en text not null, label_si text,
  required boolean not null default true,
  allow_na boolean not null default true,
  photo_required_on_defect boolean not null default false,
  sort_order integer not null check(sort_order > 0),
  unique(template_id,item_code), unique(template_id,sort_order),
  unique(template_id,id)
);

create table public.inspections (
  id uuid primary key default gen_random_uuid(),
  vehicle_id uuid not null references public.vehicles(id),
  site_id uuid not null references public.sites(id),
  supervisor_id uuid not null references public.profiles(id),
  driver_id uuid references public.drivers(id),
  template_id uuid not null references public.checklist_templates(id),
  inspection_date date not null,
  slot text not null default 'daily',
  state public.inspection_state not null default 'draft',
  mileage_km integer check(mileage_km >= 0),
  additional_remarks text check(length(additional_remarks) <= 4000),
  attested boolean not null default false,
  vehicle_registration_snapshot text not null,
  site_name_snapshot text not null,
  driver_name_snapshot text,
  supervisor_name_snapshot text not null,
  reference text unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  submitted_at timestamptz,
  draft_version integer not null default 1 check(draft_version > 0),
  unique(id,template_id),
  check ((state='draft' and submitted_at is null and reference is null)
      or (state='submitted' and submitted_at is not null and reference is not null and attested))
);
-- One canonical submitted inspection per vehicle/date/slot; drafts may coexist but are reconciled.
create unique index one_inspection_per_slot
  on public.inspections(vehicle_id,inspection_date,slot) where state='submitted';
create index inspections_site_date on public.inspections(site_id,inspection_date desc);
create index inspections_owner_date on public.inspections(supervisor_id,inspection_date desc);
create index inspections_vehicle_date on public.inspections(vehicle_id,inspection_date desc);

create table public.inspection_responses (
  inspection_id uuid not null,
  template_id uuid not null,
  item_id uuid not null,
  answer public.answer_value not null,
  remarks text check(length(remarks) <= 2000),
  primary key(inspection_id,item_id),
  foreign key (inspection_id,template_id) references public.inspections(id,template_id),
  foreign key (template_id,item_id) references public.checklist_items(template_id,id),
  check(answer <> 'defect' or (remarks is not null and remarks ~ '[^[:space:]]'))
);

create table public.inspection_photos (
  id uuid primary key default gen_random_uuid(),
  inspection_id uuid not null,
  template_id uuid not null,
  item_id uuid,
  status public.evidence_state not null default 'reserved',
  drive_file_id text unique,
  sha256 text check(sha256 is null or sha256 ~ '^[0-9a-f]{64}$'),
  mime_type text check(mime_type in ('image/jpeg','image/png')),
  bytes integer check(bytes > 0 and bytes <= 2097152),
  created_at timestamptz not null default now(),
  foreign key (inspection_id,template_id) references public.inspections(id,template_id),
  foreign key (template_id,item_id) references public.checklist_items(template_id,id),
  check (status <> 'ready' or
    (drive_file_id is not null and sha256 is not null and mime_type is not null and bytes is not null))
);
create index photos_inspection_idx on public.inspection_photos(inspection_id);

create table public.defects (
  id uuid primary key default gen_random_uuid(),
  inspection_id uuid not null,
  item_id uuid not null,
  state public.defect_state not null default 'open',
  created_at timestamptz not null default now(),
  unique(inspection_id,item_id),
  foreign key (inspection_id,item_id) references public.inspection_responses(inspection_id,item_id)
);

create table public.defect_events (
  id bigint generated always as identity primary key,
  defect_id uuid not null references public.defects(id),
  actor_id uuid not null references public.profiles(id),
  new_state public.defect_state not null,
  note text not null check(length(btrim(note)) between 1 and 2000),
  created_at timestamptz not null default now()
);

create index defect_events_defect_idx on public.defect_events(defect_id,created_at);

create table public.inspection_corrections (
  id uuid primary key default gen_random_uuid(),
  inspection_id uuid not null references public.inspections(id),
  actor_id uuid not null references public.profiles(id),
  reason text not null check(length(btrim(reason)) between 1 and 2000),
  correction jsonb not null check(jsonb_typeof(correction)='object'),
  created_at timestamptz not null default now()
);

create index corrections_inspection_idx on public.inspection_corrections(inspection_id,created_at);

create table public.audit_logs (
  id bigint generated always as identity primary key,
  actor_id uuid references public.profiles(id),
  action text not null,
  entity_type text not null,
  entity_id uuid,
  metadata jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create index audit_created_idx on public.audit_logs(created_at desc);

create table public.sync_jobs (
  id uuid primary key default gen_random_uuid(),
  inspection_id uuid not null references public.inspections(id),
  event_key text not null unique,
  state public.job_state not null default 'pending',
  attempts integer not null default 0 check(attempts >= 0),
  next_attempt_at timestamptz not null default now(),
  locked_until timestamptz,
  lease_token uuid,
  last_error text,
  created_at timestamptz not null default now(),
  completed_at timestamptz
);
create index sync_due_idx on public.sync_jobs(state,next_attempt_at);
-- Fixed destination row mapping for replay-safe writes. Key = summary/response/evidence/correction entity.

create table private.sheet_rows (
  workbook_period text not null,
  tab text not null,
  entity_key text not null,
  row_no integer not null check(row_no >= 2),
  primary key(workbook_period,tab,entity_key),
  unique(workbook_period,tab,row_no)
);

create table private.sheet_counters (
  workbook_period text not null, tab text not null,
  next_row integer not null default 2,
  primary key(workbook_period,tab)
);

create table private.workbooks (
  workbook_period text primary key,
  spreadsheet_id text not null unique,
  created_at timestamptz not null default now()
);

create table private.request_keys (
  actor_id uuid not null references public.profiles(id),
  operation text not null,
  idempotency_key uuid not null,
  request_hash text not null,
  result jsonb,
  created_at timestamptz not null default now(),
  primary key(actor_id,operation,idempotency_key)
);
create sequence private.inspection_reference_seq;

-- Supabase projects may have automatic grants. Deny access before the transaction
-- is visible. Phase 2 adds only scoped SELECT policies and restricted server RPCs.
alter table public.profiles enable row level security;
alter table public.sites enable row level security;
alter table public.site_memberships enable row level security;
alter table public.vehicles enable row level security;
alter table public.drivers enable row level security;
alter table public.assignments enable row level security;
alter table public.checklist_templates enable row level security;
alter table public.category_templates enable row level security;
alter table public.checklist_items enable row level security;
alter table public.inspections enable row level security;
alter table public.inspection_responses enable row level security;
alter table public.inspection_photos enable row level security;
alter table public.defects enable row level security;
alter table public.defect_events enable row level security;
alter table public.inspection_corrections enable row level security;
alter table public.audit_logs enable row level security;
alter table public.sync_jobs enable row level security;
alter table private.sheet_rows enable row level security;
alter table private.sheet_counters enable row level security;
alter table private.workbooks enable row level security;
alter table private.request_keys enable row level security;

revoke all on table
  public.profiles,
  public.sites,
  public.site_memberships,
  public.vehicles,
  public.drivers,
  public.assignments,
  public.checklist_templates,
  public.category_templates,
  public.checklist_items,
  public.inspections,
  public.inspection_responses,
  public.inspection_photos,
  public.defects,
  public.defect_events,
  public.inspection_corrections,
  public.audit_logs,
  public.sync_jobs,
  private.sheet_rows,
  private.sheet_counters,
  private.workbooks,
  private.request_keys
from public, anon, authenticated;
revoke all on sequence public.defect_events_id_seq, public.audit_logs_id_seq,
  private.inspection_reference_seq from public, anon, authenticated;

commit;

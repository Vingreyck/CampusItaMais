import {
  boolean,
  customType,
  date,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow();
const updatedAt = () => timestamp('updated_at', { withTimezone: true }).notNull().defaultNow();

/**
 * Chaves de acesso ao painel (não existe login com senha).
 * Cada pessoa recebe um link-chave pessoal; guardamos só o hash SHA-256 do token.
 * A chave mestra vem da variável ADMIN_ACCESS_KEY e é sincronizada na inicialização.
 */
export const accessKeys = pgTable('access_keys', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  email: text('email').notNull().default(''),
  tokenHash: text('token_hash').notNull().unique(),
  isMaster: boolean('is_master').notNull().default(false),
  // diretoria (abre em "Meu dia") | equipe (abre no quadro). Só muda a tela inicial: todos veem o painel inteiro.
  role: text('role').notNull().default('equipe'),
  createdAt: createdAt(),
  lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
  revokedAt: timestamp('revoked_at', { withTimezone: true }),
});

// Alias para manter as FKs legíveis: "quem fez" = dono da chave de acesso.
const users = accessKeys;

export const tasks = pgTable(
  'tasks',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    code: serial('code').notNull(),
    title: text('title').notNull(),
    description: text('description').notNull().default(''),
    // ideia | a_fazer | em_andamento | em_analise | concluido
    status: text('status').notNull().default('ideia'),
    position: doublePrecision('position').notNull().default(0),
    // mais_alta | alta | media | baixa | mais_baixa (mesma escala do Jira)
    priority: text('priority').notNull().default('media'),
    // nenhuma | outro_setor | reitoria | externo — de quem depende o andamento (diferente de prioridade)
    dependency: text('dependency').notNull().default('nenhuma'),
    dependencyNote: text('dependency_note').notNull().default(''),
    category: text('category').notNull().default(''),
    responsibleName: text('responsible_name').notNull().default(''),
    responsibleEmail: text('responsible_email').notNull().default(''),
    startDate: date('start_date'),
    dueDate: date('due_date'),
    completedAt: date('completed_at'),
    isPublic: boolean('is_public').notNull().default(true),
    isDemo: boolean('is_demo').notNull().default(false),
    // Posição no campus 3D (coordenadas do mundo, plano XZ)
    posX: doublePrecision('pos_x'),
    posZ: doublePrecision('pos_z'),
    coverDocumentId: uuid('cover_document_id'),
    // Chave de origem quando importado (ex.: KAN-11 do Jira) — permite reimportar sem duplicar.
    externalKey: text('external_key').unique(),
    createdById: uuid('created_by_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('tasks_status_idx').on(t.status)],
);

export const subtasks = pgTable(
  'subtasks',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    taskId: uuid('task_id')
      .notNull()
      .references(() => tasks.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    description: text('description').notNull().default(''),
    done: boolean('done').notNull().default(false),
    responsibleName: text('responsible_name').notNull().default(''),
    responsibleEmail: text('responsible_email').notNull().default(''),
    dueDate: date('due_date'),
    completedAt: date('completed_at'),
    position: doublePrecision('position').notNull().default(0),
    externalKey: text('external_key').unique(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('subtasks_task_idx').on(t.taskId)],
);

export const documents = pgTable(
  'documents',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    taskId: uuid('task_id')
      .notNull()
      .references(() => tasks.id, { onDelete: 'cascade' }),
    originalName: text('original_name').notNull(),
    storedName: text('stored_name').notNull(),
    mimeType: text('mime_type').notNull(),
    size: integer('size').notNull(),
    isPublic: boolean('is_public').notNull().default(false),
    uploadedById: uuid('uploaded_by_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
  },
  (t) => [index('documents_task_idx').on(t.taskId)],
);

export const notifications = pgTable(
  'notifications',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    taskId: uuid('task_id')
      .notNull()
      .references(() => tasks.id, { onDelete: 'cascade' }),
    subtaskId: uuid('subtask_id').references(() => subtasks.id, { onDelete: 'cascade' }),
    email: text('email').notNull(),
    // sent | failed | simulated
    status: text('status').notNull(),
    error: text('error'),
    sentById: uuid('sent_by_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
  },
  (t) => [index('notifications_task_idx').on(t.taskId)],
);

export const activities = pgTable(
  'activities',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    taskId: uuid('task_id')
      .notNull()
      .references(() => tasks.id, { onDelete: 'cascade' }),
    subtaskId: uuid('subtask_id'),
    type: text('type').notNull(),
    message: text('message').notNull(),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
    userName: text('user_name').notNull().default(''),
    createdAt: createdAt(),
  },
  (t) => [index('activities_task_idx').on(t.taskId), index('activities_created_idx').on(t.createdAt)],
);

export const comments = pgTable(
  'comments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    taskId: uuid('task_id')
      .notNull()
      .references(() => tasks.id, { onDelete: 'cascade' }),
    authorId: uuid('author_id').references(() => users.id, { onDelete: 'set null' }),
    authorName: text('author_name').notNull().default(''),
    externalKey: text('external_key').unique(),
    body: text('body').notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('comments_task_idx').on(t.taskId)],
);

/** Pares chave/valor internos (ex.: se a demonstração já foi criada uma vez). */
export const appMeta = pgTable('app_meta', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
});

/**
 * Mapeamento de impedimentos: obstáculos que dificultam ou impedem a execução das ações do Plano de Gestão.
 * Ficam guardados para sempre (não há exclusão): resolvidos viram histórico institucional.
 */
export const impediments = pgTable(
  'impediments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    code: serial('code').notNull(),
    // Ação do plano afetada. Se a ação for excluída, o impedimento permanece (task_id fica vazio).
    taskId: uuid('task_id').references(() => tasks.id, { onDelete: 'set null' }),
    // Texto livre para quando não há ação cadastrada (ex.: o eixo "Infraestrutura").
    actionText: text('action_text').notNull().default(''),
    title: text('title').notNull(),
    description: text('description').notNull().default(''),
    // financeiro | estrutural | administrativo | operacional | outros
    category: text('category').notNull().default('outros'),
    // baixo | medio | alto
    impact: text('impact').notNull().default('medio'),
    responsibleName: text('responsible_name').notNull().default(''),
    measure: text('measure').notNull().default(''),
    dueDate: date('due_date'),
    // em_analise | em_resolucao | resolvido
    status: text('status').notNull().default('em_analise'),
    resolvedAt: date('resolved_at'),
    createdById: uuid('created_by_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('impediments_status_idx').on(t.status), index('impediments_task_idx').on(t.taskId)],
);

export const impedimentEvents = pgTable(
  'impediment_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    impedimentId: uuid('impediment_id')
      .notNull()
      .references(() => impediments.id, { onDelete: 'cascade' }),
    message: text('message').notNull(),
    userName: text('user_name').notNull().default(''),
    createdAt: createdAt(),
  },
  (t) => [index('impediment_events_idx').on(t.impedimentId)],
);

export type TaskRow = typeof tasks.$inferSelect;
export type SubtaskRow = typeof subtasks.$inferSelect;
export type DocumentRow = typeof documents.$inferSelect;

/**
 * Agenda da Direção: reuniões do dia (presenciais, cadastradas em segundos por texto ou voz).
 * Ligada a um setor, a reunião já nasce com a pauta (ações com subtarefa citando o setor).
 */
export const agenda = pgTable(
  'agenda',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    date: date('date').notNull(),
    // HH:MM ou vazio (sem horário definido)
    time: text('time').notNull().default(''),
    // Com quem: setor ou pessoa, como foi escrito
    withWhom: text('with_whom').notNull(),
    // Sigla do setor reconhecida (vazia quando é uma pessoa)
    sector: text('sector').notNull().default(''),
    notes: text('notes').notNull().default(''),
    // agendada | realizada | cancelada
    status: text('status').notNull().default('agendada'),
    // Resultado / ata (texto ou ditado)
    result: text('result').notNull().default(''),
    closedAt: timestamp('closed_at', { withTimezone: true }),
    createdById: uuid('created_by_id').references(() => users.id, { onDelete: 'set null' }),
    createdByName: text('created_by_name').notNull().default(''),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('agenda_date_idx').on(t.date)],
);

/** Lista pessoal (tarefas e notas): visível só para o dono da chave, ninguém mais. */
export const personalItems = pgTable(
  'personal_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ownerId: uuid('owner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    text: text('text').notNull(),
    done: boolean('done').notNull().default(false),
    doneAt: timestamp('done_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index('personal_items_owner_idx').on(t.ownerId)],
);

/** Bytes crus (áudio). Só fica guardado até o trecho ser transcrito. */
const bytea = customType<{ data: Buffer; driverData: Buffer | Uint8Array }>({
  dataType: () => 'bytea',
  fromDriver: (v) => (Buffer.isBuffer(v) ? v : Buffer.from(v)),
});

/**
 * Gravação de reunião (fase 2 do Meu dia). O celular envia trechos de alguns minutos durante a reunião;
 * cada trecho é transcrito e o áudio apagado. No fim, a IA separa o que importa e propõe as mudanças.
 * status: gravando | processando | pronto | aplicado | erro
 */
export const recordings = pgTable(
  'recordings',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    meetingId: uuid('meeting_id')
      .notNull()
      .references(() => agenda.id, { onDelete: 'cascade' }),
    status: text('status').notNull().default('gravando'),
    step: text('step').notNull().default(''),
    error: text('error').notNull().default(''),
    adhoc: boolean('adhoc').notNull().default(false),
    durationS: integer('duration_s').notNull().default(0),
    transcript: text('transcript').notNull().default(''),
    proposal: jsonb('proposal'),
    createdById: uuid('created_by_id').references(() => users.id, { onDelete: 'set null' }),
    createdByName: text('created_by_name').notNull().default(''),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('recordings_meeting_idx').on(t.meetingId)],
);

/** Trechos de uma gravação. status: pendente | ok | erro */
export const recordingParts = pgTable(
  'recording_parts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    recordingId: uuid('recording_id')
      .notNull()
      .references(() => recordings.id, { onDelete: 'cascade' }),
    seq: integer('seq').notNull(),
    durationS: integer('duration_s').notNull().default(0),
    mime: text('mime').notNull().default(''),
    audio: bytea('audio'),
    text: text('text'),
    /** Pontos relevantes do trecho (reunião longa: separados durante a própria reunião) */
    points: jsonb('points'),
    status: text('status').notNull().default('pendente'),
    error: text('error').notNull().default(''),
    attempts: integer('attempts').notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('recording_parts_seq_idx').on(t.recordingId, t.seq)],
);

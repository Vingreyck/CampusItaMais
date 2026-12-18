import type { Dependency, Status } from '@shared/types';

export type Priority = 'mais_alta' | 'alta' | 'media' | 'baixa' | 'mais_baixa';

export type Role = 'diretoria' | 'equipe';

export interface Me {
  id: string;
  name: string;
  email: string;
  isMaster: boolean;
  role: Role;
}

export interface TaskSummary {
  id: string;
  code: number;
  title: string;
  description: string;
  status: Status;
  position: number;
  priority: Priority;
  dependency: Dependency;
  dependencyNote: string;
  category: string;
  responsibleName: string;
  responsibleEmail: string;
  startDate: string | null;
  dueDate: string | null;
  completedAt: string | null;
  isPublic: boolean;
  isDemo: boolean;
  posX: number | null;
  posZ: number | null;
  coverDocumentId: string | null;
  createdAt: string;
  updatedAt: string;
  subtaskTotal: number;
  subtaskDone: number;
  documentCount: number;
}

export interface Subtask {
  id: string;
  taskId: string;
  title: string;
  description: string;
  done: boolean;
  responsibleName: string;
  responsibleEmail: string;
  dueDate: string | null;
  completedAt: string | null;
  position: number;
}

export interface DocumentItem {
  id: string;
  taskId: string;
  name: string;
  mimeType: string;
  size: number;
  isPublic: boolean;
  isImage: boolean;
  url: string;
  createdAt: string;
}

export interface NotificationItem {
  id: string;
  subtaskId: string | null;
  email: string;
  status: 'sent' | 'failed' | 'simulated';
  error: string | null;
  createdAt: string;
  sentByName: string | null;
}

export interface CommentItem {
  id: string;
  authorId: string | null;
  authorName: string;
  body: string;
  createdAt: string;
  updatedAt: string;
}

export interface Activity {
  id: string;
  type: string;
  message: string;
  userName: string;
  createdAt: string;
}

export interface TaskDetail extends TaskSummary {
  createdByName: string | null;
  subtasks: Subtask[];
  documents: DocumentItem[];
  notifications: NotificationItem[];
  comments: CommentItem[];
  activities: Activity[];
}

export interface AccessKey {
  id: string;
  name: string;
  email: string;
  isMaster: boolean;
  role: Role;
  createdAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
}

export type TaskWithSubtasks = TaskSummary & { subtasks: Subtask[] };

export interface Report {
  from: string;
  to: string;
  generatedAt: string;
  generatedBy: string;
  summary: {
    completedTasks: number;
    completedSubtasks: number;
    createdTasks: number;
    inProgress: number;
    planned: number;
    activities: number;
    totalTasks: number;
  };
  statusCounts: Record<Status, number>;
  completedTasks: TaskWithSubtasks[];
  completedSubtasks: (Subtask & { taskTitle: string; taskCode: number })[];
  createdTasks: TaskWithSubtasks[];
  inProgress: TaskWithSubtasks[];
  planned: TaskWithSubtasks[];
  activities: (Activity & { taskId: string; taskTitle: string; taskCode: number })[];
}

export type ImpCategory = 'financeiro' | 'estrutural' | 'administrativo' | 'operacional' | 'outros';
export type ImpImpact = 'baixo' | 'medio' | 'alto';
export type ImpStatus = 'em_analise' | 'em_resolucao' | 'resolvido';

export interface Impediment {
  id: string;
  code: number;
  title: string;
  description: string;
  category: ImpCategory;
  impact: ImpImpact;
  responsibleName: string;
  measure: string;
  dueDate: string | null;
  status: ImpStatus;
  resolvedAt: string | null;
  taskId: string | null;
  actionText: string;
  task: { id: string; code: number; title: string; category: string } | null;
  createdAt: string;
  updatedAt: string;
}

export interface ImpedimentDetail extends Impediment {
  events: { id: string; message: string; userName: string; createdAt: string }[];
}

export type MeetingSubtask = Subtask & { isMeeting: boolean };

export interface SectorStat {
  sector: string;
  tasks: number;
  pendingSubtasks: number;
  pendingMeetings: number;
}

export interface AgendaItem {
  task: TaskSummary;
  matches: MeetingSubtask[];
  otherPending: string[];
  dependencyHit: boolean;
  openImpediments: string[];
}

export interface SuggestedItem {
  task: TaskSummary;
  hits: string[];
  openImpediments: string[];
}

export interface Agenda {
  sector: string;
  area: { words: string[]; custom: boolean };
  suggested: SuggestedItem[];
  generatedAt: string;
  generatedBy: string;
  today: string;
  agenda: AgendaItem[];
  handled: AgendaItem[];
  summary: { actions: number; pendingSubtasks: number; highestPriority: number };
}

export interface Analysis {
  status: Status;
  priority: Priority;
  generatedAt: string;
  generatedBy: string;
  today: string;
  summary: { actions: number; withoutSubtasks: number; withoutResponsible: number; overdue: number; dependent: number; pendingMeetings: number };
  sectors: SectorStat[];
  items: { task: TaskSummary; subtasks: MeetingSubtask[]; sectors: string[]; alerts: string[]; openImpediments: string[] }[];
}

export interface FollowLine {
  code?: number;
  title: string;
  detail: string;
}
export interface FollowTopic {
  number: number;
  title: string;
  scope: string;
  lines: FollowLine[];
  more: number;
}
export interface FollowupConfig {
  responsavel: string;
  coordenacao: string;
  apoio: string[];
}
export interface MonthCounts {
  date: string;
  total: number;
  a_fazer: number;
  em_andamento: number;
  em_analise: number;
  concluido: number;
  stepsTotal: number;
  stepsDone: number;
}
export interface Followup {
  generatedAt: string;
  generatedBy: string;
  today: string;
  counts: MonthCounts;
  topics: FollowTopic[];
  limit: number;
  config: FollowupConfig;
}
export interface MeetingRow {
  date: string | null;
  sector: string;
  topics: string[];
  status: string;
}
export interface MonthTexts {
  apresentacao: string;
  desenvolvimento: string;
  consideracoes: string;
}
export interface Monthly {
  month: string;
  monthLabel: string;
  from: string;
  to: string;
  today: string;
  generatedAt: string;
  generatedBy: string;
  counts: MonthCounts;
  evolution: (MonthCounts & { month: string })[];
  totals: { activities: number; created: number; completed: number; completedSubtasks: number; meetingsDone: number };
  advances: { completedTasks: { code: number; title: string; date: string | null }[]; meetingsDone: MeetingRow[] };
  meetingsMonth: MeetingRow[];
  meetingsUpcoming: MeetingRow[];
  defaults: MonthTexts;
  texts: MonthTexts;
  edited: boolean;
  config: FollowupConfig;
  ai: boolean;
}

// ─────────────── Meu dia ───────────────
export type MeetingStatus = 'agendada' | 'realizada' | 'cancelada';
export interface AgendaMeeting {
  id: string;
  date: string;
  time: string;
  withWhom: string;
  sector: string;
  notes: string;
  status: MeetingStatus;
  result: string;
  closedAt: string | null;
  createdByName: string;
  recording?: { id: string; status: RecordingStatus } | null;
}
export type RecordingStatus = 'gravando' | 'processando' | 'pronto' | 'aplicado' | 'erro';
export interface RecordingProposal {
  withWhom: string | null;
  summary: string;
  decisions: string[];
  actions: { what: string; who: string | null; due: string | null }[];
  complete: { subtaskId: string; title: string; taskId: string; taskCode: number; taskTitle: string }[];
  newSteps: { taskId: string; taskCode: number; taskTitle: string; title: string; responsibleName: string; dueDate: string | null }[];
  meetings: { date: string; time: string; withWhom: string; notes: string }[];
  personal: string[];
  tasks: { id: string; code: number; title: string }[];
  ata: string;
}
export interface Recording {
  id: string;
  meetingId: string;
  status: RecordingStatus;
  step: string;
  error: string;
  adhoc: boolean;
  durationS: number;
  parts: { total: number; done: number; seqs: number[] };
  hasTranscript: boolean;
  proposal: RecordingProposal | null;
}
export interface MeetingPautaItem {
  task: { id: string; code: number; title: string; priority: Priority; status: Status };
  pending: { id: string; title: string }[];
  impediments: number;
}
export interface MeetingPauta {
  items: MeetingPautaItem[];
  more: number;
  suggested: number;
}
export interface ParsedMeeting {
  date: string;
  time: string;
  withWhom: string;
  sector: string;
  notes: string;
  raw: string;
}
export interface PersonalItem {
  id: string;
  text: string;
  done: boolean;
}
export interface MeuDia {
  today: string;
  day: string;
  now: string;
  me: { name: string; role: Role };
  meetings: (AgendaMeeting & { pauta: MeetingPauta | null })[];
  decisions: { task: TaskSummary; reasons: string[]; nextStep: string }[];
  team: { taskId: string; code: number; title: string; people: string[]; messages: string[]; at: string }[];
  teamTotal: number;
  unrecorded: AgendaMeeting[];
  tomorrow: AgendaMeeting[];
  personal: PersonalItem[];
}

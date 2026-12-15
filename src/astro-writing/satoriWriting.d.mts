export type StudioTask = { id: string; skill: string; title: string };
export const studioTasks: StudioTask[];
export function studioStudy(id: string): (Omit<StudioTask, 'id'> & {
  method: string;
  voice: string;
  sources: { reference: string; note: string }[];
}) | null;
export function writingTask(input: unknown): string | null;
export function satoriGuidance(id: string, facts?: unknown): string;
export const satoriVoice: string;
export const satoriPolicy: Readonly<Record<string, unknown>>;
export function draftStudy(family: string, facts?: unknown, surface?: string): string;

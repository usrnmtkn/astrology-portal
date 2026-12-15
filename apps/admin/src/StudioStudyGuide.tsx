import { useState } from "react";
import { AdminDisclosureSummary, AdminSelect } from "./AdminNativeControls";
import { Stack, Text } from "./studio-ds/primitives";
import { studioStudy, studioTasks, writingTask } from "../../../src/astro-writing/satoriWriting.mjs";

const byTitle = [...studioTasks].sort((a, b) => a.title.localeCompare(b.title));

export function DraftStudyGuide({ draft }: { draft: unknown }) {
  const task = writingTask(draft);
  const key = (draft as { contentKey?: string } | null)?.contentKey;
  return <StudioStudyGuide key={JSON.stringify([key, task])} initial={task} choose />;
}

export function StudioStudyGuide({ initial, choose = false }: { initial: string | null; choose?: boolean }) {
  const [selected, setSelected] = useState(initial ?? "");
  const guide = studioStudy(selected);
  if (!guide && !choose) return null;
  const functional = guide?.skill === "tldr-interface";
  return <Stack gap="sm">
    {choose && <label>
      <span>Writing task</span>
      <AdminSelect aria-label="Writing task" value={selected} onChange={event => setSelected(event.target.value)}>
        <option value="">Choose a writing task</option>
        {byTitle.map(({ id, title }) => <option value={id} key={id}>{title}</option>)}
      </AdminSelect>
    </label>}
    {guide && <details>
      <AdminDisclosureSummary>Satori writing guide</AdminDisclosureSummary>
      <Stack gap="sm">
        <Text size="meta" tone="secondary">{guide.title} · {guide.skill}</Text>
        <Text size="body">{guide.method}</Text>
        <Text size="body">{guide.voice}</Text>
        <Text size="meta" tone="secondary">{functional
          ? "Use the verified product state. Consult these notes only for an astrology term."
          : "Study notes explain the technique. Use the chart for facts and approved examples for voice."}</Text>
        {guide.sources.map(({ reference, note }) => <Text size="body" key={note}>
          <strong>{reference}</strong> · {note}
        </Text>)}
      </Stack>
    </details>}
  </Stack>;
}

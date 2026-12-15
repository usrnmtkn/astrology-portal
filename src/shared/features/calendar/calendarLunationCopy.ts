import type { CalendarMoonCycleFacts } from "./calendarMoonCycle.js";

const previousFullMoonVariables = ["previousLunationSign", "previousLunationDate", "previousLunationUrl"] as const;
const variablesByKey = {
  "authored/calendar-moon-context/dayAfterFullMoon": previousFullMoonVariables,
  "authored/calendar-moon-context/afterFullMoon": [...previousFullMoonVariables, "daysSincePreviousLunation"],
} satisfies Record<string, readonly (keyof CalendarMoonCycleFacts)[]>;

type LunationVariable = (typeof variablesByKey)[keyof typeof variablesByKey][number];
export type CalendarLunationCopyFacts = Partial<Pick<CalendarMoonCycleFacts,
  LunationVariable | "previousLunationType">>;

export function calendarLunationCopyVariables(contentKey: string): readonly LunationVariable[] {
  return Object.hasOwn(variablesByKey, contentKey) ? variablesByKey[contentKey as keyof typeof variablesByKey] : [];
}

export function renderCalendarLunationCopy(body: string, contentKey: string, facts: CalendarLunationCopyFacts = {}) {
  const allowed = calendarLunationCopyVariables(contentKey);
  if (!allowed.length) return body;
  const text = body.replace(/\{\{(\w+)\}\}/gu, (token, rawName: string) => {
    const name = allowed.find(variable => variable === rawName);
    if (!name) return token;
    if (name !== "daysSincePreviousLunation" && name.startsWith("previous") && facts.previousLunationType !== "full-moon") return token;
    const value = facts[name];
    if (name === "daysSincePreviousLunation") {
      if (value === 2) return "two";
      if (value === 3) return "three";
      return token;
    }
    return typeof value === "string" && value.trim() ? value : token;
  }).trim();
  return /[{}]/u.test(text) ? "" : text;
}

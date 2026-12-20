export function isPersonalTransitHeadlineKey(key: string) {
  return key.startsWith("authored/transit-aspect/") || key.startsWith("authored/transit-return/");
}

/** Personal transit cards have two authored titles. Never derive one voice from the other. */
export function normalizeFriendTransitHeadline(value: string) {
  return value.replace(/(?<!\{)\{name\}(?!\})/giu, "{{Name}}");
}

export function friendTransitCardHeadline(template: unknown, name: string) {
  if (typeof template !== "string" || !name.trim()) return "";
  const text = template.trim();
  if (!/^[^{}\r\n]*\{\{Name\}\}[^{}\r\n]*$/u.test(text) || text === "{{Name}}") return "";
  return text.replace("{{Name}}", () => name.trim());
}

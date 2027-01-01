// Only for measuring.
export default async function* (source) {
  const t = {};
  for await (const { type, data } of source) if ((type === "test:pass" || type === "test:fail") && data.nesting === 0) t[data.file] = (t[data.file] ?? 0) + data.details.duration_ms;
  for (const [f, ms] of Object.entries(t)) yield `\nTIME ${Math.round(ms)} ${f?.split("/").pop()}`;
}

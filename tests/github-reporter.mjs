// On GitHub, shows each failed test directly on the page of the change. See .github/workflows/ci.yml.
const encode = (s) => s.replaceAll("%", "%25").replaceAll("\r", "%0D").replaceAll("\n", "%0A");

export default async function* github(events) {
  for await (const { type, data } of events) {
    const error = data?.details?.error;
    if (type !== "test:fail" || !error) continue;
    const cause = error.cause ?? error;
    yield `::error title=${encode(data.name).replaceAll(/[,:]/g, " ")}::${encode(String(cause.stack ?? cause).slice(0, 1500))}\n`;
  }
}

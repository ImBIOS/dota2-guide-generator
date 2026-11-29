import { z } from "zod";

const endpoint = "https://api.stratz.com/graphql";
const envelope = z.object({
  data: z.unknown(),
  errors: z.array(z.object({ message: z.string() })).optional(),
  message: z.string().optional(),
});

export async function stratzQuery<T>(query: string, schema: z.ZodType<T>): Promise<T> {
  const token = process.env.STRATZ_API_TOKEN?.trim();
  if (!token) throw new Error("STRATZ_API_TOKEN is required to generate role-specific guides.");
  for (let attempt = 0; ; attempt++) {
    let response: Response;
    try {
      response = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
          "User-Agent": "STRATZ_API",
        },
        body: JSON.stringify({ query }),
        signal: AbortSignal.timeout(60_000),
      });
    } catch (error) {
      if (attempt >= 4) throw error;
      await Bun.sleep(2_000 * 2 ** attempt);
      continue;
    }
    const body = await response.text();
    if (response.ok) {
      const result = envelope.parse(JSON.parse(body));
      if (result.errors?.length) {
        throw new Error(`STRATZ GraphQL: ${[...new Set(result.errors.map((error) => error.message))].join("; ")}`);
      }
      if (!/rate limit/i.test(result.message ?? "")) return schema.parse(result.data);
    }
    const ipCooldown = body.match(/frees up in (\d+) minutes?/i);
    if (attempt >= 4 || !(ipCooldown || response.status === 429 || response.status >= 500 || /rate limit/i.test(body))) {
      throw new Error(`STRATZ HTTP ${response.status}: ${body.slice(0, 250)}`);
    }
    const retryAfter = Number(response.headers.get("retry-after"));
    const delay = ipCooldown ? (Number(ipCooldown[1]) + 1) * 60 : Math.max(retryAfter || 0, 10 * 2 ** attempt);
    console.warn(`STRATZ HTTP ${response.status}. Retrying in ${delay} seconds.`);
    await Bun.sleep(delay * 1_000);
  }
}

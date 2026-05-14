import Anthropic from "@anthropic-ai/sdk"

import {
  CATEGORIES,
  TOTAL_BUDGET,
  sumAllocations,
  type Allocations,
} from "@/lib/country"

// The Anthropic SDK relies on Node's runtime (process, Buffer, streams),
// so we opt out of the Edge runtime for this route.
export const runtime = "nodejs"

// Shape of the JSON body we accept from the client.
interface SimulateRequest {
  countryName?: string
  flag?: string
  notes?: string
  allocations: Allocations
}

// System prompt sets Claude's role for every simulation request.
const SYSTEM_PROMPT = `You are a vivid fictional historian. You narrate the rise, character, and fate of imaginary countries that players design in a game called "Country Creator." Each player distributes a fixed 25 billion dollar (25B) budget across 12 national-priority categories. Higher allocations mean the country invests heavily there; zero means that area is neglected. Let the player's budget choices visibly shape the country's destiny.`

// Renders the user-turn prompt that describes one player's specific country.
function buildUserPrompt({
  countryName,
  flag,
  notes,
  allocations,
}: SimulateRequest): string {
  const spent = sumAllocations(allocations)
  const remaining = TOTAL_BUDGET - spent

  // One line per category so Claude sees both the spending and what it buys.
  const allocationLines = CATEGORIES.map(
    (c) => `- ${c.label} (${c.description}): ${allocations[c.id] ?? 0}B`
  ).join("\n")

  return `A player has just designed this country:

Name: ${countryName?.trim() || "(unnamed)"}
Flag: ${flag || "🏳️"}
Total spent: ${spent}B of ${TOTAL_BUDGET}B (${remaining}B left unspent)

Budget allocations:
${allocationLines}

Additional notes from the player:
${notes?.trim() || "(none)"}

Write a vivid fictional history of this country: its founding, its character, its conflicts, its triumphs and tragedies, and how it fares over time. Let the budget choices visibly shape its destiny — a country that neglected healthcare suffers epidemics; one that overspent on vanity faces unrest; a strong military with weak welfare becomes a fortress state, and so on. Honor the additional notes if any were provided.

Use roughly 600-900 words, organized in 3-5 short sections. Begin each section with a single line starting with "## " followed by the section title (markdown heading). Separate paragraphs with a blank line. Do not use any other markdown formatting.`
}

export async function POST(req: Request): Promise<Response> {
  // Validate the API key up front so we can return a clean 500 instead of
  // a cryptic SDK error stream.
  const apiKey = process.env.ANTHROPIC_API_KEY
  if (!apiKey) {
    return Response.json(
      { error: "ANTHROPIC_API_KEY is not configured on the server." },
      { status: 500 }
    )
  }

  // Parse and lightly validate the request body.
  let body: SimulateRequest
  try {
    body = (await req.json()) as SimulateRequest
  } catch {
    return Response.json({ error: "Invalid JSON body." }, { status: 400 })
  }
  if (!body || typeof body.allocations !== "object" || body.allocations === null) {
    return Response.json(
      { error: "Missing or malformed allocations." },
      { status: 400 }
    )
  }

  const client = new Anthropic({ apiKey })

  // Bridge the SDK's event-based stream into a Web ReadableStream so we can
  // hand it directly to the Response constructor.
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const encoder = new TextEncoder()
      try {
        const llmStream = client.messages.stream({
          model: "claude-haiku-4-5",
          max_tokens: 4096,
          system: SYSTEM_PROMPT,
          messages: [{ role: "user", content: buildUserPrompt(body) }],
        })

        // Forward every text delta to the client as raw UTF-8 bytes.
        llmStream.on("text", (delta) => {
          controller.enqueue(encoder.encode(delta))
        })

        // Wait for completion (or surface an SDK error to the consumer).
        await llmStream.finalMessage()
        controller.close()
      } catch (err) {
        const message = err instanceof Error ? err.message : "Unknown error"
        // Emit the error text inline before closing so the player at least
        // sees what went wrong even after streaming began.
        controller.enqueue(
          new TextEncoder().encode(`\n\n[Simulation error: ${message}]`)
        )
        controller.close()
      }
    },
  })

  return new Response(stream, {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      // Disable buffering on proxies / Next so deltas flush immediately.
      "Cache-Control": "no-store",
      "X-Accel-Buffering": "no",
    },
  })
}

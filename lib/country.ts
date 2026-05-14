// Shared country-creator domain model used by the page, the simulate API route,
// and the simulation dialog. Centralising it avoids drift between the UI labels
// and the text we send to Claude.

// A single spendable category in the country builder.
export interface Category {
  id: string
  label: string
  // Short human-readable description of what funding this category buys.
  // Sent verbatim in the LLM prompt so the model can reason about consequences.
  description: string
}

// Total spendable budget, expressed in billions of dollars (B).
export const TOTAL_BUDGET = 25

// Increment per slider tick; whole-billion granularity keeps the math clean.
export const STEP = 1

// The 12 fixed categories that share the budget. Order here determines grid order
// and the order in which allocations are listed inside the LLM prompt.
export const CATEGORIES: readonly Category[] = [
  {
    id: "military",
    label: "Military",
    description: "armed forces, defense, weapons, national security",
  },
  {
    id: "democracy",
    label: "Democracy",
    description: "elections, civic institutions, civil liberties, rule of law",
  },
  {
    id: "infrastructure",
    label: "Infrastructure",
    description: "roads, bridges, power grid, water, telecom",
  },
  {
    id: "culture",
    label: "Culture",
    description: "arts, museums, heritage, sports, entertainment",
  },
  {
    id: "science",
    label: "Science",
    description: "research, R&D, space programs, technology",
  },
  {
    id: "diplomacy",
    label: "Diplomacy",
    description: "foreign relations, treaties, alliances, soft power",
  },
  {
    id: "education",
    label: "Education",
    description: "schools, universities, literacy, vocational training",
  },
  {
    id: "businessSubsidies",
    label: "Business Subsidies",
    description: "industry incentives, startup support, trade promotion",
  },
  {
    id: "healthcare",
    label: "Healthcare",
    description: "hospitals, public health, medicine, sanitation",
  },
  {
    id: "vanity",
    label: "Vanity",
    description: "monuments, prestige projects, ruler image, spectacle",
  },
  {
    id: "housing",
    label: "Housing",
    description: "public housing, urban planning, rent assistance",
  },
  {
    id: "welfare",
    label: "Welfare",
    description: "pensions, food assistance, unemployment support",
  },
]

// Initial flag shown before the player picks anything from the emoji picker.
// White flag U+1F3F3 + variation selector U+FE0F so it renders as a flag glyph.
export const DEFAULT_FLAG = "\u{1F3F3}\uFE0F"

// Convenience type for a categoryId -> dollars-allocated map.
export type Allocations = Record<string, number>

// Builds the initial zero-filled allocations record from the static category list.
export function makeEmptyAllocations(): Allocations {
  return Object.fromEntries(CATEGORIES.map((c) => [c.id, 0]))
}

// Sums every category's allocated value to get the total spent so far.
export function sumAllocations(allocations: Allocations): number {
  return Object.values(allocations).reduce((total, n) => total + n, 0)
}

// Distributes the full budget randomly across categories, one B at a time.
export function randomAllocations(): Allocations {
  const next = makeEmptyAllocations()
  for (let i = 0; i < TOTAL_BUDGET; i++) {
    const pick = CATEGORIES[Math.floor(Math.random() * CATEGORIES.length)]
    next[pick.id] += 1
  }
  return next
}

// Clamps a number into the inclusive [min, max] range.
export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}

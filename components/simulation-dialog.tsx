"use client"

import * as React from "react"

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Separator } from "@/components/ui/separator"
import {
  CATEGORIES,
  TOTAL_BUDGET,
  sumAllocations,
  type Allocations,
} from "@/lib/country"
import { cn } from "@/lib/utils"

// Frozen snapshot of the player's country at the moment Simulate was pressed.
// Captured once so the modal stays stable even if the builder keeps editing.
export interface SimulationSnapshot {
  countryName: string
  flag: string
  notes: string
  allocations: Allocations
}

interface SimulationDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  // Null until the first Simulate press; the modal won't render content
  // without a snapshot, since the stats header depends on it.
  snapshot: SimulationSnapshot | null
  // Accumulated streamed story text. Empty string means streaming hasn't
  // produced any tokens yet.
  story: string
  isSimulating: boolean
  // Non-null when the request failed. Shown as a destructive notice.
  error: string | null
}

// Modal that shows minified country stats above the streamed fictional history.
export function SimulationDialog({
  open,
  onOpenChange,
  snapshot,
  story,
  isSimulating,
  error,
}: SimulationDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl gap-4 sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-lg">
            <span aria-hidden className="text-2xl leading-none">
              {snapshot?.flag ?? "🏳️"}
            </span>
            <span className="truncate">
              {snapshot?.countryName?.trim() || "Unnamed nation"}
            </span>
          </DialogTitle>
          <DialogDescription>A simulated history</DialogDescription>
        </DialogHeader>

        {snapshot && <CountryStats snapshot={snapshot} />}

        <Separator />

        <StoryBody story={story} isSimulating={isSimulating} error={error} />
      </DialogContent>
    </Dialog>
  )
}

// --- Subcomponents ---------------------------------------------------------

// Compact, scannable summary of every category that received funding,
// plus the player's free-form notes if any.
function CountryStats({ snapshot }: { snapshot: SimulationSnapshot }) {
  const spent = sumAllocations(snapshot.allocations)
  const remaining = TOTAL_BUDGET - spent
  // Only show categories that received any budget — keeps the pill grid tight.
  const fundedCategories = CATEGORIES.filter(
    (c) => (snapshot.allocations[c.id] ?? 0) > 0
  )

  return (
    <div className="flex flex-col gap-2">
      <div className="text-xs text-muted-foreground tabular-nums">
        {spent}B of {TOTAL_BUDGET}B spent
        {remaining > 0 && ` · ${remaining}B unspent`}
      </div>

      {fundedCategories.length > 0 ? (
        <div className="flex flex-wrap gap-1.5">
          {fundedCategories.map((c) => (
            <div
              key={c.id}
              className="flex items-center gap-1 rounded-4xl border border-border bg-muted/40 px-2.5 py-1 text-xs"
            >
              <span className="font-medium">{c.label}</span>
              <span className="text-muted-foreground tabular-nums">
                {snapshot.allocations[c.id]}B
              </span>
            </div>
          ))}
        </div>
      ) : (
        <div className="text-xs italic text-muted-foreground">
          No budget allocated to any category.
        </div>
      )}

      {snapshot.notes.trim() && (
        <div className="rounded-xl border border-border bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
          <span className="font-medium text-foreground">Notes: </span>
          {snapshot.notes.trim()}
        </div>
      )}
    </div>
  )
}

// Scrolling region that hosts the streamed story (or error / pending states).
function StoryBody({
  story,
  isSimulating,
  error,
}: {
  story: string
  isSimulating: boolean
  error: string | null
}) {
  const hasContent = story.length > 0
  // While streaming hasn't started, show a friendly placeholder so the modal
  // never looks empty.
  const showPending = isSimulating && !hasContent

  return (
    <div className="max-h-[55vh] overflow-y-auto pr-1">
      {error && (
        <div className="rounded-xl border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
          {error}
          <div className="mt-1 text-xs text-destructive/80">
            Close this dialog and try again.
          </div>
        </div>
      )}

      {showPending && !error && (
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <span className="size-2 animate-pulse rounded-full bg-primary" />
          Consulting the historians…
        </div>
      )}

      {hasContent && (
        <StoryMarkdown story={story} isSimulating={isSimulating} />
      )}
    </div>
  )
}

// Minimal inline renderer: splits the streamed text into paragraphs and headings
// without pulling in a markdown dependency. The model is instructed to emit
// only "## " headings and blank-line-separated paragraphs.
function StoryMarkdown({
  story,
  isSimulating,
}: {
  story: string
  isSimulating: boolean
}) {
  // Group lines into blocks separated by blank lines. Each block becomes a
  // paragraph (or a heading if it begins with "## ").
  const blocks = React.useMemo(() => splitIntoBlocks(story), [story])

  return (
    <article className="flex flex-col gap-3 text-sm leading-relaxed">
      {blocks.map((block, index) => {
        if (block.type === "heading") {
          return (
            <h3
              key={index}
              className="font-heading mt-2 text-base font-semibold first:mt-0"
            >
              {block.text}
            </h3>
          )
        }
        return (
          <p key={index} className="text-foreground/90">
            {block.text}
          </p>
        )
      })}

      {isSimulating && (
        <span
          aria-hidden
          className={cn(
            "inline-block h-4 w-2 -translate-y-0.5 animate-pulse bg-primary/70 align-baseline"
          )}
        />
      )}
    </article>
  )
}

// --- Helpers ---------------------------------------------------------------

interface Block {
  type: "heading" | "paragraph"
  text: string
}

// Parses the streamed prose into a flat list of heading / paragraph blocks.
// Blank lines split paragraphs; lines starting with "## " become headings.
function splitIntoBlocks(story: string): Block[] {
  const blocks: Block[] = []
  // Buffer for the current paragraph being assembled across non-blank lines.
  let paragraph: string[] = []

  // Push whatever's in the paragraph buffer to the output, then clear it.
  const flushParagraph = () => {
    if (paragraph.length === 0) return
    const text = paragraph.join(" ").trim()
    if (text) blocks.push({ type: "paragraph", text })
    paragraph = []
  }

  for (const rawLine of story.split("\n")) {
    const line = rawLine.trim()
    if (line === "") {
      flushParagraph()
      continue
    }
    if (line.startsWith("## ")) {
      flushParagraph()
      blocks.push({ type: "heading", text: line.slice(3).trim() })
      continue
    }
    paragraph.push(line)
  }
  flushParagraph()

  return blocks
}

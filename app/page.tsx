"use client"

import * as React from "react"
import dynamic from "next/dynamic"
import { Theme, type EmojiClickData } from "emoji-picker-react"
import { Loader2, RotateCcw, Shuffle, Sparkles } from "lucide-react"

import {
  SimulationDialog,
  type SimulationSnapshot,
} from "@/components/simulation-dialog"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover"
import { Progress } from "@/components/ui/progress"
import { Separator } from "@/components/ui/separator"
import { Slider } from "@/components/ui/slider"
import { Textarea } from "@/components/ui/textarea"
import {
  CATEGORIES,
  DEFAULT_FLAG,
  STEP,
  TOTAL_BUDGET,
  clamp,
  makeEmptyAllocations,
  randomAllocations,
  sumAllocations,
  type Allocations,
  type Category,
} from "@/lib/country"
import { cn } from "@/lib/utils"

// emoji-picker-react reaches for `window` during render, so we load it
// client-side only via next/dynamic. Defined at module scope so the import
// promise is reused across renders.
const EmojiPicker = dynamic(() => import("emoji-picker-react"), {
  ssr: false,
})

// --- Page -------------------------------------------------------------------

export default function Page() {
  // Per-category B allocations. Source of truth for the whole screen.
  const [allocations, setAllocations] =
    React.useState<Allocations>(makeEmptyAllocations)
  // The country's display name; purely cosmetic, no validation rules.
  const [countryName, setCountryName] = React.useState("")
  // Currently selected flag emoji; any emoji from the picker is accepted.
  const [flag, setFlag] = React.useState(DEFAULT_FLAG)
  // Free-form "additional notes" that get forwarded to the LLM verbatim.
  const [notes, setNotes] = React.useState("")

  // Simulation state -- kept on the page so the dialog can stay a pure view.
  const [simulationOpen, setSimulationOpen] = React.useState(false)
  const [isSimulating, setIsSimulating] = React.useState(false)
  const [story, setStory] = React.useState("")
  const [simulationError, setSimulationError] = React.useState<string | null>(
    null
  )
  // Snapshot of the country at Simulate time, so the modal is stable while
  // the player keeps tweaking the builder behind it.
  const [simulationSnapshot, setSimulationSnapshot] =
    React.useState<SimulationSnapshot | null>(null)

  // Derived totals recomputed on every render — cheap with only 12 entries.
  const spent = sumAllocations(allocations)
  const remaining = TOTAL_BUDGET - spent

  // Updates a single category, capping it so the global 25B budget is never exceeded.
  function handleAllocationChange(id: string, next: number) {
    setAllocations((prev) => {
      const current = prev[id] ?? 0
      const otherSpent = sumAllocations(prev) - current
      const cap = TOTAL_BUDGET - otherSpent
      return { ...prev, [id]: clamp(next, 0, cap) }
    })
  }

  function handleReset() {
    setAllocations(makeEmptyAllocations())
  }

  function handleRandomize() {
    setAllocations(randomAllocations())
  }

  // Kicks off a simulation: snapshots state, opens the modal, and streams
  // the response from /api/simulate into the `story` buffer.
  async function handleSimulate() {
    if (isSimulating) return

    const snapshot: SimulationSnapshot = {
      countryName,
      flag,
      notes,
      allocations: { ...allocations },
    }
    setSimulationSnapshot(snapshot)
    setStory("")
    setSimulationError(null)
    setSimulationOpen(true)
    setIsSimulating(true)

    try {
      const res = await fetch("/api/simulate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          countryName: snapshot.countryName,
          flag: snapshot.flag,
          notes: snapshot.notes,
          allocations: snapshot.allocations,
        }),
      })

      if (!res.ok || !res.body) {
        // Try to surface a structured error from JSON; fall back to text.
        let message = `Request failed with status ${res.status}`
        try {
          const data = (await res.json()) as { error?: string }
          if (data?.error) message = data.error
        } catch {
          const text = await res.text()
          if (text) message = text
        }
        throw new Error(message)
      }

      // Pull text deltas off the response and append them to the story buffer
      // as they arrive — this is what gives the dialog its typewriter feel.
      const reader = res.body.getReader()
      const decoder = new TextDecoder()
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        setStory((prev) => prev + decoder.decode(value, { stream: true }))
      }
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Something went wrong."
      setSimulationError(message)
    } finally {
      setIsSimulating(false)
    }
  }

  return (
    <div className="min-h-svh bg-background">
      <div className="mx-auto flex max-w-6xl flex-col gap-6 p-6">
        <BudgetHeader
          countryName={countryName}
          onCountryNameChange={setCountryName}
          flag={flag}
          onFlagChange={setFlag}
          spent={spent}
          remaining={remaining}
          onReset={handleReset}
          onRandomize={handleRandomize}
        />

        <Separator />

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
          {CATEGORIES.map((category) => (
            <BudgetSlider
              key={category.id}
              category={category}
              value={allocations[category.id] ?? 0}
              remaining={remaining}
              onChange={(next) => handleAllocationChange(category.id, next)}
            />
          ))}
        </div>

        <SimulationPanel
          notes={notes}
          onNotesChange={setNotes}
          isSimulating={isSimulating}
          spent={spent}
          onSimulate={handleSimulate}
        />
      </div>

      <SimulationDialog
        open={simulationOpen}
        onOpenChange={setSimulationOpen}
        snapshot={simulationSnapshot}
        story={story}
        isSimulating={isSimulating}
        error={simulationError}
      />
    </div>
  )
}

// --- Subcomponents ----------------------------------------------------------

interface BudgetHeaderProps {
  countryName: string
  onCountryNameChange: (value: string) => void
  flag: string
  onFlagChange: (value: string) => void
  spent: number
  remaining: number
  onReset: () => void
  onRandomize: () => void
}

// Top-of-page panel: country identity controls on the left, budget meter on the right.
function BudgetHeader({
  countryName,
  onCountryNameChange,
  flag,
  onFlagChange,
  spent,
  remaining,
  onReset,
  onRandomize,
}: BudgetHeaderProps) {
  // Progress bar fill is the fraction of the budget that has been allocated.
  const percentSpent = (spent / TOTAL_BUDGET) * 100
  // Once nothing is left, surface that visually in the remaining counter.
  const isFullySpent = remaining === 0
  // Controlled popover state so we can dismiss the picker after a selection.
  const [flagPickerOpen, setFlagPickerOpen] = React.useState(false)

  // Apply the chosen emoji and close the popover. Kept inline so the JSX
  // below stays readable.
  function handleEmojiClick(data: EmojiClickData) {
    onFlagChange(data.emoji)
    setFlagPickerOpen(false)
  }

  return (
    <header className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="font-heading text-2xl font-semibold tracking-tight">
          Country Creator
        </h1>
        <p className="text-sm text-muted-foreground">
          Distribute your {TOTAL_BUDGET}B budget across 12 categories to shape
          your country.
        </p>
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        <div className="flex flex-col gap-3">
          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-medium text-muted-foreground">
              Country name
            </span>
            <div className="flex items-center gap-2">
              <Popover
                open={flagPickerOpen}
                onOpenChange={setFlagPickerOpen}
              >
                <PopoverTrigger asChild>
                  <button
                    type="button"
                    aria-label="Change flag emoji"
                    className="flex size-9 shrink-0 items-center justify-center rounded-4xl bg-muted text-lg outline-none transition-colors hover:bg-muted/70 focus-visible:ring-[3px] focus-visible:ring-ring/50"
                  >
                    {flag}
                  </button>
                </PopoverTrigger>
                <PopoverContent
                  align="start"
                  className="w-auto overflow-hidden p-0"
                >
                  <EmojiPicker
                    onEmojiClick={handleEmojiClick}
                    theme={Theme.LIGHT}
                    width={320}
                    height={400}
                    searchPlaceholder="Search emoji"
                    previewConfig={{ showPreview: false }}
                    skinTonesDisabled
                  />
                </PopoverContent>
              </Popover>
              <Input
                value={countryName}
                onChange={(event) => onCountryNameChange(event.target.value)}
                placeholder="Name your country"
                maxLength={40}
                aria-label="Country name"
              />
            </div>
          </div>
        </div>

        <div className="flex flex-col gap-3">
          <div className="flex items-end justify-between gap-3">
            <div className="flex flex-col">
              <span className="text-xs font-medium text-muted-foreground">
                Remaining budget
              </span>
              <span
                className={cn(
                  "font-heading text-3xl font-semibold tabular-nums",
                  isFullySpent && "text-muted-foreground"
                )}
              >
                {remaining}
                <span className="ml-1 text-base text-muted-foreground">B</span>
              </span>
            </div>
            <div className="text-right text-xs text-muted-foreground">
              <div className="tabular-nums">
                {spent}B / {TOTAL_BUDGET}B spent
              </div>
              <div>{Math.round(percentSpent)}% allocated</div>
            </div>
          </div>

          <Progress value={percentSpent} />

          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={onReset}>
              <RotateCcw />
              Reset
            </Button>
            <Button variant="secondary" size="sm" onClick={onRandomize}>
              <Shuffle />
              Randomize
            </Button>
          </div>
        </div>
      </div>
    </header>
  )
}

interface BudgetSliderProps {
  category: Category
  value: number
  remaining: number
  onChange: (next: number) => void
}

// A single vertical slider card; the slider can only be raised up to the dynamic cap
// so the global TOTAL_BUDGET can never be exceeded.
function BudgetSlider({
  category,
  value,
  remaining,
  onChange,
}: BudgetSliderProps) {
  // Maximum value this slider can reach given how much budget is left elsewhere.
  const cap = value + remaining
  // Highlight cards that are pegged because no budget is left to grow further.
  const isAtCap = remaining === 0 && value > 0

  return (
    <Card
      size="sm"
      className={cn(
        "items-center gap-3 px-3 py-4 transition-shadow",
        isAtCap && "ring-2 ring-primary/40"
      )}
    >
      <div className="text-center text-sm font-medium leading-tight">
        {category.label}
      </div>

      <div className="flex h-48 items-stretch">
        <Slider
          orientation="vertical"
          min={0}
          max={TOTAL_BUDGET}
          step={STEP}
          value={[value]}
          onValueChange={([next]) => onChange(Math.min(next, cap))}
          aria-label={`${category.label} budget`}
        />
      </div>

      <div className="flex flex-col items-center">
        <div className="font-heading text-2xl font-semibold tabular-nums">
          {value}
        </div>
        <div className="text-xs text-muted-foreground">B</div>
      </div>
    </Card>
  )
}

interface SimulationPanelProps {
  notes: string
  onNotesChange: (value: string) => void
  isSimulating: boolean
  spent: number
  onSimulate: () => void
}

// Bottom-of-page panel: free-form notes textarea + the giant Simulate button.
function SimulationPanel({
  notes,
  onNotesChange,
  isSimulating,
  spent,
  onSimulate,
}: SimulationPanelProps) {
  // Prevent simulating an empty country — there's nothing to write about.
  const isEmptyBudget = spent === 0
  const disabled = isSimulating || isEmptyBudget

  return (
    <section className="flex flex-col gap-3">
      <label className="flex flex-col gap-1.5">
        <span className="text-xs font-medium text-muted-foreground">
          Additional notes
        </span>
        <Textarea
          value={notes}
          onChange={(event) => onNotesChange(event.target.value)}
          placeholder="additional notes"
          rows={3}
          maxLength={2000}
        />
      </label>

      <Button
        size="lg"
        onClick={onSimulate}
        disabled={disabled}
        className="h-16 w-full text-lg font-semibold"
      >
        {isSimulating ? (
          <>
            <Loader2 className="animate-spin" />
            Simulating…
          </>
        ) : (
          <>
            <Sparkles />
            Simulate
          </>
        )}
      </Button>

      {isEmptyBudget && (
        <div className="text-center text-xs text-muted-foreground">
          Allocate at least 1B before simulating.
        </div>
      )}
    </section>
  )
}

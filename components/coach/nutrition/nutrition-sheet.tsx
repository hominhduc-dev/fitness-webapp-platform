"use client"

import { X } from "lucide-react"
import { useId, type FormEvent, type HTMLInputTypeAttribute, type ReactNode } from "react"
import { createPortal } from "react-dom"

import { useLocale } from "@/components/providers/locale-provider"
import { BottomSheet, BottomSheetBody, BottomSheetFooter, BottomSheetHeader } from "@/components/ui/bottom-sheet"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"

/**
 * The frame of the coach's nutrition forms: title, fields, save error and buttons.
 * Rendered in the body: the trainee page is a size container, which older Safari
 * makes the box a fixed overlay is positioned in.
 */
export function NutritionSheet({
  children,
  description,
  error,
  onClose,
  onSubmit,
  pending,
  submitLabel,
  title,
}: {
  children: ReactNode
  description: string
  error: Error | null
  onClose: () => void
  onSubmit: () => void
  pending: boolean
  submitLabel?: string
  title: string
}) {
  const { messages } = useLocale()
  const copy = messages.coachNutrition
  const titleId = useId()

  return createPortal(
    <BottomSheet labelledBy={titleId} variant="flush" onClose={onClose}>
      <form
        className="contents"
        noValidate
        onSubmit={(event: FormEvent) => {
          event.preventDefault()
          if (!pending) onSubmit()
        }}
      >
        <BottomSheetHeader>
          <div>
            <h2 className="text-lg font-semibold text-foreground" id={titleId}>{title}</h2>
            <p className="mt-1 text-sm text-muted-foreground">{description}</p>
          </div>
          <Button aria-label={copy.cancel} className="size-11 shrink-0" size="icon" type="button" variant="ghost" onClick={onClose}>
            <X className="size-4" />
          </Button>
        </BottomSheetHeader>
        <BottomSheetBody className="space-y-4">
          {children}
          {error ? <p className="text-sm text-destructive-text" role="alert">{error.message || copy.saveError}</p> : null}
        </BottomSheetBody>
        <BottomSheetFooter>
          <Button className="h-11 flex-1" type="button" variant="outline" onClick={onClose}>{copy.cancel}</Button>
          <Button className="h-11 flex-1" disabled={pending} type="submit">{pending ? copy.saving : submitLabel ?? copy.save}</Button>
        </BottomSheetFooter>
      </form>
    </BottomSheet>,
    document.body,
  )
}

/** One labelled input. `error` replaces the hint and marks the input invalid. */
export function SheetField({
  error,
  hint,
  label,
  min,
  mode = "numeric",
  onChange,
  type,
  value,
}: {
  error?: string | null
  hint?: string
  label: string
  min?: string
  mode?: "decimal" | "numeric"
  onChange: (value: string) => void
  type?: HTMLInputTypeAttribute
  value: string
}) {
  const id = useId()
  const note = error ?? hint
  return (
    <div className="min-w-0 space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input
        aria-describedby={note ? `${id}-note` : undefined}
        aria-invalid={Boolean(error)}
        autoComplete="off"
        className="h-11"
        id={id}
        inputMode={type === "date" ? undefined : mode}
        min={min}
        type={type}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
      {note ? <p className={error ? "text-xs text-destructive-text" : "text-xs text-muted-foreground"} id={`${id}-note`}>{note}</p> : null}
    </div>
  )
}

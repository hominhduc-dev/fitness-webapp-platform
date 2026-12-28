"use client"

import { TriangleAlert } from "lucide-react"
import { useId, useState } from "react"

import { useLocale } from "@/components/providers/locale-provider"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { programSaveScopeMessages } from "@/lib/i18n/messages/program-save-scope"
import { cn } from "@/lib/utils"

type Scope = "forward" | "single" | "custom"

type Props = {
  source: number
  targets: number[]
  changed: number[]
  emptied: number[]
  total: number
  onCancel: () => void
  onConfirm: (targets: number[]) => void
}

function weekNumbers(indices: number[]) {
  return indices.map(index => index + 1).join(", ")
}

export function ProgramSaveScopeDialog({ source, targets, changed, emptied, total, onCancel, onConfirm }: Props) {
  const { locale, messages } = useLocale()
  const copy = programSaveScopeMessages[locale]
  const group = useId()
  const following = targets.filter(index => index > source)
  const otherEdits = changed.filter(index => index !== source && !emptied.includes(index))
  const [scope, setScope] = useState<Scope>(following.length ? "forward" : "single")
  const [custom, setCustom] = useState<number[]>([])
  const selected = scope === "forward" ? following : scope === "custom" ? targets.filter(index => custom.includes(index)) : []
  const options = [
    { value: "forward", label: copy.forward(source + 1), visible: following.length > 0 },
    { value: "single", label: copy.single(source + 1), visible: true },
    { value: "custom", label: copy.custom, visible: targets.length > 0 },
  ] as const

  return (
    <Dialog open onOpenChange={open => { if (!open) onCancel() }}>
      <DialogContent overlayClassName="z-[85]" className="z-[90] grid-cols-1 p-4 sm:p-6">
        <DialogHeader className="pr-6 text-left">
          <DialogTitle className="leading-snug">{copy.title}</DialogTitle>
          <DialogDescription>{targets.length ? copy.description(source + 1, total) : copy.review}</DialogDescription>
        </DialogHeader>
        {targets.length > 0 && <fieldset className="grid min-w-0 gap-2">
          <legend className="sr-only">{copy.title}</legend>
          {options.map(({ value, label, visible }) => visible && (
            <label key={value} className={cn(
              "flex min-h-11 cursor-pointer items-center gap-3 rounded-xl border px-3 py-2 text-sm font-medium focus-within:ring-2 focus-within:ring-ring",
              scope === value ? "border-primary bg-primary-soft" : "border-border hover:bg-muted",
            )}>
              <input type="radio" name={group} checked={scope === value} onChange={() => setScope(value)} className="size-4 shrink-0 accent-primary" />
              {label}
            </label>
          ))}
        </fieldset>}
        {emptied.length > 0 && <p className="rounded-xl bg-warning-soft p-3 text-sm text-warning-text">{copy.emptied(weekNumbers(emptied))}</p>}
        {scope === "custom" && (
          <div role="group" aria-label={copy.custom} className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {targets.map(index => (
              <label key={index} className="flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border px-2 text-sm hover:bg-muted">
                <Checkbox checked={custom.includes(index)} onCheckedChange={checked =>
                  setCustom(current => checked ? [...current, index] : current.filter(item => item !== index))
                } />
                {copy.week(index + 1)}
              </label>
            ))}
          </div>
        )}
        {otherEdits.length > 0 && <p className="text-sm text-muted-foreground">{copy.edited(weekNumbers(otherEdits))}</p>}
        <div role="status" className="space-y-2 text-sm">
          {selected.length > 0 && (
            <p className="flex items-start gap-2 rounded-xl bg-warning-soft p-3 text-warning-text">
              <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
              {copy.warning(source + 1, weekNumbers(selected))}
            </p>
          )}
          <p className="font-medium">{copy.count(changed.length + selected.length)}</p>
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onCancel}>{messages.common.cancel}</Button>
          <Button type="button" disabled={scope === "custom" && !selected.length} onClick={() => onConfirm(selected)}>
            {messages.common.save}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

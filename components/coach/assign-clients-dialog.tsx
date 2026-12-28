"use client"

import { useState } from "react"
import { programDialogMessages } from "@/lib/i18n/messages/program-dialogs"

import { useCoachData } from "@/lib/queries/coach-data"
import { queryKeys } from "@/lib/queries/keys"
import { fetchCoachTrainees } from "@/lib/fitness/api"
import { useLocale } from "@/components/providers/locale-provider"
import { TraineeSelectList } from "@/components/coach/trainee-select-list"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { useAssignCoachProgram, useUnassignCoachProgram } from "@/lib/queries/coach"
import type { AssignedTrainee, CoachProgram, CoachTrainee } from "@/lib/fitness/types"

interface AssignClientsDialogProps {
  program: CoachProgram | null
  trainees: CoachTrainee[]
  onClose: () => void
  /** Called after the API calls succeed, with the new assigned-trainee list. */
  onAssigned: (programId: string, assignedTrainees: AssignedTrainee[]) => void
}

export function AssignClientsDialog({ program, ...props }: AssignClientsDialogProps) {
  return program ? <Assignment key={program.id} program={program} {...props} /> : null
}

function Assignment({ program, trainees: initialTrainees, onClose, onAssigned }: AssignClientsDialogProps & { program: CoachProgram }) {
  const { data: trainees = initialTrainees } = useCoachData(queryKeys.coach.trainees(), fetchCoachTrainees, initialTrainees)
  const { messages, locale } = useLocale()
  const copy = programDialogMessages[locale]
  const assign = useAssignCoachProgram()
  const unassign = useUnassignCoachProgram()
  const [current, setCurrent] = useState(program.assignedTrainees)
  const [selectedId, setSelectedId] = useState<string | null>(current.length === 1 ? current[0].id : null)
  const [removing, setRemoving] = useState<AssignedTrainee | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const selected = trainees.find((person) => person.id === selectedId)
  const legacy = current.length > 1
  const unchanged = !legacy && (current[0]?.id ?? null) === selectedId
  const disabled = saving || unchanged || (!!selectedId && !selected)

  async function save() {
    if (disabled || (legacy && !removing)) return
    if (current.length && !removing) {
      setRemoving(current[0])
      return
    }

    setSaving(true)
    setError(null)
    let removed = false
    try {
      let next = current
      if (removing) {
        await unassign.mutateAsync({ programId: program.id, traineeId: removing.id })
        next = current.filter((person) => person.id !== removing.id)
        removed = true
      }
      if (selected && !legacy) {
        await assign.mutateAsync({ programId: program.id, traineeId: selected.id })
        const { id, name, email, avatar, fitnessGoals } = selected
        next = [{ id, name, email, avatar, fitnessGoals, assignedAt: new Date() }]
      }
      onAssigned(program.id, next)
      onClose()
    } catch (reason) {
      // A replacement uses two endpoints. Retry only the unfinished request.
      if (removed) {
        onAssigned(program.id, [])
        setCurrent([])
        setRemoving(null)
        setError(copy.partial)
      } else {
        setError(reason instanceof Error ? reason.message : messages.coach.updateAssignmentsFailed)
      }
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !saving) onClose() }}>
      <DialogContent className="flex flex-col gap-0 overflow-hidden p-0 sm:max-w-md" showCloseButton={!saving}>
        <DialogHeader className="border-b border-border py-4 pl-4 pr-12 text-left">
          <p className="label-micro text-primary">{copy.title}</p>
          <DialogTitle className="line-clamp-2 [overflow-wrap:anywhere]">{program.name}</DialogTitle>
          <DialogDescription>
            {messages.coach.weeks(program.duration)} · {messages.coach.daysPerWeek(program.workoutsPerWeek)}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3 overflow-y-auto p-4 text-sm [overflow-wrap:anywhere]">
          {error && <p role="alert" className="rounded-xl bg-destructive-soft p-3 text-destructive-text">{error}</p>}
          {removing ? (
            <p role="alert" className="rounded-xl bg-warning-soft p-3 text-warning-text">
              {selected ? copy.replace(removing.name, selected.name) : copy.clear(removing.name)}
            </p>
          ) : legacy ? (
            <>
              <p className="text-muted-foreground">{copy.legacy}</p>
              {current.map((person) => (
                <div key={person.id} className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-semibold">{person.name}</p>
                    <p className="text-xs text-muted-foreground">{person.email}</p>
                  </div>
                  <Button variant="outline" onClick={() => setRemoving(person)}>{copy.remove}</Button>
                </div>
              ))}
            </>
          ) : (
            <>
              {current[0] && (
                <div className="flex items-center justify-between gap-2 rounded-xl bg-primary-soft p-2">
                  <span className="font-semibold">{current[0].name}</span>
                  <Button variant="ghost" onClick={() => { setSelectedId(null); setRemoving(current[0]); setError(null) }}>{copy.remove}</Button>
                </div>
              )}
              <TraineeSelectList
                disabled={saving}
                listClassName="max-h-[40dvh]"
                onSelect={(id) => { setSelectedId(id); setError(null) }}
                selectedId={selectedId}
                trainees={trainees}
              />
            </>
          )}
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border p-3">
          <Button variant="ghost" disabled={saving} onClick={() => {
            if (!removing) return onClose()
            setRemoving(null)
            setError(null)
            if (!legacy && !selectedId) setSelectedId(current[0].id)
          }}>
            {removing ? copy.back : messages.common.cancel}
          </Button>
          {(!legacy || removing) && (
            <Button variant={removing && !selectedId ? "destructive" : "default"} onClick={() => void save()} disabled={disabled}>
              {saving ? messages.coach.saving : removing ? copy.confirm : !selectedId && current.length ? copy.remove : messages.coach.assign}
            </Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}

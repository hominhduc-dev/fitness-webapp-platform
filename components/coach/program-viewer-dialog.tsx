"use client"

import { useLocale } from "@/components/providers/locale-provider"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { DisclosureCard } from "@/components/ui/disclosure-card"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { WorkoutPlanPreview } from "@/components/workout/workout-log-review"
import type { CoachProgram } from "@/lib/fitness/types"
import { programDialogMessages } from "@/lib/i18n/messages/program-dialogs"

interface ProgramViewerDialogProps {
  program: CoachProgram | null
  onClose: () => void
}

export function ProgramViewerDialog({ program, onClose }: ProgramViewerDialogProps) {
  const { locale, messages: { coach } } = useLocale()
  if (!program) return null

  const weeks = new Map<number, CoachProgram["workouts"]>()
  for (const workout of program.workouts) {
    const week = (workout.weekIndex ?? 0) + 1
    if (!weeks.has(week)) weeks.set(week, [])
    weeks.get(week)?.push(workout)
  }
  const numbers = [...weeks.keys()].sort((a, b) => a - b)

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose() }}>
      {/* Blur behind the page or on cards is redrawn on every scrolled frame. */}
      <DialogContent
        overlayClassName="backdrop-filter-none"
        className="flex flex-col gap-0 overflow-hidden p-0 sm:max-w-2xl [&_*]:backdrop-filter-none!"
      >
        <DialogHeader className="border-b border-border py-4 pl-4 pr-12 text-left">
          <DialogTitle className="line-clamp-2 [overflow-wrap:anywhere]">{program.name}</DialogTitle>
          <DialogDescription>{coach.weeks(program.duration)} · {coach.daysPerWeek(program.workoutsPerWeek)}</DialogDescription>
        </DialogHeader>
        {numbers.length === 0 ? (
          <div className="overflow-y-auto p-5 text-sm text-muted-foreground">
            <p className="mb-3 [overflow-wrap:anywhere]">{program.description}</p>
            {coach.noProgramWorkouts}
          </div>
        ) : (
          <Tabs key={program.id} defaultValue={String(numbers[0])} className="min-h-0 gap-0">
            <TabsList aria-label={programDialogMessages[locale].weeks} className="h-auto w-full shrink-0 justify-start overflow-x-auto rounded-none p-2">
              {numbers.map((week) => (
                <TabsTrigger key={week} value={String(week)} className="min-h-11 flex-none px-4 data-[state=active]:bg-primary data-[state=active]:text-primary-foreground">
                  {coach.programWeek(week)}
                </TabsTrigger>
              ))}
            </TabsList>
            {numbers.map((week) => (
              <TabsContent key={week} value={String(week)} className="space-y-3 overflow-y-auto p-3 [overflow-wrap:anywhere] sm:p-4">
                {program.description && <p className="text-sm text-muted-foreground">{program.description}</p>}
                <WeekWorkouts workouts={weeks.get(week) ?? []} />
              </TabsContent>
            ))}
          </Tabs>
        )}
      </DialogContent>
    </Dialog>
  )
}

// Radix mounts this child only for the active tab, deferring sorting and card creation.
function WeekWorkouts({ workouts }: { workouts: CoachProgram["workouts"] }) {
  const { locale, messages: { coach } } = useLocale()
  const copy = programDialogMessages[locale]
  const weekday = new Intl.DateTimeFormat(locale === "vi" ? "vi-VN" : "en-US", { weekday: "short" })

  return workouts.slice().sort((a, b) => (a.scheduledDay ?? 7) - (b.scheduledDay ?? 7)).map((workout, index) => (
    <DisclosureCard
      key={workout.id}
      defaultOpen={index === 0}
      title={workout.name}
      description={coach.exerciseCount(workout.exercises.length)}
      icon={workout.scheduledDay != null && (
        <span className="rounded-xl bg-primary-soft p-2 text-sm font-semibold text-primary">
          {weekday.format(new Date(2024, 0, 7 + workout.scheduledDay))}
        </span>
      )}
    >
      {workout.notes && <p className="text-sm text-muted-foreground">{workout.notes}</p>}
      {workout.exercises.length ? (
        <div className="-mx-4 sm:-mx-6"><WorkoutPlanPreview workout={workout} /></div>
      ) : <p className="text-sm text-muted-foreground">{copy.empty}</p>}
    </DisclosureCard>
  ))
}

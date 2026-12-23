import type { WorkoutLog } from "@/lib/types"

/** What the coach wrote about a finished session, oldest first. */
export function WorkoutLogComments({ comments }: { comments: WorkoutLog["comments"] }) {
  if (comments.length === 0) return null

  return (
    <ul className="space-y-2">
      {comments.map((comment) => (
        <li key={comment.id} className="rounded-lg bg-surface-subtle px-3 py-2.5">
          <p className="text-xs font-medium text-muted-foreground">{comment.authorName}</p>
          <p className="mt-0.5 whitespace-pre-line text-sm text-foreground">{comment.content}</p>
        </li>
      ))}
    </ul>
  )
}

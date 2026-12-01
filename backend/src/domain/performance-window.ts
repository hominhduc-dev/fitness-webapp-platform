/**
 * How far back a logged performance still describes what the trainee can do today.
 *
 * One constant, because the number leaks into things the trainee compares: the
 * starting weight carried into a new program, the history the AI coach reads, and
 * the "recent working range" the exercise pool reports. Two of those used to
 * hardcode 60 independently, so a change to one would have quietly disagreed with
 * the other — the same lift counted as recent in one screen and stale in the next.
 *
 * 60 days is long enough to survive a holiday or a minor injury, short enough that
 * a load it offers is still one the trainee can hit today.
 */
const RECENT_PERFORMANCE_WINDOW_DAYS = 60

export { RECENT_PERFORMANCE_WINDOW_DAYS }

const NOTIFICATION_RETENTION_MS = 24 * 60 * 60 * 1000

export function notificationCutoff(now = new Date()) {
  return new Date(now.getTime() - NOTIFICATION_RETENTION_MS)
}

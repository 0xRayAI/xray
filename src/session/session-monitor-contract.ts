/** Narrow callback contract used by session cleanup to notify a monitor. */
export interface SessionMonitorCleanupListener {
  unregisterSession(sessionId: string): void;
}

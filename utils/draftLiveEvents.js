// In-memory SSE pub/sub bus scoped per teacherId for live student registration & test submission updates
const teacherClients = new Map();

/**
 * Subscribe a teacher's HTTP response to Server-Sent Events.
 * Sends an initial comment and a periodic keep-alive heartbeat.
 */
function subscribeTeacherStream(teacherId, res) {
  const key = String(teacherId || "");
  if (!key) return;

  if (!teacherClients.has(key)) {
    teacherClients.set(key, new Set());
  }
  const set = teacherClients.get(key);
  set.add(res);

  res.write(`: connected\n\n`);
  const pingTimer = setInterval(() => {
    try {
      res.write(`: ping ${Date.now()}\n\n`);
    } catch {
      clearInterval(pingTimer);
      set.delete(res);
    }
  }, 25000);

  const cleanup = () => {
    clearInterval(pingTimer);
    set.delete(res);
    if (set.size === 0) {
      teacherClients.delete(key);
    }
  };

  res.on("close", cleanup);
  res.on("finish", cleanup);
}

/**
 * Broadcast a real-time update event to all open tabs of the owning teacher.
 */
function emitTeacherDraftEvent(teacherId, type, payload = {}) {
  const key = String(teacherId || "");
  const set = teacherClients.get(key);
  if (!set || set.size === 0) return;

  const dataStr = JSON.stringify({
    type: String(type || "update"),
    ts: Date.now(),
    ...payload
  });
  const chunk = `event: draft_update\ndata: ${dataStr}\n\n`;

  for (const res of Array.from(set)) {
    try {
      res.write(chunk);
    } catch {
      set.delete(res);
    }
  }
  if (set.size === 0) {
    teacherClients.delete(key);
  }
}

module.exports = {
  subscribeTeacherStream,
  emitTeacherDraftEvent
};

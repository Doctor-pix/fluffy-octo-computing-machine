export const STORAGE_KEY = "context.app.v1";
export const MAX_SHARE_LENGTH = 20000;

const text = (value, max = 2000) =>
  typeof value === "string" ? value.trim().slice(0, max) : "";

export function uid() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return `task-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function normalizeSourceUrl(value) {
  const raw = text(value, 2000);
  if (!raw) return "";
  const candidate = /^[a-z][a-z\d+.-]*:/i.test(raw) ? raw : `https://${raw}`;
  try {
    const url = new URL(candidate);
    return ["http:", "https:", "mailto:"].includes(url.protocol) ? url.href : "";
  } catch {
    return "";
  }
}

export function sourceNameFromUrl(value) {
  try {
    const url = new URL(value);
    if (url.protocol === "mailto:") return "Электронная почта";
    return url.hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

export function createTask(input, now = Date.now()) {
  const title = text(input?.title, 300);
  if (!title) throw new Error("Название задачи не может быть пустым");

  const sourceUrl = normalizeSourceUrl(input?.sourceUrl);
  const due = Number.isFinite(input?.due) && input.due > 0 ? input.due : null;

  return normalizeTask({
    id: uid(),
    title,
    note: text(input?.note),
    sourceUrl,
    sourceLabel: text(input?.sourceLabel, 200) || sourceNameFromUrl(sourceUrl),
    assignee: text(input?.assignee, 120),
    priority: input?.priority === "high" ? "high" : "normal",
    due,
    createdAt: now,
    updatedAt: now,
    completedAt: null,
    notifiedAt: null,
    demo: Boolean(input?.demo),
  });
}

export function normalizeTask(value) {
  if (!value || typeof value !== "object") return null;
  const title = text(value.title, 300);
  if (!title) return null;

  const sourceUrl = normalizeSourceUrl(value.sourceUrl);
  const createdAt = Number.isFinite(value.createdAt) ? value.createdAt : Date.now();
  const completedAt = Number.isFinite(value.completedAt) ? value.completedAt : null;

  return {
    id: text(value.id, 100) || uid(),
    title,
    note: text(value.note),
    sourceUrl,
    sourceLabel: text(value.sourceLabel, 200) || sourceNameFromUrl(sourceUrl),
    assignee: text(value.assignee, 120),
    priority: value.priority === "high" ? "high" : "normal",
    due: Number.isFinite(value.due) && value.due > 0 ? value.due : null,
    createdAt,
    updatedAt: Number.isFinite(value.updatedAt) ? value.updatedAt : createdAt,
    completedAt,
    notifiedAt: Number.isFinite(value.notifiedAt) ? value.notifiedAt : null,
    demo: Boolean(value.demo),
  };
}

export function toggleTask(task, now = Date.now()) {
  const completedAt = task.completedAt ? null : now;
  return {
    ...task,
    completedAt,
    updatedAt: now,
    notifiedAt: completedAt ? task.notifiedAt : null,
  };
}

export function startOfDay(timestamp) {
  const date = new Date(timestamp);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
}

export function endOfDay(timestamp) {
  const date = new Date(timestamp);
  date.setHours(23, 59, 59, 999);
  return date.getTime();
}

export function isOverdue(task, now = Date.now()) {
  return Boolean(task.due && !task.completedAt && task.due < now);
}

export function isDueToday(task, now = Date.now()) {
  return Boolean(
    task.due && !task.completedAt && task.due >= now && task.due <= endOfDay(now),
  );
}

export function isInToday(task, now = Date.now()) {
  return Boolean(
    (!task.completedAt && task.due && task.due <= endOfDay(now)) ||
      (task.completedAt && task.completedAt >= startOfDay(now)),
  );
}

export function matchesQuery(task, query) {
  const needle = query.trim().toLocaleLowerCase("ru");
  if (!needle) return true;
  return [task.title, task.note, task.sourceLabel, task.sourceUrl, task.assignee]
    .join(" ")
    .toLocaleLowerCase("ru")
    .includes(needle);
}

export function sortTasks(a, b) {
  if (Boolean(a.completedAt) !== Boolean(b.completedAt)) return a.completedAt ? 1 : -1;
  if (a.priority !== b.priority) return a.priority === "high" ? -1 : 1;
  if (a.due && b.due && a.due !== b.due) return a.due - b.due;
  if (a.due && !b.due) return -1;
  if (!a.due && b.due) return 1;
  return b.createdAt - a.createdAt;
}

export function tasksForView(tasks, view, query = "", now = Date.now()) {
  return tasks
    .filter((task) => {
      if (!matchesQuery(task, query)) return false;
      if (view === "today") return isInToday(task, now);
      if (view === "delegated") return Boolean(task.assignee);
      if (view === "done") return Boolean(task.completedAt);
      return !task.completedAt;
    })
    .sort(sortTasks);
}

export function groupTasks(tasks, view, now = Date.now()) {
  const groups = new Map();
  const add = (key, label, task) => {
    if (!groups.has(key)) groups.set(key, { key, label, tasks: [] });
    groups.get(key).tasks.push(task);
  };

  for (const task of tasks) {
    if (task.completedAt) {
      add("completed", "Выполнено", task);
    } else if (isOverdue(task, now)) {
      add("overdue", "Просрочено", task);
    } else if (isDueToday(task, now)) {
      add("today", view === "delegated" ? "Ждут выполнения" : "Сегодня", task);
    } else if (task.due) {
      add("upcoming", view === "delegated" ? "Ждут выполнения" : "Позже", task);
    } else {
      add("no-date", view === "delegated" ? "Ждут выполнения" : "Без срока", task);
    }
  }

  const order = ["overdue", "today", "upcoming", "no-date", "completed"];
  return order.filter((key) => groups.has(key)).map((key) => groups.get(key));
}

export function taskCounts(tasks, now = Date.now()) {
  return {
    inbox: tasks.filter((task) => !task.completedAt).length,
    today: tasks.filter((task) => isInToday(task, now)).length,
    delegated: tasks.filter((task) => task.assignee && !task.completedAt).length,
    done: tasks.filter((task) => task.completedAt).length,
  };
}

export function dayProgress(tasks, now = Date.now()) {
  const relevant = tasks.filter(
    (task) =>
      (task.due && task.due <= endOfDay(now)) ||
      (task.completedAt && task.completedAt >= startOfDay(now)),
  );
  const total = relevant.length;
  const completed = relevant.filter((task) => task.completedAt).length;
  return { total, completed, percent: total ? Math.round((completed / total) * 100) : 0 };
}

export function formatDue(timestamp, now = Date.now()) {
  if (!timestamp) return "Без срока";
  const date = new Date(timestamp);
  const time = new Intl.DateTimeFormat("ru-RU", {
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);

  if (timestamp < now) {
    if (startOfDay(timestamp) === startOfDay(now)) return `Просрочено · ${time}`;
    return `Просрочено · ${new Intl.DateTimeFormat("ru-RU", {
      day: "numeric",
      month: "short",
    }).format(date)}`;
  }
  if (startOfDay(timestamp) === startOfDay(now)) return `Сегодня, ${time}`;
  if (startOfDay(timestamp) === startOfDay(now + 86400000)) return `Завтра, ${time}`;
  return new Intl.DateTimeFormat("ru-RU", {
    day: "numeric",
    month: "long",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

export function initials(name) {
  const parts = text(name, 120).split(/\s+/).filter(Boolean);
  if (!parts.length) return "";
  return parts
    .slice(0, 2)
    .map((part) => part[0].toLocaleUpperCase("ru"))
    .join("");
}

export function makeHandoffText(task) {
  const lines = [`Задача: ${task.title}`];
  if (task.note) lines.push(`\nЧто нужно сделать:\n${task.note}`);
  if (task.due) lines.push(`\nСрок: ${formatDue(task.due)}`);
  if (task.sourceUrl || task.sourceLabel) {
    lines.push(`\nКонтекст: ${[task.sourceLabel, task.sourceUrl].filter(Boolean).join(" — ")}`);
  }
  lines.push("\nОтправлено из приложения «Контекст»");
  return lines.join("\n");
}

function toBase64Url(value) {
  const bytes = new TextEncoder().encode(value);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function fromBase64Url(value) {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(base64 + "=".repeat((4 - (base64.length % 4)) % 4));
  const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

export function encodeShare(task) {
  const payload = {
    v: 1,
    title: task.title,
    note: task.note,
    sourceUrl: task.sourceUrl,
    sourceLabel: task.sourceLabel,
    due: task.due,
    priority: task.priority,
  };
  const encoded = toBase64Url(JSON.stringify(payload));
  if (encoded.length > MAX_SHARE_LENGTH) throw new Error("Задача слишком большая для ссылки");
  return encoded;
}

export function decodeShare(encoded) {
  if (typeof encoded !== "string" || !encoded || encoded.length > MAX_SHARE_LENGTH) {
    throw new Error("Некорректная ссылка");
  }
  let payload;
  try {
    payload = JSON.parse(fromBase64Url(encoded));
  } catch {
    throw new Error("Не удалось прочитать задачу из ссылки");
  }
  if (payload?.v !== 1 || !text(payload.title, 300)) {
    throw new Error("Ссылка не содержит задачу");
  }
  return {
    title: text(payload.title, 300),
    note: text(payload.note),
    sourceUrl: normalizeSourceUrl(payload.sourceUrl),
    sourceLabel: text(payload.sourceLabel, 200),
    due: Number.isFinite(payload.due) && payload.due > 0 ? payload.due : null,
    priority: payload.priority === "high" ? "high" : "normal",
  };
}

export function createDemoTasks(now = Date.now()) {
  const todayAt = (hour, minute = 0) => {
    const date = new Date(now);
    date.setHours(hour, minute, 0, 0);
    return date.getTime();
  };
  const tomorrowAt = (hour, minute = 0) => todayAt(hour, minute) + 86400000;

  return [
    createTask(
      {
        title: "Проверить договор перед отправкой",
        note: "Сверить реквизиты и срок действия. Если всё в порядке — отправить Марии.",
        sourceLabel: "Почта · Входящие",
        sourceUrl: "https://mail.example.com",
        due: todayAt(16, 0),
        priority: "high",
        demo: true,
      },
      now - 3000,
    ),
    createTask(
      {
        title: "Согласовать макет лендинга",
        note: "Проверить мобильную версию и оставить комментарии прямо в макете.",
        sourceLabel: "Figma · Лендинг",
        sourceUrl: "https://www.figma.com",
        assignee: "Мария",
        due: todayAt(18, 30),
        demo: true,
      },
      now - 2000,
    ),
    createTask(
      {
        title: "Собрать цифры для weekly-отчёта",
        note: "Выгрузить данные за неделю и добавить ссылку на итоговую таблицу.",
        sourceLabel: "Таблица · Отчётность",
        sourceUrl: "https://docs.example.com",
        assignee: "Алексей",
        due: tomorrowAt(12, 0),
        demo: true,
      },
      now - 1000,
    ),
  ];
}
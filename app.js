import {
  STORAGE_KEY,
  createTask,
  normalizeTask,
  toggleTask,
  taskCounts,
  tasksForView,
  groupTasks,
  dayProgress,
  formatDue,
  initials,
  makeHandoffText,
  isOverdue,
  isDueToday,
  startOfDay,
  endOfDay,
  encodeShare,
  decodeShare,
  createDemoTasks,
} from "./core.js";

const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];
const desktop = window.desktop || null;

const state = {
  tasks: [],
  view: "inbox",
  filter: "active",
  query: "",
  selectedId: null,
  saveTimer: null,
};

const viewCopy = {
  inbox: ["Входящие", "Все активные задачи в одном месте"],
  today: ["Сегодня", "Задачи, которые стоит закрыть сегодня"],
  delegated: ["Делегировано", "Задачи, переданные коллегам"],
  done: ["Выполнено", "Завершённые задачи и небольшие победы"],
};

function svgNode(pathData, viewBox = "0 0 20 20") {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", viewBox);
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute("d", pathData);
  svg.append(path);
  return svg;
}

function icon(name) {
  const icons = {
    calendar: "M5.5 2.8v3M14.5 2.8v3M3 7.2h14M4 4.3h12v13H4z",
    link: "m8 12 4-4M7 6l1-1a3.5 3.5 0 0 1 5 5l-1 1M13 14l-1 1a3.5 3.5 0 0 1-5-5l1-1",
    user: "M13 5.2a2.4 2.4 0 0 1 0 4.6M13.7 11.7c1.8.4 2.8 1.9 3 4.3M2.8 16c.3-3 1.8-4.6 4.2-4.6s3.9 1.6 4.2 4.6",
    share: "m4 4 12 6-12 6 2-6-2-6ZM6 10h10",
    trash: "M4 6h12M8 6V3.8h4V6M6 6l.7 11h6.6L14 6M8.5 9v5M11.5 9v5",
    edit: "m4 14 1-4 7-7 3 3-7 7-4 1ZM11 4l3 3",
    check: "m4 10 4 4 8-9",
    empty: "M3.5 5.5h13v11h-13zM3.5 12h3l1.3 2h4.4l1.3-2h3",
    search: "M12.4 12.4 17 17M15 8.5a6 6 0 1 1-12 0 6 6 0 0 1 12 0Z",
    flag: "M5 17V3M5 4h10l-2 4 2 4H5",
  };
  return svgNode(icons[name] || icons.empty);
}

function showToast(message, type = "success") {
  const toast = document.createElement("div");
  toast.className = `toast ${type}`;
  toast.textContent = message;
  $("#toastRegion").append(toast);
  setTimeout(() => {
    toast.style.opacity = "0";
    toast.style.transform = "translateY(6px)";
    setTimeout(() => toast.remove(), 220);
  }, 3200);
}

function updateSaveStatus(text, saving = false) {
  const status = $(".sync-status");
  status.lastChild.textContent = text;
  status.classList.toggle("saving", saving);
}

async function persistNow() {
  clearTimeout(state.saveTimer);
  const payload = { version: 1, tasks: state.tasks };
  try {
    if (desktop) await desktop.saveState(payload);
    else localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    updateSaveStatus("Сохранено");
  } catch {
    updateSaveStatus("Ошибка сохранения");
    showToast("Не удалось сохранить изменения", "error");
  }
}

function persist() {
  updateSaveStatus("Сохраняем…", true);
  clearTimeout(state.saveTimer);
  state.saveTimer = setTimeout(persistNow, 180);
}

async function loadState() {
  try {
    const saved = desktop ? await desktop.loadState() : JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (saved && Array.isArray(saved.tasks)) {
      state.tasks = saved.tasks.map(normalizeTask).filter(Boolean);
      return;
    }
  } catch {
    showToast("Не удалось прочитать локальные данные", "error");
  }
  state.tasks = createDemoTasks();
  await persistNow();
}

function pluralTasks(number) {
  const mod10 = number % 10;
  const mod100 = number % 100;
  if (mod10 === 1 && mod100 !== 11) return `${number} задача`;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return `${number} задачи`;
  return `${number} задач`;
}

function visibleTasks(now = Date.now()) {
  if (state.filter === "active") {
    return tasksForView(state.tasks, state.view, state.query, now).filter(
      (task) => !task.completedAt,
    );
  }

  const query = state.query.trim().toLocaleLowerCase("ru");
  return state.tasks
    .filter((task) => {
      if (
        query &&
        ![task.title, task.note, task.sourceLabel, task.sourceUrl, task.assignee]
          .join(" ")
          .toLocaleLowerCase("ru")
          .includes(query)
      ) {
        return false;
      }
      if (state.view === "today") {
        return Boolean(
          (task.due && task.due <= endOfDay(now)) ||
            (task.completedAt && task.completedAt >= startOfDay(now)),
        );
      }
      if (state.view === "delegated") return Boolean(task.assignee);
      if (state.view === "done") return Boolean(task.completedAt);
      return true;
    })
    .sort((a, b) => {
      if (Boolean(a.completedAt) !== Boolean(b.completedAt)) return a.completedAt ? 1 : -1;
      if (a.due && b.due) return a.due - b.due;
      if (a.due) return -1;
      if (b.due) return 1;
      return b.createdAt - a.createdAt;
    });
}

function metaItem(iconName, text, className = "") {
  const span = document.createElement("span");
  span.className = `task-meta-item ${className}`;
  span.append(icon(iconName));
  const label = document.createElement("span");
  label.textContent = text;
  if (className.includes("source")) label.className = "task-source";
  span.append(label);
  return span;
}

function createTaskElement(task, now) {
  const item = document.createElement("li");
  item.className = `task-item${task.completedAt ? " completed" : ""}${
    state.selectedId === task.id ? " selected" : ""
  }`;
  item.dataset.id = task.id;
  item.tabIndex = 0;
  item.setAttribute("role", "button");
  item.setAttribute("aria-label", `Редактировать: ${task.title}`);

  const check = document.createElement("button");
  check.type = "button";
  check.className = "task-check";
  check.dataset.action = "toggle";
  check.title = task.completedAt ? "Вернуть в работу" : "Отметить выполненной";
  check.setAttribute("aria-label", check.title);
  check.append(icon("check"));

  const main = document.createElement("div");
  main.className = "task-main";
  const titleRow = document.createElement("div");
  titleRow.className = "task-title-row";
  const title = document.createElement("h3");
  title.className = "task-title";
  title.textContent = task.title;
  titleRow.append(title);
  if (task.priority === "high") {
    const flag = icon("flag");
    flag.classList.add("priority-flag");
    flag.setAttribute("aria-label", "Высокий приоритет");
    titleRow.append(flag);
  }
  main.append(titleRow);

  if (task.note) {
    const note = document.createElement("p");
    note.className = "task-note-preview";
    note.textContent = task.note;
    note.style.cssText =
      "margin:5px 0 0;color:#9b9ca7;font-size:10px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis";
    main.append(note);
  }

  const meta = document.createElement("div");
  meta.className = "task-meta";
  if (task.due) {
    const dueClass = isOverdue(task, now) ? "overdue" : isDueToday(task, now) ? "today" : "";
    meta.append(metaItem("calendar", formatDue(task.due, now), `due ${dueClass}`));
  }
  if (task.sourceLabel || task.sourceUrl) {
    const source = metaItem("link", task.sourceLabel || "Открыть контекст", "source");
    if (task.sourceUrl) source.title = task.sourceUrl;
    meta.append(source);
  }
  if (task.assignee) meta.append(metaItem("user", task.assignee, "task-assignee"));
  main.append(meta);

  const actions = document.createElement("div");
  actions.className = "task-actions";
  const share = document.createElement("button");
  share.type = "button";
  share.className = "task-action";
  share.dataset.action = "share";
  share.title = "Поделиться";
  share.setAttribute("aria-label", "Поделиться задачей");
  share.append(icon("share"));
  const remove = document.createElement("button");
  remove.type = "button";
  remove.className = "task-action delete";
  remove.dataset.action = "delete";
  remove.title = "Удалить";
  remove.setAttribute("aria-label", "Удалить задачу");
  remove.append(icon("trash"));
  actions.append(share, remove);

  item.append(check, main, actions);
  return item;
}

function emptyStateContent() {
  if (state.query) {
    return {
      icon: "search",
      title: "Ничего не найдено",
      text: `По запросу «${state.query}» нет задач. Попробуйте другие слова.`,
      action: "Очистить поиск",
      run: () => {
        state.query = "";
        $("#searchInput").value = "";
        render();
      },
    };
  }
  if (state.view === "done") {
    return {
      icon: "check",
      title: "Пока пусто",
      text: "Выполненные задачи появятся здесь. Отмечайте их галочкой слева.",
      action: "Вернуться во входящие",
      run: () => switchView("inbox"),
    };
  }
  if (state.view === "delegated") {
    return {
      icon: "user",
      title: "Нет переданных задач",
      text: "Укажите имя коллеги в задаче и поделитесь ссылкой с полным контекстом.",
      action: "Создать задачу",
      run: () => openTaskDialog(),
    };
  }
  return {
    icon: "empty",
    title: state.filter === "active" ? "Всё разобрано" : "Здесь пока пусто",
    text:
      state.view === "today"
        ? "На сегодня задач нет. Можно спокойно заняться важными делами."
        : "Создайте задачу и прикрепите ссылку на письмо, документ или страницу.",
    action: "Добавить задачу",
    run: () => openTaskDialog(),
  };
}

function render() {
  const now = Date.now();
  const counts = taskCounts(state.tasks, now);
  for (const [key, value] of Object.entries(counts)) {
    const counter = $(`[data-count="${key}"]`);
    if (counter) counter.textContent = value;
  }

  const visible = visibleTasks(now);
  const groups = groupTasks(visible, state.view, now);
  const container = $("#taskGroups");
  container.replaceChildren();

  for (const group of groups) {
    const section = document.createElement("section");
    section.className = "task-group";
    const heading = document.createElement("h3");
    heading.className = `group-heading${group.key === "overdue" ? " overdue" : ""}`;
    heading.append(document.createTextNode(group.label));
    const count = document.createElement("span");
    count.textContent = group.tasks.length;
    heading.append(count);
    const list = document.createElement("ul");
    list.className = "task-list";
    for (const task of group.tasks) list.append(createTaskElement(task, now));
    section.append(heading, list);
    container.append(section);
  }

  const empty = visible.length === 0;
  $("#emptyState").hidden = !empty;
  $(".tasks-panel").classList.toggle("is-empty", empty);
  if (empty) {
    const content = emptyStateContent();
    const emptyElement = $(".empty-state");
    emptyElement.replaceChildren();
    const illustration = document.createElement("div");
    illustration.className = "empty-illustration";
    illustration.append(icon(content.icon));
    const heading = document.createElement("h3");
    heading.textContent = content.title;
    const text = document.createElement("p");
    text.textContent = content.text;
    const action = document.createElement("button");
    action.type = "button";
    action.textContent = content.action;
    action.addEventListener("click", content.run);
    emptyElement.append(illustration, heading, text, action);
  }

  const [title, subtitle] = viewCopy[state.view];
  $("#viewTitle").textContent = state.query ? `Поиск: ${state.query}` : title;
  $("#viewSubtitle").textContent = pluralTasks(visible.length);
  $(".tasks-panel").setAttribute("aria-label", subtitle);

  $("#todayStat").textContent = counts.today;
  $("#activeStat").textContent = counts.inbox;
  $("#doneStat").textContent = counts.done;
  const progress = dayProgress(state.tasks, now);
  $("#progressPercent").textContent = `${progress.percent}%`;
  $("#progressBar").style.width = `${progress.percent}%`;
  $("#progressText").textContent = progress.total
    ? `Выполнено ${progress.completed} из ${progress.total}. ${
        progress.percent === 100 ? "Отличная работа!" : "Так держать!"
      }`
    : "Добавьте задачу, чтобы начать день";

  const active = state.tasks.filter((task) => !task.completedAt).length;
  const overdue = state.tasks.filter((task) => isOverdue(task, now)).length;
  $("#summaryText").textContent = overdue
    ? `Есть ${pluralTasks(overdue)} с прошедшим сроком — начнём с них?`
    : active
      ? `В работе ${pluralTasks(active)}. Всё необходимое — под рукой.`
      : "Все задачи завершены. Можно выдохнуть и спланировать следующий шаг.";
  $("#clearDemoButton").hidden = !state.tasks.some((task) => task.demo);

  $$(".nav-item").forEach((button) => {
    button.classList.toggle("active", button.dataset.view === state.view);
  });
  $$(".filter-tab").forEach((button) => {
    button.classList.toggle("active", button.dataset.filter === state.filter);
  });
}

function switchView(view) {
  state.view = view;
  state.selectedId = null;
  state.filter = view === "done" ? "all" : "active";
  render();
}

function localDateTimeValue(timestamp) {
  if (!timestamp) return "";
  const date = new Date(timestamp);
  const local = new Date(timestamp - date.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 16);
}

function openTaskDialog(task = null) {
  const dialog = $("#taskDialog");
  $("#taskForm").reset();
  $("#taskId").value = task?.id || "";
  $("#dialogTitle").textContent = task ? "Редактировать задачу" : "Новая задача";
  $("#saveTaskButton").textContent = task ? "Сохранить" : "Создать задачу";
  $("#taskTitle").value = task?.title || "";
  $("#taskNote").value = task?.note || "";
  $("#taskDue").value = localDateTimeValue(task?.due);
  $("#taskPriority").value = task?.priority || "normal";
  $("#taskSourceUrl").value = task?.sourceUrl || "";
  $("#taskSourceLabel").value = task?.sourceLabel || "";
  $("#taskAssignee").value = task?.assignee || "";
  if (!dialog.open) dialog.showModal();
  requestAnimationFrame(() => $("#taskTitle").focus());
}

function closeDialogs() {
  $$("dialog[open]").forEach((dialog) => dialog.close());
}

function readForm() {
  const dueValue = $("#taskDue").value;
  const parsedDue = dueValue ? new Date(dueValue).getTime() : null;
  return {
    title: $("#taskTitle").value,
    note: $("#taskNote").value,
    due: Number.isFinite(parsedDue) ? parsedDue : null,
    priority: $("#taskPriority").value,
    sourceUrl: $("#taskSourceUrl").value,
    sourceLabel: $("#taskSourceLabel").value,
    assignee: $("#taskAssignee").value,
  };
}

function saveTask(event) {
  event?.preventDefault();
  const id = $("#taskId").value;
  const input = readForm();
  if (!input.title.trim()) {
    $("#taskTitle").focus();
    return;
  }

  if (id) {
    const index = state.tasks.findIndex((task) => task.id === id);
    if (index === -1) return;
    const previous = state.tasks[index];
    const updated = createTask({ ...previous, ...input, demo: false }, previous.createdAt);
    updated.id = previous.id;
    updated.completedAt = previous.completedAt;
    updated.notifiedAt = previous.due === updated.due ? previous.notifiedAt : null;
    updated.updatedAt = Date.now();
    state.tasks[index] = updated;
    showToast("Задача обновлена");
  } else {
    const task = createTask(input);
    state.tasks.unshift(task);
    state.selectedId = task.id;
    showToast("Задача добавлена");
  }

  closeDialogs();
  persist();
  render();
}

function findTask(id) {
  return state.tasks.find((task) => task.id === id);
}

function completeTask(task) {
  Object.assign(task, toggleTask(task));
  persist();
  render();
  showToast(task.completedAt ? "Задача выполнена" : "Задача возвращена в работу");
}

function deleteTask(task) {
  state.tasks = state.tasks.filter((item) => item.id !== task.id);
  if (state.selectedId === task.id) state.selectedId = null;
  persist();
  render();
  showToast("Задача удалена");
}

async function copyText(text, successMessage = "Скопировано") {
  try {
    if (desktop) await desktop.copyText(text);
    else await navigator.clipboard.writeText(text);
    showToast(successMessage);
    return true;
  } catch {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.style.cssText = "position:fixed;left:-9999px";
    document.body.append(textarea);
    textarea.select();
    const copied = document.execCommand("copy");
    textarea.remove();
    showToast(copied ? successMessage : "Не удалось скопировать", copied ? "success" : "error");
    return copied;
  }
}

function shareTask(task) {
  state.selectedId = task.id;
  $("#shareTaskTitle").textContent = task.title;
  const base = `${location.href.split("#")[0]}`;
  $("#shareLink").value = `${base}#task=${encodeShare(task)}`;
  $("#shareDialog").dataset.taskId = task.id;
  if (!$("#shareDialog").open) $("#shareDialog").showModal();
  render();
}

async function importSharedTask() {
  if (!location.hash.startsWith("#task=")) return;
  const encoded = location.hash.slice(6);
  try {
    const shared = decodeShare(encoded);
    history.replaceState(null, "", `${location.pathname}${location.search}`);
    const shouldAdd = confirm(
      `Добавить задачу «${shared.title}»?\n\nПосле добавления она сохранится на этом устройстве.`,
    );
    if (!shouldAdd) return;
    const task = createTask(shared);
    state.tasks.unshift(task);
    state.selectedId = task.id;
    state.view = "inbox";
    state.filter = "active";
    await persistNow();
    showToast("Задача из ссылки добавлена");
  } catch {
    history.replaceState(null, "", `${location.pathname}${location.search}`);
    showToast("Не удалось прочитать задачу из ссылки", "error");
  }
}

async function checkReminders() {
  const now = Date.now();
  let changed = false;
  for (const task of state.tasks) {
    if (task.completedAt || !task.due || task.due > now || task.notifiedAt) continue;
    task.notifiedAt = now;
    changed = true;
    const body = task.assignee ? `${task.title} · ${task.assignee}` : task.title;
    if (desktop) {
      await desktop.notify({ title: "Пора заняться задачей", body });
    } else if ("Notification" in window && Notification.permission === "granted") {
      const notification = new Notification("Пора заняться задачей", { body });
      notification.onclick = () => window.focus();
    }
    showToast(`Напоминание: ${task.title}`);
  }
  if (changed) {
    persist();
    render();
  }
}

function requestWebNotifications() {
  if (!desktop && "Notification" in window && Notification.permission === "default") {
    Notification.requestPermission().catch(() => {});
  }
}

function bindEvents() {
  $("#newTaskButton").addEventListener("click", () => openTaskDialog());
  $("#quickAddCard").addEventListener("click", () => openTaskDialog());
  $("#taskForm").addEventListener("submit", saveTask);
  $$("[data-close-dialog]").forEach((button) =>
    button.addEventListener("click", () => button.closest("dialog").close()),
  );
  $$("dialog").forEach((dialog) => {
    dialog.addEventListener("click", (event) => {
      if (event.target === dialog) dialog.close();
    });
  });

  $$(".nav-item").forEach((button) =>
    button.addEventListener("click", () => switchView(button.dataset.view)),
  );
  $$(".filter-tab").forEach((button) =>
    button.addEventListener("click", () => {
      state.filter = button.dataset.filter;
      render();
    }),
  );

  $("#searchInput").addEventListener("input", (event) => {
    state.query = event.target.value.trim();
    render();
  });

  $("#taskGroups").addEventListener("click", async (event) => {
    const item = event.target.closest(".task-item");
    if (!item) return;
    const task = findTask(item.dataset.id);
    if (!task) return;
    const action = event.target.closest("[data-action]")?.dataset.action;
    if (action === "toggle") completeTask(task);
    else if (action === "share") shareTask(task);
    else if (action === "delete") deleteTask(task);
    else openTaskDialog(task);
  });

  $("#taskGroups").addEventListener("keydown", (event) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    const item = event.target.closest(".task-item");
    if (!item || event.target !== item) return;
    event.preventDefault();
    const task = findTask(item.dataset.id);
    if (task) openTaskDialog(task);
  });

  $("#copyLinkButton").addEventListener("click", async () => {
    const copied = await copyText($("#shareLink").value, "Ссылка скопирована");
    if (copied) $("#copyLinkButton").textContent = "Скопировано";
    setTimeout(() => ($("#copyLinkButton").textContent = "Копировать"), 1800);
  });

  $("#copyTextButton").addEventListener("click", () => {
    const task = findTask($("#shareDialog").dataset.taskId);
    if (task) copyText(makeHandoffText(task), "Текст задачи скопирован");
  });

  $("#clearDemoButton").addEventListener("click", () => {
    state.tasks = state.tasks.filter((task) => !task.demo);
    state.selectedId = null;
    persist();
    render();
    showToast("Примеры удалены");
  });

  $("#helpButton").addEventListener("click", () => $("#helpDialog").showModal());
  $("#profileButton").addEventListener("click", () =>
    showToast(desktop ? "Данные хранятся на этом компьютере" : "Данные хранятся в этом браузере"),
  );
  $("#topAvatar").addEventListener("click", () => $("#profileButton").click());
  $("#personalSpace").addEventListener("click", () => switchView("inbox"));

  document.addEventListener("keydown", (event) => {
    const target = event.target;
    const typing = ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName);
    if ((event.ctrlKey || event.metaKey) && event.key === "Enter" && $("#taskDialog").open) {
      saveTask(event);
      return;
    }
    if (typing || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key.toLocaleLowerCase() === "n" || event.key.toLocaleLowerCase() === "т") {
      event.preventDefault();
      openTaskDialog();
    } else if (event.key === "/") {
      event.preventDefault();
      $("#searchInput").focus();
    }
  });

  document.addEventListener("pointerdown", requestWebNotifications, { once: true });
  if (desktop) desktop.onQuickCapture(() => openTaskDialog());
  window.addEventListener("beforeunload", () => {
    if (state.saveTimer) persistNow();
  });
}

function setGreeting() {
  const hour = new Date().getHours();
  $("#greeting").textContent =
    hour < 5 ? "Доброй ночи" : hour < 12 ? "Доброе утро" : hour < 18 ? "Добрый день" : "Добрый вечер";
  $("#todayLabel").textContent = new Intl.DateTimeFormat("ru-RU", {
    weekday: "long",
    day: "numeric",
    month: "long",
  }).format(new Date());
}

async function init() {
  bindEvents();
  setGreeting();
  await loadState();
  await importSharedTask();
  render();
  setInterval(checkReminders, 30000);
  setTimeout(checkReminders, 1500);
}

init().catch((error) => {
  console.error(error);
  showToast("Не удалось запустить приложение", "error");
});
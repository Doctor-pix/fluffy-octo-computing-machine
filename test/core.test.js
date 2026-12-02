import test from "node:test";
import assert from "node:assert/strict";
import {
  createTask,
  normalizeTask,
  normalizeSourceUrl,
  toggleTask,
  isOverdue,
  tasksForView,
  taskCounts,
  groupTasks,
  encodeShare,
  decodeShare,
  makeHandoffText,
  dayProgress,
  createDemoTasks,
} from "../core.js";

const NOW = new Date(2026, 11, 2, 12, 0, 0).getTime();

test("создаёт задачу с безопасной ссылкой и источником", () => {
  const task = createTask(
    {
      title: "  Проверить договор  ",
      sourceUrl: "example.com/doc",
      due: NOW + 1000,
      priority: "high",
    },
    NOW,
  );
  assert.equal(task.title, "Проверить договор");
  assert.equal(task.sourceUrl, "https://example.com/doc");
  assert.equal(task.sourceLabel, "example.com");
  assert.equal(task.priority, "high");
  assert.equal(task.createdAt, NOW);
});

test("не принимает javascript-ссылки", () => {
  assert.equal(normalizeSourceUrl("javascript:alert(1)"), "");
  assert.equal(normalizeSourceUrl("file:///etc/passwd"), "");
  assert.equal(normalizeSourceUrl("mailto:test@example.com"), "mailto:test@example.com");
});

test("не создаёт пустую задачу", () => {
  assert.throws(() => createTask({ title: "  " }), /пустым/);
  assert.equal(normalizeTask(null), null);
});

test("переключает выполнение и возвращает задачу в работу", () => {
  const task = createTask({ title: "Позвонить" }, NOW);
  const done = toggleTask(task, NOW + 500);
  assert.equal(done.completedAt, NOW + 500);
  const active = toggleTask(done, NOW + 1000);
  assert.equal(active.completedAt, null);
  assert.equal(active.notifiedAt, null);
});

test("определяет просрочку только у активных задач", () => {
  const overdue = createTask({ title: "Отчёт", due: NOW - 1000 }, NOW - 2000);
  assert.equal(isOverdue(overdue, NOW), true);
  assert.equal(isOverdue({ ...overdue, completedAt: NOW }, NOW), false);
});

test("фильтрует разделы, поиск и делегирование", () => {
  const tasks = [
    createTask({ title: "Договор", assignee: "Мария", due: NOW + 1000 }, NOW),
    createTask({ title: "Купить кофе" }, NOW),
    { ...createTask({ title: "Старый отчёт", due: NOW - 1000 }, NOW), completedAt: NOW },
  ];
  assert.equal(tasksForView(tasks, "inbox", "", NOW).length, 2);
  assert.equal(tasksForView(tasks, "today", "", NOW).length, 2);
  assert.equal(tasksForView(tasks, "delegated", "", NOW).length, 1);
  assert.equal(tasksForView(tasks, "done", "", NOW).length, 1);
  assert.equal(tasksForView(tasks, "inbox", "кофе", NOW)[0].title, "Купить кофе");
  assert.deepEqual(taskCounts(tasks, NOW), { inbox: 2, today: 2, delegated: 1, done: 1 });
});

test("группирует просроченные, сегодняшние и будущие задачи", () => {
  const tasks = [
    createTask({ title: "Поздно", due: NOW - 1000 }, NOW - 2000),
    createTask({ title: "Сегодня", due: NOW + 1000 }, NOW),
    createTask({ title: "Завтра", due: NOW + 86400000 }, NOW),
    createTask({ title: "Без даты" }, NOW),
  ];
  assert.deepEqual(
    groupTasks(tasks, "inbox", NOW).map((group) => group.key),
    ["overdue", "today", "upcoming", "no-date"],
  );
});

test("кодирует и читает задачу из ссылки", () => {
  const task = createTask(
    {
      title: "Проверить таблицу",
      note: "Данные за неделю",
      sourceUrl: "https://docs.example.com/report",
      sourceLabel: "Отчёт",
      due: NOW + 5000,
    },
    NOW,
  );
  const decoded = decodeShare(encodeShare(task));
  assert.equal(decoded.title, task.title);
  assert.equal(decoded.note, task.note);
  assert.equal(decoded.sourceUrl, task.sourceUrl);
  assert.throws(() => decodeShare("not-json"), /прочитать|ссылк/);
});

test("текст для передачи содержит контекст и срок", () => {
  const task = createTask(
    { title: "Проверить макет", note: "Мобильная версия", sourceLabel: "Figma" },
    NOW,
  );
  const text = makeHandoffText(task);
  assert.match(text, /Проверить макет/);
  assert.match(text, /Мобильная версия/);
  assert.match(text, /Figma/);
});

test("считает прогресс дня и создаёт примеры", () => {
  const tasks = createDemoTasks(NOW);
  assert.equal(tasks.length, 3);
  assert.equal(tasks.every((task) => task.demo), true);
  const progress = dayProgress(tasks, NOW);
  assert.ok(progress.total >= 2);
  assert.equal(progress.completed, 0);
});
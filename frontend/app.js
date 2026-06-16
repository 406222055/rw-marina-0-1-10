const API_BASE = "http://localhost:4100/api";

const stateLabel = {
  available: "可预约",
  occupied: "已占用",
  maintenance: "维护中",
  pending: "待审批",
  approved: "已通过",
  rejected: "已驳回",
  cancelled: "已取消",
  reported: "已报修",
  processing: "处理中",
  done: "已完成",
  normal: "普通",
  important: "重要",
  urgent: "紧急"
};

const notificationTypeLabel = {
  reservation_pending: "待审批预约",
  reservation_result: "预约审批结果",
  maintenance_update: "工单状态更新"
};

const POLL_INTERVAL = 30000;
let notificationPollTimer = null;

let berths = [];
let toastTimer = null;

function $(selector) {
  return document.querySelector(selector);
}

function showToast(message) {
  const toast = $("#toast");
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("show"), 2800);
}

async function request(path, options = {}) {
  const response = await fetch(`${API_BASE}${path}`, {
    headers: { "Content-Type": "application/json" },
    ...options
  });
  const data = await response.json();
  if (!response.ok) {
    throw new Error(data.message || "请求失败");
  }
  return data;
}

function tag(status) {
  return `<span class="tag ${status}">${stateLabel[status] || status}</span>`;
}

function formatTime(isoString) {
  const date = new Date(isoString);
  const now = new Date();
  const diff = now - date;
  const minutes = Math.floor(diff / 60000);
  const hours = Math.floor(diff / 3600000);
  const days = Math.floor(diff / 86400000);

  if (minutes < 1) return "刚刚";
  if (minutes < 60) return `${minutes} 分钟前`;
  if (hours < 24) return `${hours} 小时前`;
  if (days < 7) return `${days} 天前`;

  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  const hour = String(date.getHours()).padStart(2, "0");
  const minute = String(date.getMinutes()).padStart(2, "0");
  return `${month}-${day} ${hour}:${minute}`;
}

function renderNotifications(items) {
  if (!items.length) {
    $("#notificationList").innerHTML = '<div class="notification-empty">暂无消息</div>';
    return;
  }
  $("#notificationList").innerHTML = items
    .map(
      (item) => `
        <div class="notification-item ${item.read ? "" : "unread"}" data-id="${item.id}">
          <span class="notification-type ${item.type}">${notificationTypeLabel[item.type] || item.type}</span>
          <div class="notification-summary">${item.summary}</div>
          <div class="notification-time">${formatTime(item.createdAt)}</div>
        </div>
      `
    )
    .join("");
}

async function loadNotifications() {
  const items = await request("/notifications?limit=20");
  renderNotifications(items);
}

async function refreshUnreadCount() {
  try {
    const result = await request("/notifications/unread-count");
    const badge = $("#notificationBadge");
    if (result.count > 0) {
      badge.textContent = result.count > 99 ? "99+" : result.count;
      badge.classList.add("show");
    } else {
      badge.classList.remove("show");
    }
  } catch {
    // Silently ignore poll errors
  }
}

function startNotificationPolling() {
  if (notificationPollTimer) {
    clearInterval(notificationPollTimer);
  }
  refreshUnreadCount();
  notificationPollTimer = setInterval(refreshUnreadCount, POLL_INTERVAL);
}

function toggleNotificationPanel() {
  const panel = $("#notificationPanel");
  const isOpen = panel.classList.contains("open");
  if (isOpen) {
    panel.classList.remove("open");
  } else {
    panel.classList.add("open");
    loadNotifications();
  }
}

async function markNotificationRead(id) {
  try {
    await request(`/notifications/${encodeURIComponent(id)}/read`, {
      method: "PATCH"
    });
    refreshUnreadCount();
  } catch (error) {
    showToast(error.message);
  }
}

async function markAllNotificationsRead() {
  try {
    await request("/notifications/read-all", {
      method: "PATCH"
    });
    refreshUnreadCount();
    loadNotifications();
    showToast("已全部标记为已读");
  } catch (error) {
    showToast(error.message);
  }
}

function renderSummary(summary) {
  $("#berthTotal").textContent = summary.berthTotal;
  $("#available").textContent = summary.available;
  $("#pendingReservations").textContent = summary.pendingReservations;
  $("#activeMaintenance").textContent = summary.activeMaintenance;
}

function renderBerths(items) {
  berths = items;
  $("#berthHint").textContent = `${items.length} 个泊位`;
  $("#berthGrid").innerHTML = items
    .map(
      (item) => `
        <article class="berth-card">
          <header>
            <h3>${item.name}</h3>
            ${tag(item.status)}
          </header>
          <p>${item.zone} / 限长 ${item.lengthLimit}m / 水深 ${item.depth}m</p>
          <p>岸电：${item.power}，${item.water ? "供水可用" : "无供水"}</p>
          <p>${item.remark || ""}</p>
        </article>
      `
    )
    .join("");

  const options = items
    .map((item) => `<option value="${item.id}">${item.name}（${stateLabel[item.status]}）</option>`)
    .join("");
  document.querySelectorAll('select[name="berthId"]').forEach((select) => {
    const current = select.value;
    select.innerHTML = options;
    if (current) {
      select.value = current;
    }
  });
}

function renderReservations(items) {
  $("#reservationList").innerHTML =
    items
      .map(
        (item) => `
          <article class="record">
            <header>
              <strong>${item.vesselName} / ${item.berthName}</strong>
              ${tag(item.status)}
            </header>
            <p>${item.vesselType}，${item.ownerName} ${item.phone}</p>
            <p>${item.startDate} 至 ${item.endDate}；${item.serviceNeeds || "无额外服务需求"}</p>
            <div class="actions">
              <button class="small-action" data-reservation="${item.id}" data-status="approved">通过</button>
              <button class="small-action secondary" data-reservation="${item.id}" data-status="rejected">驳回</button>
              <button class="small-action danger" data-reservation="${item.id}" data-status="cancelled">取消</button>
            </div>
          </article>
        `
      )
      .join("") || '<p class="empty">暂无预约记录</p>';
}

function renderMaintenance(items) {
  $("#maintenanceList").innerHTML =
    items
      .map(
        (item) => `
          <article class="record">
            <header>
              <strong>${item.title} / ${item.berthName}</strong>
              ${tag(item.status)}
            </header>
            <p>${tag(item.level)} ${item.reporter} 上报，处理人：${item.handler || "未指定"}</p>
            <p>${item.description}</p>
            <div class="actions">
              <button class="small-action" data-maintenance="${item.id}" data-status="processing">处理中</button>
              <button class="small-action secondary" data-maintenance="${item.id}" data-status="done">完成</button>
            </div>
          </article>
        `
      )
      .join("") || '<p class="empty">暂无维护工单</p>';
}

async function loadData() {
  const [summary, berthItems, reservations, maintenance] = await Promise.all([
    request("/summary"),
    request("/berths"),
    request("/reservations"),
    request("/maintenance")
  ]);
  renderSummary(summary);
  renderBerths(berthItems);
  renderReservations(reservations);
  renderMaintenance(maintenance);
}

function formDataToObject(form) {
  return Object.fromEntries(new FormData(form).entries());
}

async function submitReservation(event) {
  event.preventDefault();
  const form = event.currentTarget;
  try {
    await request("/reservations", {
      method: "POST",
      body: JSON.stringify(formDataToObject(form))
    });
    form.reset();
    await loadData();
    showToast("预约已提交");
  } catch (error) {
    showToast(error.message);
  }
}

async function submitMaintenance(event) {
  event.preventDefault();
  const form = event.currentTarget;
  try {
    await request("/maintenance", {
      method: "POST",
      body: JSON.stringify(formDataToObject(form))
    });
    form.reset();
    await loadData();
    showToast("维护单已提交");
  } catch (error) {
    showToast(error.message);
  }
}

async function handleListAction(event) {
  const reservationId = event.target.dataset.reservation;
  const maintenanceId = event.target.dataset.maintenance;
  const status = event.target.dataset.status;
  if (!status) {
    return;
  }

  try {
    if (reservationId) {
      await request(`/reservations/${encodeURIComponent(reservationId)}`, {
        method: "PATCH",
        body: JSON.stringify({ status })
      });
      showToast("预约状态已更新");
    }
    if (maintenanceId) {
      await request(`/maintenance/${encodeURIComponent(maintenanceId)}`, {
        method: "PATCH",
        body: JSON.stringify({ status })
      });
      showToast("维护状态已更新");
    }
    await loadData();
  } catch (error) {
    showToast(error.message);
  }
}

function setDefaultDates() {
  const today = new Date();
  const tomorrow = new Date(today);
  tomorrow.setDate(today.getDate() + 1);
  const format = (date) => date.toISOString().slice(0, 10);
  document.querySelector('[name="startDate"]').value = format(today);
  document.querySelector('[name="endDate"]').value = format(tomorrow);
}

function handleNotificationClick(event) {
  const item = event.target.closest(".notification-item");
  if (item) {
    const id = item.dataset.id;
    if (id && !item.classList.contains("read")) {
      item.classList.remove("unread");
      item.classList.add("read");
      markNotificationRead(id);
    }
  }
}

function handleClickOutside(event) {
  const container = $(".notification-container");
  const panel = $("#notificationPanel");
  if (container && !container.contains(event.target)) {
    panel.classList.remove("open");
  }
}

document.addEventListener("DOMContentLoaded", async () => {
  $("#reservationForm").addEventListener("submit", submitReservation);
  $("#maintenanceForm").addEventListener("submit", submitMaintenance);
  $("#reservationList").addEventListener("click", handleListAction);
  $("#maintenanceList").addEventListener("click", handleListAction);
  $("#refreshBtn").addEventListener("click", () => {
    loadData().then(() => showToast("数据已刷新"));
    refreshUnreadCount();
  });
  $("#notificationBtn").addEventListener("click", (e) => {
    e.stopPropagation();
    toggleNotificationPanel();
  });
  $("#markAllReadBtn").addEventListener("click", markAllNotificationsRead);
  $("#notificationList").addEventListener("click", handleNotificationClick);
  document.addEventListener("click", handleClickOutside);
  setDefaultDates();
  startNotificationPolling();

  try {
    await loadData();
  } catch (error) {
    showToast(`无法连接后端：${error.message}`);
  }
});

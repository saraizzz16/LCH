(function () {
  const apiUrl = "/api/records";
  const form = document.querySelector("#recordForm");
  const tabs = document.querySelectorAll(".tab");
  const panels = {
    form: document.querySelector("#formPanel"),
    records: document.querySelector("#recordsPanel"),
    stock: document.querySelector("#stockPanel")
  };
  const flowButtons = document.querySelectorAll(".segment");
  const counterpartyLabel = document.querySelector("#counterpartyLabel");
  const counterpartyInput = document.querySelector("#counterpartyInput");
  const recordsList = document.querySelector("#recordsList");
  const stockList = document.querySelector("#stockList");
  const warningSummary = document.querySelector("#warningSummary");
  const recordCount = document.querySelector("#recordCount");
  const refreshButton = document.querySelector("#refreshButton");
  const exportButton = document.querySelector("#exportButton");
  const syncStatus = document.querySelector("#syncStatus");
  const submitButton = form.querySelector('button[type="submit"]');
  const shareButton = document.querySelector("#shareButton");
  const sharePanel = document.querySelector("#sharePanel");
  const closeSharePanel = document.querySelector("#closeSharePanel");
  const copyButton = document.querySelector("#copyButton");
  const toast = document.querySelector("#toast");

  let flowType = "入库";
  let records = [];
  let loading = false;

  function switchTab(tabName) {
    tabs.forEach((tab) => tab.classList.toggle("active", tab.dataset.tab === tabName));
    Object.entries(panels).forEach(([name, panel]) => panel.classList.toggle("active", name === tabName));
    render();
    if (tabName !== "form") loadRecords();
  }

  function setFlowType(nextType) {
    flowType = nextType;
    flowButtons.forEach((button) => button.classList.toggle("selected", button.dataset.flow === nextType));
    const labels = {
      入库: ["供应商", "供应商名称"],
      出库: ["领用单位", "领用部门或单位"],
      销毁: ["销毁方式/去向", "如：委托处置单位"]
    };
    counterpartyLabel.textContent = labels[nextType][0];
    counterpartyInput.placeholder = labels[nextType][1];
  }

  async function loadRecords(showMessage) {
    if (loading) return;
    loading = true;
    setSyncStatus("正在同步...", "syncing");
    refreshButton.disabled = true;

    try {
      const response = await fetch(apiUrl, {
        headers: { "Accept": "application/json" },
        cache: "no-store"
      });
      if (!response.ok) throw new Error("读取失败");
      const payload = await response.json();
      records = Array.isArray(payload.records) ? payload.records : [];
      render();
      setSyncStatus(`已同步 ${formatTime(new Date())}`, "online");
      if (showMessage) showToast("已更新");
    } catch (error) {
      setSyncStatus("连接失败，请检查服务器", "offline");
      if (showMessage) showToast("暂时无法读取共享数据");
    } finally {
      loading = false;
      refreshButton.disabled = false;
    }
  }

  function getFormData() {
    const data = new FormData(form);
    return {
      flowType,
      chemicalName: String(data.get("chemicalName") || "").trim(),
      casNo: String(data.get("casNo") || "").trim(),
      quantity: Number(data.get("quantity")),
      unit: String(data.get("unit") || "").trim(),
      packageSpec: String(data.get("packageSpec") || "").trim(),
      batchNo: String(data.get("batchNo") || "").trim(),
      warehouse: String(data.get("warehouse") || "").trim(),
      location: String(data.get("location") || "").trim(),
      counterparty: String(data.get("counterparty") || "").trim(),
      handler: String(data.get("handler") || "").trim(),
      reviewer: String(data.get("reviewer") || "").trim(),
      vehicleNo: String(data.get("vehicleNo") || "").trim(),
      remark: String(data.get("remark") || "").trim()
    };
  }

  function validate(record) {
    if (!record.chemicalName) return "请填写危化品名称";
    if (!Number.isFinite(record.quantity) || record.quantity <= 0) return "数量需大于 0";
    if (!record.unit) return "请选择单位";
    if (!record.handler) return "请填写经办人";
    return "";
  }

  async function saveRecord(event) {
    event.preventDefault();
    const record = getFormData();
    const message = validate(record);

    if (message) {
      showToast(message);
      return;
    }

    submitButton.disabled = true;
    submitButton.textContent = "正在保存...";

    try {
      const response = await fetch(apiUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(record)
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || "保存失败");

      form.reset();
      setFlowType("入库");
      showToast("已保存到共享数据库");
      await loadRecords();
      switchTab("records");
    } catch (error) {
      setSyncStatus("连接失败，请检查服务器", "offline");
      showToast(error.message || "保存失败，请稍后重试");
    } finally {
      submitButton.disabled = false;
      submitButton.textContent = "保存登记";
    }
  }

  function buildStockRows() {
    const stockMap = new Map();

    records.forEach((record) => {
      const key = `${record.chemicalName}|${record.casNo}|${record.unit}`;
      const signedQuantity = record.flowType === "入库" ? Number(record.quantity) : -Number(record.quantity);
      const row = stockMap.get(key) || {
        key,
        chemicalName: record.chemicalName,
        casNo: record.casNo,
        unit: record.unit,
        quantity: 0,
        inboundTotal: 0,
        outboundQuantities: []
      };

      row.quantity = Number((row.quantity + signedQuantity).toFixed(3));
      if (record.flowType === "入库") {
        row.inboundTotal += Number(record.quantity);
      } else if (record.flowType === "出库") {
        row.outboundQuantities.push(Number(record.quantity));
      }
      stockMap.set(key, row);
    });

    return Array.from(stockMap.values()).map((row) => {
      const recentUsage = row.outboundQuantities.slice(0, 5);
      const averageUsage = recentUsage.length
        ? recentUsage.reduce((sum, value) => sum + value, 0) / recentUsage.length
        : 0;
      const threshold = averageUsage > 0
        ? averageUsage * 2
        : row.inboundTotal * 0.2;
      const estimatedUses = averageUsage > 0 ? row.quantity / averageUsage : null;

      return {
        ...row,
        threshold: Number(threshold.toFixed(3)),
        averageUsage: Number(averageUsage.toFixed(3)),
        estimatedUses: estimatedUses === null ? null : Number(estimatedUses.toFixed(1)),
        lowStock: row.quantity <= threshold
      };
    }).sort((a, b) => {
      if (a.lowStock !== b.lowStock) return a.lowStock ? -1 : 1;
      return a.chemicalName.localeCompare(b.chemicalName, "zh-Hans-CN");
    });
  }

  function render() {
    recordCount.textContent = `共 ${records.length} 条`;
    renderRecords();
    renderStock();
  }

  function renderRecords() {
    if (!records.length) {
      recordsList.innerHTML = '<div class="empty">暂无共享登记记录</div>';
      return;
    }

    recordsList.innerHTML = records.map((record) => {
      const badgeClass = record.flowType === "入库"
        ? "in"
        : record.flowType === "销毁"
          ? "destroy"
          : "out";
      const place = [record.warehouse, record.location].filter(Boolean).join(" ");
      const partyLine = [record.counterparty, `经办：${record.handler}`].filter(Boolean).join(" · ");

      return `
        <article class="record">
          <div class="record-head">
            <span class="badge ${badgeClass}">${escapeHtml(record.flowType)}</span>
            <span class="record-name">${escapeHtml(record.chemicalName)}</span>
            <button class="delete-button" type="button" data-record-id="${escapeHtml(record.id)}">删除</button>
          </div>
          <div class="record-line">${escapeHtml(record.quantity)} ${escapeHtml(record.unit)}${place ? ` · ${escapeHtml(place)}` : ""}</div>
          <div class="record-line">CAS：${escapeHtml(record.casNo || "未填")}</div>
          <div class="record-line">${escapeHtml(partyLine)}</div>
          <div class="record-time">${escapeHtml(record.createdAt)}</div>
        </article>
      `;
    }).join("");
  }

  function renderStock() {
    const rows = buildStockRows();
    const warnings = rows.filter((row) => row.lowStock);

    warningSummary.hidden = warnings.length === 0;
    warningSummary.textContent = warnings.length
      ? `库存预警：有 ${warnings.length} 种试剂需要关注，已优先排列。`
      : "";

    if (!rows.length) {
      stockList.innerHTML = '<div class="empty">暂无库存数据</div>';
      return;
    }

    stockList.innerHTML = rows.map((row) => {
      const warningText = row.quantity <= 0
        ? "库存已用完或出现负数，请立即核对补充"
        : row.averageUsage > 0
          ? `库存不足，约够 ${row.estimatedUses} 次常用领用（预警线 ${row.threshold} ${row.unit}）`
          : `库存已低于累计入库量的 20%（预警线 ${row.threshold} ${row.unit}）`;

      return `
      <article class="stock-row ${row.lowStock ? "warning" : ""} ${row.quantity <= 0 ? "urgent" : ""}">
        <div>
          <div class="stock-name">${escapeHtml(row.chemicalName)}</div>
          <div class="stock-meta">CAS：${escapeHtml(row.casNo || "未填")} · ${escapeHtml(row.unit)}</div>
          ${row.lowStock ? `<div class="stock-warning">${escapeHtml(warningText)}</div>` : ""}
        </div>
        <div class="stock-qty ${row.quantity < 0 ? "negative" : ""}">${escapeHtml(row.quantity)}</div>
      </article>
    `;
    }).join("");
  }

  async function deleteRecord(recordId) {
    const record = records.find((item) => item.id === recordId);
    if (!record) return;
    if (!window.confirm(`确认删除“${record.chemicalName}”这条${record.flowType}记录？删除后无法恢复。`)) return;

    const button = Array.from(recordsList.querySelectorAll("[data-record-id]"))
      .find((item) => item.dataset.recordId === recordId);
    if (button) button.disabled = true;

    try {
      const response = await fetch(`${apiUrl}?id=${encodeURIComponent(recordId)}`, {
        method: "DELETE"
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || "删除失败");
      records = records.filter((item) => item.id !== recordId);
      render();
      showToast("记录已删除");
    } catch (error) {
      if (button) button.disabled = false;
      showToast(error.message || "删除失败，请稍后重试");
    }
  }

  async function exportLedger() {
    if (!records.length) {
      showToast("暂无记录可导出");
      return;
    }

    if (isWeChatBrowser()) {
      window.location.href = "/api/export";
      return;
    }

    exportButton.disabled = true;
    exportButton.textContent = "正在生成...";
    try {
      const response = await fetch("/api/export", { cache: "no-store" });
      if (!response.ok) {
        const payload = await response.json().catch(() => ({}));
        throw new Error(payload.error || "导出失败");
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `危险化学品出入库台账-${new Date().toISOString().slice(0, 10)}.docx`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      showToast("台账已导出");
    } catch (error) {
      showToast(error.message || "导出失败，请稍后重试");
    } finally {
      exportButton.disabled = false;
      exportButton.textContent = "导出台账";
    }
  }

  async function shareApp() {
    if (isWeChatBrowser()) {
      sharePanel.hidden = false;
      return;
    }

    const shareData = {
      title: "危化品出入库登记",
      text: "填写后，所有打开此链接的人都能查看共享记录。",
      url: window.location.href
    };

    if (navigator.share) {
      try {
        await navigator.share(shareData);
        return;
      } catch (error) {
        if (error.name === "AbortError") return;
      }
    }

    await copyLink();
  }

  function isWeChatBrowser() {
    return /MicroMessenger/i.test(window.navigator.userAgent);
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(window.location.href);
      showToast("链接已复制");
    } catch (error) {
      showToast("请复制浏览器地址栏链接");
    }
  }

  function setSyncStatus(message, state) {
    syncStatus.textContent = message;
    syncStatus.dataset.state = state;
  }

  function showToast(message) {
    toast.textContent = message;
    toast.classList.add("show");
    window.clearTimeout(showToast.timer);
    showToast.timer = window.setTimeout(() => toast.classList.remove("show"), 1800);
  }

  function formatTime(date) {
    const pad = (value) => String(value).padStart(2, "0");
    return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
  }

  function escapeHtml(value) {
    return String(value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  }

  tabs.forEach((tab) => tab.addEventListener("click", () => switchTab(tab.dataset.tab)));
  flowButtons.forEach((button) => button.addEventListener("click", () => setFlowType(button.dataset.flow)));
  form.addEventListener("submit", saveRecord);
  refreshButton.addEventListener("click", () => loadRecords(true));
  exportButton.addEventListener("click", exportLedger);
  recordsList.addEventListener("click", (event) => {
    const button = event.target.closest("[data-record-id]");
    if (button) deleteRecord(button.dataset.recordId);
  });
  shareButton.addEventListener("click", shareApp);
  closeSharePanel.addEventListener("click", () => {
    sharePanel.hidden = true;
  });
  copyButton.addEventListener("click", copyLink);
  sharePanel.addEventListener("click", (event) => {
    if (event.target === sharePanel) sharePanel.hidden = true;
  });
  window.addEventListener("focus", () => loadRecords());
  window.setInterval(() => loadRecords(), 15000);

  render();
  loadRecords();
})();

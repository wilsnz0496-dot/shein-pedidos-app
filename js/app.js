(function () {
  "use strict";

  const Calc = window.SheinCalc;
  const DB = window.SheinDB;
  const Invoice = window.SheinInvoice;
  const Xlsx = window.SheinXlsxExport;

  const state = {
    data: null,
    activeTab: "items",
    clientFilter: "ALL",
    searchQuery: "",
    editingImage: "",
    activeClientKey: null,
    currentInvoice: null,
  };

  const $ = (id) => document.getElementById(id);
  const fmt = (n) => "$" + Number(n || 0).toFixed(2);

  function showToast(msg) {
    const el = $("toast");
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(() => { el.hidden = true; }, 2400);
  }

  function getActiveOrder() {
    if (!state.data || !state.data.orders.length) return null;
    return state.data.orders.find((o) => o.id === state.data.activeOrderId) || state.data.orders[0];
  }

  async function persist() {
    state.data = await DB.saveState(state.data);
    $("syncStatus").textContent = "Guardado offline · " + new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  }

  function renderBrandSettings() {
    const settings = state.data.settings || { storeName: "La Tiendita de Mima", storeLogo: "" };
    const logoSrc = settings.storeLogo || "assets/app-logo.png";
    const storeName = settings.storeName || "La Tiendita de Mima";
    $("appBrandLogo").src = logoSrc;
    $("appBrandTitle").textContent = storeName;
    $("settingLogoPreview").src = logoSrc;
    $("settingStoreName").value = storeName;
  }

  function renderAll() {
    renderBrandSettings();
    renderOrderSelector();
    renderKpis();
    renderItemsTab();
    renderClientsTab();
    renderShippingTab();
    renderOrdersTab();
    $("fabAddItem").hidden = state.activeTab !== "items" && state.activeTab !== "clients";
  }

  function renderOrderSelector() {
    const sel = $("orderSelect");
    const orders = state.data.orders || [];
    sel.innerHTML = orders
      .map((o) => `<option value="${esc(o.id)}">${esc(o.name)} (${(o.items || []).reduce((a, b) => a + Calc.num(b.quantity), 0)} art.)</option>`)
      .join("");
    const active = getActiveOrder();
    if (active) sel.value = active.id;
  }

  function renderKpis() {
    const order = getActiveOrder();
    if (!order) {
      $("kpiStrip").innerHTML = "";
      return;
    }
    const { summary } = Calc.computeOrderMetrics(order);
    const profitClass = summary.netProfit >= 0 ? "text-green" : "text-red";
    $("kpiStrip").innerHTML = `
      <div class="kpi-box"><span class="kpi-label">Cobrar</span><span class="kpi-val">${fmt(summary.totalToCharge)}</span></div>
      <div class="kpi-box"><span class="kpi-label">Pagado+Env</span><span class="kpi-val">${fmt(summary.totalPaidOrder)}</span></div>
      <div class="kpi-box"><span class="kpi-label">Ganancia</span><span class="kpi-val ${profitClass}">${fmt(summary.netProfit)}</span></div>
      <div class="kpi-box"><span class="kpi-label">Por cobrar</span><span class="kpi-val">${fmt(summary.totalDebt)}</span></div>
    `;
  }

  function renderItemsTab() {
    const order = getActiveOrder();
    if (!order) {
      $("itemsList").innerHTML = `<div class="empty-box">No hay pedidos. Crea uno nuevo con "+ Pedido".</div>`;
      return;
    }
    const { items, clients, summary } = Calc.computeOrderMetrics(order);

    // Filter chips
    const chips = [
      `<button class="chip ${state.clientFilter === "ALL" ? "active" : ""}" data-filter="ALL">Todos (${items.length})</button>`,
      `<button class="chip warn ${state.clientFilter === "NO_PAID" ? "active" : ""}" data-filter="NO_PAID">Sin pago real (${summary.pendingPaidCount})</button>`,
      ...clients.map((c) => `<button class="chip ${state.clientFilter === c.key ? "active" : ""}" data-filter="${esc(c.key)}">${esc(c.name)} (${c.articlesCount})</button>`),
    ];
    $("clientFilterChips").innerHTML = chips.join("");

    // Datalist for item modal
    $("clientsDatalist").innerHTML = clients.map((c) => `<option value="${esc(c.name)}"></option>`).join("");

    const q = state.searchQuery.trim().toLowerCase();
    const filtered = items.filter((it) => {
      if (state.clientFilter === "NO_PAID" && it.paidTotal > 0) return false;
      if (state.clientFilter !== "ALL" && state.clientFilter !== "NO_PAID" && it.clientCanonical.toLowerCase() !== state.clientFilter) return false;
      if (!q) return true;
      return (
        (it.description || "").toLowerCase().includes(q) ||
        (it.size || "").toLowerCase().includes(q) ||
        (it.sku || "").toLowerCase().includes(q) ||
        it.clientCanonical.toLowerCase().includes(q)
      );
    });

    if (!filtered.length) {
      $("itemsList").innerHTML = `<div class="empty-box">No hay artículos que coincidan con el filtro.</div>`;
      return;
    }

    $("itemsList").innerHTML = filtered.map((it) => {
      const title = it.description || it.size || it.sku || "Artículo";
      const missingPaid = it.paidTotal <= 0;
      const thumb = it.image
        ? `<img class="item-thumb" src="${esc(it.image)}" alt="" loading="lazy" data-preview-id="${esc(it.id)}" />`
        : `<div class="item-thumb-placeholder">Sin foto</div>`;
      const profitClass = it.profitNet >= 0 ? "text-green" : "text-red";
      return `
        <article class="item-card" data-edit-item="${esc(it.id)}">
          ${thumb}
          <div class="item-info">
            <div class="item-top">
              <div class="item-title">${esc(title)}</div>
              <span class="pill pill-soft">${esc(it.clientCanonical)}</span>
            </div>
            <div class="item-meta">
              ${it.size ? `Talla: ${esc(it.size)} · ` : ""}Cant: <b>${it.quantity}</b>${it.sku ? ` · ${esc(it.sku)}` : ""}
            </div>
            <div class="item-numbers">
              <div><span class="num-label">Venta:</span> <span class="num-val">${fmt(it.saleTotal)}</span></div>
              <div><span class="num-label">Cotizado:</span> <span class="num-val">${fmt(it.quotedTotal)}</span></div>
              <div><span class="num-label">Pago real:</span> <span class="num-val ${missingPaid ? "text-amber" : ""}">${missingPaid ? "Pendiente" : fmt(it.paidTotal)}</span></div>
              <div><span class="num-label">Envío:</span> <span class="num-val">${fmt(it.itemShipping)}</span></div>
              <div style="grid-column: span 2"><span class="num-label">Ganancia neta:</span> <span class="num-val ${profitClass}">${fmt(it.profitNet)}</span></div>
            </div>
          </div>
        </article>
      `;
    }).join("");
  }

  function renderClientsTab() {
    const order = getActiveOrder();
    if (!order) return;
    const { clients } = Calc.computeOrderMetrics(order);
    $("clientsCountLabel").textContent = `${clients.length} clientes`;

    if (!clients.length) {
      $("clientsList").innerHTML = `<div class="empty-box">Agrega artículos para ver el resumen por cliente.</div>`;
      return;
    }

    $("clientsList").innerHTML = clients.map((c) => {
      const statusBadge = c.restan <= 0.009
        ? `<span class="pill pill-green">Al día</span>`
        : `<span class="pill pill-amber">Debe ${fmt(c.restan)}</span>`;
      return `
        <article class="client-card">
          <div class="client-head">
            <div>
              <div class="client-name">${esc(c.name)}</div>
              <div class="muted small">${c.articlesCount} artículo(s) · Envío asignado: ${fmt(c.shippingShare)}</div>
            </div>
            ${statusBadge}
          </div>
          <div class="client-grid">
            <div><span class="num-label">Cobrar</span><br><b>${fmt(c.toCharge)}</b></div>
            <div><span class="num-label">Abonado</span><br><b class="text-green">${fmt(c.abonos)}</b></div>
            <div><span class="num-label">Restan</span><br><b class="${c.restan > 0 ? "text-red" : "text-green"}">${fmt(c.restan)}</b></div>
            <div><span class="num-label">Pago Shein</span><br><b>${fmt(c.paidShein)}</b></div>
            <div><span class="num-label">Gan. tent.</span><br><b>${fmt(c.tentativeProfit)}</b></div>
            <div><span class="num-label">Gan. neta</span><br><b class="text-green">${fmt(c.netProfit)}</b></div>
          </div>
          <div class="client-actions">
            <button class="btn btn-sm btn-primary" data-client-pay="${esc(c.key)}" type="button">💵 Abonos (${c.payments.length})</button>
            <button class="btn btn-sm btn-primary" data-client-invoice="${esc(c.key)}" type="button">🧾 Factura</button>
            <button class="btn btn-sm btn-outline" data-client-items="${esc(c.key)}" type="button">🛍️ Artículos</button>
            <button class="btn btn-sm btn-outline" data-client-wa="${esc(c.key)}" type="button">📋 Cobro</button>
          </div>
        </article>
      `;
    }).join("");
  }

  function renderShippingTab() {
    const order = getActiveOrder();
    if (!order) return;
    const { summary } = Calc.computeOrderMetrics(order);

    $("shippingPerArtBadge").textContent = `${fmt(summary.shippingPerArticle)} / art.`;
    $("shippingFormulaBox").innerHTML = `
      <span>Envío total: <b>${fmt(summary.shippingTotal)}</b></span>
      <span>÷ Artículos: <b>${summary.totalArticles}</b></span>
      <span>= <b>${fmt(summary.shippingPerArticle)}</b></span>
    `;

    const charges = order.shippingCharges || [];
    $("shippingChargesList").innerHTML = charges.length
      ? charges.map((ch) => `
          <div class="mini-row">
            <div><b>${fmt(ch.amount)}</b> <span class="muted">${esc(ch.note || "Cargo de envío")}</span></div>
            <button class="btn btn-sm btn-danger-ghost" data-del-ship="${esc(ch.id)}" type="button">Eliminar</button>
          </div>
        `).join("")
      : `<div class="muted small">Sin cargos de envío registrados aún (en $0.00).</div>`;

    $("metaPackages").value = summary.packages;
    $("metaCoupon").value = summary.coupon;
    $("metaCardFee").value = summary.cardFee;
    $("metaUsedCollected").value = summary.usedFromCollected;

    $("balanceTable").innerHTML = `
      <div class="balance-row"><span>Total a cobrar a clientes</span><b>${fmt(summary.totalToCharge)}</b></div>
      <div class="balance-row"><span>Costo cotizado total</span><span>${fmt(summary.totalQuoted)}</span></div>
      <div class="balance-row"><span>Pago total real artículos (Shein)</span><b>${fmt(summary.totalPaidItems)}</b></div>
      <div class="balance-row"><span>Envío total</span><b>${fmt(summary.shippingTotal)}</b></div>
      <div class="balance-row strong"><span>TOTAL PAGADO (Artículos + Envío)</span><span>${fmt(summary.totalPaidOrder)}</span></div>
      <div class="balance-row strong"><span>GANANCIA NETA</span><span class="${summary.netProfit >= 0 ? "text-green" : "text-red"}">${fmt(summary.netProfit)}</span></div>
      <div class="divider"></div>
      <div class="balance-row"><span>Total abonado por clientes</span><b class="text-green">${fmt(summary.totalAbonos)}</b></div>
      <div class="balance-row"><span>Total deuda por cobrar</span><b class="text-amber">${fmt(summary.totalDebt)}</b></div>
      <div class="balance-row"><span>Recogido neto (Abonos − Envío)</span><b>${fmt(summary.collectedNet)}</b></div>
    `;

    const inHandCls = summary.inHand >= 0 ? "text-green" : "text-red";
    $("inHandBox").innerHTML = `
      <span>Tengo en mano</span>
      <span class="${inHandCls}">${fmt(summary.inHand)}</span>
    `;
  }

  function renderOrdersTab() {
    const orders = state.data.orders || [];
    const active = getActiveOrder();
    $("ordersManageList").innerHTML = orders.map((o) => {
      const { summary } = Calc.computeOrderMetrics(o);
      const isCurrent = active && active.id === o.id;
      return `
        <div class="mini-row" style="flex-direction:column; align-items:stretch; gap:8px;">
          <div style="display:flex; justify-content:space-between; align-items:center;">
            <div>
              <b>${esc(o.name)}</b> ${isCurrent ? '<span class="pill pill-dark">Activo</span>' : ""}
              <div class="muted small">${summary.totalArticles} art. · Cobrar ${fmt(summary.totalToCharge)} · Ganancia ${fmt(summary.netProfit)}</div>
            </div>
          </div>
          <div class="btn-row">
            ${!isCurrent ? `<button class="btn btn-sm btn-primary" data-select-order="${esc(o.id)}" type="button">Abrir</button>` : ""}
            <button class="btn btn-sm btn-outline" data-rename-order="${esc(o.id)}" type="button">Renombrar</button>
            ${orders.length > 1 ? `<button class="btn btn-sm btn-danger-ghost" data-delete-order="${esc(o.id)}" type="button">Eliminar</button>` : ""}
          </div>
        </div>
      `;
    }).join("");
  }

  function switchTab(tab) {
    state.activeTab = tab;
    document.querySelectorAll(".tab-panel").forEach((p) => p.classList.remove("active"));
    document.querySelectorAll(".nav-item").forEach((n) => n.classList.remove("active"));
    $(`tab-${tab}`).classList.add("active");
    document.querySelector(`.nav-item[data-tab="${tab}"]`).classList.add("active");
    $("fabAddItem").hidden = tab !== "items" && tab !== "clients";
  }

  function openItemModal(item = null) {
    $("itemModalTitle").textContent = item ? "Editar Artículo" : "Nuevo Artículo";
    $("itemId").value = item ? item.id : "";
    $("itemClient").value = item ? (item.client || "") : (state.clientFilter !== "ALL" && state.clientFilter !== "NO_PAID" ? state.clientFilter : "");
    $("itemQty").value = item ? item.quantity : 1;
    $("itemDesc").value = item ? (item.description || "") : "";
    $("itemSize").value = item ? (item.size || "") : "";
    $("itemSku").value = item ? (item.sku || "") : "";
    $("itemSalePrice").value = item ? item.saleUnitPrice : "";
    $("itemQuotedCost").value = item ? (item.quotedUnitCost || "") : "";
    $("itemPaidTotal").value = item ? (item.paidTotal || "") : "";
    $("btnDeleteItem").hidden = !item;

    state.editingImage = item ? (item.image || "") : "";
    updatePhotoPreview();
    updateItemLiveCalc();
    $("itemModal").hidden = false;
  }

  function updatePhotoPreview() {
    const box = $("itemPhotoPreview");
    box.innerHTML = state.editingImage ? `<img src="${esc(state.editingImage)}" alt="" />` : "Sin foto";
  }

  function updateItemLiveCalc() {
    const order = getActiveOrder();
    const qty = Calc.num($("itemQty").value);
    const sale = Calc.num($("itemSalePrice").value);
    const paid = Calc.num($("itemPaidTotal").value);
    const totalSale = qty * sale;
    const shipPerArt = order ? Calc.computeOrderMetrics(order).summary.shippingPerArticle : 0;
    const estShip = qty * shipPerArt;
    const estProfit = totalSale - paid - estShip;
    $("itemLiveCalc").innerHTML = `Total venta: <b>${fmt(totalSale)}</b> · Envío est.: <b>${fmt(estShip)}</b> · Ganancia neta est.: <b>${fmt(estProfit)}</b>`;
  }

  function openClientModal(clientKey) {
    state.activeClientKey = clientKey;
    const order = getActiveOrder();
    const { clients } = Calc.computeOrderMetrics(order);
    const client = clients.find((c) => c.key === clientKey);
    if (!client) return;

    $("clientModalTitle").textContent = `Abonos · ${client.name}`;
    $("clientModalSummary").innerHTML = `
      <div>Cobrar: <b>${fmt(client.toCharge)}</b></div>
      <div>Abonado: <b class="text-green">${fmt(client.abonos)}</b></div>
      <div>Restan: <b class="${client.restan > 0 ? "text-red" : "text-green"}">${fmt(client.restan)}</b></div>
      <div>Ganancia neta: <b>${fmt(client.netProfit)}</b></div>
    `;

    $("clientPaymentsList").innerHTML = client.payments.length
      ? client.payments.map((p) => `
          <div class="mini-row">
            <div><b>${fmt(p.amount)}</b> <span class="muted">${esc(p.note || "")}</span></div>
            <button class="btn btn-sm btn-danger-ghost" data-del-pay="${esc(p.id)}" type="button">Quitar</button>
          </div>
        `).join("")
      : `<div class="muted small">Este cliente aún no tiene abonos registrados.</div>`;

    $("clientModal").hidden = false;
  }

  async function openInvoiceModal(clientKey) {
    const order = getActiveOrder();
    if (!order) return;
    const { clients } = Calc.computeOrderMetrics(order);
    const client = clients.find((c) => c.key === clientKey);
    if (!client) return;

    showToast("Generando factura...");
    const assets = await Invoice.buildInvoiceAssets(order, client, state.data.settings);
    state.currentInvoice = {
      order,
      client,
      singleCanvas: assets.singleCanvas,
      pdfCanvases: assets.pdfCanvases,
    };
    $("invoiceModalTitle").textContent = `Factura · ${client.name}`;
    $("invoicePreviewImg").src = assets.singleCanvas.toDataURL("image/png");
    $("invoiceModal").hidden = false;
  }

  function formatWhatsAppReceipt(order, client) {
    const lines = [
      `*Resumen Pedido: ${order.name}*`,
      `*Cliente:* ${client.name}`,
      "",
      "*Artículos:*",
    ];
    client.items.forEach((it, idx) => {
      const label = [it.description, it.size].filter(Boolean).join(" - ") || it.sku || `Artículo ${idx + 1}`;
      lines.push(`• ${it.quantity}x ${label}: ${fmt(it.saleTotal)}`);
    });
    lines.push("");
    lines.push(`*Total pedido:* ${fmt(client.toCharge)}`);
    lines.push(`*Abonado:* ${fmt(client.abonos)}`);
    lines.push(`*Restante:* ${fmt(client.restan)}`);
    return lines.join("\n");
  }

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  function esc(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  // Event wiring
  function bindEvents() {
    document.querySelectorAll(".nav-item").forEach((btn) => {
      btn.addEventListener("click", () => switchTab(btn.dataset.tab));
    });

    $("orderSelect").addEventListener("change", async (e) => {
      state.data.activeOrderId = e.target.value;
      state.clientFilter = "ALL";
      await persist();
      renderAll();
    });

    $("itemSearch").addEventListener("input", (e) => {
      state.searchQuery = e.target.value;
      renderItemsTab();
    });

    $("clientFilterChips").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-filter]");
      if (!btn) return;
      state.clientFilter = btn.dataset.filter;
      renderItemsTab();
    });

    $("itemsList").addEventListener("click", (e) => {
      const preview = e.target.closest("[data-preview-id]");
      if (preview) {
        e.stopPropagation();
        const order = getActiveOrder();
        const it = order.items.find((x) => x.id === preview.dataset.previewId);
        if (it && it.image) {
          $("lightboxImg").src = it.image;
          $("lightboxCaption").textContent = [it.client, it.description, it.size, it.sku].filter(Boolean).join(" · ");
          $("lightboxModal").hidden = false;
        }
        return;
      }
      const card = e.target.closest("[data-edit-item]");
      if (card) {
        const order = getActiveOrder();
        const it = order.items.find((x) => x.id === card.dataset.editItem);
        if (it) openItemModal(it);
      }
    });

    $("lightboxModal").addEventListener("click", () => {
      $("lightboxModal").hidden = true;
    });

    $("fabAddItem").addEventListener("click", () => openItemModal(null));

    document.querySelectorAll("[data-close]").forEach((btn) => {
      btn.addEventListener("click", () => {
        $(btn.dataset.close).hidden = true;
      });
    });

    ["itemQty", "itemSalePrice", "itemPaidTotal"].forEach((id) => {
      $(id).addEventListener("input", updateItemLiveCalc);
    });

    $("itemPhotoInput").addEventListener("change", async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      try {
        state.editingImage = await DB.compressImageFile(file);
        updatePhotoPreview();
      } catch (err) {
        showToast("No se pudo cargar la foto");
      }
      e.target.value = "";
    });

    $("btnClearPhoto").addEventListener("click", () => {
      state.editingImage = "";
      updatePhotoPreview();
    });

    $("itemForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const order = getActiveOrder();
      if (!order) return;

      const id = $("itemId").value;
      const payload = {
        id: id || "item_" + Date.now(),
        image: state.editingImage,
        description: $("itemDesc").value.trim(),
        size: $("itemSize").value.trim(),
        quantity: Math.max(1, Calc.num($("itemQty").value)),
        sku: $("itemSku").value.trim(),
        saleUnitPrice: Calc.round2(Calc.num($("itemSalePrice").value)),
        client: $("itemClient").value.trim(),
        quotedUnitCost: Calc.round2(Calc.num($("itemQuotedCost").value)),
        paidTotal: Calc.round2(Calc.num($("itemPaidTotal").value)),
      };

      if (id) {
        const idx = order.items.findIndex((x) => x.id === id);
        if (idx >= 0) order.items[idx] = { ...order.items[idx], ...payload };
      } else {
        order.items.unshift(payload);
      }

      await persist();
      $("itemModal").hidden = true;
      renderAll();
      showToast(id ? "Artículo actualizado" : "Artículo agregado");
    });

    $("btnDeleteItem").addEventListener("click", async () => {
      const order = getActiveOrder();
      const id = $("itemId").value;
      if (!order || !id) return;
      order.items = order.items.filter((x) => x.id !== id);
      await persist();
      $("itemModal").hidden = true;
      renderAll();
      showToast("Artículo eliminado");
    });

    $("clientsList").addEventListener("click", async (e) => {
      const payBtn = e.target.closest("[data-client-pay]");
      if (payBtn) {
        openClientModal(payBtn.dataset.clientPay);
        return;
      }
      const invBtn = e.target.closest("[data-client-invoice]");
      if (invBtn) {
        openInvoiceModal(invBtn.dataset.clientInvoice);
        return;
      }
      const itemsBtn = e.target.closest("[data-client-items]");
      if (itemsBtn) {
        state.clientFilter = itemsBtn.dataset.clientItems;
        switchTab("items");
        renderItemsTab();
        return;
      }
      const waBtn = e.target.closest("[data-client-wa]");
      if (waBtn) {
        const order = getActiveOrder();
        const { clients } = Calc.computeOrderMetrics(order);
        const client = clients.find((c) => c.key === waBtn.dataset.clientWa);
        if (client) {
          const text = formatWhatsAppReceipt(order, client);
          navigator.clipboard?.writeText(text).then(
            () => showToast("Cobro copiado para WhatsApp"),
            () => showToast("No se pudo copiar automáticamente")
          );
        }
      }
    });

    $("paymentForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const order = getActiveOrder();
      const { clients } = Calc.computeOrderMetrics(order);
      const client = clients.find((c) => c.key === state.activeClientKey);
      if (!order || !client) return;

      const amt = Calc.round2(Calc.num($("payAmount").value));
      if (amt <= 0) return;

      if (!order.clientPayments) order.clientPayments = {};
      if (!Array.isArray(order.clientPayments[client.name])) order.clientPayments[client.name] = [];
      order.clientPayments[client.name].push({
        id: "pay_" + Date.now(),
        amount: amt,
        note: $("payNote").value.trim() || new Date().toLocaleDateString(),
      });

      $("payAmount").value = "";
      $("payNote").value = "";
      await persist();
      renderAll();
      openClientModal(state.activeClientKey);
      showToast("Abono registrado");
    });

    $("clientPaymentsList").addEventListener("click", async (e) => {
      const btn = e.target.closest("[data-del-pay]");
      if (!btn) return;
      const order = getActiveOrder();
      const { clients } = Calc.computeOrderMetrics(order);
      const client = clients.find((c) => c.key === state.activeClientKey);
      if (!order || !client) return;

      order.clientPayments[client.name] = (order.clientPayments[client.name] || []).filter(
        (p) => p.id !== btn.dataset.delPay
      );
      await persist();
      renderAll();
      openClientModal(state.activeClientKey);
      showToast("Abono eliminado");
    });

    $("btnCopyWhatsApp").addEventListener("click", () => {
      const order = getActiveOrder();
      const { clients } = Calc.computeOrderMetrics(order);
      const client = clients.find((c) => c.key === state.activeClientKey);
      if (!client) return;
      navigator.clipboard?.writeText(formatWhatsAppReceipt(order, client)).then(
        () => showToast("Resumen copiado para WhatsApp"),
        () => showToast("Copia manual requerida")
      );
    });

    $("btnOpenClientInvoice").addEventListener("click", () => {
      if (!state.activeClientKey) return;
      $("clientModal").hidden = true;
      openInvoiceModal(state.activeClientKey);
    });

    const getInvoiceBaseName = () => {
      if (!state.currentInvoice) return "factura";
      const cName = state.currentInvoice.client.name.replace(/\s+/g, "_");
      const oName = state.currentInvoice.order.name.replace(/\s+/g, "_");
      return `Factura_${cName}_${oName}`;
    };

    $("btnDownloadInvoicePng").addEventListener("click", async () => {
      if (!state.currentInvoice) return;
      const blob = await Invoice.canvasToBlob(state.currentInvoice.singleCanvas, "image/png");
      downloadBlob(blob, `${getInvoiceBaseName()}.png`);
      showToast("Factura PNG descargada");
    });

    $("btnDownloadInvoiceJpg").addEventListener("click", async () => {
      if (!state.currentInvoice) return;
      const blob = await Invoice.canvasToBlob(state.currentInvoice.singleCanvas, "image/jpeg", 0.92);
      downloadBlob(blob, `${getInvoiceBaseName()}.jpg`);
      showToast("Factura JPEG descargada");
    });

    $("btnDownloadInvoicePdf").addEventListener("click", () => {
      if (!state.currentInvoice) return;
      const blob = Invoice.canvasesToPdfBlob(state.currentInvoice.pdfCanvases);
      downloadBlob(blob, `${getInvoiceBaseName()}.pdf`);
      showToast("Factura PDF descargada");
    });

    $("btnShareInvoice").addEventListener("click", async () => {
      if (!state.currentInvoice) return;
      const blob = await Invoice.canvasToBlob(state.currentInvoice.singleCanvas, "image/png");
      const file = new File([blob], `${getInvoiceBaseName()}.png`, { type: "image/png" });
      if (navigator.share && (!navigator.canShare || navigator.canShare({ files: [file] }))) {
        try {
          await navigator.share({
            files: [file],
            title: `Factura ${state.currentInvoice.client.name}`,
            text: `Resumen de tu pedido ${state.currentInvoice.order.name}`,
          });
          return;
        } catch (_err) {}
      }
      downloadBlob(blob, `${getInvoiceBaseName()}.png`);
      showToast("Imagen PNG descargada para enviar");
    });

    // Store Logo & Name settings
    $("inputStoreLogo").addEventListener("change", async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      try {
        const dataUrl = await DB.compressImageFile(file, 512, 0.9);
        state.data.settings = { ...(state.data.settings || {}), storeLogo: dataUrl };
        await persist();
        renderBrandSettings();
        showToast("Imagen de la app actualizada");
      } catch (_err) {
        showToast("No se pudo cargar la imagen");
      }
      e.target.value = "";
    });

    $("btnResetLogo").addEventListener("click", async () => {
      state.data.settings = { ...(state.data.settings || {}), storeLogo: "" };
      await persist();
      renderBrandSettings();
      showToast("Imagen predeterminada restaurada");
    });

    $("settingStoreName").addEventListener("change", async (e) => {
      const val = e.target.value.trim() || "La Tiendita de Mima";
      state.data.settings = { ...(state.data.settings || {}), storeName: val };
      await persist();
      renderBrandSettings();
      showToast("Nombre actualizado");
    });

    // Shipping & Balance
    $("shippingForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const order = getActiveOrder();
      if (!order) return;
      const amt = Calc.round2(Calc.num($("shipAmount").value));
      if (amt <= 0) return;
      if (!Array.isArray(order.shippingCharges)) order.shippingCharges = [];
      order.shippingCharges.push({
        id: "ship_" + Date.now(),
        amount: amt,
        note: $("shipNote").value.trim() || "Envío",
      });
      $("shipAmount").value = "";
      $("shipNote").value = "";
      await persist();
      renderAll();
      showToast("Envío actualizado y repartido");
    });

    $("shippingChargesList").addEventListener("click", async (e) => {
      const btn = e.target.closest("[data-del-ship]");
      if (!btn) return;
      const order = getActiveOrder();
      order.shippingCharges = (order.shippingCharges || []).filter((c) => c.id !== btn.dataset.delShip);
      await persist();
      renderAll();
      showToast("Cargo de envío eliminado");
    });

    const bindMetaInput = (id, field, isInt = false) => {
      $(id).addEventListener("change", async (e) => {
        const order = getActiveOrder();
        if (!order) return;
        order[field] = isInt ? Math.max(0, parseInt(e.target.value || "0", 10)) : Calc.round2(Calc.num(e.target.value));
        await persist();
        renderAll();
      });
    };
    bindMetaInput("metaPackages", "packages", true);
    bindMetaInput("metaCoupon", "coupon");
    bindMetaInput("metaCardFee", "cardFee");
    bindMetaInput("metaUsedCollected", "usedFromCollected");

    // Orders management
    const openNewOrder = () => {
      $("newOrderName").value = "";
      $("newOrderPackages").value = "1";
      $("orderModal").hidden = false;
    };
    $("btnNewOrderTop").addEventListener("click", openNewOrder);
    $("btnNewOrderTab").addEventListener("click", openNewOrder);

    $("orderForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const name = $("newOrderName").value.trim();
      if (!name) return;
      const newOrder = {
        id: "order_" + Date.now(),
        name,
        createdAt: new Date().toISOString().slice(0, 10),
        packages: Math.max(0, parseInt($("newOrderPackages").value || "1", 10)),
        coupon: 0,
        cardFee: 0,
        shippingCharges: [],
        usedFromCollected: 0,
        items: [],
        clientPayments: {},
      };
      state.data.orders.unshift(newOrder);
      state.data.activeOrderId = newOrder.id;
      state.clientFilter = "ALL";
      await persist();
      $("orderModal").hidden = true;
      switchTab("items");
      renderAll();
      showToast("Pedido creado");
    });

    $("ordersManageList").addEventListener("click", async (e) => {
      const selBtn = e.target.closest("[data-select-order]");
      if (selBtn) {
        state.data.activeOrderId = selBtn.dataset.selectOrder;
        state.clientFilter = "ALL";
        await persist();
        switchTab("items");
        renderAll();
        return;
      }
      const renBtn = e.target.closest("[data-rename-order]");
      if (renBtn) {
        const order = state.data.orders.find((o) => o.id === renBtn.dataset.renameOrder);
        if (!order) return;
        const nextName = window.prompt("Nuevo nombre del pedido:", order.name);
        if (nextName && nextName.trim()) {
          order.name = nextName.trim();
          await persist();
          renderAll();
          showToast("Nombre actualizado");
        }
        return;
      }
      const delBtn = e.target.closest("[data-delete-order]");
      if (delBtn) {
        const id = delBtn.dataset.deleteOrder;
        const order = state.data.orders.find((o) => o.id === id);
        if (!order || state.data.orders.length <= 1) return;
        if (!window.confirm(`¿Eliminar el pedido "${order.name}"?`)) return;
        state.data.orders = state.data.orders.filter((o) => o.id !== id);
        if (state.data.activeOrderId === id) state.data.activeOrderId = state.data.orders[0].id;
        await persist();
        renderAll();
        showToast("Pedido eliminado");
      }
    });

    // Exports & Backups
    const exportCurrent = () => {
      const order = getActiveOrder();
      if (!order) return;
      const blob = Xlsx.exportOrdersToXlsx([order], Calc);
      downloadBlob(blob, `${order.name.replace(/\s+/g, "_")}.xlsx`);
      showToast("Excel generado");
    };
    $("btnQuickExport").addEventListener("click", exportCurrent);
    $("btnExportCurrentXlsx").addEventListener("click", exportCurrent);

    $("btnExportAllXlsx").addEventListener("click", () => {
      const blob = Xlsx.exportOrdersToXlsx(state.data.orders, Calc);
      downloadBlob(blob, `SHEIN_respaldo_${new Date().toISOString().slice(0, 10)}.xlsx`);
      showToast("Excel completo generado");
    });

    $("btnDownloadBackup").addEventListener("click", async () => {
      showToast("Preparando respaldo...");
      const portable = await DB.buildPortableBackup(state.data);
      const blob = new Blob([JSON.stringify(portable, null, 2)], { type: "application/json" });
      downloadBlob(blob, `shein_backup_${new Date().toISOString().slice(0, 10)}.json`);
      showToast("Respaldo descargado");
    });

    $("inputRestoreBackup").addEventListener("change", async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      try {
        const parsed = JSON.parse(await file.text());
        if (!parsed || !Array.isArray(parsed.orders)) throw new Error("Formato inválido");
        state.data = await DB.saveState(parsed);
        state.clientFilter = "ALL";
        renderAll();
        showToast("Respaldo restaurado");
      } catch (err) {
        showToast("Archivo de respaldo inválido");
      }
      e.target.value = "";
    });

    $("btnResetSeed").addEventListener("click", async () => {
      if (!window.confirm("¿Restaurar los 2 pedidos originales de SHEIN (Copiar 2).xlsx? Se perderán cambios no respaldados.")) return;
      state.data = await DB.resetToSeed();
      state.clientFilter = "ALL";
      renderAll();
      showToast("Datos originales restaurados");
    });
  }

  async function init() {
    if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
      navigator.serviceWorker.register("./sw.js").catch(() => {});
    }
    state.data = await DB.loadState();
    bindEvents();
    renderAll();
  }

  init();
})();

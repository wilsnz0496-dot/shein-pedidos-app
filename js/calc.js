(function (global) {
  "use strict";

  function round2(n) {
    return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
  }

  function num(v) {
    const parsed = Number(v);
    return Number.isFinite(parsed) ? parsed : 0;
  }

  function computeOrderMetrics(order) {
    const items = Array.isArray(order.items) ? order.items : [];
    const shippingCharges = Array.isArray(order.shippingCharges) ? order.shippingCharges : [];
    const clientPayments = order.clientPayments && typeof order.clientPayments === "object"
      ? order.clientPayments
      : {};

    const totalArticles = items.reduce((acc, it) => acc + num(it.quantity), 0);
    const shippingTotal = round2(shippingCharges.reduce((acc, ch) => acc + num(ch.amount), 0));
    const shippingPerArticle = totalArticles > 0 ? shippingTotal / totalArticles : 0;

    // Build case-insensitive canonical client map
    const canonicalNameByKey = new Map();
    Object.keys(clientPayments).forEach((name) => {
      const trimmed = name.trim();
      if (trimmed) canonicalNameByKey.set(trimmed.toLowerCase(), trimmed);
    });
    items.forEach((it) => {
      const raw = String(it.client || "").trim() || "Sin asignar";
      const key = raw.toLowerCase();
      if (!canonicalNameByKey.has(key)) {
        canonicalNameByKey.set(key, raw);
      }
    });

    const enrichedItems = items.map((it) => {
      const qty = num(it.quantity);
      const saleUnit = num(it.saleUnitPrice);
      const quotedUnit = num(it.quotedUnitCost);
      const paidTotal = num(it.paidTotal);
      const saleTotal = round2(qty * saleUnit);
      const quotedTotal = round2(qty * quotedUnit);
      const itemShipping = qty * shippingPerArticle;
      const totalWithShipping = paidTotal + itemShipping;
      const profitBeforeShipping = round2(saleTotal - paidTotal);
      const profitNet = round2(saleTotal - totalWithShipping);
      const rawClient = String(it.client || "").trim() || "Sin asignar";
      const clientCanonical = canonicalNameByKey.get(rawClient.toLowerCase()) || rawClient;

      return {
        ...it,
        quantity: qty,
        saleUnitPrice: saleUnit,
        quotedUnitCost: quotedUnit,
        paidTotal: paidTotal,
        clientCanonical,
        saleTotal,
        quotedTotal,
        itemShipping,
        totalWithShipping,
        profitBeforeShipping,
        profitNet,
      };
    });

    // Aggregate per client
    const clientMap = new Map();
    canonicalNameByKey.forEach((canonical, key) => {
      const payments = Array.isArray(clientPayments[canonical]) ? clientPayments[canonical] : [];
      const abonos = round2(payments.reduce((acc, p) => acc + num(p.amount), 0));
      clientMap.set(key, {
        key,
        name: canonical,
        articlesCount: 0,
        itemsCount: 0,
        toCharge: 0,
        paidShein: 0,
        quotedTotal: 0,
        shippingShare: 0,
        abonos,
        payments,
        restan: 0,
        tentativeProfit: 0,
        netProfit: 0,
        items: [],
      });
    });

    enrichedItems.forEach((it) => {
      const key = it.clientCanonical.toLowerCase();
      const entry = clientMap.get(key);
      if (!entry) return;
      entry.itemsCount += 1;
      entry.articlesCount += it.quantity;
      entry.toCharge = round2(entry.toCharge + it.saleTotal);
      entry.paidShein = round2(entry.paidShein + it.paidTotal);
      entry.quotedTotal = round2(entry.quotedTotal + it.quotedTotal);
      entry.shippingShare += it.itemShipping;
      entry.items.push(it);
    });

    const clients = Array.from(clientMap.values()).map((c) => {
      const shippingShare = round2(c.shippingShare);
      const restan = round2(c.toCharge - c.abonos);
      const tentativeProfit = round2(c.toCharge - c.paidShein);
      const netProfit = round2(c.toCharge - c.paidShein - shippingShare);
      return {
        ...c,
        shippingShare,
        restan,
        tentativeProfit,
        netProfit,
      };
    });

    const totalToCharge = round2(enrichedItems.reduce((acc, it) => acc + it.saleTotal, 0));
    const totalQuoted = round2(enrichedItems.reduce((acc, it) => acc + it.quotedTotal, 0));
    const totalPaidItems = round2(enrichedItems.reduce((acc, it) => acc + it.paidTotal, 0));
    const totalPaidOrder = round2(totalPaidItems + shippingTotal);
    const difference = round2(totalToCharge - totalPaidItems);
    const netProfit = round2(totalToCharge - totalPaidOrder);
    const totalAbonos = round2(clients.reduce((acc, c) => acc + c.abonos, 0));
    const totalDebt = round2(totalToCharge - totalAbonos);
    const collectedNet = round2(totalAbonos - shippingTotal);
    const usedFromCollected = round2(num(order.usedFromCollected));
    const inHand = round2(collectedNet - usedFromCollected);
    const pendingPaidCount = enrichedItems.filter((it) => it.paidTotal <= 0 && it.saleTotal > 0).length;

    return {
      items: enrichedItems,
      clients,
      summary: {
        totalRows: enrichedItems.length,
        totalArticles,
        shippingTotal,
        shippingPerArticle,
        totalToCharge,
        totalQuoted,
        totalPaidItems,
        totalPaidOrder,
        difference,
        netProfit,
        totalAbonos,
        totalDebt,
        collectedNet,
        usedFromCollected,
        inHand,
        pendingPaidCount,
        packages: num(order.packages),
        coupon: round2(num(order.coupon)),
        cardFee: round2(num(order.cardFee)),
      },
    };
  }

  const api = { round2, num, computeOrderMetrics };
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  } else {
    global.SheinCalc = api;
  }
})(typeof window !== "undefined" ? window : globalThis);

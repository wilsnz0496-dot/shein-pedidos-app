(function (global) {
  "use strict";

  const PAGE_W = 1080;
  const A4_W = 1240;
  const A4_H = 1754;

  function fmt(n) {
    return "$" + Number(n || 0).toFixed(2);
  }

  function loadImageSafe(src) {
    return new Promise((resolve) => {
      if (!src) {
        resolve(null);
        return;
      }
      const img = new Image();
      if (!src.startsWith("data:")) {
        img.crossOrigin = "anonymous";
      }
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = src;
    });
  }

  function drawRoundedRect(ctx, x, y, w, h, r) {
    const radius = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.arcTo(x + w, y, x + w, y + h, radius);
    ctx.arcTo(x + w, y + h, x, y + h, radius);
    ctx.arcTo(x, y + h, x, y, radius);
    ctx.arcTo(x, y, x + w, y, radius);
    ctx.closePath();
  }

  function drawImageCover(ctx, img, x, y, w, h, radius) {
    ctx.save();
    drawRoundedRect(ctx, x, y, w, h, radius);
    ctx.clip();
    if (img) {
      const ir = img.width / img.height;
      const br = w / h;
      let dw = w, dh = h, dx = x, dy = y;
      if (ir > br) {
        dh = h;
        dw = h * ir;
        dx = x - (dw - w) / 2;
      } else {
        dw = w;
        dh = w / ir;
        dy = y - (dh - h) / 2;
      }
      ctx.drawImage(img, dx, dy, dw, dh);
    } else {
      ctx.fillStyle = "#f1f5f9";
      ctx.fillRect(x, y, w, h);
      ctx.fillStyle = "#94a3b8";
      ctx.font = "600 18px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("Sin foto", x + w / 2, y + h / 2 + 6);
    }
    ctx.restore();

    ctx.save();
    drawRoundedRect(ctx, x, y, w, h, radius);
    ctx.strokeStyle = "#e2e8f0";
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();
  }

  function wrapLines(ctx, text, maxWidth, maxLines) {
    const words = String(text || "").trim().split(/\s+/).filter(Boolean);
    if (!words.length) return [];
    const lines = [];
    let current = words[0];
    for (let i = 1; i < words.length; i++) {
      const test = current + " " + words[i];
      if (ctx.measureText(test).width <= maxWidth) {
        current = test;
      } else {
        lines.push(current);
        current = words[i];
        if (maxLines && lines.length >= maxLines - 1) break;
      }
    }
    lines.push(current);
    if (maxLines && lines.length > maxLines) {
      return lines.slice(0, maxLines);
    }
    return lines;
  }

  function drawHeader(ctx, width, order, client, settings, logoImg, pageLabel) {
    const pad = 52;
    const headerH = 228;

    // Dark top banner
    ctx.fillStyle = "#18181b";
    ctx.fillRect(0, 0, width, headerH);

    // Logo
    const logoSize = 112;
    drawImageCover(ctx, logoImg, pad, 44, logoSize, logoSize, 24);

    // Store Name & Invoice Title
    const storeName = (settings && settings.storeName) ? settings.storeName : "La Tiendita de Mima";
    ctx.fillStyle = "#ffffff";
    ctx.textAlign = "left";
    ctx.font = "800 38px system-ui, -apple-system, sans-serif";
    ctx.fillText(storeName, pad + logoSize + 24, 92);

    ctx.fillStyle = "#cbd5e1";
    ctx.font = "600 24px system-ui, -apple-system, sans-serif";
    ctx.fillText(`NOTA DE COBRO · ${order.name}`, pad + logoSize + 24, 134);

    const dateStr = new Date().toLocaleDateString("es-VE", {
      year: "numeric", month: "short", day: "numeric",
    });
    ctx.font = "500 21px system-ui, -apple-system, sans-serif";
    ctx.fillStyle = "#94a3b8";
    ctx.fillText(`Fecha: ${dateStr}${pageLabel ? "  ·  " + pageLabel : ""}`, pad + logoSize + 24, 170);

    // Client Card right below banner
    const cardY = headerH + 26;
    const cardH = 122;
    ctx.save();
    drawRoundedRect(ctx, pad, cardY, width - pad * 2, cardH, 20);
    ctx.fillStyle = "#ffffff";
    ctx.fill();
    ctx.strokeStyle = "#e2e8f0";
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();

    ctx.fillStyle = "#64748b";
    ctx.font = "700 20px system-ui, sans-serif";
    ctx.fillText("CLIENTE", pad + 26, cardY + 42);

    ctx.fillStyle = "#18181b";
    ctx.font = "800 34px system-ui, sans-serif";
    ctx.fillText(client.name, pad + 26, cardY + 86);

    // Status pill on right
    const isPaid = client.restan <= 0.009;
    const pillText = isPaid ? "AL DÍA" : `RESTA: ${fmt(client.restan)}`;
    ctx.font = "800 24px system-ui, sans-serif";
    const pillW = Math.max(190, ctx.measureText(pillText).width + 48);
    const pillX = width - pad - 26 - pillW;
    const pillY = cardY + 34;

    ctx.save();
    drawRoundedRect(ctx, pillX, pillY, pillW, 54, 27);
    ctx.fillStyle = isPaid ? "#ecfdf5" : "#fffbeb";
    ctx.fill();
    ctx.strokeStyle = isPaid ? "#0f9f6e" : "#d97706";
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();

    ctx.fillStyle = isPaid ? "#0f9f6e" : "#b45309";
    ctx.textAlign = "center";
    ctx.fillText(pillText, pillX + pillW / 2, pillY + 36);
    ctx.textAlign = "left";

    return cardY + cardH + 26;
  }

  function drawItemRow(ctx, width, y, item, img) {
    const pad = 52;
    const rowH = 148;
    const cardW = width - pad * 2;

    ctx.save();
    drawRoundedRect(ctx, pad, y, cardW, rowH, 18);
    ctx.fillStyle = "#ffffff";
    ctx.fill();
    ctx.strokeStyle = "#e2e8f0";
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();

    // Photo thumbnail
    const thumbW = 104;
    const thumbH = 116;
    drawImageCover(ctx, img, pad + 16, y + 16, thumbW, thumbH, 14);

    // Item details
    const textX = pad + 16 + thumbW + 20;
    const priceColW = 190;
    const textMaxW = cardW - (16 + thumbW + 20) - priceColW - 24;

    const title = item.description || item.size || item.sku || "Artículo";
    ctx.fillStyle = "#18181b";
    ctx.font = "700 25px system-ui, sans-serif";
    const lines = wrapLines(ctx, title, textMaxW, 2);
    lines.forEach((ln, idx) => {
      ctx.fillText(ln, textX, y + 48 + idx * 30);
    });

    const metaParts = [];
    if (item.size && item.size !== title) metaParts.push(`Talla: ${item.size}`);
    metaParts.push(`Cant: ${item.quantity}`);
    if (item.sku) metaParts.push(`SKU: ${item.sku}`);
    ctx.fillStyle = "#64748b";
    ctx.font = "500 20px system-ui, sans-serif";
    const metaLines = wrapLines(ctx, metaParts.join("  ·  "), textMaxW, 2);
    const metaStartY = y + (lines.length > 1 ? 106 : 86);
    metaLines.slice(0, 1).forEach((ln) => {
      ctx.fillText(ln, textX, metaStartY);
    });

    // Price on right
    ctx.textAlign = "right";
    ctx.fillStyle = "#18181b";
    ctx.font = "800 30px system-ui, sans-serif";
    ctx.fillText(fmt(item.saleTotal), width - pad - 24, y + 66);

    ctx.fillStyle = "#64748b";
    ctx.font = "500 20px system-ui, sans-serif";
    ctx.fillText(`${item.quantity} × ${fmt(item.saleUnitPrice)}`, width - pad - 24, y + 98);
    ctx.textAlign = "left";

    return y + rowH + 16;
  }

  function drawTotalsBox(ctx, width, y, client) {
    const pad = 52;
    const payments = client.payments || [];
    const abonoLinesCount = Math.min(payments.length, 6);
    const boxH = 220 + (abonoLinesCount > 0 ? 44 + abonoLinesCount * 32 : 0);

    ctx.save();
    drawRoundedRect(ctx, pad, y, width - pad * 2, boxH, 20);
    ctx.fillStyle = "#18181b";
    ctx.fill();
    ctx.restore();

    let cy = y + 52;
    const leftX = pad + 30;
    const rightX = width - pad - 30;

    ctx.fillStyle = "#cbd5e1";
    ctx.font = "600 24px system-ui, sans-serif";
    ctx.fillText(`Total artículos (${client.articlesCount}):`, leftX, cy);
    ctx.textAlign = "right";
    ctx.fillStyle = "#ffffff";
    ctx.font = "700 26px system-ui, sans-serif";
    ctx.fillText(fmt(client.toCharge), rightX, cy);
    ctx.textAlign = "left";

    cy += 46;
    ctx.fillStyle = "#cbd5e1";
    ctx.font = "600 24px system-ui, sans-serif";
    ctx.fillText("Total abonado:", leftX, cy);
    ctx.textAlign = "right";
    ctx.fillStyle = "#34d399";
    ctx.font = "700 26px system-ui, sans-serif";
    ctx.fillText(`-${fmt(client.abonos)}`, rightX, cy);
    ctx.textAlign = "left";

    if (abonoLinesCount > 0) {
      cy += 38;
      ctx.fillStyle = "#94a3b8";
      ctx.font = "500 20px system-ui, sans-serif";
      ctx.fillText("Detalle de abonos:", leftX, cy);
      for (let i = 0; i < abonoLinesCount; i++) {
        const p = payments[i];
        cy += 32;
        const noteTxt = p.note ? ` (${p.note})` : "";
        ctx.fillText(`• ${fmt(p.amount)}${noteTxt}`, leftX + 16, cy);
      }
    }

    cy += 34;
    ctx.strokeStyle = "#3f3f46";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(leftX, cy);
    ctx.lineTo(rightX, cy);
    ctx.stroke();

    cy += 50;
    ctx.fillStyle = "#ffffff";
    ctx.font = "800 30px system-ui, sans-serif";
    ctx.fillText("RESTANTE POR PAGAR:", leftX, cy);
    ctx.textAlign = "right";
    ctx.fillStyle = client.restan <= 0.009 ? "#34d399" : "#fbbf24";
    ctx.font = "800 36px system-ui, sans-serif";
    ctx.fillText(fmt(Math.max(0, client.restan)), rightX, cy);
    ctx.textAlign = "left";

    return y + boxH + 26;
  }

  function drawFooter(ctx, width, height) {
    ctx.fillStyle = "#64748b";
    ctx.font = "600 20px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("Gracias por tu compra · La Tiendita de Mima", width / 2, height - 28);
    ctx.textAlign = "left";
  }

  async function buildInvoiceAssets(order, client, settings) {
    const logoSrc = (settings && settings.storeLogo) ? settings.storeLogo : "assets/app-logo.png";
    const [logoImg, ...itemImgs] = await Promise.all([
      loadImageSafe(logoSrc),
      ...client.items.map((it) => loadImageSafe(it.image)),
    ]);

    // 1. Single tall receipt canvas (for PNG / JPEG / Screen preview)
    const abonoLinesCount = Math.min((client.payments || []).length, 6);
    const totalsH = 220 + (abonoLinesCount > 0 ? 44 + abonoLinesCount * 32 : 0) + 26;
    const singleH = 376 + 26 + client.items.length * 164 + totalsH + 64;

    const singleCanvas = document.createElement("canvas");
    singleCanvas.width = PAGE_W;
    singleCanvas.height = singleH;
    const sctx = singleCanvas.getContext("2d");
    sctx.fillStyle = "#f4f5f9";
    sctx.fillRect(0, 0, PAGE_W, singleH);

    let y = drawHeader(sctx, PAGE_W, order, client, settings, logoImg, "");
    client.items.forEach((it, idx) => {
      y = drawItemRow(sctx, PAGE_W, y, it, itemImgs[idx]);
    });
    y = drawTotalsBox(sctx, PAGE_W, y + 6, client);
    drawFooter(sctx, PAGE_W, singleH);

    // 2. Paginated A4 canvases (for clean multi-page PDF)
    const pdfCanvases = [];
    const itemsPerPageMaxY = A4_H - 90;
    const totalsReserve = totalsH + 80;

    let idx = 0;
    const totalItems = client.items.length;
    // First pass to know pages
    const pageGroups = [];
    while (idx < totalItems || pageGroups.length === 0) {
      let curY = 402;
      const group = [];
      while (idx < totalItems && curY + 164 <= itemsPerPageMaxY) {
        group.push(idx);
        curY += 164;
        idx++;
      }
      if (group.length === 0 && idx < totalItems) {
        group.push(idx++);
      }
      pageGroups.push({ items: group, endY: curY });
      if (idx >= totalItems) break;
    }

    // Check if totals fit on last page; if not, add one more page for totals
    const lastGroup = pageGroups[pageGroups.length - 1];
    const needsExtraTotalPage = (lastGroup.endY + totalsReserve) > A4_H;
    const totalPages = pageGroups.length + (needsExtraTotalPage ? 1 : 0);

    for (let p = 0; p < totalPages; p++) {
      const c = document.createElement("canvas");
      c.width = A4_W;
      c.height = A4_H;
      const pctx = c.getContext("2d");
      pctx.fillStyle = "#f4f5f9";
      pctx.fillRect(0, 0, A4_W, A4_H);

      let py = drawHeader(pctx, A4_W, order, client, settings, logoImg, totalPages > 1 ? `Pág. ${p + 1}/${totalPages}` : "");
      if (p < pageGroups.length) {
        for (const itemIdx of pageGroups[p].items) {
          py = drawItemRow(pctx, A4_W, py, client.items[itemIdx], itemImgs[itemIdx]);
        }
      }
      if (p === totalPages - 1) {
        drawTotalsBox(pctx, A4_W, py + 8, client);
      }
      drawFooter(pctx, A4_W, A4_H);
      pdfCanvases.push(c);
    }

    return { singleCanvas, pdfCanvases };
  }

  function dataUrlToBytes(dataUrl) {
    const base64 = dataUrl.split(",")[1];
    const bin = atob(base64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
    return bytes;
  }

  // Pure-JS multi-page PDF 1.4 wrapping JPEG XObjects (zero external dependencies)
  function canvasesToPdfBlob(canvases) {
    const encoder = new TextEncoder();
    const parts = [];
    const offsets = [];
    let byteLen = 0;

    function pushBytes(u8) {
      parts.push(u8);
      byteLen += u8.length;
    }

    function pushStr(str) {
      pushBytes(encoder.encode(str));
    }

    pushStr("%PDF-1.4\n");
    pushBytes(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));

    const pageCount = canvases.length;
    // Object IDs:
    // 1 = Catalog, 2 = Pages
    // Per page i (0..pageCount-1): pageObj = 3 + i*3, contentObj = 4 + i*3, imgObj = 5 + i*3
    const pageIds = [];
    for (let i = 0; i < pageCount; i++) pageIds.push(3 + i * 3);

    function startObj(id) {
      offsets[id] = byteLen;
      pushStr(`${id} 0 obj\n`);
    }

    startObj(1);
    pushStr("<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");

    startObj(2);
    pushStr(`<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pageCount} >>\nendobj\n`);

    const pdfPageW = 595.28; // A4 width in pt
    const pdfPageH = 841.89; // A4 height in pt

    for (let i = 0; i < pageCount; i++) {
      const canvas = canvases[i];
      const jpegBytes = dataUrlToBytes(canvas.toDataURL("image/jpeg", 0.92));
      const pageId = 3 + i * 3;
      const contentId = 4 + i * 3;
      const imgId = 5 + i * 3;
      const imgName = `Im${i + 1}`;

      startObj(pageId);
      pushStr(
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pdfPageW} ${pdfPageH}] ` +
        `/Resources << /XObject << /${imgName} ${imgId} 0 R >> >> /Contents ${contentId} 0 R >>\nendobj\n`
      );

      const streamStr = `q\n${pdfPageW} 0 0 ${pdfPageH} 0 0 cm\n/${imgName} Do\nQ\n`;
      startObj(contentId);
      pushStr(`<< /Length ${streamStr.length} >>\nstream\n${streamStr}endstream\nendobj\n`);

      startObj(imgId);
      pushStr(
        `<< /Type /XObject /Subtype /Image /Width ${canvas.width} /Height ${canvas.height} ` +
        `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpegBytes.length} >>\nstream\n`
      );
      pushBytes(jpegBytes);
      pushStr("\nendstream\nendobj\n");
    }

    const xrefOffset = byteLen;
    const totalObjs = 2 + pageCount * 3 + 1;
    pushStr(`xref\n0 ${totalObjs}\n0000000000 65535 f \n`);
    for (let id = 1; id < totalObjs; id++) {
      const offStr = String(offsets[id]).padStart(10, "0");
      pushStr(`${offStr} 00000 n \n`);
    }
    pushStr(`trailer\n<< /Size ${totalObjs} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`);

    const merged = new Uint8Array(byteLen);
    let pos = 0;
    for (const p of parts) {
      merged.set(p, pos);
      pos += p.length;
    }
    return new Blob([merged], { type: "application/pdf" });
  }

  function canvasToBlob(canvas, mimeType, quality = 0.94) {
    return new Promise((resolve) => {
      canvas.toBlob((blob) => resolve(blob), mimeType, quality);
    });
  }

  const api = {
    buildInvoiceAssets,
    canvasesToPdfBlob,
    canvasToBlob,
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  } else {
    global.SheinInvoice = api;
  }
})(typeof window !== "undefined" ? window : globalThis);

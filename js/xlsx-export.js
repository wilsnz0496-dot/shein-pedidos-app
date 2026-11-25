(function (global) {
  "use strict";

  // Minimal CRC32 + STORE ZIP builder (100% offline, zero dependencies)
  const CRC_TABLE = (() => {
    const table = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
      let c = i;
      for (let k = 0; k < 8; k++) {
        c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
      }
      table[i] = c >>> 0;
    }
    return table;
  })();

  function crc32(bytes) {
    let crc = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) {
      crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
    }
    return (crc ^ 0xffffffff) >>> 0;
  }

  function u16(v) {
    return [v & 0xff, (v >>> 8) & 0xff];
  }

  function u32(v) {
    return [v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff];
  }

  function buildZip(files) {
    const encoder = new TextEncoder();
    const localParts = [];
    const centralParts = [];
    let offset = 0;

    for (const file of files) {
      const nameBytes = encoder.encode(file.name);
      const dataBytes = typeof file.content === "string"
        ? encoder.encode(file.content)
        : file.content;
      const crc = crc32(dataBytes);
      const size = dataBytes.length;

      // Local file header (30 bytes + name)
      const localHeader = new Uint8Array([
        0x50, 0x4b, 0x03, 0x04, // signature
        20, 0,                  // version needed
        0, 8,                   // UTF-8 flag (bit 11 = 0x0800 -> byte 0x08 in high byte)
        0, 0,                   // compression: STORE (0)
        0, 0, 0, 0,             // mod time & date
        ...u32(crc),
        ...u32(size),
        ...u32(size),
        ...u16(nameBytes.length),
        0, 0,                   // extra len
      ]);

      localParts.push(localHeader, nameBytes, dataBytes);

      const centralHeader = new Uint8Array([
        0x50, 0x4b, 0x01, 0x02, // central signature
        20, 0, 20, 0,           // versions
        0, 8,                   // UTF-8 flag
        0, 0,                   // STORE
        0, 0, 0, 0,             // time & date
        ...u32(crc),
        ...u32(size),
        ...u32(size),
        ...u16(nameBytes.length),
        0, 0, 0, 0, 0, 0,       // extra, comment, disk
        0, 0, 0, 0, 0, 0,       // attrs
        ...u32(offset),
      ]);

      centralParts.push(centralHeader, nameBytes);
      offset += localHeader.length + nameBytes.length + size;
    }

    let centralSize = 0;
    for (const part of centralParts) centralSize += part.length;

    const eocd = new Uint8Array([
      0x50, 0x4b, 0x05, 0x06,
      0, 0, 0, 0,
      ...u16(files.length),
      ...u16(files.length),
      ...u32(centralSize),
      ...u32(offset),
      0, 0,
    ]);

    const totalLen = offset + centralSize + eocd.length;
    const out = new Uint8Array(totalLen);
    let pos = 0;
    for (const part of localParts) { out.set(part, pos); pos += part.length; }
    for (const part of centralParts) { out.set(part, pos); pos += part.length; }
    out.set(eocd, pos);
    return out;
  }

  function escXml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function colName(idx1) {
    let n = idx1;
    let s = "";
    while (n > 0) {
      const rem = (n - 1) % 26;
      s = String.fromCharCode(65 + rem) + s;
      n = Math.floor((n - 1) / 26);
    }
    return s;
  }

  function cellStr(colIdx1, rowIdx1, val, style = 0) {
    const ref = `${colName(colIdx1)}${rowIdx1}`;
    return `<c r="${ref}" t="inlineStr" s="${style}"><is><t>${escXml(val)}</t></is></c>`;
  }

  function cellNum(colIdx1, rowIdx1, val, style = 0, formula = null) {
    const ref = `${colName(colIdx1)}${rowIdx1}`;
    const fPart = formula ? `<f>${escXml(formula)}</f>` : "";
    return `<c r="${ref}" s="${style}">${fPart}<v>${Number(val || 0)}</v></c>`;
  }

  function sanitizeSheetName(name, usedNames) {
    let base = String(name || "Pedido").replace(/[\\\/\?\*\[\]:]/g, " ").trim().slice(0, 31) || "Pedido";
    let candidate = base;
    let i = 2;
    while (usedNames.has(candidate.toLowerCase())) {
      const suffix = ` ${i++}`;
      candidate = base.slice(0, 31 - suffix.length) + suffix;
    }
    usedNames.add(candidate.toLowerCase());
    return candidate;
  }

  function buildOrderWorksheetXml(order, calc) {
    const { items, clients, summary } = calc.computeOrderMetrics(order);
    const rowsXml = [];

    // Row 1: Title
    rowsXml.push(`<row r="1">${cellStr(1, 1, "PEDIDO: " + order.name, 1)}</row>`);

    // Row 2: Main table headers + LEYENDA title
    const headers = [
      "Articulo", "descripcion", "Talla", "Cantidad", "SKU",
      "precio por unidad", "precio total", "Cliente",
      "precio cotizado", "Total cotizado", "PAgo TOtal", "ENVIO", "TOTAL"
    ];
    const row2Cells = headers.map((h, i) => cellStr(i + 1, 2, h, 1));
    row2Cells.push(cellStr(15, 2, "LEYENDA", 1));
    rowsXml.push(`<row r="2">${row2Cells.join("")}</row>`);

    const lastItemRow = Math.max(3, 2 + items.length);
    const totalRow = lastItemRow + 1;

    // Summary block positions (cols O..U = 15..21)
    const clientStartRow = 4;
    const clientEndRow = Math.max(clientStartRow, clientStartRow + clients.length - 1);
    const metaStartRow = clientEndRow + 2;
    const envioRow = metaStartRow + 3; // O=ENVIO, P=shippingTotal
    const totalArtRow = metaStartRow + 1; // T=Total Articulos, U=Envio por articulo

    // Build rows indexed by row number so left table and right LEYENDA share rows cleanly
    const rowBuckets = new Map();
    const putCell = (r, xml) => {
      if (!rowBuckets.has(r)) rowBuckets.set(r, []);
      rowBuckets.get(r).push(xml);
    };

    // Row 3: LEYENDA column headers
    const leyHeaders = [
      [15, "Total a cobrar"], [16, "cliente"], [17, "total pagado Shein"],
      [18, "ABONOS"], [19, "RESTAN"], [20, "Total de Articulos"], [21, "Ganancia tentativa"]
    ];
    leyHeaders.forEach(([c, title]) => putCell(3, cellStr(c, 3, title, 1)));

    // Left table: Items starting at Row 3
    items.forEach((it, idx) => {
      const r = 3 + idx;
      putCell(r, cellStr(1, r, it.image ? "Con foto" : ""));
      putCell(r, cellStr(2, r, it.description || ""));
      putCell(r, cellStr(3, r, it.size || ""));
      putCell(r, cellNum(4, r, it.quantity));
      putCell(r, cellStr(5, r, it.sku || ""));
      putCell(r, cellNum(6, r, it.saleUnitPrice, 2));
      putCell(r, cellNum(7, r, it.saleTotal, 2, `D${r}*F${r}`));
      putCell(r, cellStr(8, r, it.clientCanonical));
      putCell(r, cellNum(9, r, it.quotedUnitCost, 2));
      putCell(r, cellNum(10, r, it.quotedTotal, 2, `I${r}*D${r}`));
      putCell(r, cellNum(11, r, it.paidTotal, 2));
      putCell(r, cellNum(12, r, it.itemShipping, 2, `D${r}*($P$${envioRow}/$T$${totalArtRow})`));
      putCell(r, cellNum(13, r, it.totalWithShipping, 2, `K${r}+L${r}`));
    });

    // Left table Total Row
    putCell(totalRow, cellStr(3, totalRow, "TOTALES", 1));
    putCell(totalRow, cellNum(4, totalRow, summary.totalArticles, 1, `SUM(D3:D${lastItemRow})`));
    putCell(totalRow, cellNum(7, totalRow, summary.totalToCharge, 3, `SUM(G3:G${lastItemRow})`));
    putCell(totalRow, cellNum(9, totalRow, items.reduce((a, b) => a + b.quotedUnitCost, 0), 3, `SUM(I3:I${lastItemRow})`));
    putCell(totalRow, cellNum(10, totalRow, summary.totalQuoted, 3, `SUM(J3:J${lastItemRow})`));
    putCell(totalRow, cellNum(11, totalRow, summary.totalPaidItems, 3, `SUM(K3:K${lastItemRow})`));
    putCell(totalRow, cellStr(12, totalRow, "TOTAL PAGADO", 1));
    putCell(totalRow, cellNum(13, totalRow, summary.totalPaidOrder, 3, `SUM(M3:M${lastItemRow})`));

    // Right table: Clients
    clients.forEach((cl, idx) => {
      const r = clientStartRow + idx;
      putCell(r, cellNum(15, r, cl.toCharge, 2, `SUMIF(H3:H${lastItemRow},P${r},G3:G${lastItemRow})`));
      putCell(r, cellStr(16, r, cl.name));
      putCell(r, cellNum(17, r, cl.paidShein, 2, `SUMIF(H3:H${lastItemRow},P${r},K3:K${lastItemRow})`));
      putCell(r, cellNum(18, r, cl.abonos, 2));
      putCell(r, cellNum(19, r, cl.restan, 2, `O${r}-R${r}`));
      putCell(r, cellNum(20, r, cl.articlesCount, 0, `SUMIF(H3:H${lastItemRow},P${r},D3:D${lastItemRow})`));
      putCell(r, cellNum(21, r, cl.tentativeProfit, 2, `O${r}-Q${r}`));
    });

    // Right table: Meta summary block
    const rMeta0 = metaStartRow;
    putCell(rMeta0, cellStr(16, rMeta0, "CUPON", 1));
    putCell(rMeta0, cellNum(17, rMeta0, summary.coupon, 2));
    putCell(rMeta0, cellStr(18, rMeta0, "TOTAL ABONADO", 1));
    putCell(rMeta0, cellStr(19, rMeta0, "TOTAL DEUDA", 1));
    putCell(rMeta0, cellStr(20, rMeta0, "Total de Articulos", 1));
    putCell(rMeta0, cellStr(21, rMeta0, "Envio por articulo", 1));

    const rMeta1 = totalArtRow;
    putCell(rMeta1, cellStr(16, rMeta1, "COMISION TARJETA", 1));
    putCell(rMeta1, cellNum(17, rMeta1, summary.cardFee, 2));
    putCell(rMeta1, cellNum(20, rMeta1, summary.totalArticles, 1, `SUM(T${clientStartRow}:T${clientEndRow})`));
    putCell(rMeta1, cellNum(21, rMeta1, summary.shippingPerArticle, 2, `IF(T${rMeta1}>0,P${envioRow}/T${rMeta1},0)`));

    const rTotals = metaStartRow + 2;
    putCell(rTotals, cellNum(15, rTotals, summary.totalToCharge, 3, `SUM(O${clientStartRow}:O${clientEndRow})`));
    putCell(rTotals, cellStr(16, rTotals, "TOTAL", 1));
    putCell(rTotals, cellNum(17, rTotals, summary.totalPaidItems, 3, `SUM(Q${clientStartRow}:Q${clientEndRow})`));
    putCell(rTotals, cellNum(18, rTotals, summary.totalAbonos, 3, `SUM(R${clientStartRow}:R${clientEndRow})`));
    putCell(rTotals, cellNum(19, rTotals, summary.totalDebt, 3, `SUM(S${clientStartRow}:S${clientEndRow})`));

    // envioRow = metaStartRow + 3
    putCell(envioRow, cellStr(15, envioRow, "ENVIO", 1));
    putCell(envioRow, cellNum(16, envioRow, summary.shippingTotal, 2));
    putCell(envioRow, cellStr(17, envioRow, "TOTAL PAGADO", 1));
    putCell(envioRow, cellNum(18, envioRow, summary.totalPaidOrder, 3, `Q${rTotals}+P${envioRow}`));

    const rGain = metaStartRow + 4;
    putCell(rGain, cellStr(15, rGain, "DIFERENCIA", 1));
    putCell(rGain, cellNum(16, rGain, summary.difference, 2, `O${rTotals}-Q${rTotals}`));
    putCell(rGain, cellStr(17, rGain, "GANANCIA", 1));
    putCell(rGain, cellNum(18, rGain, summary.netProfit, 3, `O${rTotals}-R${envioRow}`));

    const rPkg = metaStartRow + 5;
    putCell(rPkg, cellStr(15, rPkg, "RECOGIDO", 1));
    putCell(rPkg, cellNum(16, rPkg, summary.collectedNet, 2, `R${rTotals}-P${envioRow}`));
    putCell(rPkg, cellStr(17, rPkg, "Paquetes", 1));
    putCell(rPkg, cellNum(18, rPkg, summary.packages, 0));

    const rUsed = metaStartRow + 6;
    putCell(rUsed, cellStr(15, rUsed, "Use esto de lo primero recogido"));
    putCell(rUsed, cellNum(16, rUsed, summary.usedFromCollected, 2));

    const rHand = metaStartRow + 7;
    putCell(rHand, cellStr(15, rHand, "Tengo en mano", 1));
    putCell(rHand, cellNum(16, rHand, summary.inHand, 3, `P${rPkg}-P${rUsed}`));

    Array.from(rowBuckets.keys()).sort((a, b) => a - b).forEach((r) => {
      rowsXml.push(`<row r="${r}">${rowBuckets.get(r).join("")}</row>`);
    });

    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetData>${rowsXml.join("")}</sheetData>
</worksheet>`;
  }

  function exportOrdersToXlsx(orders, calc) {
    const usedNames = new Set();
    const sheets = orders.map((order, idx) => ({
      name: sanitizeSheetName(order.name, usedNames),
      xml: buildOrderWorksheetXml(order, calc),
      id: idx + 1,
    }));

    const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
  ${sheets.map((s) => `<Override PartName="/xl/worksheets/sheet${s.id}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}
</Types>`;

    const rootRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

    const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    ${sheets.map((s) => `<sheet name="${escXml(s.name)}" sheetId="${s.id}" r:id="rId${s.id}"/>`).join("")}
  </sheets>
</workbook>`;

    const wbRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  ${sheets.map((s) => `<Relationship Id="rId${s.id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${s.id}.xml"/>`).join("")}
  <Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

    const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <numFmts count="1"><numFmt numFmtId="164" formatCode="$#,##0.00"/></numFmts>
  <fonts count="2">
    <font><sz val="11"/><name val="Calibri"/></font>
    <font><b/><sz val="11"/><name val="Calibri"/></font>
  </fonts>
  <fills count="2">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
  </fills>
  <borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="4">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
    <xf numFmtId="164" fontId="1" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"/>
  </cellXfs>
</styleSheet>`;

    const files = [
      { name: "[Content_Types].xml", content: contentTypes },
      { name: "_rels/.rels", content: rootRels },
      { name: "xl/workbook.xml", content: workbookXml },
      { name: "xl/_rels/workbook.xml.rels", content: wbRels },
      { name: "xl/styles.xml", content: stylesXml },
      ...sheets.map((s) => ({ name: `xl/worksheets/sheet${s.id}.xml`, content: s.xml })),
    ];

    const bytes = buildZip(files);
    return new Blob([bytes], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });
  }

  const api = { exportOrdersToXlsx, buildZip };
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  } else {
    global.SheinXlsxExport = api;
  }
})(typeof window !== "undefined" ? window : globalThis);

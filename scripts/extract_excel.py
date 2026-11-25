#!/usr/bin/env python3
"""Extract orders, items, client payments, and embedded images from SHEIN (Copiar 2).xlsx."""

import json
import os
import re
import sys
import zipfile
import xml.etree.ElementTree as ET
from pathlib import Path

NS_MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
NS_REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
NS_XDR = "http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing"
NS_A = "http://schemas.openxmlformats.org/drawingml/2006/main"

COL_LETTERS_RE = re.compile(r"^([A-Z]+)(\d+)$")


def col_to_idx(col_str: str) -> int:
    idx = 0
    for ch in col_str:
        idx = idx * 26 + (ord(ch) - ord("A") + 1)
    return idx - 1


def parse_cell_ref(ref: str):
    m = COL_LETTERS_RE.match(ref or "")
    if not m:
        return None, None
    return col_to_idx(m.group(1)), int(m.group(2))


def to_number(val, default=0.0):
    if val is None or val == "":
        return default
    try:
        return float(val)
    except (TypeError, ValueError):
        return default


def parse_formula_parts(formula: str):
    """Extract numeric terms from simple sum formulas like '16.5+10.5' or '8.39+10.72+121.42+11.65'."""
    if not formula:
        return []
    cleaned = formula.strip().lstrip("=")
    if re.fullmatch(r"\d+(?:\.\d+)?(?:\s*\+\s*\d+(?:\.\d+)?)+", cleaned):
        return [float(x.strip()) for x in cleaned.split("+")]
    return []


def load_shared_strings(z: zipfile.ZipFile):
    strings = []
    if "xl/sharedStrings.xml" not in z.namelist():
        return strings
    root = ET.fromstring(z.read("xl/sharedStrings.xml"))
    for si in root.findall(f"{{{NS_MAIN}}}si"):
        texts = [t.text or "" for t in si.iter(f"{{{NS_MAIN}}}t")]
        strings.append("".join(texts))
    return strings


def extract_sheet_images(z: zipfile.ZipFile, sheet_rels_path: str, out_dir: Path, prefix: str):
    """Map 1-based Excel row number -> saved relative image path."""
    row_images = {}
    if sheet_rels_path not in z.namelist():
        return row_images
    srels = ET.fromstring(z.read(sheet_rels_path))
    drawing_target = None
    for rel in srels:
        if rel.attrib.get("Type", "").endswith("/drawing"):
            drawing_target = rel.attrib["Target"].lstrip("/")
            if drawing_target.startswith("../"):
                drawing_target = "xl/" + drawing_target[3:]
            elif not drawing_target.startswith("xl/"):
                drawing_target = "xl/" + drawing_target
            break
    if not drawing_target or drawing_target not in z.namelist():
        return row_images

    drels_path = str(Path(drawing_target).parent / "_rels" / (Path(drawing_target).name + ".rels"))
    img_map = {}
    if drels_path in z.namelist():
        drels = ET.fromstring(z.read(drels_path))
        for rel in drels:
            target = rel.attrib["Target"].lstrip("/")
            if target.startswith("../"):
                target = "xl/" + target[3:]
            elif not target.startswith("xl/"):
                target = "xl/" + target
            img_map[rel.attrib["Id"]] = target

    droot = ET.fromstring(z.read(drawing_target))
    out_dir.mkdir(parents=True, exist_ok=True)

    for anchor_tag in ("twoCellAnchor", "oneCellAnchor"):
        for anchor in droot.findall(f"{{{NS_XDR}}}{anchor_tag}"):
            frm = anchor.find(f"{{{NS_XDR}}}from")
            blip = anchor.find(f".//{{{NS_A}}}blip")
            if frm is None or blip is None:
                continue
            row_el = frm.find(f"{{{NS_XDR}}}row")
            col_el = frm.find(f"{{{NS_XDR}}}col")
            rid = blip.attrib.get(f"{{{NS_REL}}}embed")
            if row_el is None or rid not in img_map:
                continue
            excel_row = int(row_el.text) + 1
            col_idx = int(col_el.text) if col_el is not None else 0
            if col_idx > 1:
                continue
            zip_img_path = img_map[rid]
            if zip_img_path not in z.namelist():
                continue
            ext = Path(zip_img_path).suffix or ".png"
            fname = f"{prefix}_r{excel_row}_{Path(zip_img_path).stem}{ext}"
            dest = out_dir / fname
            dest.write_bytes(z.read(zip_img_path))
            row_images[excel_row] = f"assets/images/{fname}"
    return row_images


def read_sheet_cells(z: zipfile.ZipFile, sheet_path: str, strings):
    sroot = ET.fromstring(z.read(sheet_path))
    rows = {}
    for r in sroot.findall(f".//{{{NS_MAIN}}}row"):
        rnum = int(r.attrib["r"])
        row_cells = {}
        for c in r.findall(f"{{{NS_MAIN}}}c"):
            ref = c.attrib.get("r")
            t = c.attrib.get("t")
            v_el = c.find(f"{{{NS_MAIN}}}v")
            is_el = c.find(f"{{{NS_MAIN}}}is")
            f_el = c.find(f"{{{NS_MAIN}}}f")
            val = None
            if v_el is not None:
                val = v_el.text
                if t == "s" and val is not None:
                    val = strings[int(val)]
            elif is_el is not None:
                val = "".join(x.text or "" for x in is_el.iter(f"{{{NS_MAIN}}}t"))
            formula = f_el.text if f_el is not None else None
            row_cells[ref] = {"val": val, "formula": formula, "col": ref[:-len(str(rnum))]}
        if row_cells:
            rows[rnum] = row_cells
    return rows


def cell(rows, rnum, col_letter):
    return rows.get(rnum, {}).get(f"{col_letter}{rnum}", {})


def parse_order_sheet(name: str, rows: dict, row_images: dict, order_idx: int):
    # Find summary markers in column O / P / Q / R
    leyenda_header_row = None
    total_row = None
    for rnum in sorted(rows):
        o_val = str(cell(rows, rnum, "O").get("val") or "").strip().lower()
        p_val = str(cell(rows, rnum, "P").get("val") or "").strip().lower()
        l_val = str(cell(rows, rnum, "L").get("val") or "").strip().lower()
        if o_val == "total a cobrar" and p_val == "cliente":
            leyenda_header_row = rnum
        if l_val == "total pagado" or str(cell(rows, rnum, "F").get("val") or "").strip().upper() == "TOTAL":
            total_row = rnum

    # Find shipping, packages, coupon, card fee, used_from_collected
    shipping_total = 0.0
    shipping_parts = []
    packages = 0
    coupon = 0.0
    card_fee = 0.0
    used_from_collected = 0.0

    for rnum in sorted(rows):
        o_label = str(cell(rows, rnum, "O").get("val") or "").strip().lower()
        p_label = str(cell(rows, rnum, "P").get("val") or "").strip().lower()
        q_label = str(cell(rows, rnum, "Q").get("val") or "").strip().lower()

        if o_label == "envio":
            c_env = cell(rows, rnum, "P")
            shipping_total = round(to_number(c_env.get("val"), 0.0), 2)
            parts = parse_formula_parts(c_env.get("formula"))
            if parts:
                shipping_parts = parts
            elif shipping_total > 0:
                shipping_parts = [shipping_total]

        if q_label == "paquetes":
            packages = int(round(to_number(cell(rows, rnum, "R").get("val"), 0)))

        if p_label == "cupon":
            coupon = round(to_number(cell(rows, rnum, "Q").get("val"), 0.0), 2)

        if p_label == "comision tarjeta":
            card_fee = round(to_number(cell(rows, rnum, "Q").get("val"), 0.0), 2)

        if "use esto" in o_label:
            c_used = cell(rows, rnum, "P")
            used_from_collected = round(to_number(c_used.get("val"), 0.0), 2)

    # Extract client abonos from LEYENDA table
    clients_meta = {}
    if leyenda_header_row:
        for rnum in range(leyenda_header_row + 1, leyenda_header_row + 20):
            p_cell = cell(rows, rnum, "P")
            cname = str(p_cell.get("val") or "").strip()
            if not cname:
                continue
            if cname.upper() in ("CUPON", "COMISION TARJETA", "TOTAL", "CLIENTES"):
                break
            ab_cell = cell(rows, rnum, "R")
            ab_total = round(to_number(ab_cell.get("val"), 0.0), 2)
            parts = parse_formula_parts(ab_cell.get("formula"))
            if not parts and ab_total > 0:
                parts = [ab_total]
            payments = [
                {"id": f"pay_{order_idx}_{len(clients_meta)+1}_{i+1}", "amount": round(p, 2), "note": "Importado de Excel"}
                for i, p in enumerate(parts)
                if p > 0
            ]
            clients_meta[cname.lower()] = {
                "name": cname,
                "payments": payments,
            }

    # Extract items (rows 3 .. total_row - 1)
    max_item_row = (total_row - 1) if total_row else max(rows.keys())
    items = []
    for rnum in range(3, max_item_row + 1):
        desc = str(cell(rows, rnum, "B").get("val") or "").strip()
        size = str(cell(rows, rnum, "C").get("val") or "").strip()
        qty = to_number(cell(rows, rnum, "D").get("val"), 0.0)
        sku = str(cell(rows, rnum, "E").get("val") or "").strip()
        sale_price = to_number(cell(rows, rnum, "F").get("val"), 0.0)
        client_raw = str(cell(rows, rnum, "H").get("val") or "").strip()
        quoted_cost = to_number(cell(rows, rnum, "I").get("val"), 0.0)
        paid_total = to_number(cell(rows, rnum, "K").get("val"), 0.0)
        img = row_images.get(rnum, "")

        has_data = any([desc, size, qty > 0, sku, sale_price > 0, client_raw, quoted_cost > 0, paid_total > 0, img])
        if not has_data:
            continue

        # Normalize client display name using LEYENDA casing if available
        client_key = client_raw.lower()
        if client_key in clients_meta:
            client_name = clients_meta[client_key]["name"]
        else:
            client_name = client_raw or "Sin asignar"
            if client_name.lower() not in clients_meta:
                clients_meta[client_name.lower()] = {"name": client_name, "payments": []}

        items.append({
            "id": f"item_{order_idx}_{rnum}",
            "excelRow": rnum,
            "image": img,
            "description": desc,
            "size": size,
            "quantity": int(qty) if qty == int(qty) else qty,
            "sku": sku,
            "saleUnitPrice": round(sale_price, 2),
            "client": client_name,
            "quotedUnitCost": round(quoted_cost, 2),
            "paidTotal": round(paid_total, 2),
        })

    # Re-index client payments cleanly under exact client name
    client_payments = {}
    for cinfo in clients_meta.values():
        client_payments[cinfo["name"]] = cinfo["payments"]

    shipping_charges = [
        {"id": f"ship_{order_idx}_{i+1}", "amount": round(amt, 2), "note": "Importado de Excel"}
        for i, amt in enumerate(shipping_parts)
        if amt > 0
    ]

    return {
        "id": f"order_{order_idx}",
        "name": name,
        "createdAt": "2026-11-01" if order_idx == 1 else "2026-11-15",
        "packages": packages,
        "coupon": coupon,
        "cardFee": card_fee,
        "shippingCharges": shipping_charges,
        "usedFromCollected": used_from_collected,
        "items": items,
        "clientPayments": client_payments,
    }


def main():
    xlsx_path = Path(sys.argv[1]) if len(sys.argv) > 1 else Path("/home/analista/Documentos/shein/SHEIN (Copiar 2).xlsx")
    project_root = Path(__file__).resolve().parent.parent
    images_dir = project_root / "assets" / "images"
    data_dir = project_root / "data"
    data_dir.mkdir(parents=True, exist_ok=True)

    with zipfile.ZipFile(xlsx_path, "r") as z:
        strings = load_shared_strings(z)
        wb = ET.fromstring(z.read("xl/workbook.xml"))
        rels = ET.fromstring(z.read("xl/_rels/workbook.xml.rels"))
        rel_map = {r.attrib["Id"]: r.attrib["Target"] for r in rels}

        orders = []
        for idx, sheet in enumerate(wb.findall(f".//{{{NS_MAIN}}}sheet"), 1):
            name = sheet.attrib["name"]
            rid = sheet.attrib[f"{{{NS_REL}}}id"]
            target = rel_map[rid].lstrip("/")
            if not target.startswith("xl/"):
                target = "xl/" + target
            sheet_rels = str(Path(target).parent / "_rels" / (Path(target).name + ".rels"))
            row_images = extract_sheet_images(z, sheet_rels, images_dir, f"o{idx}")
            rows = read_sheet_cells(z, target, strings)
            order = parse_order_sheet(name, rows, row_images, idx)
            orders.append(order)

    payload = {
        "version": 1,
        "sourceFile": xlsx_path.name,
        "orders": orders,
    }

    json_path = data_dir / "seed-data.json"
    js_path = data_dir / "seed-data.js"
    json_path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    js_path.write_text("window.SHEIN_SEED_DATA = " + json.dumps(payload, ensure_ascii=False) + ";\n", encoding="utf-8")

    print(f"Extracted {len(orders)} orders:")
    for o in orders:
        total_qty = sum(i["quantity"] for i in o["items"])
        total_sale = sum(i["quantity"] * i["saleUnitPrice"] for i in o["items"])
        total_paid = sum(i["paidTotal"] for i in o["items"])
        total_ship = sum(s["amount"] for s in o["shippingCharges"])
        imgs = sum(1 for i in o["items"] if i["image"])
        print(f"  - {o['name']}: {len(o['items'])} rows, qty={total_qty}, imgs={imgs}, cobrar={total_sale:.2f}, pagoTotal={total_paid:.2f}, envio={total_ship:.2f}")


if __name__ == "__main__":
    main()

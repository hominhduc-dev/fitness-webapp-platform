"""Kiểm tra cấu trúc XML file .drawio, quy tắc BCE, ERD Crow's Foot và chuẩn đơn sắc.

Cách dùng:
    python validate_drawio.py <file_hoac_glob>... [--bce] [--erd] [--mono]
"""

from __future__ import annotations

import glob
import html
import re
import sys
from pathlib import Path
from xml.etree import ElementTree as ET

ALLOWED_BCE_PAIRS = {
    frozenset(("actor", "boundary")),
    frozenset(("boundary", "control")),
    frozenset(("control", "control")),
    frozenset(("control", "entity")),
}

BCE_MARKERS = {
    "actor": "shape=umlActor",
    "boundary": "shape=umlBoundary",
    "control": "shape=umlControl",
    "entity": "shape=umlEntity",
}

ER_ARROWS = {
    "ERmandOne",
    "ERzeroToOne",
    "ERoneToMany",
    "ERzeroToMany",
    "ERone",
    "ERmany",
}

ALLOWED_FONT = "times new roman"
ALLOWED_FONT_COLORS = {"#000000"}
ALLOWED_STROKE_COLORS = {"#000000", "#333333", "#334155", "#CBD5E1", "NONE"}
ALLOWED_FILL_COLORS = {"#FFFFFF", "#F8FAFC", "#E2E8F0", "#000000", "NONE"}
ALLOWED_LABEL_BG_COLORS = {"#FFFFFF", "NONE"}

KNOWN_FLAGS = {"--bce", "--erd", "--mono", "--style"}


def detect_bce_kind(style: str) -> str | None:
    for kind, marker in BCE_MARKERS.items():
        if marker in style:
            return kind
    return None


def parse_style(style: str) -> dict[str, str]:
    out: dict[str, str] = {}
    for part in style.split(";"):
        if "=" in part:
            k, v = part.split("=", 1)
            out[k.strip()] = v.strip()
    return out


def strip_html(text: str | None) -> str:
    if not text:
        return ""
    unescaped = html.unescape(text)
    cleaned = re.sub(r"<br\s*/?>", " ", unescaped, flags=re.IGNORECASE)
    cleaned = re.sub(r"<[^>]+>", " ", cleaned)
    return re.sub(r"\s+", " ", cleaned).strip()


def cell_x(cell: ET.Element) -> float:
    geom = cell.find("mxGeometry")
    if geom is None:
        return 0.0
    raw_x = geom.get("x")
    if raw_x is None:
        return 0.0
    try:
        return float(raw_x)
    except ValueError:
        return 0.0


def extract_table_columns(
    table_names: dict[str, str], children_by_parent: dict[str, list[ET.Element]]
) -> dict[str, dict[str, dict[str, object]]]:
    table_cols: dict[str, dict[str, dict[str, object]]] = {tid: {} for tid in table_names}
    for tid in table_names:
        rows = [
            r
            for r in children_by_parent.get(tid, [])
            if parse_style(r.get("style") or "").get("shape") == "tableRow"
        ]
        for row in rows:
            rid = row.get("id") or ""
            cols = sorted(children_by_parent.get(rid, []), key=cell_x)
            if len(cols) < 3:
                continue
            key_txt = strip_html(cols[0].get("value"))
            col_name = strip_html(cols[1].get("value"))
            type_txt = strip_html(cols[2].get("value"))
            if not col_name:
                continue
            table_cols[tid][col_name] = {
                "key": key_txt,
                "type": type_txt,
                "is_fk": bool(re.search(r"\bFK\b", key_txt.upper())),
                "not_null": bool(
                    re.search(r"\bNN\b|\bNOT\s+NULL\b", type_txt, re.IGNORECASE)
                ),
            }
    return table_cols


def check_inline_html_style(val: str, dia_name: str, cid: str) -> list[str]:
    errs: list[str] = []
    tags = re.findall(r"<[^>]+>", val)
    for tag in tags:
        for m in re.finditer(
            r"(?<![a-zA-Z-])color\s*[:=]\s*[\"']?(#[0-9a-fA-F]{3,8}|[a-zA-Z]+)",
            tag,
            re.IGNORECASE,
        ):
            col = m.group(1).upper()
            if col not in {"#000000", "#000", "BLACK"}:
                errs.append(
                    f"[{dia_name}] Ô '{cid}' có màu chữ HTML nội tuyến '{col}' (chỉ cho phép #000000)."
                )
        for m in re.finditer(r"font-family\s*:\s*([^;\"'>]+)", tag, re.IGNORECASE):
            ff = m.group(1).strip().lower()
            if ALLOWED_FONT not in ff:
                errs.append(
                    f"[{dia_name}] Ô '{cid}' có font-family HTML nội tuyến '{m.group(1).strip()}' (chỉ cho phép Times New Roman)."
                )
        for m in re.finditer(r"face\s*=\s*[\"']([^\"'>]+)[\"']", tag, re.IGNORECASE):
            ff = m.group(1).strip().lower()
            if ALLOWED_FONT not in ff:
                errs.append(
                    f"[{dia_name}] Ô '{cid}' có font face='{m.group(1).strip()}' (chỉ cho phép Times New Roman)."
                )
    return errs


def validate_mono_cell(cell: ET.Element, dia_name: str) -> list[str]:
    errs: list[str] = []
    cid = cell.get("id") or "<cell>"
    style_map = parse_style(cell.get("style") or "")
    val = cell.get("value") or ""
    plain = strip_html(val)

    if plain:
        ff = style_map.get("fontFamily", "").strip().lower()
        if ff != ALLOWED_FONT:
            errs.append(
                f"[{dia_name}] Ô '{cid}' dùng fontFamily='{style_map.get('fontFamily', '<thiếu>')}' (bắt buộc 'Times New Roman')."
            )
        fc = style_map.get("fontColor", "").strip().upper()
        if fc not in ALLOWED_FONT_COLORS:
            errs.append(
                f"[{dia_name}] Ô '{cid}' dùng fontColor='{style_map.get('fontColor', '<thiếu>')}' (bắt buộc '#000000')."
            )
        errs.extend(check_inline_html_style(val, dia_name, cid))

    if "strokeColor" in style_map:
        sc = style_map["strokeColor"].strip().upper()
        if sc not in ALLOWED_STROKE_COLORS:
            errs.append(
                f"[{dia_name}] Ô '{cid}' dùng strokeColor='{style_map['strokeColor']}' ngoài bảng màu đơn sắc."
            )

    if "fillColor" in style_map:
        fl = style_map["fillColor"].strip().upper()
        if fl not in ALLOWED_FILL_COLORS:
            errs.append(
                f"[{dia_name}] Ô '{cid}' dùng fillColor='{style_map['fillColor']}' ngoài bảng màu đơn sắc."
            )

    if "labelBackgroundColor" in style_map:
        lbg = style_map["labelBackgroundColor"].strip().upper()
        if lbg not in ALLOWED_LABEL_BG_COLORS:
            errs.append(
                f"[{dia_name}] Ô '{cid}' dùng labelBackgroundColor='{style_map['labelBackgroundColor']}' (chỉ cho phép #FFFFFF hoặc none)."
            )

    return errs


def validate_file(
    path: Path, check_bce: bool = False, check_erd: bool = False, check_mono: bool = False
) -> list[str]:
    errors: list[str] = []
    try:
        tree = ET.parse(path)
    except ET.ParseError as exc:
        return [f"Lỗi cú pháp XML: {exc}"]

    root_el = tree.getroot()
    diagrams = root_el.findall("diagram")
    if not diagrams:
        return ["Không tìm thấy thẻ <diagram> nào."]

    for dia in diagrams:
        dia_name = dia.get("name") or dia.get("id") or "<unnamed>"
        graph_root = dia.find("mxGraphModel/root")
        if graph_root is None:
            errors.append(f"[{dia_name}] Thiếu mxGraphModel/root.")
            continue

        cells = graph_root.findall("mxCell")
        ids = {c.get("id") for c in cells if c.get("id")}
        if "0" not in ids or "1" not in ids:
            errors.append(f"[{dia_name}] Thiếu mxCell gốc id='0' hoặc id='1'.")

        vertices = [c for c in cells if c.get("vertex") == "1"]
        if not vertices:
            errors.append(f"[{dia_name}] Sơ đồ không có vertex nào.")

        children_by_parent: dict[str, list[ET.Element]] = {}
        for c in cells:
            pid = c.get("parent")
            if pid:
                children_by_parent.setdefault(pid, []).append(c)

        bce_kind_by_id: dict[str, str] = {}
        table_names: dict[str, str] = {}
        for v in vertices:
            vid = v.get("id") or ""
            style_str = v.get("style") or ""
            kind = detect_bce_kind(style_str)
            if kind:
                bce_kind_by_id[vid] = kind
            if parse_style(style_str).get("shape") == "table":
                table_names[vid] = strip_html(v.get("value")) or vid

        if check_erd:
            if not table_names:
                errors.append(f"[{dia_name}] Cờ --erd bật nhưng không tìm thấy bảng (shape=table) nào.")
            table_cols = extract_table_columns(table_names, children_by_parent)
        else:
            table_cols = {}

        if check_mono:
            for c in cells:
                if (c.get("id") or "") in {"0", "1"}:
                    continue
                errors.extend(validate_mono_cell(c, dia_name))

        for e in cells:
            if e.get("edge") != "1":
                continue
            eid = e.get("id") or "<edge>"
            src = e.get("source")
            dst = e.get("target")
            if src and src not in ids:
                errors.append(f"[{dia_name}] Edge '{eid}' trỏ source không tồn tại: '{src}'.")
            if dst and dst not in ids:
                errors.append(f"[{dia_name}] Edge '{eid}' trỏ target không tồn tại: '{dst}'.")

            style_map = parse_style(e.get("style") or "")

            if check_bce and src and dst and src in bce_kind_by_id and dst in bce_kind_by_id:
                if style_map.get("endArrow") != "none":
                    errors.append(
                        f"[{dia_name}] Link BCE '{eid}' ({src}->{dst}) phải có endArrow=none "
                        f"(đặt mũi tên thông điệp song song bên cạnh link)."
                    )
                if src != dst:
                    ka = bce_kind_by_id[src]
                    kb = bce_kind_by_id[dst]
                    if frozenset((ka, kb)) not in ALLOWED_BCE_PAIRS:
                        errors.append(
                            f"[{dia_name}] Vi phạm quy tắc BCE trên link '{eid}': "
                            f"{src} ({ka}) <-> {dst} ({kb}) không hợp lệ."
                        )

            if check_erd and src and dst and src in table_names and dst in table_names:
                start_arrow = style_map.get("startArrow", "")
                end_arrow = style_map.get("endArrow", "")
                if start_arrow not in ER_ARROWS or end_arrow not in ER_ARROWS:
                    errors.append(
                        f"[{dia_name}] Edge ERD '{eid}' ({table_names[src]}->{table_names[dst]}) "
                        f"phải dùng startArrow và endArrow thuộc nhóm ER* (hiện tại: '{start_arrow}', '{end_arrow}')."
                    )

                label_parts = [strip_html(e.get("value"))]
                for child in children_by_parent.get(eid, []):
                    if child.get("vertex") == "1":
                        txt = strip_html(child.get("value"))
                        if txt:
                            label_parts.append(txt)
                label_text = " ".join(p for p in label_parts if p).strip()

                if not label_text:
                    errors.append(
                        f"[{dia_name}] Edge ERD '{eid}' ({table_names[src]}->{table_names[dst]}) thiếu nhãn tên cột FK."
                    )
                    continue

                col_match = re.match(r"([a-zA-Z_][a-zA-Z0-9_]*)", label_text)
                col_name = col_match.group(1) if col_match else ""

                child_id: str | None = None
                parent_arrow = ""
                if col_name:
                    dst_cols = table_cols.get(dst, {})
                    src_cols = table_cols.get(src, {})
                    if col_name in dst_cols and (
                        bool(dst_cols[col_name]["is_fk"]) or col_name not in src_cols
                    ):
                        child_id = dst
                        parent_arrow = start_arrow
                    elif col_name in src_cols:
                        child_id = src
                        parent_arrow = end_arrow

                if child_id is not None and col_name:
                    info = table_cols[child_id][col_name]
                    not_null = bool(info["not_null"])
                    if not not_null and parent_arrow != "ERzeroToOne":
                        errors.append(
                            f"[{dia_name}] Edge ERD '{eid}': cột FK '{table_names[child_id]}.{col_name}' cho phép NULL "
                            f"nhưng đầu cha dùng '{parent_arrow}' (bắt buộc ERzeroToOne)."
                        )
                    elif not_null and parent_arrow == "ERzeroToOne":
                        errors.append(
                            f"[{dia_name}] Edge ERD '{eid}': cột FK '{table_names[child_id]}.{col_name}' là NOT NULL "
                            f"nhưng đầu cha lại dùng ERzeroToOne."
                        )
                elif (
                    re.search(r"\(null\)|\bnullable\b", label_text, re.IGNORECASE)
                    and "ERzeroToOne" not in (start_arrow, end_arrow)
                ):
                    errors.append(
                        f"[{dia_name}] Edge ERD '{eid}' ghi chú nullable nhưng không có đầu ERzeroToOne."
                    )

        if check_bce and not bce_kind_by_id:
            errors.append(f"[{dia_name}] Cờ --bce bật nhưng không tìm thấy đối tượng BCE nào.")

    return errors


def expand_inputs(raw_args: list[str]) -> list[Path]:
    files: list[Path] = []
    for arg in raw_args:
        matches = glob.glob(arg)
        if matches:
            files.extend(Path(m) for m in sorted(matches) if Path(m).is_file())
        else:
            files.append(Path(arg))
    return files


def main(argv: list[str]) -> int:
    unknown_flags = [a for a in argv if a.startswith("--") and a not in KNOWN_FLAGS]
    if unknown_flags:
        print(
            f"Cờ không hợp lệ: {', '.join(unknown_flags)}. Chỉ hỗ trợ: --bce, --erd, --mono",
            file=sys.stderr,
        )
        return 2

    check_bce = "--bce" in argv
    check_erd = "--erd" in argv
    check_mono = "--mono" in argv or "--style" in argv
    args = [a for a in argv if a not in KNOWN_FLAGS]
    if not args:
        print(
            "Cách dùng: python validate_drawio.py <file_hoac_glob>... [--bce] [--erd] [--mono]",
            file=sys.stderr,
        )
        return 2

    files = expand_inputs(args)
    if not files:
        print("Không tìm thấy file .drawio nào khớp đầu vào.", file=sys.stderr)
        return 2

    modes = ["XML"]
    if check_bce:
        modes.append("BCE")
    if check_erd:
        modes.append("ERD")
    if check_mono:
        modes.append("MONO")
    mode_label = " + ".join(modes)

    has_error = False
    for path in files:
        if not path.exists():
            print(f"FAIL {path}: không tồn tại")
            has_error = True
            continue
        errs = validate_file(
            path, check_bce=check_bce, check_erd=check_erd, check_mono=check_mono
        )
        if errs:
            has_error = True
            print(f"FAIL {path}:")
            for err in errs:
                print(f"  - {err}")
        else:
            print(f"OK   {path} ({mode_label})")

    return 1 if has_error else 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))

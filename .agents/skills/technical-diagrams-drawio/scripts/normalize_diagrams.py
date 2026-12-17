"""Add UML sequence activation bars to draw.io sequence diagrams safely.

Usage:
    python normalize_diagrams.py [--dir docs/diagrams] [--pattern "*seq*.drawio"]
"""

from __future__ import annotations

import argparse
import os
from pathlib import Path
import xml.etree.ElementTree as ET


def add_activation_bars(path: Path) -> int:
    tree = ET.parse(path)
    root = tree.getroot()
    model = root.find(".//mxGraphModel/root")
    if model is None:
        return 0
    bars_added = 0
    lifelines: list[float] = []
    messages: list[tuple[float, float, float, bool]] = []
    for cell in model.findall("mxCell"):
        if cell.get("edge") != "1":
            continue
        geo = cell.find("mxGeometry")
        points = geo.findall(".//mxPoint") if geo is not None else []
        if len(points) < 2:
            continue
        x0, y0 = float(points[0].get("x", "0")), float(points[0].get("y", "0"))
        x1, y1 = float(points[-1].get("x", "0")), float(points[-1].get("y", "0"))
        if abs(x0 - x1) < 1 and abs(y0 - y1) > 100 and not cell.get("value"):
            lifelines.append(x0)
        elif cell.get("value") and abs(y0 - y1) < 5 and abs(x0 - x1) > 30:
            style = cell.get("style", "")
            messages.append((y0, x0, x1, "dashed=1" in style))

    xs = sorted(set(round(x, 1) for x in lifelines))
    messages.sort()
    existing = {c.get("id") for c in model.findall("mxCell")}
    for i, (y, src, dst, is_return) in enumerate(messages):
        if is_return or not any(abs(dst - x) < 8 for x in xs) or abs(src - dst) < 10:
            continue
        end = next(
            (yy for yy, ss, dd, ret in messages[i + 1 :] if ret and abs(ss - dst) < 8 and abs(dd - src) < 8),
            None,
        )
        if end is None or end - y < 20:
            end = y + 30
        cid = f"activation-{i}"
        if cid in existing:
            continue
        bar = ET.Element(
            "mxCell",
            {
                "id": cid,
                "value": "",
                "style": "rounded=0;whiteSpace=wrap;html=1;fillColor=#FFFFFF;strokeColor=#111111;strokeWidth=1;",
                "vertex": "1",
                "parent": "1",
            },
        )
        ET.SubElement(
            bar,
            "mxGeometry",
            {
                "x": str(round(dst - 4, 1)),
                "y": str(round(y, 1)),
                "width": "8",
                "height": str(round(end - y, 1)),
                "as": "geometry",
            },
        )
        first_edge = next((j for j, c in enumerate(model) if c.get("edge") == "1"), len(model))
        model.insert(first_edge, bar)
        existing.add(cid)
        bars_added += 1

    if bars_added:
        ET.indent(tree, space="  ")
        tree.write(path, encoding="utf-8", xml_declaration=True)
    return bars_added


def main() -> int:
    parser = argparse.ArgumentParser(description="Add activation bars to sequence .drawio diagrams.")
    parser.add_argument(
        "--dir",
        default=os.environ.get("DIAGRAMS_ROOT") or "docs/diagrams",
        help="Directory containing .drawio files (default: DIAGRAMS_ROOT or docs/diagrams).",
    )
    parser.add_argument(
        "--pattern",
        default="*-seq-*.drawio",
        help="Glob pattern matching sequence diagrams (default: *-seq-*.drawio).",
    )
    args = parser.parse_args()

    diagrams_dir = Path(args.dir)
    if not diagrams_dir.is_dir():
        print(f"Diagrams directory not found: {diagrams_dir}")
        return 1

    for file in sorted(diagrams_dir.glob(args.pattern)):
        added = add_activation_bars(file)
        if added:
            print(f"{file.name}: +{added} activation bars")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

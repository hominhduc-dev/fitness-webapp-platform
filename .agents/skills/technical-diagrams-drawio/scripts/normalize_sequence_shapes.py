"""Normalize sequence diagram participants to built-in diagrams.net UML BCE shapes.

Usage:
    python normalize_sequence_shapes.py [--dir docs/diagrams] [--pattern "*seq*.drawio"]
                                        [--max-header-y 120] [--rules-json rules.json]
"""

from __future__ import annotations

import argparse
import json
import os
from pathlib import Path
import xml.etree.ElementTree as ET

LIFELINE = (
    'shape=umlLifeline;perimeter=lifelinePerimeter;container=1;dropTarget=0;'
    'collapsible=0;recursiveResize=0;outlineConnect=0;portConstraint=eastwest;'
    'newEdgeStyle={"edgeStyle":"sequenceEdgeStyle","libavoidRouting":0,"curved":0,"rounded":0};'
)

DEFAULT_RULES: dict[str, tuple[str, ...]] = {
    "entity": (
        "postgresql",
        "postgres",
        "mysql",
        "mariadb",
        "sqlite",
        "mongodb",
        "redis",
        "database",
        "indexeddb",
        "localstorage",
        "storage",
        "repository",
        "entity",
        "model",
        "table",
        "db",
    ),
    "boundary": (
        "web ",
        "web\n",
        "mobile",
        "frontend",
        "client",
        "browser",
        "pwa",
        "form",
        "screen",
        "page",
        "view",
        "ui",
        "store",
        "boundary",
    ),
    "control": (
        "service",
        "controller",
        "ctrl_",
        "module",
        "handler",
        "scheduler",
        "worker",
        "queue",
        "gateway",
        "relay",
        "engine",
        "manager",
        "api",
        "control",
    ),
}


def load_rules(rules_json: str | None) -> dict[str, tuple[str, ...]]:
    if not rules_json:
        return DEFAULT_RULES
    raw = json.loads(Path(rules_json).read_text(encoding="utf-8"))
    merged = dict(DEFAULT_RULES)
    for kind in ("entity", "boundary", "control"):
        if kind in raw and isinstance(raw[kind], list):
            merged[kind] = tuple(str(x).lower() for x in raw[kind])
    return merged


def participant_kind(label: str, rules: dict[str, tuple[str, ...]]) -> str | None:
    lower = label.lower()
    for kind in ("entity", "boundary", "control"):
        if any(word in lower for word in rules[kind]):
            return kind
    return None


def is_header_cell(cell: ET.Element, max_header_y: float, exact_y: float | None) -> bool:
    if cell.get("vertex") != "1" or not cell.get("value"):
        return False
    geo = cell.find("mxGeometry")
    if geo is None or geo.get("y") is None:
        return False
    try:
        y = float(geo.get("y", "9999"))
        h = float(geo.get("height", "0"))
    except ValueError:
        return False
    if exact_y is not None:
        return abs(y - exact_y) < 1.0
    return 0 <= y <= max_header_y and 20 <= h <= 120


def normalize_file(
    path: Path,
    rules: dict[str, tuple[str, ...]],
    max_header_y: float,
    exact_y: float | None,
) -> int:
    tree = ET.parse(path)
    root = tree.getroot()
    changed = 0
    for cell in root.iter("mxCell"):
        if not is_header_cell(cell, max_header_y=max_header_y, exact_y=exact_y):
            continue
        style = cell.get("style", "")
        if any(marker in style for marker in ("shape=umlLifeline", "shape=umlEntity", "shape=umlActor", "shape=umlBoundary", "shape=umlControl")):
            continue
        kind = participant_kind(cell.get("value") or "", rules)
        if kind is None:
            continue
        if kind == "entity":
            style = style.rstrip(";") + ";shape=umlEntity;perimeter=ellipsePerimeter;"
        else:
            style = style.rstrip(";") + ";" + LIFELINE + f"participant=uml{kind.title()};"
        cell.set("style", style)
        changed += 1
    if changed:
        ET.indent(tree, space="  ")
        tree.write(path, encoding="utf-8", xml_declaration=True)
    return changed


def main() -> int:
    parser = argparse.ArgumentParser(description="Normalize sequence participant shapes in .drawio diagrams.")
    parser.add_argument(
        "--dir",
        default=os.environ.get("DIAGRAMS_ROOT") or "docs/diagrams",
        help="Directory containing .drawio files (default: DIAGRAMS_ROOT or docs/diagrams).",
    )
    parser.add_argument(
        "--pattern",
        default="*seq*.drawio",
        help="Glob pattern matching sequence diagrams (default: *seq*.drawio).",
    )
    parser.add_argument(
        "--max-header-y",
        type=float,
        default=120.0,
        help="Maximum Y coordinate for lifeline header boxes (default: 120).",
    )
    parser.add_argument(
        "--header-y",
        type=float,
        default=None,
        help="Optional exact Y coordinate for lifeline header boxes.",
    )
    parser.add_argument(
        "--rules-json",
        default=None,
        help="Optional JSON file overriding keyword lists for entity/boundary/control.",
    )
    args = parser.parse_args()

    diagrams_dir = Path(args.dir)
    if not diagrams_dir.is_dir():
        print(f"Diagrams directory not found: {diagrams_dir}")
        return 1

    rules = load_rules(args.rules_json)
    for path in sorted(diagrams_dir.glob(args.pattern)):
        changed = normalize_file(path, rules, max_header_y=args.max_header_y, exact_y=args.header_y)
        print(path.name, changed)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

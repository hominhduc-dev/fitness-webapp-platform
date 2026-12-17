#!/usr/bin/env python3
"""Build formatted Word report (A4, Times New Roman, 1.5x line spacing) from Markdown."""
import os
import re

from docx import Document
from docx.enum.section import WD_ORIENT, WD_SECTION
from docx.enum.style import WD_STYLE_TYPE
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_LINE_SPACING
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Cm, Pt, RGBColor
from PIL import Image

ROOT = os.environ.get("REPORT_ROOT") or os.getcwd()
MD = os.environ.get("REPORT_MD") or os.path.join(ROOT, "docs", "report.md")
OUT = os.environ.get("REPORT_DOCX_OUT") or os.path.join(ROOT, "docs", "report.docx")
FONT = os.environ.get("REPORT_FONT") or "Times New Roman"
MONO = FONT

PAGE_W, PAGE_H = Cm(21.0), Cm(29.7)
M_TOP, M_BOT, M_IN, M_OUT = Cm(2.5), Cm(2.5), Cm(3.0), Cm(2.0)
LINE = 1.5
TEXT_W_P = 16.0   # cm portrait text width
TEXT_W_L = 24.7   # cm landscape text width
TEXT_H_L = 11.3   # cm max figure height on landscape page

doc = Document()


# ---------------------------------------------------------------------------
# Styles
# ---------------------------------------------------------------------------
def set_font(style_or_run, name=FONT, size=None, bold=None, italic=None, color=None):
    f = style_or_run.font
    f.name = name
    rpr = style_or_run.element.get_or_add_rPr() if hasattr(style_or_run.element, "get_or_add_rPr") else None
    if rpr is not None:
        rfonts = rpr.find(qn("w:rFonts"))
        if rfonts is None:
            rfonts = OxmlElement("w:rFonts")
            rpr.insert(0, rfonts)
        for a in ("w:ascii", "w:hAnsi", "w:eastAsia", "w:cs"):
            rfonts.set(qn(a), name)
        for a in ("w:asciiTheme", "w:hAnsiTheme", "w:eastAsiaTheme", "w:cstheme"):
            if rfonts.get(qn(a)) is not None:
                del rfonts.attrib[qn(a)]
    if size is not None:
        f.size = Pt(size)
    if bold is not None:
        f.bold = bold
    if italic is not None:
        f.italic = italic
    if color is not None:
        f.color.rgb = color


def para_fmt(style, align=None, first=None, before=0, after=6, line=LINE, keep_next=None, page_break=None, left=None):
    pf = style.paragraph_format
    if align is not None:
        pf.alignment = align
    pf.first_line_indent = first
    pf.space_before = Pt(before)
    pf.space_after = Pt(after)
    pf.line_spacing_rule = WD_LINE_SPACING.MULTIPLE
    pf.line_spacing = line
    if keep_next is not None:
        pf.keep_with_next = keep_next
    if page_break is not None:
        pf.page_break_before = page_break
    if left is not None:
        pf.left_indent = left


st = doc.styles
normal = st["Normal"]
set_font(normal, size=13)
para_fmt(normal, align=WD_ALIGN_PARAGRAPH.JUSTIFY, first=Cm(1.0), after=6, line=LINE)

BLACK = RGBColor(0, 0, 0)
for name, size, bold, italic, align, pb, before, after in [
    ("Heading 1", 14, True, False, WD_ALIGN_PARAGRAPH.CENTER, True, 0, 18),
    ("Heading 2", 13, True, False, WD_ALIGN_PARAGRAPH.LEFT, False, 12, 6),
    ("Heading 3", 13, True, True, WD_ALIGN_PARAGRAPH.LEFT, False, 9, 6),
    ("Heading 4", 13, False, True, WD_ALIGN_PARAGRAPH.LEFT, False, 6, 6),
]:
    s = st[name]
    set_font(s, size=size, bold=bold, italic=italic, color=BLACK)
    para_fmt(s, align=align, first=Cm(0), before=before, after=after, line=LINE, keep_next=True, page_break=pb)
    if name == "Heading 1":
        s.font.all_caps = True


def add_style(name, base="Normal", size=13, bold=False, italic=False, align=WD_ALIGN_PARAGRAPH.LEFT, first=Cm(0),
              before=0, after=6, line=LINE, font=FONT, keep_next=None, page_break=None, left=None):
    s = st.add_style(name, WD_STYLE_TYPE.PARAGRAPH)
    s.base_style = st[base]
    set_font(s, name=font, size=size, bold=bold, italic=italic, color=BLACK)
    para_fmt(s, align=align, first=first, before=before, after=after, line=line, keep_next=keep_next,
             page_break=page_break, left=left)
    return s


add_style("Caption Anh", size=12, italic=True, align=WD_ALIGN_PARAGRAPH.CENTER, before=3, after=10, line=1.15)
add_style("Caption Bang", size=12, italic=True, align=WD_ALIGN_PARAGRAPH.CENTER, before=3, after=10, line=1.15)
add_style("Front Heading", size=14, bold=True, align=WD_ALIGN_PARAGRAPH.CENTER, after=18, page_break=True, keep_next=True)
add_style("Cover", size=13, bold=False, align=WD_ALIGN_PARAGRAPH.CENTER, after=2, line=1.2)
add_style("Cover Title", size=15.5, bold=True, align=WD_ALIGN_PARAGRAPH.CENTER, before=12, after=12, line=1.25)
add_style("Figure", align=WD_ALIGN_PARAGRAPH.CENTER, before=6, after=0, line=1.0, keep_next=True)
add_style("Code", size=10.5, font=MONO, after=0, line=1.0, left=Cm(0.3))
add_style("Table Text", size=11, after=1, line=1.1)
add_style("Math", size=13, italic=True, align=WD_ALIGN_PARAGRAPH.CENTER, before=4, after=8)
add_style("List Text", first=Cm(-0.6), left=Cm(1.6), after=3)
add_style("List Text 2", first=Cm(-0.6), left=Cm(2.4), after=3)
add_style("List Text 3", first=Cm(-0.6), left=Cm(3.2), after=3)
st["Caption Anh"].paragraph_format.keep_together = True

from docx.enum.text import WD_TAB_ALIGNMENT  # noqa: E402


def toc_style(level, size, bold, left):
    from docx.oxml import parse_xml
    styles_el = doc.styles.element
    for old in styles_el.findall(qn("w:style")):
        if old.get(qn("w:styleId")) == f"TOC{level}":
            styles_el.remove(old)
    W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'
    xml = (f'<w:style {W} w:type="paragraph" w:styleId="TOC{level}"><w:name w:val="toc {level}"/>'
           f'<w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:uiPriority w:val="39"/><w:unhideWhenUsed/>'
           f'<w:pPr><w:tabs><w:tab w:val="right" w:leader="dot" w:pos="{int(TEXT_W_P * 567)}"/></w:tabs>'
           f'<w:spacing w:before="{60 if bold else 0}" w:after="40" w:line="288" w:lineRule="auto"/>'
           f'<w:ind w:left="{int(left * 567)}" w:right="0" w:firstLine="0"/><w:jc w:val="left"/></w:pPr>'
           f'<w:rPr><w:rFonts w:ascii="{FONT}" w:hAnsi="{FONT}" w:eastAsia="{FONT}" w:cs="{FONT}"/>'
           f'{"<w:b/>" if bold else "<w:b w:val=\"0\"/>"}<w:i w:val="0"/>'
           f'<w:sz w:val="{int(size * 2)}"/><w:szCs w:val="{int(size * 2)}"/></w:rPr></w:style>')
    styles_el.append(parse_xml(xml))


toc_style(1, 13, True, 0)
toc_style(2, 13, False, 0.5)
toc_style(3, 12.5, False, 1.0)
toc_style(4, 12.5, False, 0)

for s_ in st:
    try:
        if s_.type in (WD_STYLE_TYPE.PARAGRAPH, WD_STYLE_TYPE.CHARACTER, WD_STYLE_TYPE.TABLE):
            set_font(s_)
    except Exception:
        pass
_rpr_default = doc.styles.element.find(qn("w:docDefaults")).find(qn("w:rPrDefault")).find(qn("w:rPr"))
_rf = _rpr_default.find(qn("w:rFonts"))
if _rf is None:
    _rf = OxmlElement("w:rFonts")
    _rpr_default.insert(0, _rf)
for _a in list(_rf.attrib):
    del _rf.attrib[_a]
for _a in ("w:ascii", "w:hAnsi", "w:eastAsia", "w:cs"):
    _rf.set(qn(_a), FONT)


# ---------------------------------------------------------------------------
# Page setup helpers
# ---------------------------------------------------------------------------
def setup_section(sec, landscape=False):
    if landscape:
        sec.orientation = WD_ORIENT.LANDSCAPE
        sec.page_width, sec.page_height = PAGE_H, PAGE_W
    else:
        sec.orientation = WD_ORIENT.PORTRAIT
        sec.page_width, sec.page_height = PAGE_W, PAGE_H
    sec.top_margin, sec.bottom_margin = M_TOP, M_BOT
    sec.left_margin, sec.right_margin = M_IN, M_OUT
    sec.header_distance, sec.footer_distance = Cm(1.1), Cm(1.0)


def pg_num(sec, fmt="decimal", start=None):
    sectPr = sec._sectPr
    el = sectPr.find(qn("w:pgNumType"))
    if el is None:
        el = OxmlElement("w:pgNumType")
        sectPr.append(el)
    el.set(qn("w:fmt"), fmt)
    if start is not None:
        el.set(qn("w:start"), str(start))


def add_field(par, instr, placeholder=""):
    r = par.add_run()
    b = OxmlElement("w:fldChar"); b.set(qn("w:fldCharType"), "begin"); r._r.append(b)
    r2 = par.add_run()
    it = OxmlElement("w:instrText"); it.set(qn("xml:space"), "preserve"); it.text = f" {instr} "; r2._r.append(it)
    r3 = par.add_run()
    s = OxmlElement("w:fldChar"); s.set(qn("w:fldCharType"), "separate"); r3._r.append(s)
    r4 = par.add_run(placeholder)
    r5 = par.add_run()
    e = OxmlElement("w:fldChar"); e.set(qn("w:fldCharType"), "end"); r5._r.append(e)
    return r4


_cover_path = os.path.join(ROOT, "docs", "report-cover.local.json")
_cover_data = {}
if os.path.exists(_cover_path):
    import json
    _cover_data = json.load(open(_cover_path, encoding="utf-8"))
THESIS_TITLE = os.environ.get("REPORT_TITLE") or _cover_data.get("title") or "Báo cáo đồ án / dự án"
STUDENT_NAME = _cover_data.get("student", "")
GVHD_NAME = _cover_data.get("gvhd", "")
COVER_DATE_PREFIX = os.environ.get("REPORT_COVER_DATE_PREFIX") or _cover_data.get("date_prefix") or ""
COVER_DATE_RE = re.compile(r"^\*\*[^*\n]+(?:,\s*tháng\s+\d+|,\s*năm\s+\d{4}|tháng\s+\d+\s+năm\s+\d{4})", re.IGNORECASE)
CHAPTER_ONE_RE = re.compile(r"^CHƯƠNG\s+(?:I|1)\b", re.IGNORECASE)
CAPTION_RE = re.compile(r"^\*(Ảnh|Hình|Bảng) ([0-9A-D]+\.\d+): (.+)\*$")


def set_para_border(par, edge="bottom", color="888888", sz="4"):
    pPr = par._p.get_or_add_pPr()
    pBdr = pPr.find(qn("w:pBdr"))
    if pBdr is None:
        pBdr = OxmlElement("w:pBdr")
        pPr.append(pBdr)
    el = OxmlElement(f"w:{edge}")
    el.set(qn("w:val"), "single")
    el.set(qn("w:sz"), sz)
    el.set(qn("w:space"), "4")
    el.set(qn("w:color"), color)
    pBdr.append(el)


def apply_header_footer(sec, landscape=False):
    width_cm = TEXT_W_L if landscape else TEXT_W_P
    hf_color = RGBColor(0x44, 0x44, 0x44)

    sec.header.is_linked_to_previous = False
    hp = sec.header.paragraphs[0]
    hp.style = doc.styles["Normal"]
    hp.text = ""
    hp.alignment = WD_ALIGN_PARAGRAPH.LEFT
    hp.paragraph_format.first_line_indent = Cm(0)
    hp.paragraph_format.space_before = Pt(0)
    hp.paragraph_format.space_after = Pt(2)
    hp.paragraph_format.line_spacing = 1.15
    hr = hp.add_run(THESIS_TITLE)
    set_font(hr, FONT, size=9.5, italic=True, color=hf_color)
    set_para_border(hp, "bottom")

    sec.footer.is_linked_to_previous = False
    for extra in sec.footer.paragraphs[1:]:
        extra._element.getparent().remove(extra._element)
    fp1 = sec.footer.paragraphs[0]
    fp1.style = doc.styles["Normal"]
    fp1.text = ""
    fp1.alignment = WD_ALIGN_PARAGRAPH.LEFT
    fp1.paragraph_format.first_line_indent = Cm(0)
    fp1.paragraph_format.space_before = Pt(3)
    fp1.paragraph_format.space_after = Pt(0)
    fp1.paragraph_format.line_spacing = 1.15
    fp1.paragraph_format.tab_stops.clear_all()
    fp1.paragraph_format.tab_stops.add_tab_stop(Cm(width_cm * 0.53), WD_TAB_ALIGNMENT.CENTER)
    fp1.paragraph_format.tab_stops.add_tab_stop(Cm(width_cm), WD_TAB_ALIGNMENT.RIGHT)
    set_para_border(fp1, "top")
    r_sv = fp1.add_run(f"Sinh viên thực hiện: {STUDENT_NAME}")
    set_font(r_sv, FONT, size=9.5, color=hf_color)
    fp1.add_run("\t")
    r_gv = fp1.add_run(f"GV hướng dẫn: {GVHD_NAME}")
    set_font(r_gv, FONT, size=9.5, color=hf_color)
    fp1.add_run("\t")
    n_runs = len(fp1.runs)
    add_field(fp1, "PAGE", "1")
    for r in fp1.runs[n_runs:]:
        set_font(r, FONT, size=9.5, color=hf_color)


sec0 = doc.sections[0]
setup_section(sec0)
settings = doc.settings.element
mm = OxmlElement("w:mirrorMargins")
settings.insert(0, mm)
pg_num(sec0, "lowerRoman", 1)
sec0.different_first_page_header_footer = True

state = {"landscape": False}
HEADING_IDS = {st[n].style_id for n in ("Heading 2", "Heading 3", "Heading 4")}


def new_section(landscape, restart=None, odd=False, num_fmt="decimal"):
    from copy import deepcopy
    from docx.section import Section
    body = doc.element.body
    final = body.sectPr
    tail = []
    for el in reversed(list(body)):
        if el.tag == qn("w:sectPr"):
            continue
        sty = el.find(qn("w:pPr") + "/" + qn("w:pStyle")) if el.tag == qn("w:p") else None
        if sty is not None and sty.get(qn("w:val")) in HEADING_IDS and len(tail) < 3:
            tail.insert(0, el)
            continue
        break
    for el in tail:
        body.remove(el)
    p = doc.add_paragraph(style=st["Figure"])
    p.paragraph_format.space_before = Pt(0)
    p.paragraph_format.space_after = Pt(0)
    p.paragraph_format.line_spacing_rule = WD_LINE_SPACING.EXACTLY
    p.paragraph_format.line_spacing = Pt(1)
    p.paragraph_format.keep_with_next = False
    last = p._p
    closing = deepcopy(final)
    pPr = last.find(qn("w:pPr"))
    if pPr is None:
        pPr = OxmlElement("w:pPr")
        last.insert(0, pPr)
    pPr.append(closing)
    sec = Section(final, doc.part)
    sec.start_type = WD_SECTION.ODD_PAGE if odd else WD_SECTION.NEW_PAGE
    setup_section(sec, landscape)
    el = final.find(qn("w:pgNumType"))
    if el is not None:
        final.remove(el)
    pg_num(sec, num_fmt, restart)
    if restart is None:
        el = final.find(qn("w:pgNumType"))
        if el is not None and el.get(qn("w:start")) is not None:
            del el.attrib[qn("w:start")]
    tp = final.find(qn("w:titlePg"))
    if tp is not None:
        final.remove(tp)
    for tag in ("w:headerReference", "w:footerReference"):
        for ref in final.findall(qn(tag)):
            final.remove(ref)
    apply_header_footer(sec, landscape=landscape)
    for el in tail:
        final.addprevious(el)
    state["landscape"] = landscape
    return sec


# ---------------------------------------------------------------------------
# Inline markdown
# ---------------------------------------------------------------------------
GREEK = {r"\rho": "ρ", r"\cdot": "·", r"\le": "≤", r"\ge": "≥", r"\in": "∈", r"\times": "×", r"\quad": "  ",
         r"\sum": "Σ", r"\log": "log", r"\min": "min", r"\left": "", r"\right": "", r"\,": " ", r"\ ": " ", r"\%": "%"}


def latex_to_text(s):
    s = s.strip()
    for _ in range(4):
        s = re.sub(r"\\dfrac\{([^{}]*(?:\{[^{}]*\}[^{}]*)*)\}\{([^{}]*(?:\{[^{}]*\}[^{}]*)*)\}", r"(\1)/(\2)", s)
        s = re.sub(r"\\text\{([^{}]*)\}", r"\1", s)
    s = re.sub(r"_\{([^{}]*)\}", r"\1", s)
    s = re.sub(r"\^\{([^{}]*)\}", r"\1", s)
    s = re.sub(r"_(\w)", r"\1", s)
    for k in sorted(GREEK, key=len, reverse=True):
        s = s.replace(k, GREEK[k])
    s = s.replace("{", "").replace("}", "")
    s = re.sub(r"\(\(([^()]*)\)\)", r"(\1)", s)
    s = re.sub(r"\s+", " ", s)
    return s


TOKEN = re.compile(r"(`[^`]+`|\*\*\*.+?\*\*\*|\*\*.+?\*\*|(?<![\w*])\*(?!\s)[^*]+?\*(?![\w*])|\[\[\d+\]\]\(#ref-\d+\)|"
                   r"\[[^\]]+\]\([^)]+\)|\$[^$]+\$|<br\s*/?>|<u>|</u>)")


def add_hyperlink(par, text, anchor=None, url=None, size=None):
    h = OxmlElement("w:hyperlink")
    if anchor:
        h.set(qn("w:anchor"), anchor)
    else:
        rid = par.part.relate_to(url, "http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink", is_external=True)
        h.set(qn("r:id"), rid)
    r = OxmlElement("w:r")
    rpr = OxmlElement("w:rPr")
    if size:
        sz = OxmlElement("w:sz"); sz.set(qn("w:val"), str(int(size * 2))); rpr.append(sz)
    r.append(rpr)
    t = OxmlElement("w:t"); t.text = text; t.set(qn("xml:space"), "preserve"); r.append(t)
    h.append(r)
    par._p.append(h)


def add_inline(par, text, bold=False, italic=False, size=None, code_size=None):
    text = text.replace("\\|", "|").replace("\\$", "$")
    pos = 0
    underline = False
    for m in TOKEN.finditer(text):
        if m.start() > pos:
            run(par, text[pos:m.start()], bold, italic, size, underline=underline)
        tok = m.group(0)
        if tok.startswith("`"):
            run(par, tok[1:-1], bold, italic, code_size or ((size or 13) - 1.5), font=MONO, underline=underline)
        elif tok.startswith("***"):
            add_inline(par, tok[3:-3], True, True, size, code_size)
        elif tok.startswith("**"):
            add_inline(par, tok[2:-2], True, italic, size, code_size)
        elif tok.startswith("*"):
            add_inline(par, tok[1:-1], bold, not italic, size, code_size)
        elif tok.startswith("[["):
            mm_ = re.match(r"\[\[(\d+)\]\]\(#ref-(\d+)\)", tok)
            add_hyperlink(par, f"[{mm_.group(1)}]", anchor=f"ref_{mm_.group(2)}", size=size)
        elif tok.startswith("["):
            mm_ = re.match(r"\[([^\]]+)\]\(([^)]+)\)", tok)
            label, target = mm_.group(1), mm_.group(2)
            if target.startswith("#"):
                add_hyperlink(par, label, anchor=target[1:].replace("-", "_"), size=size)
            else:
                run(par, label, bold, italic, size)
        elif tok.startswith("$"):
            run(par, latex_to_text(tok[1:-1]), bold, True, size)
        elif tok.startswith("<br"):
            par.add_run().add_break()
        elif tok == "<u>":
            underline = True
        elif tok == "</u>":
            underline = False
        pos = m.end()
    if pos < len(text):
        run(par, text[pos:], bold, italic, size, underline=underline)


def run(par, text, bold=False, italic=False, size=None, font=None, underline=False):
    r = par.add_run(text)
    if bold:
        r.bold = True
    if italic:
        r.italic = True
    if underline:
        r.underline = True
    if size:
        r.font.size = Pt(size)
    if font:
        r.font.name = font
        rpr = r._r.get_or_add_rPr()
        rf = rpr.find(qn("w:rFonts"))
        if rf is None:
            rf = OxmlElement("w:rFonts"); rpr.insert(0, rf)
        for a in ("w:ascii", "w:hAnsi", "w:eastAsia", "w:cs"):
            rf.set(qn(a), font)
    return r


def bookmark(par, name, bid):
    s = OxmlElement("w:bookmarkStart"); s.set(qn("w:id"), str(bid)); s.set(qn("w:name"), name)
    e = OxmlElement("w:bookmarkEnd"); e.set(qn("w:id"), str(bid))
    par._p.insert(1 if par._p.pPr is not None else 0, s)
    par._p.append(e)


# ---------------------------------------------------------------------------
# Block elements
# ---------------------------------------------------------------------------
def shade(cell, fill):
    tcPr = cell._tc.get_or_add_tcPr()
    shd = OxmlElement("w:shd"); shd.set(qn("w:val"), "clear"); shd.set(qn("w:color"), "auto"); shd.set(qn("w:fill"), fill)
    tcPr.append(shd)


def set_repeat_header(row):
    trPr = row._tr.get_or_add_trPr()
    h = OxmlElement("w:tblHeader"); h.set(qn("w:val"), "true"); trPr.append(h)


def no_borders(table):
    tblPr = table._tbl.tblPr
    b = OxmlElement("w:tblBorders")
    for edge in ("top", "left", "bottom", "right", "insideH", "insideV"):
        e = OxmlElement(f"w:{edge}"); e.set(qn("w:val"), "nil"); b.append(e)
    tblPr.append(b)


def split_row(line):
    line = line.strip().replace("\\|", "\u0000")
    if line.startswith("|"):
        line = line[1:]
    if line.endswith("|"):
        line = line[:-1]
    return [c.strip().replace("\u0000", "\\|") for c in line.split("|")]


def cover_table_layout(body_rows):
    plain = lambda s: len(re.sub(r"[`*]", "", s).strip())
    lab = max((plain(r[0]) for r in body_rows if r), default=0)
    val = max((plain(r[1]) for r in body_rows if len(r) > 1), default=0)
    pad, gap = 0.19, 0.8
    llen, vlen = lab * 0.225, val * 0.225
    c1 = pad + llen + gap
    left = PAGE_W / 360000 / 2 - (llen + gap + vlen) / 2 - pad
    return [c1, vlen + 0.8], left - M_IN / 360000


def add_table(rows, cover=False):
    header = split_row(rows[0])
    aligns = []
    for c in split_row(rows[1]):
        c = c.strip()
        aligns.append(WD_ALIGN_PARAGRAPH.CENTER if c.startswith(":") and c.endswith(":") else
                      WD_ALIGN_PARAGRAPH.RIGHT if c.endswith(":") else WD_ALIGN_PARAGRAPH.LEFT)
    body_rows = [split_row(r) for r in rows[2:]]
    ncol = len(header)
    has_header = any(h.strip() for h in header)
    all_rows = ([header] if has_header else []) + body_rows
    t = doc.add_table(rows=len(all_rows), cols=ncol)
    if cover:
        no_borders(t)
        t.alignment = WD_TABLE_ALIGNMENT.LEFT
        cover_w, ind_cm = cover_table_layout(body_rows)
        ind = OxmlElement("w:tblInd"); ind.set(qn("w:w"), str(int(ind_cm * 567))); ind.set(qn("w:type"), "dxa")
        t._tbl.tblPr.append(ind)
    else:
        t.style = st["Table Grid"]
        t.alignment = WD_TABLE_ALIGNMENT.CENTER
    fsize = 10 if ncol >= 7 else 11
    if cover:
        fsize = 13
    for ri, cells in enumerate(all_rows):
        for ci in range(ncol):
            txt = cells[ci] if ci < len(cells) else ""
            cell = t.cell(ri, ci)
            p = cell.paragraphs[0]
            p.style = st["Table Text"]
            if cover:
                p.paragraph_format.alignment = WD_ALIGN_PARAGRAPH.LEFT
            else:
                p.paragraph_format.alignment = aligns[ci] if ci < len(aligns) else WD_ALIGN_PARAGRAPH.LEFT
            is_head = has_header and ri == 0 and not cover
            if is_head:
                p.paragraph_format.alignment = WD_ALIGN_PARAGRAPH.CENTER
            add_inline(p, txt, bold=is_head, size=fsize, code_size=fsize - 1)
            if is_head:
                shade(cell, "E7E6E6")
                p.paragraph_format.keep_with_next = True
        if has_header and ri == 0 and not cover:
            set_repeat_header(t.rows[0])
    total = 13.5 if cover else TEXT_W_P
    weights = []
    for ci in range(ncol):
        lens = [len(re.sub(r"[`*]", "", (r[ci] if ci < len(r) else ""))) for r in all_rows]
        avg = sum(lens) / max(len(lens), 1)
        mx = max(lens) if lens else 1
        weights.append(max(min(0.6 * avg + 0.4 * min(mx, 80), 70), 4) ** 0.85)
    mins = []
    for ci in range(ncol):
        toks = [m for r in all_rows for m in re.findall(r"`([^`\s]+)`", r[ci] if ci < len(r) else "")]
        mins.append(min(max((len(x) for x in toks), default=0) * 0.19 + 0.3, total * 0.4))
    if sum(mins) > 0.85 * total:
        mins = [m * 0.85 * total / sum(mins) for m in mins]
    fixed = {}
    for _ in range(ncol):
        free = [ci for ci in range(ncol) if ci not in fixed]
        rem, wsum = total - sum(fixed.values()), sum(weights[ci] for ci in free)
        grow = [ci for ci in free if rem * weights[ci] / wsum < mins[ci]]
        if not grow:
            break
        for ci in grow:
            fixed[ci] = mins[ci]
    free_w = sum(weights[ci] for ci in range(ncol) if ci not in fixed)
    widths = [fixed[ci] if ci in fixed else (total - sum(fixed.values())) * weights[ci] / free_w for ci in range(ncol)]
    widths = [max(w_, 1.65) for w_ in widths]
    scale = total / sum(widths)
    widths = [w_ * scale for w_ in widths]
    if cover and ncol == 2:
        widths = cover_w
        total = sum(widths)
    tblPr = t._tbl.tblPr
    for tag in ("w:tblW", "w:tblLayout"):
        old = tblPr.find(qn(tag))
        if old is not None:
            tblPr.remove(old)
    w = OxmlElement("w:tblW"); w.set(qn("w:w"), str(int(total * 567))); w.set(qn("w:type"), "dxa"); tblPr.append(w)
    lay = OxmlElement("w:tblLayout"); lay.set(qn("w:type"), "fixed"); tblPr.append(lay)
    grid = t._tbl.tblGrid
    for gc, w_ in zip(grid.findall(qn("w:gridCol")), widths):
        gc.set(qn("w:w"), str(int(w_ * 567)))
    for row in t.rows:
        for ci, cell in enumerate(row.cells):
            if ci < len(widths):
                cell.width = Cm(widths[ci])
    if not cover:
        keep_table_together(t, all_rows, widths, fsize)
    return t


BODY_H = (PAGE_H - M_TOP - M_BOT) / 360000 - 1.0


def table_height_cm(all_rows, widths, fsize):
    cpc = 5.2 * 11 / fsize
    line_h = 0.047 * fsize
    total = 0.0
    for cells in all_rows:
        lines = 1
        for ci, w_ in enumerate(widths):
            txt = cells[ci] if ci < len(cells) else ""
            per = max(int((w_ - 0.4) * cpc), 4)
            n = sum(max(1, -(-len(re.sub(r"[`*]|\$|\\", "", seg)) // per)) for seg in re.split(r"<br\s*/?>", txt))
            lines = max(lines, n)
        total += lines * line_h + 0.12
    return total


def keep_table_together(t, all_rows, widths, fsize):
    whole = table_height_cm(all_rows, widths, fsize) <= BODY_H * 1.15
    last = len(t.rows) - 1
    for ri, row in enumerate(t.rows):
        trPr = row._tr.get_or_add_trPr()
        cs = OxmlElement("w:cantSplit"); cs.set(qn("w:val"), "true"); trPr.insert(0, cs)
        if whole or ri == last:
            for cell in row.cells:
                for p in cell.paragraphs:
                    p.paragraph_format.keep_with_next = True


DIAG_DIR = os.path.join(ROOT, "docs", "diagrams")


def resolve_image(src):
    path = os.path.normpath(os.path.join(ROOT, "docs", src))
    kind = "photo"
    norm_src = src.replace("\\", "/")
    if norm_src.startswith("diagrams/svg/"):
        name = os.path.splitext(os.path.basename(norm_src))[0]
        qa_png = os.path.join(DIAG_DIR, "qa", name + ".png")
        if os.path.exists(qa_png):
            path = qa_png
        kind = "chart" if name.startswith("chart-") else "diagram"
    elif norm_src.startswith("diagrams/"):
        name = os.path.splitext(os.path.basename(norm_src))[0]
        if name.startswith("chart-"):
            kind = "chart"
        elif name.startswith("dia-"):
            kind = "diagram"
        elif os.path.exists(path):
            w_px, h_px = Image.open(path).size
            kind = "diagram" if (h_px > 0 and w_px / h_px >= 1.35) else "photo"
    elif "screenshots/" in norm_src:
        kind = "screen"
    elif "logo" in norm_src:
        kind = "logo"
    return path, kind


def keep_lead_with_next():
    body = doc.element.body
    for el in reversed(list(body)):
        if el.tag == qn("w:sectPr"):
            continue
        if el.tag != qn("w:p"):
            return
        sty = el.find(qn("w:pPr") + "/" + qn("w:pStyle"))
        if sty is not None and sty.get(qn("w:val")) not in (normal.style_id,):
            return
        text = "".join(t.text or "" for t in el.iter(qn("w:t")))
        if 0 < len(text) < 250:
            from docx.text.paragraph import Paragraph
            Paragraph(el, doc._body).paragraph_format.keep_with_next = True
        return


def add_image(src, alt):
    path, kind = resolve_image(src)
    if (kind == "diagram") == state["landscape"] and kind != "logo":
        keep_lead_with_next()
    w_px, h_px = Image.open(path).size
    if kind == "diagram":
        if not state["landscape"]:
            new_section(True)
        width = TEXT_W_L
        height = width * h_px / w_px
        if height > TEXT_H_L:
            width = TEXT_H_L * w_px / h_px
    elif kind == "logo":
        width = 3.6
    else:
        if state["landscape"]:
            new_section(False)
        if kind == "screen":
            width = 6.4 if w_px < 1000 else TEXT_W_P
        else:
            width = TEXT_W_P
        height = width * h_px / w_px
        if height > 21:
            width = 21 * w_px / h_px
    p = doc.add_paragraph(style=st["Figure"])
    if kind == "logo":
        p.paragraph_format.keep_with_next = False
        cover_fix(p)
    p.add_run().add_picture(path, width=Cm(width))
    return p


def ensure_portrait():
    if state["landscape"]:
        new_section(False)


def add_mobile_strip(items):
    if not state["landscape"]:
        new_section(True)
    n = len(items)
    col_w = TEXT_W_L / n
    max_h = 12.6
    t = doc.add_table(rows=2, cols=n)
    t.alignment = WD_TABLE_ALIGNMENT.CENTER
    t.autofit = False
    tblPr = t._tbl.tblPr
    borders = OxmlElement("w:tblBorders")
    for side in ("top", "left", "bottom", "right", "insideH", "insideV"):
        b = OxmlElement(f"w:{side}")
        b.set(qn("w:val"), "none")
        borders.append(b)
    tblPr.append(borders)
    for r in t.rows:
        trPr = r._tr.get_or_add_trPr()
        cs = OxmlElement("w:cantSplit")
        cs.set(qn("w:val"), "true")
        trPr.append(cs)
    tblW = OxmlElement("w:tblW")
    tblW.set(qn("w:w"), str(int(TEXT_W_L * 567)))
    tblW.set(qn("w:type"), "dxa")
    tblPr.append(tblW)
    for idx, (src, _alt, cap_text) in enumerate(items):
        path, _ = resolve_image(src)
        w_px, h_px = Image.open(path).size
        w_cm = min(col_w - 0.6, max_h * w_px / h_px)
        c0 = t.rows[0].cells[idx]
        c0.width = Cm(col_w)
        tcPr0 = c0._tc.get_or_add_tcPr()
        tcMar0 = OxmlElement("w:tcMar")
        for side, val in (("top", 40), ("bottom", 40), ("left", 100), ("right", 100)):
            m_el = OxmlElement(f"w:{side}"); m_el.set(qn("w:w"), str(val)); m_el.set(qn("w:type"), "dxa"); tcMar0.append(m_el)
        tcPr0.append(tcMar0)
        p0 = c0.paragraphs[0]
        p0.style = st["Figure"]
        p0.alignment = WD_ALIGN_PARAGRAPH.CENTER
        p0.paragraph_format.space_before = Pt(0)
        p0.paragraph_format.space_after = Pt(4)
        p0.paragraph_format.keep_with_next = True
        p0.add_run().add_picture(path, width=Cm(w_cm))

        c1 = t.rows[1].cells[idx]
        c1.width = Cm(col_w)
        tcPr1 = c1._tc.get_or_add_tcPr()
        tcMar1 = OxmlElement("w:tcMar")
        for side, val in (("top", 40), ("bottom", 40), ("left", 120), ("right", 120)):
            m_el = OxmlElement(f"w:{side}"); m_el.set(qn("w:w"), str(val)); m_el.set(qn("w:type"), "dxa"); tcMar1.append(m_el)
        tcPr1.append(tcMar1)
        p1 = c1.paragraphs[0]
        p1.style = st["Caption Anh"]
        p1.alignment = WD_ALIGN_PARAGRAPH.CENTER
        p1.paragraph_format.space_before = Pt(2)
        p1.paragraph_format.space_after = Pt(2)
        p1.paragraph_format.line_spacing = 1.15
        if cap_text:
            add_inline(p1, cap_text, italic=False)
            for r_ in p1.runs:
                r_.italic = True
                r_.font.size = Pt(11)
    ensure_portrait()


COVER_BG = os.path.join(ROOT, "docs", "assets", "cover-border.png")
COVER_DATE_Y = 26.3
cover_state = {"bg": False}


def pin_cover_date(p):
    pf = p.paragraph_format
    pf.left_indent = pf.right_indent = Cm(0)
    pf.space_before = Cm(0)
    pf.alignment = WD_ALIGN_PARAGRAPH.CENTER
    pPr = p._p.get_or_add_pPr()
    fr = OxmlElement("w:framePr")
    for k, v in {"w": str(int(14 * 567)), "hAnchor": "page", "vAnchor": "page", "xAlign": "center",
                 "y": str(int(COVER_DATE_Y * 567)), "wrap": "around"}.items():
        fr.set(qn(f"w:{k}"), v)
    after = [qn(f"w:{x}") for x in ("pStyle", "keepNext", "keepLines", "pageBreakBefore")]
    idx = sum(1 for c in pPr if c.tag in after)
    pPr.insert(idx, fr)


def cover_fix(p):
    p.paragraph_format.left_indent = Cm(-1.0)
    p.paragraph_format.right_indent = Cm(0)
    if p.style.name == "Cover Title":
        p.paragraph_format.left_indent = Cm(-0.4)
        p.paragraph_format.right_indent = Cm(0.6)
    if not cover_state["bg"] and os.path.exists(COVER_BG):
        add_page_background(p, COVER_BG)
        cover_state["bg"] = True


def add_page_background(par, path):
    r = par.add_run()
    r.add_picture(path, width=PAGE_W, height=PAGE_H)
    inline = r._r.find(".//" + qn("wp:inline"))
    cx, cy = inline.find(qn("wp:extent")).get("cx"), inline.find(qn("wp:extent")).get("cy")
    anchor = OxmlElement("wp:anchor")
    for k, v in {"distT": "0", "distB": "0", "distL": "0", "distR": "0", "simplePos": "0", "relativeHeight": "0",
                 "behindDoc": "1", "locked": "1", "layoutInCell": "1", "allowOverlap": "1"}.items():
        anchor.set(k, v)
    sp = OxmlElement("wp:simplePos"); sp.set("x", "0"); sp.set("y", "0"); anchor.append(sp)
    for tag, rel in (("wp:positionH", "page"), ("wp:positionV", "page")):
        pos = OxmlElement(tag); pos.set("relativeFrom", rel)
        off = OxmlElement("wp:posOffset"); off.text = "0"; pos.append(off)
        anchor.append(pos)
    ext = OxmlElement("wp:extent"); ext.set("cx", cx); ext.set("cy", cy); anchor.append(ext)
    ee = OxmlElement("wp:effectExtent")
    for k in ("l", "t", "r", "b"):
        ee.set(k, "0")
    anchor.append(ee)
    anchor.append(OxmlElement("wp:wrapNone"))
    for child in list(inline):
        if child.tag in (qn("wp:docPr"), qn("wp:cNvGraphicFramePr"), qn("a:graphic")):
            anchor.append(child)
    inline.getparent().replace(inline, anchor)


L_TEXT_H = 16.0 - 0.8
L_CHARS = 100
LINE_CM = 13 * 1.15 * LINE / 72 * 2.54


def _plain_len(s):
    return len(re.sub(r"[*`]|\[[^\]]*\]\([^)]*\)", "", s))


def diagram_ahead(i, window=7):
    n = 0
    need = 0.0
    for j in range(i, min(i + 40, len(lines))):
        s = lines[j].strip()
        if s == "" or s.startswith("<"):
            continue
        m = re.match(r"^!\[[^\]]*\]\(([^)]+)\)$", s)
        if m:
            img_path, img_kind = resolve_image(m.group(1))
            if img_kind != "diagram" or not os.path.exists(img_path):
                return False
            w_px, h_px = Image.open(img_path).size
            fig = min(TEXT_W_L * h_px / w_px, TEXT_H_L) + 0.2 + 1.0
            return need + fig <= L_TEXT_H
        if s.startswith("|") or s.startswith("```") or s.startswith("# ") or s == "---" or s.startswith("*Bảng"):
            return False
        n += 1
        if n > window:
            return False
        if s.startswith("#"):
            need += 1.4
        else:
            chars = L_CHARS - (8 if re.match(r"^(- |\d+\. )", s) else 0)
            need += -(-_plain_len(s) // chars) * LINE_CM + 0.25
    return False


def maybe_landscape(i):
    if not state["landscape"] and chapter_started and diagram_ahead(i):
        new_section(True)


# ---------------------------------------------------------------------------
# Parse markdown
# ---------------------------------------------------------------------------
lines = open(MD, encoding="utf-8").read().replace("\r\n", "\n")
_cover = os.path.join(ROOT, "docs", "report-cover.local.json")
if os.path.exists(_cover):
    import json
    cv = json.load(open(_cover, encoding="utf-8"))
    rep = {
        "`[CẦN XÁC NHẬN THÔNG TIN: Học hàm, học vị và họ tên GVHD]`": cv.get("gvhd"),
        "`[CẦN XÁC NHẬN THÔNG TIN: Họ và tên sinh viên]`": cv.get("student"),
        "`[CẦN XÁC NHẬN THÔNG TIN: Mã số sinh viên]`": cv.get("mssv"),
        "`[CẦN XÁC NHẬN THÔNG TIN: Tên lớp]`": cv.get("class"),
        "`[CẦN XÁC NHẬN THÔNG TIN: tháng ... năm 2026]`": cv.get("date"),
    }
    for k, v in rep.items():
        if v:
            lines = lines.replace(k, v)
    if cv.get("student"):
        lines = lines.replace("*(Ký và ghi rõ họ tên)*\n", "*(Ký và ghi rõ họ tên)*\n<br/>\n<br/>\n<br/>\n**" + cv["student"] + "**\n", 1)
lines = lines.split("\n")
i = 0
align_stack = []
in_cover = True
just_left_cover = False
para_buf = []
pending_bm = None
bm_id = [100]
skip_until_sep = False
chapter_started = False
cur_i = [0]


def flush_para():
    global pending_bm
    if not para_buf:
        return
    text = " ".join(s.strip() for s in para_buf)
    para_buf.clear()
    p = doc.add_paragraph(style=normal)
    add_inline(p, text)
    if re.fullmatch(r"\*\*[^*]+\*\*", text.strip()):
        p.paragraph_format.keep_with_next = True
    if pending_bm:
        bookmark(p, pending_bm, bm_id[0]); bm_id[0] += 1
        pending_bm = None
        p.paragraph_format.first_line_indent = Cm(-1.0)
        p.paragraph_format.left_indent = Cm(1.0)
        p.paragraph_format.alignment = WD_ALIGN_PARAGRAPH.LEFT


def heading_block(level, title):
    global chapter_started, in_cover, just_left_cover
    flush_para()
    if in_cover:
        p = doc.add_paragraph(style=st["Cover Title"])
        add_inline(p, title)
        cover_fix(p)
        return
    if level == 1 and CHAPTER_ONE_RE.match(title):
        new_section(False, restart=1, odd=True)
        chapter_started = True
    elif level == 1 and chapter_started:
        new_section(False, odd=True)
    elif level == 1:
        ensure_portrait()
    elif state["landscape"] and not diagram_ahead(cur_i[0] + 1):
        ensure_portrait()
    else:
        maybe_landscape(cur_i[0])
    if not chapter_started and level == 2:
        if title == "MỤC LỤC":
            p = doc.add_paragraph(style=st["Front Heading"]); add_inline(p, title)
            p2 = doc.add_paragraph(style=normal); p2.paragraph_format.first_line_indent = Cm(0)
            add_field(p2, 'TOC \\o "1-3" \\h \\z \\u', "Nhấn chuột phải → Update Field để cập nhật mục lục.")
            return "skip"
        p = doc.add_paragraph(style=st["Heading 1"]); add_inline(p, title)
        if just_left_cover:
            p.paragraph_format.page_break_before = False
            just_left_cover = False
        if title == "DANH MỤC HÌNH ẢNH VÀ SƠ ĐỒ":
            p2 = doc.add_paragraph(style=normal); p2.paragraph_format.first_line_indent = Cm(0)
            add_field(p2, 'TOC \\h \\z \\t "Caption Anh,4"', "Cập nhật trường để sinh danh mục hình.")
            return "skip"
        if title == "DANH MỤC BẢNG BIỂU":
            p2 = doc.add_paragraph(style=normal); p2.paragraph_format.first_line_indent = Cm(0)
            add_field(p2, 'TOC \\h \\z \\t "Caption Bang,4"', "Cập nhật trường để sinh danh mục bảng.")
            return "skip"
        return
    style = {1: "Heading 1", 2: "Heading 2", 3: "Heading 3", 4: "Heading 4"}[level]
    if title.startswith("PHỤ LỤC ") and level == 2:
        style = "Heading 2"
    p = doc.add_paragraph(style=st[style])
    add_inline(p, title)
    if level == 1 and chapter_started:
        p.paragraph_format.page_break_before = False


while i < len(lines):
    ln = lines[i]
    s = ln.strip()
    if skip_until_sep:
        if s == "---":
            skip_until_sep = False
        i += 1
        continue
    if s.startswith("<!--"):
        while "-->" not in lines[i]:
            i += 1
        i += 1
        continue
    if s.startswith('<div style="page-break'):
        i += 1
        continue
    if s.startswith("<div align="):
        flush_para()
        align_stack.append("center" if "center" in s else "right")
        i += 1
        continue
    if s == "</div>":
        flush_para()
        if align_stack:
            align_stack.pop()
        i += 1
        continue
    if s == "---":
        flush_para()
        if in_cover:
            in_cover = False
            new_section(False, restart=1, odd=True, num_fmt="lowerRoman")
            just_left_cover = True
        i += 1
        continue
    m = re.match(r"^<a id=\"(ref-\d+)\"></a>$", s)
    if m:
        flush_para()
        pending_bm = m.group(1).replace("-", "_")
        i += 1
        continue
    m = re.match(r"^(#{1,4}) (.+)$", ln)
    if m:
        cur_i[0] = i
        r = heading_block(len(m.group(1)), m.group(2).strip())
        if r == "skip":
            skip_until_sep = True
        i += 1
        continue
    if s.startswith("```"):
        flush_para()
        ensure_portrait()
        i += 1
        code = []
        while not lines[i].strip().startswith("```"):
            code.append(lines[i])
            i += 1
        i += 1
        for k, cl in enumerate(code):
            p = doc.add_paragraph(style=st["Code"])
            run(p, cl if cl else " ", font=MONO, size=10.5)
            pPr = p._p.get_or_add_pPr()
            shd = OxmlElement("w:shd"); shd.set(qn("w:val"), "clear"); shd.set(qn("w:color"), "auto"); shd.set(qn("w:fill"), "F2F2F2")
            pPr.append(shd)
            p.paragraph_format.keep_with_next = k < len(code) - 1
            if k == len(code) - 1:
                p.paragraph_format.space_after = Pt(8)
        continue
    if s.startswith("|"):
        flush_para()
        rows = []
        while i < len(lines) and lines[i].strip().startswith("|"):
            rows.append(lines[i])
            i += 1
        if not in_cover:
            if not state["landscape"]:
                keep_lead_with_next()
            ensure_portrait()
        add_table(rows, cover=in_cover)
        continue
    m = re.match(r"^!\[([^\]]*)\]\(([^)]+)\)$", s)
    if m:
        flush_para()
        if m.group(2).startswith("screenshots/mobile-"):
            strip = []
            j = i
            while j < len(lines) and len(strip) < 3:
                sj = lines[j].strip()
                if sj == "":
                    j += 1
                    continue
                mj = re.match(r"^!\[([^\]]*)\]\(([^)]+)\)$", sj)
                if not mj or not mj.group(2).startswith("screenshots/mobile-"):
                    break
                alt_j, src_j = mj.group(1), mj.group(2)
                j += 1
                cap_j = None
                k = j
                while k < len(lines) and lines[k].strip() == "":
                    k += 1
                if k < len(lines):
                    mc = CAPTION_RE.match(lines[k].strip())
                    if mc and mc.group(1) in ("Ảnh", "Hình"):
                        cap_j = f"{mc.group(1)} {mc.group(2)}: {mc.group(3)}"
                        j = k + 1
                strip.append((src_j, alt_j, cap_j))
            if len(strip) >= 2:
                add_mobile_strip(strip)
                i = j
                continue
        add_image(m.group(2), m.group(1))
        i += 1
        continue
    m = CAPTION_RE.match(s)
    if m:
        flush_para()
        p = doc.add_paragraph(style=st["Caption Anh" if m.group(1) in ("Ảnh", "Hình") else "Caption Bang"])
        add_inline(p, f"{m.group(1)} {m.group(2)}: {m.group(3)}", italic=False)
        for r_ in p.runs:
            r_.italic = True
        i += 1
        continue
    if s.startswith("$$"):
        flush_para()
        expr = s.strip("$")
        p = doc.add_paragraph(style=st["Math"])
        run(p, latex_to_text(expr), italic=True)
        i += 1
        continue
    m = re.match(r"^(\s*)(- |\d+\. )(.*)$", ln)
    if m and not in_cover:
        flush_para()
        maybe_landscape(i)
        depth = len(m.group(1)) // 2
        marker = "•" if m.group(2) == "- " else m.group(2).strip()
        sty = ["List Text", "List Text 2", "List Text 3"][min(depth, 2)]
        p = doc.add_paragraph(style=st[sty])
        p.paragraph_format.alignment = WD_ALIGN_PARAGRAPH.JUSTIFY
        if marker == "•":
            marker = ["•", "–", "◦"][min(depth, 2)]
        run(p, marker + "\t")
        p.paragraph_format.tab_stops.add_tab_stop(Cm([1.6, 2.4, 3.2][min(depth, 2)]))
        add_inline(p, m.group(3))
        i += 1
        continue
    if s == "":
        flush_para()
        i += 1
        continue
    if align_stack or in_cover:
        flush_para()
        if s == "<br/>":
            p = doc.add_paragraph(style=st["Cover"])
        else:
            p = doc.add_paragraph(style=st["Cover"])
            if align_stack and align_stack[-1] == "right":
                p.paragraph_format.alignment = WD_ALIGN_PARAGRAPH.RIGHT
                p.paragraph_format.left_indent = Cm(7)
                p.paragraph_format.alignment = WD_ALIGN_PARAGRAPH.CENTER
            add_inline(p, s)
        if in_cover:
            cover_fix(p)
            if (COVER_DATE_PREFIX and s.startswith(COVER_DATE_PREFIX)) or COVER_DATE_RE.match(s):
                pin_cover_date(p)
        i += 1
        continue
    if not para_buf and not state["landscape"]:
        maybe_landscape(i)
    para_buf.append(ln)
    i += 1

flush_para()
doc.save(OUT)
print("saved", OUT)

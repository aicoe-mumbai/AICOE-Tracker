# -*- coding: utf-8 -*-
"""
Offline in-browser previews. No internet, no LibreOffice, no extra pip packages:
  - PDF / images / video / audio  -> browser native
  - DOCX                          -> parsed from the OOXML (paragraphs, headings, lists, tables)
  - XLSX / XLSM                   -> openpyxl, one tab per sheet
  - PPTX                          -> slide-by-slide text
  - CSV / TXT / MD / JSON / LOG   -> table or text
Anything else -> download card.
"""
import csv
import html
import io
import os
import re
import zipfile
import xml.etree.ElementTree as ET
from datetime import datetime, date

W = '{http://schemas.openxmlformats.org/wordprocessingml/2006/main}'
A = '{http://schemas.openxmlformats.org/drawingml/2006/main}'

IMAGE = {'png', 'jpg', 'jpeg', 'gif', 'bmp', 'webp', 'svg'}
VIDEO = {'mp4', 'webm', 'mov'}
AUDIO = {'mp3', 'wav'}
TEXT = {'txt', 'md', 'json', 'log', 'py', 'sql', 'xml', 'yaml', 'yml', 'ini'}
MAX_ROWS = 1000
MAX_COLS = 60
MAX_TEXT = 400_000


def esc(s):
    return html.escape('' if s is None else str(s))


def build_preview(path, original_name):
    ext = original_name.rsplit('.', 1)[-1].lower() if '.' in original_name else ''
    try:
        if ext == 'pdf':
            return dict(kind='pdf')
        if ext in IMAGE:
            return dict(kind='image')
        if ext in VIDEO:
            return dict(kind='video')
        if ext in AUDIO:
            return dict(kind='audio')
        if ext == 'docx':
            return dict(kind='html', html=docx_to_html(path))
        if ext in ('xlsx', 'xlsm'):
            return dict(kind='sheets', sheets=xlsx_sheets(path))
        if ext == 'pptx':
            return dict(kind='slides', slides=pptx_slides(path))
        if ext == 'csv':
            return dict(kind='sheets', sheets=[csv_sheet(path)])
        if ext in TEXT:
            with open(path, 'r', encoding='utf-8', errors='replace') as fh:
                return dict(kind='text', text=fh.read(MAX_TEXT))
    except Exception as e:  # corrupt / password-protected file etc.
        return dict(kind='none', reason=f'Could not render this file ({e}).')
    legacy = {'doc': 'Word 97-2003', 'xls': 'Excel 97-2003', 'ppt': 'PowerPoint 97-2003'}
    if ext in legacy:
        return dict(kind='none', reason=f'{legacy[ext]} (.{ext}) files cannot be previewed offline. '
                                         f'Save it as .{ext}x for in-app preview, or download it.')
    return dict(kind='none', reason=f'Preview is not available for .{ext or "unknown"} files.')


# ------------------------------------------------------------------ DOCX
def _runs_html(p):
    out = []
    for node in p.iter():
        if node.tag == W + 'r':
            rpr = node.find(W + 'rPr')
            bold = rpr is not None and rpr.find(W + 'b') is not None and rpr.find(W + 'b').get(W + 'val') not in ('0', 'false')
            ital = rpr is not None and rpr.find(W + 'i') is not None and rpr.find(W + 'i').get(W + 'val') not in ('0', 'false')
            under = rpr is not None and rpr.find(W + 'u') is not None
            buf = []
            for c in node:
                if c.tag == W + 't':
                    buf.append(esc(c.text))
                elif c.tag == W + 'tab':
                    buf.append('&emsp;')
                elif c.tag in (W + 'br', W + 'cr'):
                    buf.append('<br>')
                elif c.tag == W + 'drawing' or c.tag.endswith('pict'):
                    buf.append('<span class="pv-img">[image]</span>')
            s = ''.join(buf)
            if not s:
                continue
            if bold:
                s = f'<b>{s}</b>'
            if ital:
                s = f'<i>{s}</i>'
            if under:
                s = f'<u>{s}</u>'
            out.append(s)
    return ''.join(out)


def _para_html(p):
    ppr = p.find(W + 'pPr')
    style = ''
    is_list = False
    if ppr is not None:
        ps = ppr.find(W + 'pStyle')
        if ps is not None:
            style = (ps.get(W + 'val') or '').lower()
        is_list = ppr.find(W + 'numPr') is not None
    body = _runs_html(p)
    if not body.strip():
        return '<p class="pv-gap"></p>'
    m = re.match(r'heading\s*(\d)', style)
    if style == 'title':
        return f'<h1>{body}</h1>'
    if m:
        lvl = min(int(m.group(1)) + 1, 6)
        return f'<h{lvl}>{body}</h{lvl}>'
    if is_list or 'list' in style:
        return f'<p class="pv-li">&bull;&nbsp; {body}</p>'
    return f'<p>{body}</p>'


def _table_html(tbl):
    rows = []
    for tr in tbl.findall(W + 'tr'):
        cells = []
        for tc in tr.findall(W + 'tc'):
            inner = ''.join(_runs_html(p) + '<br>' for p in tc.findall(W + 'p'))
            cells.append(f'<td>{inner[:-4] if inner.endswith("<br>") else inner}</td>')
        rows.append('<tr>' + ''.join(cells) + '</tr>')
    return '<div class="pv-tbl-wrap"><table class="pv-tbl">' + ''.join(rows) + '</table></div>'


def docx_to_html(path):
    with zipfile.ZipFile(path) as z:
        root = ET.fromstring(z.read('word/document.xml'))
    body = root.find(W + 'body')
    parts = []
    for child in list(body):
        if child.tag == W + 'p':
            parts.append(_para_html(child))
        elif child.tag == W + 'tbl':
            parts.append(_table_html(child))
    return '\n'.join(parts) or '<p><i>This document has no text content.</i></p>'


# ------------------------------------------------------------------ XLSX / CSV
def _fmt(v):
    if v is None:
        return ''
    if isinstance(v, datetime):
        return v.strftime('%d-%b-%Y %H:%M') if (v.hour or v.minute) else v.strftime('%d-%b-%Y')
    if isinstance(v, date):
        return v.strftime('%d-%b-%Y')
    if isinstance(v, float):
        return f'{v:,.2f}'.rstrip('0').rstrip('.') if v != int(v) else f'{int(v):,}'
    return str(v)


def xlsx_sheets(path):
    from openpyxl import load_workbook
    wb = load_workbook(path, read_only=True, data_only=True)
    sheets = []
    for ws in wb.worksheets:
        rows, truncated = [], False
        for i, row in enumerate(ws.iter_rows(values_only=True)):
            if i >= MAX_ROWS:
                truncated = True
                break
            rows.append([_fmt(v) for v in row[:MAX_COLS]])
        # trim fully empty trailing rows / columns
        while rows and not any(c for c in rows[-1]):
            rows.pop()
        width = max((max((j + 1 for j, c in enumerate(r) if c), default=0) for r in rows), default=0)
        rows = [r[:width] + [''] * (width - len(r[:width])) for r in rows]
        sheets.append(dict(name=ws.title, rows=rows, truncated=truncated))
    wb.close()
    return sheets


def csv_sheet(path):
    with open(path, 'r', encoding='utf-8-sig', errors='replace') as fh:
        rows = []
        for i, r in enumerate(csv.reader(fh)):
            if i >= MAX_ROWS:
                return dict(name='CSV', rows=rows, truncated=True)
            rows.append(r[:MAX_COLS])
    width = max((len(r) for r in rows), default=0)
    return dict(name='CSV', rows=[r + [''] * (width - len(r)) for r in rows], truncated=False)


# ------------------------------------------------------------------ PPTX
def pptx_slides(path):
    with zipfile.ZipFile(path) as z:
        names = [n for n in z.namelist() if re.match(r'ppt/slides/slide\d+\.xml$', n)]
        names.sort(key=lambda n: int(re.search(r'(\d+)', n.rsplit('/', 1)[1]).group(1)))
        slides = []
        for n in names:
            root = ET.fromstring(z.read(n))
            paras = []
            for p in root.iter(A + 'p'):
                t = ''.join(x.text or '' for x in p.iter(A + 't')).strip()
                if t:
                    paras.append(t)
            slides.append(dict(title=paras[0] if paras else '', body=paras[1:]))
    return slides

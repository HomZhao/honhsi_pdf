"""Finalize the printed sample PDF: metadata, a nested outline, and test fixtures."""

from __future__ import annotations

from pathlib import Path

from pypdf import PdfReader, PdfWriter

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / ".tmp" / "sample-raw.pdf"
SAMPLE = ROOT / "samples" / "阅读示例.pdf"
FIXTURES = ROOT / "tests" / "fixtures"


def add_document_content(writer: PdfWriter, reader: PdfReader) -> None:
    for page in reader.pages:
        writer.add_page(page)
    writer.add_metadata(
        {
            "/Title": "把重要的页面，留在手边。— Honhsi PDF 阅读示例",
            "/Author": "Honhsi PDF",
            "/Subject": "PDF 阅读器示例文档：目录、书签、纸色与缩放",
            "/Keywords": "PDF, 阅读, 书签, 主题, VS Code, Honhsi",
            "/Creator": "Honhsi PDF sample generator",
        }
    )
    accent = (0.70, 0.37, 0.24)
    teal = (0.20, 0.36, 0.31)
    writer.add_outline_item("封面", 0, color=accent, bold=True)
    writer.add_outline_item("01 · 阅读，是一处随身携带的安静", 1, color=teal)
    writer.add_outline_item("02 · 色彩，是阅读的温度", 2, color=teal)
    focus = writer.add_outline_item("03 · 专注，是把页面还给文字", 3, color=teal)
    writer.add_outline_item("快捷键与主题", 3, parent=focus, color=accent)
    writer.add_outline_item("04 · 开始你的阅读时刻", 4, color=teal)


def main() -> None:
    if not RAW.exists():
        raise SystemExit(f"Missing raw print output: {RAW}. Print scripts/sample-reader.html first.")
    FIXTURES.mkdir(parents=True, exist_ok=True)
    SAMPLE.parent.mkdir(parents=True, exist_ok=True)

    reader = PdfReader(str(RAW))
    if len(reader.pages) != 5:
        raise SystemExit(f"Expected 5 sample pages, got {len(reader.pages)}")

    writer = PdfWriter()
    add_document_content(writer, reader)
    with SAMPLE.open("wb") as output:
        writer.write(output)

    # A password-protected sibling of the sample, used by the password-prompt tests.
    protected_writer = PdfWriter()
    add_document_content(protected_writer, reader)
    protected_writer.encrypt(
        user_password="honhsi",
        owner_password="honhsi-owner-2026",
        # RC4-128 avoids an optional native crypto dependency in the bundled Python runtime.
        # This is only a local test fixture, never recommended for real documents.
        algorithm="RC4-128",
    )
    with (FIXTURES / "protected.pdf").open("wb") as output:
        protected_writer.write(output)

    # A deliberately broken file for exercising the error state.
    (FIXTURES / "broken.pdf").write_bytes(
        b"%PDF-1.7\nThis file is intentionally not a valid PDF document.\n%%EOF\n"
    )

    # A minimal one-page PDF with no outline for empty-state and single-page behavior tests.
    plain_writer = PdfWriter()
    plain_writer.add_blank_page(width=595, height=842)
    plain_writer.add_metadata({"/Title": "无目录的单页文档", "/Author": "Honhsi PDF"})
    with (FIXTURES / "plain.pdf").open("wb") as output:
        plain_writer.write(output)

    # Verify the artifacts we just wrote.
    check = PdfReader(str(SAMPLE))
    assert len(check.pages) == 5, "sample page count changed"
    # pypdf's reader exposes nested children as a list right after their parent entry.
    assert len(check.outline) == 6, "sample outline count changed"
    assert isinstance(check.outline[4], list) and len(check.outline[4]) == 1, "nested outline item missing"
    check_protected = PdfReader(str(FIXTURES / "protected.pdf"))
    assert check_protected.is_encrypted
    assert check_protected.decrypt("honhsi") > 0
    assert len(check_protected.pages) == 5
    assert len(PdfReader(str(FIXTURES / "plain.pdf")).pages) == 1
    print(f"sample: {SAMPLE} ({SAMPLE.stat().st_size:,} bytes, 5 pages)")
    print(f"fixtures: protected.pdf, broken.pdf in {FIXTURES}")


if __name__ == "__main__":
    main()

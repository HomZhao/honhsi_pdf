"""Build the link-annotation fixture used by the PDF link tests.

Requires pypdf. The generated file is checked in, so the test suite does not
need Python to run; this script only documents how ``tests/fixtures/links.pdf``
was produced and makes it easy to regenerate.
"""

from __future__ import annotations

from pathlib import Path

from pypdf import PdfWriter
from pypdf.annotations import Link
from pypdf.generic import (
    ArrayObject,
    DecodedStreamObject,
    DictionaryObject,
    Fit,
    NameObject,
    NumberObject,
    TextStringObject,
)

ROOT = Path(__file__).resolve().parent.parent
OUTPUT = ROOT / "tests" / "fixtures" / "links.pdf"

PAGE_WIDTH = 612
PAGE_HEIGHT = 792


def escape_pdf_text(text: str) -> str:
    return text.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")


def make_page(writer: PdfWriter, title: str, body: str, link_label: str | None = None) -> None:
    page = writer.add_blank_page(width=PAGE_WIDTH, height=PAGE_HEIGHT)
    font = DictionaryObject(
        {
            NameObject("/Type"): NameObject("/Font"),
            NameObject("/Subtype"): NameObject("/Type1"),
            NameObject("/BaseFont"): NameObject("/Helvetica"),
            NameObject("/Encoding"): NameObject("/WinAnsiEncoding"),
        }
    )
    page[NameObject("/Resources")] = DictionaryObject(
        {
            NameObject("/Font"): DictionaryObject(
                {NameObject("/F1"): writer._add_object(font)}
            )
        }
    )
    lines = [
        ("/F1 24 Tf", 72, 730, title),
        ("/F1 15 Tf", 72, 680, body),
    ]
    if link_label is not None:
        lines.append(("/F1 15 Tf", 72, 630, link_label))
    commands = ["BT"]
    for font_command, x, y, text in lines:
        commands.append(font_command)
        commands.append(f"1 0 0 1 {x} {y} Tm")
        commands.append(f"({escape_pdf_text(text)}) Tj")
    commands.append("ET")
    stream = DecodedStreamObject()
    stream.set_data("\n".join(commands).encode("ascii"))
    page[NameObject("/Contents")] = writer._add_object(stream)


def first_page(writer: PdfWriter) -> None:
    page = writer.add_blank_page(width=PAGE_WIDTH, height=PAGE_HEIGHT)
    font = DictionaryObject(
        {
            NameObject("/Type"): NameObject("/Font"),
            NameObject("/Subtype"): NameObject("/Type1"),
            NameObject("/BaseFont"): NameObject("/Helvetica"),
            NameObject("/Encoding"): NameObject("/WinAnsiEncoding"),
        }
    )
    page[NameObject("/Resources")] = DictionaryObject(
        {
            NameObject("/Font"): DictionaryObject(
                {NameObject("/F1"): writer._add_object(font)}
            )
        }
    )
    lines = [
        ("/F1 24 Tf", 730, "Honhsi PDF link fixture"),
        ("/F1 12 Tf", 704, "Clickable link annotations for the reader"),
        ("/F1 15 Tf", 662, "Open project website"),
        ("/F1 15 Tf", 628, "Email the reader team"),
        ("/F1 15 Tf", 594, "Jump to page 2"),
        ("/F1 15 Tf", 560, "Jump to named destination"),
        ("/F1 15 Tf", 526, "Go to last page"),
        ("/F1 15 Tf", 492, "Unsafe JavaScript link"),
        ("/F1 15 Tf", 458, "Unsafe local file link"),
        ("/F1 15 Tf", 424, "Broken destination link"),
        ("/F1 11 Tf", 382, "Page 1"),
    ]
    commands = ["BT"]
    for font_command, y, text in lines:
        commands.append(font_command)
        commands.append(f"1 0 0 1 72 {y} Tm")
        commands.append(f"({escape_pdf_text(text)}) Tj")
    commands.append("ET")
    stream = DecodedStreamObject()
    stream.set_data("\n".join(commands).encode("ascii"))
    page[NameObject("/Contents")] = writer._add_object(stream)


def manual_link(rect: tuple[float, float, float, float], **entries: object) -> DictionaryObject:
    annotation = DictionaryObject(
        {
            NameObject("/Type"): NameObject("/Annot"),
            NameObject("/Subtype"): NameObject("/Link"),
            NameObject("/Rect"): ArrayObject([NumberObject(value) for value in rect]),
            NameObject("/Border"): ArrayObject([NumberObject(0), NumberObject(0), NumberObject(0)]),
        }
    )
    for key, value in entries.items():
        annotation[NameObject(key)] = value
    return annotation


def action(**entries: object) -> DictionaryObject:
    result = DictionaryObject({NameObject("/Type"): NameObject("/Action")})
    for key, value in entries.items():
        result[NameObject(key)] = value
    return result


def main() -> None:
    writer = PdfWriter()
    first_page(writer)
    make_page(writer, "Chapter 2", "You reached page 2 by clicking an internal link.", "Back to page 1")
    make_page(writer, "Chapter 3", "You reached page 3 through a named destination.", "Jump to page 2")
    make_page(writer, "Last page", "You reached the last page through a named action.")

    rect = lambda top: (70, top - 6, 300, top + 18)  # noqa: E731

    # A regular external URI.
    writer.add_annotation(
        0,
        Link(rect=rect(662), url="https://example.com/honhsi?from=pdf&x=1", border=[0, 0, 0]),
    )
    # A mailto URI, another external scheme a reader expects to work.
    writer.add_annotation(
        0,
        Link(rect=rect(628), url="mailto:reader@example.com", border=[0, 0, 0]),
    )
    # An explicit internal destination: page index 1 is page 2.
    writer.add_annotation(
        0,
        Link(rect=rect(594), target_page_index=1, fit=Fit.fit(), border=[0, 0, 0]),
    )
    # A named destination resolved through the document name tree.
    writer.add_named_destination("chapter-three", 2, fit=Fit.fit_horizontally(top=680))
    named = Link(rect=rect(560), target_page_index=2, fit=Fit.fit(), border=[0, 0, 0])
    named[NameObject("/Dest")] = TextStringObject("chapter-three")
    writer.add_annotation(0, named)
    # A named action: PDF.js exposes this as annotation.action.
    writer.add_annotation(
        0,
        manual_link(
            rect(526),
            **{"/A": action(**{"/S": NameObject("/Named"), "/N": NameObject("/LastPage")})},
        ),
    )
    # Unsafe actions that must never become clickable.
    writer.add_annotation(
        0,
        manual_link(
            rect(492),
            **{
                "/A": action(
                    **{
                        "/S": NameObject("/URI"),
                        "/URI": TextStringObject("javascript:alert(document.domain)"),
                    }
                )
            },
        ),
    )
    writer.add_annotation(
        0,
        manual_link(
            rect(458),
            **{
                "/A": action(
                    **{
                        "/S": NameObject("/URI"),
                        "/URI": TextStringObject("file:///C:/Windows/System32/calc.exe"),
                    }
                )
            },
        ),
    )
    # A named destination that does not exist in this document.
    broken = Link(rect=rect(424), target_page_index=0, fit=Fit.fit(), border=[0, 0, 0])
    broken[NameObject("/Dest")] = TextStringObject("missing-destination")
    writer.add_annotation(0, broken)

    # Links on the destination pages, used to travel back.
    writer.add_annotation(
        1,
        Link(rect=(70, 624, 220, 648), target_page_index=0, fit=Fit.fit(), border=[0, 0, 0]),
    )
    writer.add_annotation(
        2,
        Link(rect=(70, 624, 250, 648), target_page_index=1, fit=Fit.fit(), border=[0, 0, 0]),
    )

    writer.add_metadata({"/Title": "Honhsi PDF link fixture", "/Author": "Honhsi PDF"})
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    with OUTPUT.open("wb") as output:
        writer.write(output)
    print(f"Wrote {OUTPUT} ({OUTPUT.stat().st_size} bytes)")


if __name__ == "__main__":
    main()

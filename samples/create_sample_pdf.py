"""Generates a clean multi-chapter sample PDF for testing VoxTale end-to-end."""

from pathlib import Path
import fitz

OUT_PATH = Path(__file__).resolve().parent / "the_lighthouse_secret.pdf"

CHAPTER_1 = """Chapter 1: The Storm at Blackwater Point

Rain battered the narrow windows of Blackwater Lighthouse as Elena gripped the brass lantern. The wind howled across the cliffs, and deep shadows stretched along the stone floor. For three winters, she had kept the beacon burning without fear, yet tonight the silence inside the tower felt strangely heavy.

"Did you hear that?" Elena whispered, her voice trembling as footsteps echoed from the cellar below.

Down at the foot of the spiral staircase, Marcus appeared holding a soaked leather ledger. His face was pale, and his hands shook violently.

"You betrayed me, Elena!" Marcus shouted, slamming the wet book onto the wooden table. "You promised this ledger was destroyed years ago!"

Elena stepped back, astonished by the accusation. She stared at the cracked leather cover and suddenly understood what her brother had been hiding all along.

"Stop it, Marcus! I never knew this key existed," she replied calmly. "Please listen to me before the storm takes the bridge."

Chapter 2: Science of the Coastal Beacon

A modern Fresnel lens is defined as a stepped optical assembly that focuses divergent light rays into a narrow, powerful beam. Consequently, numerous lighthouses could utilize smaller oil lamps and still project visible signals approximately twenty miles across turbulent seas.

To comprehend how the paradigm improved maritime safety, consider the fundamental principle of refraction. Glass prisms bend light efficiently, which subsequently reduces wasted vertical energy. Furthermore, the rotating mechanism creates a distinct flash pattern so ships can identify their exact coastal coordinates even during dense fog.

In summary, the Fresnel lens remains one of the most important optical engineering achievements of the nineteenth century. Its implementation transformed dangerous ocean passages into reliable global trade routes.
"""


def build_sample_pdf(path: Path = OUT_PATH) -> Path:
    doc = fitz.open()
    doc.set_metadata(
        {
            "title": "The Lighthouse Secret",
            "author": "VoxTale Demo Press",
            "subject": "Sample multi-chapter fiction and science PDF for testing",
        }
    )

    page = doc.new_page(width=595, height=842)
    y = 64
    for raw_line in CHAPTER_1.strip().split("\n"):
        line = raw_line.strip()
        if not line:
            y += 10
            continue
        is_heading = line.startswith("Chapter ")
        if y > 760:
            page = doc.new_page(width=595, height=842)
            y = 64
        fontsize = 16 if is_heading else 11.2
        fontname = "helv"
        rect = fitz.Rect(56, y, 540, y + (34 if is_heading else 120))
        rc = page.insert_textbox(rect, line, fontsize=fontsize, fontname=fontname, align=0)
        # Approximate line advance based on wrapped height
        if is_heading:
            y += 30
        else:
            lines_est = max(1, (len(line) // 76) + 1)
            y += lines_est * 16 + 4

    path.parent.mkdir(parents=True, exist_ok=True)
    doc.save(str(path))
    doc.close()
    return path


if __name__ == "__main__":
    p = build_sample_pdf()
    print(f"Created sample PDF: {p} ({p.stat().st_size} bytes)")

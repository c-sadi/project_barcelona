import pytest
from pydantic import ValidationError

from app.models import Segment


def test_segment_accepts_word_timings_and_style() -> None:
    segment = Segment.model_validate(
        {
            "id": "segment-1",
            "start": 0.0,
            "end": 2.0,
            "text": "Bonjour monde",
            "words": [
                {"text": "Bonjour", "start": 0.0, "end": 0.8},
                {"text": "monde", "start": 0.9, "end": 1.5},
            ],
            "style": {"emphasis": "impact", "color": "#ffffff"},
        }
    )

    assert segment.words[1].text == "monde"
    assert segment.style["emphasis"] == "impact"


def test_segment_rejects_words_outside_its_interval() -> None:
    with pytest.raises(ValidationError, match="within the segment interval"):
        Segment.model_validate(
            {
                "id": "segment-1",
                "start": 1.0,
                "end": 2.0,
                "text": "Bonjour",
                "words": [{"text": "Bonjour", "start": 0.5, "end": 1.5}],
            }
        )


def test_segment_rejects_overlapping_word_timings() -> None:
    with pytest.raises(ValidationError, match="ordered and non-overlapping"):
        Segment.model_validate(
            {
                "id": "segment-1",
                "start": 0.0,
                "end": 2.0,
                "text": "Bonjour monde",
                "words": [
                    {"text": "Bonjour", "start": 0.0, "end": 1.0},
                    {"text": "monde", "start": 0.8, "end": 1.5},
                ],
            }
        )

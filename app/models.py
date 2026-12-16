from pydantic import BaseModel, ConfigDict, Field, model_validator


class WordTiming(BaseModel):
    model_config = ConfigDict(extra="forbid")

    text: str = Field(min_length=1)
    start: float = Field(ge=0, allow_inf_nan=False)
    end: float = Field(gt=0, allow_inf_nan=False)

    @model_validator(mode="after")
    def validate_interval(self) -> "WordTiming":
        if self.end <= self.start:
            raise ValueError("Word end must be after its start.")
        return self


class Segment(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str = Field(min_length=1)
    start: float = Field(ge=0, allow_inf_nan=False)
    end: float = Field(gt=0, allow_inf_nan=False)
    text: str = Field(min_length=1)
    words: list[WordTiming] = Field(default_factory=list)
    style: dict[str, str | int | float | bool | None] = Field(default_factory=dict)

    @model_validator(mode="after")
    def validate_segment(self) -> "Segment":
        if self.end <= self.start:
            raise ValueError("Segment end must be after its start.")

        previous_end = self.start
        for word in self.words:
            if word.start < self.start or word.end > self.end:
                raise ValueError("Word timings must be within the segment interval.")
            if word.start < previous_end:
                raise ValueError("Word timings must be ordered and non-overlapping.")
            previous_end = word.end

        return self

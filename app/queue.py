import asyncio
import logging
from collections.abc import Awaitable, Callable
from uuid import UUID, uuid4

from pydantic import BaseModel, ConfigDict, Field

logger = logging.getLogger(__name__)


class VideoJob(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: UUID = Field(default_factory=uuid4)
    video_id: UUID


JobHandler = Callable[[VideoJob], Awaitable[None]]


class BackgroundJobQueue:
    def __init__(self, handler: JobHandler, max_pending: int = 100) -> None:
        if max_pending < 1:
            raise ValueError("max_pending must be greater than zero.")

        self._handler = handler
        self._queue: asyncio.Queue[VideoJob | None] = asyncio.Queue(maxsize=max_pending)
        self._worker: asyncio.Task[None] | None = None

    def start(self) -> None:
        if self._worker is not None and not self._worker.done():
            return
        self._worker = asyncio.create_task(self._run(), name="video-job-worker")

    def enqueue(self, job: VideoJob) -> None:
        if self._worker is None or self._worker.done():
            raise RuntimeError("Start the background worker before enqueueing jobs.")
        self._queue.put_nowait(job)

    async def join(self) -> None:
        await self._queue.join()

    async def stop(self) -> None:
        if self._worker is None:
            return
        await self._queue.put(None)
        await self._worker
        self._worker = None

    async def _run(self) -> None:
        while True:
            job = await self._queue.get()
            try:
                if job is None:
                    return
                try:
                    await self._handler(job)
                except Exception:
                    logger.exception(
                        "Background video job failed",
                        extra={"video_id": str(job.video_id), "job_id": str(job.id)},
                    )
            finally:
                self._queue.task_done()

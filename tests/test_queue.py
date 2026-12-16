import asyncio
from uuid import uuid4

from app.queue import BackgroundJobQueue, VideoJob


def test_worker_processes_jobs_and_continues_after_handler_error() -> None:
    async def run_test() -> tuple[list[str], str]:
        completed: list[str] = []

        async def handler(job: VideoJob) -> None:
            if job.video_id == failed_video_id:
                raise RuntimeError("expected test failure")
            completed.append(str(job.video_id))

        failed_video_id = uuid4()
        successful_video_id = uuid4()
        queue = BackgroundJobQueue(handler)
        queue.start()
        queue.enqueue(VideoJob(video_id=failed_video_id))
        queue.enqueue(VideoJob(video_id=successful_video_id))
        await queue.join()
        await queue.stop()

        return completed, str(successful_video_id)

    completed, successful_video = asyncio.run(run_test())
    assert completed == [successful_video]

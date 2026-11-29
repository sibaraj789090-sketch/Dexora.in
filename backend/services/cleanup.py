"""Safe temporary directory management and periodic cleanup."""

import os
import shutil
import threading
import time


class TempStorageManager:
    def __init__(self, root_dir: str, ttl_seconds: int, cleanup_interval: int):
        self.root_dir = os.path.realpath(root_dir)
        self.ttl_seconds = ttl_seconds
        self.cleanup_interval = cleanup_interval
        self._stop_event = threading.Event()
        self._thread: threading.Thread | None = None
        os.makedirs(self.root_dir, mode=0o700, exist_ok=True)

    def ensure_confined_path(self, target_path: str) -> str:
        """Verify target_path stays strictly inside root_dir."""
        resolved = os.path.realpath(target_path)
        prefix = self.root_dir + os.sep
        if not resolved.startswith(prefix):
            raise ValueError("Path escapes temporary storage root.")
        return resolved

    def create_job_dir(self, job_id: str) -> str:
        """Create and return an isolated temp directory for a download job."""
        job_dir = os.path.join(self.root_dir, job_id)
        confined = self.ensure_confined_path(job_dir)
        os.makedirs(confined, mode=0o700, exist_ok=True)
        return confined

    def remove_job_dir(self, job_id: str) -> None:
        """Safely remove a job's temporary directory."""
        try:
            confined = self.ensure_confined_path(os.path.join(self.root_dir, job_id))
            if os.path.isdir(confined):
                shutil.rmtree(confined, ignore_errors=True)
        except ValueError:
            pass

    def cleanup_expired(self, active_job_ids: set[str] | None = None) -> int:
        """Delete temporary directories older than TTL that are not actively downloading."""
        active = active_job_ids or set()
        now = time.time()
        removed = 0

        if not os.path.isdir(self.root_dir):
            return 0

        try:
            entries = os.listdir(self.root_dir)
        except OSError:
            return 0

        for entry in entries:
            if entry in active:
                continue
            full_path = os.path.join(self.root_dir, entry)
            try:
                confined = self.ensure_confined_path(full_path)
                mtime = os.path.getmtime(confined)
                if now - mtime >= self.ttl_seconds:
                    if os.path.isdir(confined):
                        shutil.rmtree(confined, ignore_errors=True)
                    elif os.path.isfile(confined):
                        os.remove(confined)
                    removed += 1
            except (OSError, ValueError):
                continue

        return removed

    def cleanup_all_orphans_on_startup(self) -> None:
        """Clear leftover temporary directories from previous server runs."""
        if not os.path.isdir(self.root_dir):
            return
        for entry in os.listdir(self.root_dir):
            try:
                confined = self.ensure_confined_path(os.path.join(self.root_dir, entry))
                if os.path.isdir(confined):
                    shutil.rmtree(confined, ignore_errors=True)
                elif os.path.isfile(confined):
                    os.remove(confined)
            except (OSError, ValueError):
                continue

    def start_background_cleaner(self, get_active_ids_fn) -> None:
        """Start daemon thread to clean up expired temp files."""
        if self._thread is not None and self._thread.is_alive():
            return

        def _loop() -> None:
            while not self._stop_event.wait(self.cleanup_interval):
                try:
                    active_ids = get_active_ids_fn()
                    self.cleanup_expired(active_ids)
                except Exception:
                    continue

        self._thread = threading.Thread(target=_loop, daemon=True, name="temp-cleaner")
        self._thread.start()

    def stop(self) -> None:
        self._stop_event.set()

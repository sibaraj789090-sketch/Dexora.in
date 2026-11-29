FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PORT=5001

# Install ffmpeg + ffprobe (for HD MP4 audio/video merging & stream validation) and nodejs (for yt-dlp JS challenge runtime)
RUN apt-get update && \
    apt-get install -y --no-install-recommends ffmpeg nodejs ca-certificates && \
    rm -rf /var/lib/apt/lists/* && \
    ffmpeg -version && \
    ffprobe -version

WORKDIR /app/backend

COPY requirements.txt ./
RUN pip install --no-cache-dir --upgrade pip && \
    pip install --no-cache-dir -r requirements.txt

COPY . .

# Run as non-root user for hardened container execution
RUN useradd --create-home --shell /bin/sh appuser && \
    chown -R appuser:appuser /app/backend
USER appuser

EXPOSE 5001

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
    CMD python -c "import os, urllib.request; urllib.request.urlopen(f'http://127.0.0.1:{os.environ.get(\"PORT\", \"5001\")}/health', timeout=4)" || exit 1

# Single Gunicorn worker with multiple threads keeps in-memory download job polling consistent
CMD ["gunicorn", "-c", "gunicorn.conf.py", "app:app"]

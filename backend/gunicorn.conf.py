"""Production Gunicorn configuration for Render and container deployments."""

import os

bind = f"0.0.0.0:{os.environ.get('PORT', os.environ.get('FLASK_PORT', '5001'))}"

# Single worker with gthread keeps in-memory download job polling consistent across requests
workers = 1
worker_class = "gthread"
threads = int(os.environ.get("GUNICORN_THREADS", "8"))

# Allow enough time for large video downloads and FFmpeg MP4 merging
timeout = int(os.environ.get("GUNICORN_TIMEOUT", "210"))
graceful_timeout = 30
keepalive = 5

# Structured logs to stdout/stderr for Render log viewer
accesslog = "-"
errorlog = "-"
loglevel = os.environ.get("LOG_LEVEL", "info").lower()
access_log_format = '%(h)s "%(r)s" %(s)s %(b)s %(L)ss "%(f)s"'

# Trust Render's reverse proxy headers
forwarded_allow_ips = "*"
